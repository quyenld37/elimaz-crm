package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Module CTV, đường nhân viên (Task 282–301): CTV, hồ sơ nhận tiền, điều khoản, cài đặt, quy tắc. Lớp HTTP chỉ dịch
// yêu cầu, kiểm quyền phụ (SĐT chỉ cho affiliate.manage), gọi affiliate.Writer và ghi audit (không SĐT, email).

func (h *handler) affiliateWriter() affiliate.Writer {
	return affiliate.Writer{Queue: queue.NewQueue(), Realtime: h.d.Realtime, Keys: h.d.ChannelKeys}
}

func affActor(u identity.AuthUser) affiliate.Actor {
	return affiliate.Actor{TenantID: u.TenantID, StaffID: u.UserID}
}

// affiliateWrite chạy change trong WriteTx; lỗi nghiệp vụ của module CTV không lưu theo khóa chống trùng.
func (h *handler) affiliateWrite(ctx context.Context, status int, what string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error),
) (any, error) {
	w := h.affiliateWriter()
	return h.refusableWrite(ctx, status, isAffiliateRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		return change(tx, u, w)
	})
}

func affiliateCursor(c gen.OptString) (*uuid.UUID, error) {
	return idCursor(c, &affiliate.InputError{Field: "cursor"})
}

func pageLimit(l gen.OptInt32) int {
	n := int(l.Or(50))
	return min(max(n, 1), 100)
}

func optTime(t *time.Time) gen.OptDateTime {
	var out gen.OptDateTime
	if t != nil {
		out.SetTo(*t)
	}
	return out
}

// cutPage cắt rows (đã đọc limit + 1 dòng) thành một trang và con trỏ trang sau (mã dòng cuối trang).
func cutPage[T any](rows []T, limit int, id func(T) uuid.UUID) ([]T, gen.OptString) {
	if len(rows) <= limit {
		return rows, gen.OptString{}
	}
	return rows[:limit], gen.NewOptString(id(rows[limit-1]).String())
}

// actionResult là kết quả một thao tác ghi: thân trả về, mã đối tượng và nội dung audit.
type actionResult struct {
	body  any
	id    uuid.UUID
	audit map[string]any
}

// affiliateAction chạy change trong affiliateWrite rồi ghi audit action cho đối tượng entity.
func (h *handler) affiliateAction(ctx context.Context, status int, action, entity string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (actionResult, error),
) (any, error) {
	return h.affiliateWrite(ctx, status, action, func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		r, err := change(tx, u, w)
		if err != nil {
			return nil, err
		}
		return r.body, h.audit(ctx, tx, u, action, entity, r.id, nil, r.audit)
	})
}

// affiliateDo chạy change (một thao tác của module) rồi result dựng thân trả về, mã đối tượng và audit.
func affiliateDo[T any](ctx context.Context, h *handler, action, entity string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (T, error),
	result func(tx pgx.Tx, v T) (actionResult, error),
) (any, error) {
	return h.affiliateAction(ctx, http.StatusOK, action, entity, func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (actionResult, error) {
		v, err := change(tx, u, w)
		if err != nil {
			return actionResult{}, err
		}
		return result(tx, v)
	})
}

// affiliateOut đổi CTV sang kiểu API; full: kèm SĐT, email (người xem có affiliate.manage); currentTerms: bản điều khoản
// hiện hành (nil: chưa có) để tính termsAccepted.
func affiliateOut(f affiliate.Affiliate, full bool, currentTerms *uuid.UUID) gen.Affiliate {
	out := gen.Affiliate{
		ID: f.ID, Code: nonEmpty(f.Code.String), FullName: f.FullName, Tier: gen.AffiliateTier(f.Tier),
		Status: gen.AffiliateStatus(f.Status), StatusReason: f.StatusReason,
		AppliedVia: gen.AffiliateAppliedVia(f.AppliedVia), WebAccountLinked: gen.NewOptBool(f.WebAccountID.Valid),
		IdentityVerified: f.IdentityVerifiedAt != nil, IdentityMethod: nonEmpty(f.IdentityMethod.String),
		IdentityVerifiedAt: optTime(f.IdentityVerifiedAt),
		TermsAccepted:      currentTerms != nil && f.TermsVersionID != nil && *f.TermsVersionID == *currentTerms,
		ApprovedAt:         optTime(f.ApprovedAt), ErasedAt: optTime(f.ErasedAt), CreatedAt: f.CreatedAt, Version: f.Version,
	}
	if f.ErasedAt != nil { // đã xóa: dữ liệu còn trong database, không trả ra API
		return out
	}
	out.Channels, out.IdentityNote = nonEmpty(f.Channels), nonEmpty(f.IdentityNote)
	if full {
		out.Phone, out.Email = gen.NewOptString(f.Phone), nonEmpty(f.Email)
	}
	return out
}

func currentTermsID(ctx context.Context, tx pgx.Tx) (*uuid.UUID, error) {
	t, ok, err := affiliate.CurrentTerms(ctx, tx)
	if err != nil || !ok {
		return nil, err //nolint:wrapcheck // affiliate đã bọc
	}
	return &t.ID, nil
}

func canManageAffiliates(u identity.AuthUser) bool { return identity.Can(u, "affiliate.manage", nil) }

func balancesOut(b affiliate.Balances) gen.AffiliateBalances {
	return gen.AffiliateBalances{
		Estimated: gen.Money(b.Estimated), Pending: gen.Money(b.Pending), Approved: gen.SignedMoney(b.Approved),
		Paid: gen.Money(b.Paid), TaxWithheld: gen.Money(b.TaxWithheld),
	}
}

func profileOut(p affiliate.MaskedProfile) gen.MaskedPayoutProfile {
	return gen.MaskedPayoutProfile{
		Exists: p.Exists, Verified: p.Verified, HolderMatches: p.HolderMatches, TaxCommitment: p.TaxCommitment,
		IdLast4: p.IDLast4, TaxCodeLast4: p.TaxCodeLast4, BankLast4: p.BankLast4, BankBin: p.BankBIN, BankName: p.BankName,
		AccountHolder: p.AccountHolder, VerifiedAt: optTime(p.VerifiedAt), UpdatedAt: optTime(p.UpdatedAt), Version: p.Version,
	}
}

// staffProfileOut là hồ sơ dạng che cho nhân viên, kèm ai duyệt và nguyên văn lý do; erased: hồ sơ CTV đã xóa, lý do còn
// trong database nhưng không trả ra API.
func staffProfileOut(p affiliate.StaffProfile, erased bool) gen.StaffPayoutProfile {
	m := profileOut(p.MaskedProfile)
	out := gen.StaffPayoutProfile{
		Exists: m.Exists, Verified: m.Verified, HolderMatches: m.HolderMatches, TaxCommitment: m.TaxCommitment, IdLast4: m.IdLast4,
		TaxCodeLast4: m.TaxCodeLast4, BankLast4: m.BankLast4, BankBin: m.BankBin, BankName: m.BankName, AccountHolder: m.AccountHolder,
		VerifiedAt: m.VerifiedAt, UpdatedAt: m.UpdatedAt, Version: m.Version,
		VerifiedBy: optUUIDOut(p.VerifiedBy), VerifiedByName: nonEmpty(p.VerifiedByName),
	}
	for _, s := range p.SharedBank {
		out.SharedBank = append(out.SharedBank, gen.SharedBankAffiliate{AffiliateId: s.AffiliateID, AffiliateCode: nonEmpty(s.Code)})
	}
	if !erased {
		out.ApproveNote = nonEmpty(p.ApproveNote)
	}
	return out
}

func affiliateInput(fullName string, phone gen.PhoneInput, email, channels gen.OptString, tier gen.OptAffiliateTier, account gen.OptString,
) (affiliate.Input, error) {
	ph, err := customer.NormalizePhone(string(phone))
	if err != nil {
		return affiliate.Input{}, &affiliate.InputError{Field: "phone"}
	}
	return affiliate.Input{
		FullName: fullName, Phone: ph, Email: email.Or(""), Channels: channels.Or(""), Tier: string(tier.Or("")),
		WebAccountID: account.Or(""),
	}, nil
}

// ListAffiliates (GET /api/v1/affiliates).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliates(ctx context.Context, params gen.ListAffiliatesParams) (gen.ListAffiliatesRes, error) {
	before, err := affiliateCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	u, _ := authUser(ctx)
	full := canManageAffiliates(u)
	out := &gen.AffiliateList{Items: []gen.AffiliateListItem{}, Counts: gen.AffiliateListCounts{}}
	limit := pageLimit(params.Limit)
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		cur, err := currentTermsID(ctx, tx)
		if err != nil {
			return err
		}
		filter := affiliate.ListFilter{
			Status: string(params.Status.Or("")), Search: params.Q.Or(""), Tier: string(params.Tier.Or("")),
			Erased: params.Erased.Or(false),
		}
		rows, err := affiliate.List(ctx, tx, filter, before, limit+1, h.now())
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		rows, out.NextCursor = cutPage(rows, limit, func(r affiliate.Row) uuid.UUID { return r.AffiliateAffiliate.ID })
		out.Items = out.Items[:0]
		for _, r := range rows {
			a := affiliateOut(r.AffiliateAffiliate, full, cur)
			out.Items = append(out.Items, gen.AffiliateListItem{
				ID: a.ID, Code: a.Code, FullName: a.FullName, Phone: a.Phone, Email: a.Email, Tier: a.Tier, Status: a.Status,
				StatusReason: a.StatusReason, Channels: a.Channels, AppliedVia: gen.AffiliateListItemAppliedVia(a.AppliedVia),
				WebAccountLinked: a.WebAccountLinked, IdentityVerified: a.IdentityVerified, IdentityMethod: a.IdentityMethod,
				IdentityNote: a.IdentityNote, IdentityVerifiedAt: a.IdentityVerifiedAt, TermsAccepted: a.TermsAccepted,
				ApprovedAt: a.ApprovedAt, ErasedAt: a.ErasedAt, CreatedAt: a.CreatedAt, Version: a.Version,
				HasProfile: r.HasProfile, ProfileVerified: r.ProfileVerified, Pending: gen.Money(r.Pending), Approved: gen.SignedMoney(r.Approved),
				OrdersRecent: r.OrdersRecent, DeliveredRecent: gen.Money(r.DeliveredRecent),
			})
		}
		if before == nil {
			m, err := affiliate.Summary(ctx, tx, h.now())
			if err != nil {
				return err //nolint:wrapcheck // affiliate đã bọc
			}
			out.Summary = gen.NewOptAffiliateListSummary(gen.AffiliateListSummary{
				ApprovedTotal: gen.SignedMoney(m.ApprovedTotal), ReadyCount: m.ReadyCount, ActiveRecent: m.ActiveRecent,
				MonthDelivered: gen.Money(m.MonthDelivered), PrevMonthDelivered: gen.Money(m.PrevMonthDelivered),
			})
		}
		total, counts, err := affiliate.Count(ctx, tx, filter)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Total = int32(total) //nolint:gosec // G115: số CTV
		for k, v := range counts {
			out.Counts[k] = int32(v) //nolint:gosec // G115: số CTV
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("danh sách CTV: %w", err)
	}
	return out, nil
}

// CreateAffiliate (POST /api/v1/affiliates).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliate(ctx context.Context, req *gen.AffiliateInput, _ gen.CreateAffiliateParams) (gen.CreateAffiliateRes, error) {
	in, err := affiliateInput(req.FullName, req.Phone, req.Email, req.Channels, req.Tier, req.WebAccountId)
	if err != nil {
		return nil, err
	}
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "tạo CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		f, err := w.Create(ctx, tx, in, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := affiliateOut(f, true, nil)
		return &body, h.audit(ctx, tx, u, "affiliate.create", "affiliate", f.ID, nil, affiliate.AuditFields(f))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Affiliate), nil //nolint:forcetypeassert // fn trên trả *gen.Affiliate
}

// staffProfile đọc hồ sơ nhận tiền dạng che của f, kèm CTV khác cùng tài khoản ngân hàng khi f chưa xóa.
func (h *handler) staffProfile(ctx context.Context, tx pgx.Tx, f affiliate.Affiliate, tenant uuid.UUID) (gen.StaffPayoutProfile, error) {
	p, err := affiliate.GetStaffProfile(ctx, tx, f.ID)
	if err == nil && f.ErasedAt == nil {
		p.SharedBank, err = h.affiliateWriter().SharedBank(ctx, tx, f.ID, tenant)
	}
	return staffProfileOut(p, f.ErasedAt != nil), err
}

// GetAffiliate (GET /api/v1/affiliates/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliate(ctx context.Context, params gen.GetAffiliateParams) (gen.GetAffiliateRes, error) {
	u, _ := authUser(ctx)
	out := &gen.AffiliateDetail{Links: []gen.WebAffiliateLink{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		f, err := affiliate.Get(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		cur, err := currentTermsID(ctx, tx)
		if err != nil {
			return err
		}
		out.Affiliate = affiliateOut(f, canManageAffiliates(u), cur)
		b, err := affiliate.GetBalances(ctx, tx, f.ID)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Balances = balancesOut(b)
		held, err := affiliate.GetHeld(ctx, tx, f.ID)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Held = gen.AffiliateHeld{Estimated: gen.Money(held.Estimated), Pending: gen.Money(held.Pending)}
		if out.Profile, err = h.staffProfile(ctx, tx, f, u.TenantID); err != nil {
			return err
		}
		links, err := affiliate.ListLinks(ctx, tx, f.ID, h.now())
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Links = out.Links[:0]
		for _, l := range links {
			out.Links = append(out.Links, linkOut(l))
		}
		site, err := websites.Default(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // websites đã bọc
		}
		out.WebsiteDomain = site.Domain
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc CTV: %w", err)
	}
	return out, nil
}

func linkOut(l affiliate.LinkRow) gen.WebAffiliateLink {
	return gen.WebAffiliateLink{
		ID: l.AffiliateAffiliateLink.ID, LandingPath: l.AffiliateAffiliateLink.LandingPath, Label: l.AffiliateAffiliateLink.Label,
		Clicks30d: l.Clicks, CreatedAt: l.AffiliateAffiliateLink.CreatedAt,
	}
}

// affiliateChange chạy change trên CTV params id rồi ghi audit action với trạng thái trước, sau.
func (h *handler) affiliateChange(ctx context.Context, id uuid.UUID, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error),
) (gen.Affiliate, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, action, func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		before, err := affiliate.Get(ctx, tx, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		f, err := change(tx, u, w)
		if err != nil {
			return nil, err
		}
		cur, err := currentTermsID(ctx, tx)
		if err != nil {
			return nil, err
		}
		body := affiliateOut(f, true, cur)
		if f.Version == before.Version { // không đổi gì (xóa lần hai): không thêm dòng nhật ký
			return &body, nil
		}
		return &body, h.audit(ctx, tx, u, action, "affiliate", f.ID, affiliate.AuditFields(before), affiliate.AuditFields(f))
	})
	if err != nil {
		return gen.Affiliate{}, err
	}
	return *out.(*gen.Affiliate), nil //nolint:forcetypeassert // fn trên trả *gen.Affiliate
}

// UpdateAffiliate (PATCH /api/v1/affiliates/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) UpdateAffiliate(ctx context.Context, req *gen.UpdateAffiliateRequest, params gen.UpdateAffiliateParams) (gen.UpdateAffiliateRes, error) {
	in, err := affiliateInput(req.FullName, req.Phone, req.Email, req.Channels, req.Tier, req.WebAccountId)
	if err != nil {
		return nil, err
	}
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.update", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.Update(ctx, tx, params.ID, req.Version, in, affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

// VerifyAffiliateIdentity (POST /api/v1/affiliates/{id}/verify-identity).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) VerifyAffiliateIdentity(ctx context.Context, req *gen.VerifyIdentityRequest, params gen.VerifyAffiliateIdentityParams,
) (gen.VerifyAffiliateIdentityRes, error) {
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.verify_identity", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.VerifyIdentity(ctx, tx, params.ID, req.Version, string(req.Method), req.Note.Or(""), affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

// ApproveAffiliate (POST /api/v1/affiliates/{id}/approve).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ApproveAffiliate(ctx context.Context, req *gen.ApproveAffiliateRequest, params gen.ApproveAffiliateParams) (gen.ApproveAffiliateRes, error) {
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.approve", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.Approve(ctx, tx, params.ID, req.Version, string(req.Tier.Or("")), req.Code.Or(""), affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

// SetAffiliateStatus (POST /api/v1/affiliates/{id}/status).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) SetAffiliateStatus(ctx context.Context, req *gen.AffiliateStatusRequest, params gen.SetAffiliateStatusParams) (gen.SetAffiliateStatusRes, error) {
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.status", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.SetStatus(ctx, tx, params.ID, req.Version, string(req.Status), req.Reason.Or(""), affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

// ChangeAffiliateCode (POST /api/v1/affiliates/{id}/code).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ChangeAffiliateCode(ctx context.Context, req *gen.ChangeCodeRequest, params gen.ChangeAffiliateCodeParams) (gen.ChangeAffiliateCodeRes, error) {
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.change_code", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.ChangeCode(ctx, tx, params.ID, req.Version, req.Code.Or(""), affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

// EraseAffiliatePersonalData (POST /api/v1/affiliates/{id}/erase-personal-data).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) EraseAffiliatePersonalData(ctx context.Context, req *gen.AffiliateVersionRequest, params gen.EraseAffiliatePersonalDataParams,
) (gen.EraseAffiliatePersonalDataRes, error) {
	body, err := h.affiliateChange(ctx, params.ID, "affiliate.erase_personal_data", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Affiliate, error) {
		return w.ErasePersonalData(ctx, tx, params.ID, req.Version, affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return &body, nil
}

func profileInput(req *gen.PayoutProfileInput) affiliate.ProfileInput {
	return affiliate.ProfileInput{
		IDNumber: req.IdNumber, TaxCode: req.TaxCode.Or(""), BankBIN: req.BankBin, BankName: req.BankName,
		BankAccount: req.BankAccount, AccountHolder: req.AccountHolder, TaxCommitment: req.TaxCommitment.Or(false),
	}
}

// PutAffiliatePayoutProfile (PUT /api/v1/affiliates/{id}/payout-profile).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) PutAffiliatePayoutProfile(ctx context.Context, req *gen.PayoutProfileInput, params gen.PutAffiliatePayoutProfileParams,
) (gen.PutAffiliatePayoutProfileRes, error) {
	out, err := h.affiliateAction(ctx, http.StatusOK, "affiliate.payout_profile.put", "affiliate", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (actionResult, error) {
		return putProfile(ctx, tx, w, params.ID, req, affActor(u), h.now())
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.MaskedPayoutProfile), nil //nolint:forcetypeassert // fn trên trả *gen.MaskedPayoutProfile
}

// putProfile lưu hồ sơ nhận tiền của affiliateID và dựng kết quả che kèm audit (nhân viên nhập hộ hay CTV tự nhập).
func putProfile(ctx context.Context, tx pgx.Tx, w affiliate.Writer, affiliateID uuid.UUID, req *gen.PayoutProfileInput,
	a affiliate.Actor, now time.Time,
) (actionResult, error) {
	p, err := w.PutProfile(ctx, tx, affiliateID, profileInput(req), a, now)
	if err != nil {
		return actionResult{}, err //nolint:wrapcheck // sentinel của affiliate
	}
	body := profileOut(p)
	return actionResult{body: &body, id: affiliateID, audit: map[string]any{"holderMatches": p.HolderMatches, "taxCommitment": p.TaxCommitment}}, nil
}

// RevealAffiliatePayoutProfile (POST …/payout-profile/reveal, no-replay): trả số đầy đủ một lần, ghi nhật ký.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) RevealAffiliatePayoutProfile(ctx context.Context, params gen.RevealAffiliatePayoutProfileParams) (gen.RevealAffiliatePayoutProfileRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "xem hồ sơ nhận tiền", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		p, err := w.Reveal(ctx, tx, params.ID, affActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		m := profileOut(p.MaskedProfile)
		body := &gen.FullPayoutProfile{
			Exists: m.Exists, Verified: m.Verified, HolderMatches: m.HolderMatches, TaxCommitment: m.TaxCommitment, IdLast4: m.IdLast4,
			TaxCodeLast4: m.TaxCodeLast4, BankLast4: m.BankLast4, BankBin: m.BankBin, BankName: m.BankName, AccountHolder: m.AccountHolder,
			VerifiedAt: m.VerifiedAt, UpdatedAt: m.UpdatedAt, Version: m.Version, IdNumber: p.IDNumber, TaxCode: p.TaxCode, BankAccount: p.BankAccount,
		}
		return body, h.audit(ctx, tx, u, "affiliate.payout_profile.revealed", "affiliate", params.ID, nil, map[string]any{"revealed": true})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.FullPayoutProfile), nil //nolint:forcetypeassert // fn trên trả *gen.FullPayoutProfile
}

// VerifyAffiliatePayoutProfile (POST …/payout-profile/verify).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) VerifyAffiliatePayoutProfile(ctx context.Context, req *gen.VerifyProfileRequest, params gen.VerifyAffiliatePayoutProfileParams,
) (gen.VerifyAffiliatePayoutProfileRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "duyệt hồ sơ nhận tiền", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		a, err := ownerActor(ctx, tx, u)
		if err != nil {
			return nil, err
		}
		p, err := w.VerifyProfile(ctx, tx, params.ID, req.Version, req.Reason.Or(""), a, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := staffProfileOut(p, false) // hồ sơ CTV đã xóa thì VerifyProfile từ chối
		return &body, h.audit(ctx, tx, u, "affiliate.payout_profile.verify", "affiliate", params.ID, nil,
			map[string]any{"holderMatches": p.HolderMatches, "hasReason": p.ApproveNote != "", "sharedBankCount": len(p.SharedBank), "identityProven": p.IdentityProven})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.StaffPayoutProfile), nil //nolint:forcetypeassert // fn trên trả *gen.StaffPayoutProfile
}

func termsOut(t affiliate.Terms) gen.AffiliateTerms {
	return gen.AffiliateTerms{
		ID: t.ID, Version: t.Version, Title: t.Title, Body: t.Body, CreatedAt: t.CreatedAt, Published: t.PublishedAt != nil,
		PublishedAt: optTime(t.PublishedAt),
	}
}

// ListAffiliateTerms (GET /api/v1/affiliate-terms).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateTerms(ctx context.Context) (gen.ListAffiliateTermsRes, error) {
	out := &gen.AffiliateTermsList{Items: []gen.AffiliateTerms{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		ts, err := affiliate.ListTerms(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Items = out.Items[:0]
		for _, t := range ts {
			out.Items = append(out.Items, termsOut(t))
		}
		cur, err := currentTermsID(ctx, tx)
		if cur != nil {
			out.CurrentId = gen.NewOptUUID(*cur)
		}
		return err
	}); err != nil {
		return nil, fmt.Errorf("điều khoản CTV: %w", err)
	}
	return out, nil
}

// CreateAffiliateTerms (POST /api/v1/affiliate-terms).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliateTerms(ctx context.Context, req *gen.CreateTermsRequest, _ gen.CreateAffiliateTermsParams) (gen.CreateAffiliateTermsRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "soạn điều khoản CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		t, err := w.CreateTerms(ctx, tx, req.Version, req.Title, req.Body, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := termsOut(t)
		return &body, h.audit(ctx, tx, u, "affiliate.terms.create", "affiliate_terms", t.ID, nil, map[string]any{"version": t.Version})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateTerms), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateTerms
}

// PublishAffiliateTerms (POST /api/v1/affiliate-terms/{id}/publish).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) PublishAffiliateTerms(ctx context.Context, params gen.PublishAffiliateTermsParams) (gen.PublishAffiliateTermsRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "phát hành điều khoản CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		t, err := w.PublishTerms(ctx, tx, params.ID, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := termsOut(t)
		return &body, h.audit(ctx, tx, u, "affiliate.terms.publish", "affiliate_terms", t.ID, nil, map[string]any{"version": t.Version})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateTerms), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateTerms
}

func settingsOut(s affiliate.Settings, version int64, active int) *gen.AffiliateSettings {
	tiers := make([]gen.AffiliateTier, 0, len(s.OpenTiers))
	for _, t := range s.OpenTiers {
		tiers = append(tiers, gen.AffiliateTier(t))
	}
	return &gen.AffiliateSettings{
		Mode: gen.AffiliateSettingsMode(s.Mode), Model: gen.AffiliateSettingsModel(s.Model), WindowDays: int32(s.WindowDays), //nolint:gosec // G115: ≤ 30
		CodeBeatsLink: s.CodeBeatsLink, ProxyOrders: s.ProxyOrders, ApproveWaitDays: int32(s.ApproveWaitDays), //nolint:gosec // G115: ≤ 60
		RequireCodSettled: s.RequireCODSettled, PayoutThreshold: gen.Money(s.PayoutThreshold), TwoPersonPayout: s.TwoPersonPayout,
		TwoPersonRules: s.TwoPersonRules, PilotMaxActive: int32(s.PilotMaxActive), OpenTiers: tiers, //nolint:gosec // G115: ≤ 500
		BurstThreshold: int32(s.BurstThreshold),                                                                                                             //nolint:gosec // G115: ≤ 50
		Tax:            gen.AffiliateTaxPolicy{RateBp: int32(s.Tax.RateBP), Threshold: gen.Money(s.Tax.Threshold), ConfirmedAt: optTime(s.Tax.ConfirmedAt)}, //nolint:gosec // G115: ≤ 3000
		TaxNote:        nonEmpty(s.TaxNote), PayoutsLocked: gen.NewOptBool(s.PayoutsLocked), ActiveCount: gen.NewOptInt32(int32(active)),                    //nolint:gosec // G115: số CTV
		BuyerHoldAmount: gen.NewOptMoney(gen.Money(s.BuyerHoldAmount)), BuyerHoldDays: gen.NewOptInt32(int32(s.BuyerHoldDays)), //nolint:gosec // G115: ≤ 90
		Version: version,
	}
}

// settingsIn đọc yêu cầu lưu cài đặt; trường mới bên gọi không gửi thì lấy của cur, bản đang lưu.
func settingsIn(req *gen.AffiliateSettings, cur affiliate.Settings) affiliate.Settings {
	tiers := make([]string, 0, len(req.OpenTiers))
	for _, t := range req.OpenTiers {
		tiers = append(tiers, string(t))
	}
	return affiliate.Settings{
		Mode: string(req.Mode), Model: string(req.Model), WindowDays: int(req.WindowDays), CodeBeatsLink: req.CodeBeatsLink,
		ProxyOrders: req.ProxyOrders, ApproveWaitDays: int(req.ApproveWaitDays), RequireCODSettled: req.RequireCodSettled,
		PayoutThreshold: int64(req.PayoutThreshold), TwoPersonPayout: req.TwoPersonPayout, TwoPersonRules: req.TwoPersonRules,
		PilotMaxActive: int(req.PilotMaxActive), OpenTiers: tiers, BurstThreshold: int(req.BurstThreshold),
		BuyerHoldAmount: int64(req.BuyerHoldAmount.Or(gen.Money(cur.BuyerHoldAmount))),
		BuyerHoldDays:   int(req.BuyerHoldDays.Or(int32(cur.BuyerHoldDays))), //nolint:gosec // G115: ≤ 90
		Tax:             affiliate.TaxPolicy{RateBP: int(req.Tax.RateBp), Threshold: int64(req.Tax.Threshold)},
	}
}

// GetAffiliateSettings (GET /api/v1/affiliate-settings).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateSettings(ctx context.Context) (gen.GetAffiliateSettingsRes, error) {
	var out *gen.AffiliateSettings
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		s, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		_, counts, err := affiliate.Count(ctx, tx, affiliate.ListFilter{})
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out = settingsOut(s, v, counts[affiliate.StatusActive])
		return nil
	}); err != nil {
		return nil, fmt.Errorf("cài đặt CTV: %w", err)
	}
	return out, nil
}

// UpdateAffiliateSettings (PUT /api/v1/affiliate-settings).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) UpdateAffiliateSettings(ctx context.Context, req *gen.AffiliateSettings, _ gen.UpdateAffiliateSettingsParams) (gen.UpdateAffiliateSettingsRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "lưu cài đặt CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		cur, _, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // affiliate đã bọc
		}
		before, after, err := w.SaveSettings(ctx, tx, settingsIn(req, cur), req.Version, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return settingsOut(after, req.Version+1, 0), h.audit(ctx, tx, u, "affiliate.settings.update", "affiliate_settings", u.TenantID,
			before.AuditFields(), after.AuditFields())
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateSettings), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateSettings
}

// ConfirmAffiliateTaxPolicy (POST /api/v1/affiliate-settings/tax-confirmation).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ConfirmAffiliateTaxPolicy(ctx context.Context, req *gen.TaxConfirmRequest, _ gen.ConfirmAffiliateTaxPolicyParams) (gen.ConfirmAffiliateTaxPolicyRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "xác nhận thuế CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		s, err := w.ConfirmTax(ctx, tx, req.Version, req.Note, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return settingsOut(s, req.Version+1, 0), h.audit(ctx, tx, u, "affiliate.tax.confirm", "affiliate_settings", u.TenantID, nil, s.AuditFields())
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateSettings), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateSettings
}

// UnlockAffiliatePayouts (POST /api/v1/affiliate-settings/unlock-payouts).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) UnlockAffiliatePayouts(ctx context.Context, req *gen.AffiliateVersionRequest, _ gen.UnlockAffiliatePayoutsParams) (gen.UnlockAffiliatePayoutsRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusOK, "mở khóa kỳ chi", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		s, err := w.UnlockPayouts(ctx, tx, req.Version, affActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return settingsOut(s, req.Version+1, 0), h.audit(ctx, tx, u, "affiliate.payouts.unlock", "affiliate_settings", u.TenantID, nil, s.AuditFields())
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateSettings), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateSettings
}

func ruleOut(r affiliate.Rule, affiliateCode, productName string) gen.CommissionRule {
	out := gen.CommissionRule{
		ID: r.ID, RuleKey: r.RuleKey, RuleVersion: r.RuleVersion, Name: r.Name, Scope: gen.CommissionRuleScope(r.Scope),
		AffiliateId: optUUIDOut(r.AffiliateID), AffiliateCode: affiliateCode, ProductId: optUUIDOut(r.ProductID), ProductName: productName,
		CategoryId: optUUIDOut(r.CategoryID), RateBp: r.RateBp, ValidFrom: optTime(r.ValidFrom), ValidTo: optTime(r.ValidTo),
		Status: gen.CommissionRuleStatus(r.Status), CreatedAt: r.CreatedAt, ApprovedAt: optTime(r.ApprovedAt),
	}
	if r.Tier.Valid {
		out.Tier = gen.NewOptAffiliateTier(gen.AffiliateTier(r.Tier.String))
	}
	return out
}

// ListAffiliateCommissionRules (GET /api/v1/affiliate-commission-rules).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateCommissionRules(ctx context.Context) (gen.ListAffiliateCommissionRulesRes, error) {
	out := &gen.CommissionRuleList{Items: []gen.CommissionRule{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListRules(ctx, tx, h.now())
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Items = out.Items[:0]
		for _, r := range rows {
			o := ruleOut(r.AffiliateCommissionRule, r.AffiliateCode, r.ProductName)
			o.OrdersRecent = gen.NewOptInt32(r.OrdersRecent)
			o.ApprovedByName = nonEmpty(r.ApprovedByName)
			out.Items = append(out.Items, o)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("quy tắc hoa hồng: %w", err)
	}
	return out, nil
}

// CreateAffiliateCommissionRule (POST /api/v1/affiliate-commission-rules).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliateCommissionRule(ctx context.Context, req *gen.CreateCommissionRuleRequest, _ gen.CreateAffiliateCommissionRuleParams,
) (gen.CreateAffiliateCommissionRuleRes, error) {
	in := affiliate.RuleInput{
		RuleKey: optUUID(req.RuleKey), Name: req.Name, Scope: string(req.Scope), Tier: string(req.Tier.Or("")),
		AffiliateID: optUUID(req.AffiliateId), ProductID: optUUID(req.ProductId), CategoryID: optUUID(req.CategoryId),
		RateBP: int(req.RateBp),
	}
	if v, ok := req.ValidFrom.Get(); ok {
		in.ValidFrom = &v
	}
	if v, ok := req.ValidTo.Get(); ok {
		in.ValidTo = &v
	}
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "soạn quy tắc hoa hồng", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		r, err := w.CreateRule(ctx, tx, in, affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := ruleOut(r, "", "")
		return &body, h.audit(ctx, tx, u, "affiliate.rule.create", "commission_rule", r.ID, nil, ruleAudit(r))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CommissionRule), nil //nolint:forcetypeassert // fn trên trả *gen.CommissionRule
}

func ruleAudit(r affiliate.Rule) map[string]any {
	return map[string]any{"name": r.Name, "scope": r.Scope, "rateBp": r.RateBp, "status": r.Status, "version": r.RuleVersion}
}

func (h *handler) ruleChange(ctx context.Context, id uuid.UUID, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Rule, error),
) (*gen.CommissionRule, error) {
	out, err := affiliateDo(ctx, h, action, "commission_rule", change, func(_ pgx.Tx, r affiliate.Rule) (actionResult, error) {
		body := ruleOut(r, "", "")
		return actionResult{body: &body, id: id, audit: ruleAudit(r)}, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CommissionRule), nil //nolint:forcetypeassert // fn trên trả *gen.CommissionRule
}

// ApproveAffiliateCommissionRule (POST …/approve).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ApproveAffiliateCommissionRule(ctx context.Context, params gen.ApproveAffiliateCommissionRuleParams) (gen.ApproveAffiliateCommissionRuleRes, error) {
	return h.ruleChange(ctx, params.ID, "affiliate.rule.approve", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Rule, error) {
		return w.ApproveRule(ctx, tx, params.ID, affActor(u), h.now())
	})
}

// RetireAffiliateCommissionRule (POST …/retire).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) RetireAffiliateCommissionRule(ctx context.Context, params gen.RetireAffiliateCommissionRuleParams) (gen.RetireAffiliateCommissionRuleRes, error) {
	return h.ruleChange(ctx, params.ID, "affiliate.rule.retire", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Rule, error) {
		return w.RetireRule(ctx, tx, params.ID, affActor(u), h.now())
	})
}

// PreviewAffiliateCommissionRule (GET …/preview).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) PreviewAffiliateCommissionRule(ctx context.Context, params gen.PreviewAffiliateCommissionRuleParams) (gen.PreviewAffiliateCommissionRuleRes, error) {
	out := &gen.CommissionRulePreview{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		r, ok, err := affiliate.Preview(ctx, tx, params.AffiliateId, params.VariantId, params.At.Or(h.now()))
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Found = ok
		if ok {
			out.Rule = gen.NewOptCommissionRule(ruleOut(r, "", ""))
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("thử quy tắc: %w", err)
	}
	return out, nil
}
