package httpapi

import (
	"context"
	"encoding/hex"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Module CTV, đường website (x-auth service_key, web.affiliate.portal): cấu hình, tra mã, ghi lượt bấm, đăng ký, trang CTV.
// Người làm là khóa dịch vụ; CTV tìm theo X-Web-Account-Id do website đã xác thực. Không bao giờ trả SĐT, tên khách, số
// tài khoản đầy đủ; không log dữ liệu cá nhân.

const (
	webAffiliateCookie  = "elz_ref"
	webAffiliateMaxDays = 92
)

func webAffActor(u identity.AuthUser) affiliate.Actor { return affiliate.Actor{TenantID: u.TenantID} }

// webAffiliateRead chạy fn (chỉ đọc) với CTV của tài khoản account; chưa là CTV → ErrNotAffiliate.
func (h *handler) webAffiliateRead(ctx context.Context, account, what string, fn func(tx pgx.Tx, f affiliate.Affiliate) error) error {
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		f, err := affiliate.ByWebAccount(ctx, tx, account)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của affiliate
		}
		return fn(tx, f)
	}); err != nil {
		return fmt.Errorf("%s: %w", what, err)
	}
	return nil
}

// webAffiliateWrite chạy fn (ghi) với CTV của tài khoản account.
func (h *handler) webAffiliateWrite(ctx context.Context, status int, what, account string,
	fn func(tx pgx.Tx, u identity.AuthUser, f affiliate.Affiliate, w affiliate.Writer) (any, error),
) (any, error) {
	return h.affiliateWrite(ctx, status, what, func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		f, err := affiliate.ByWebAccount(ctx, tx, account)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return fn(tx, u, f, w)
	})
}

// webAffiliateMe dựng thân trang CTV của f (số dư, hồ sơ che, điều khoản cần ký lại nếu chưa ký bản hiện hành).
func webAffiliateMe(ctx context.Context, tx pgx.Tx, f affiliate.Affiliate) (*gen.WebAffiliateMe, error) {
	s, _, err := affiliate.LoadSettings(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của affiliate
	}
	bal, err := affiliate.GetBalances(ctx, tx, f.ID)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của affiliate
	}
	prof, err := affiliate.GetMaskedProfile(ctx, tx, f.ID)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của affiliate
	}
	cur, ok, err := affiliate.CurrentTerms(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của affiliate
	}
	out := &gen.WebAffiliateMe{
		Status: gen.AffiliateStatus(f.Status), Code: f.Code.String, Tier: gen.AffiliateTier(f.Tier),
		StatusReason: nonEmpty(f.StatusReason), Balances: balancesOut(bal), Profile: profileOut(prof),
		NextPayoutThreshold: gen.Money(s.PayoutThreshold),
	}
	if ok && (f.TermsVersionID == nil || *f.TermsVersionID != cur.ID) {
		out.TermsRequired = gen.NewOptAffiliateTerms(termsOut(cur))
	}
	return out, nil
}

// WebAffiliateConfig (GET /api/v1/web/affiliate/config).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateConfig(ctx context.Context) (gen.WebAffiliateConfigRes, error) {
	var out *gen.WebAffiliateConfig
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		s, _, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		out = &gen.WebAffiliateConfig{
			Enabled: s.Mode != affiliate.ModeOff, Mode: s.Mode, Model: s.Model, WindowDays: int32(s.WindowDays), //nolint:gosec // G115: ngày nhỏ
			CookieName: webAffiliateCookie,
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc cấu hình CTV: %w", err)
	}
	return out, nil
}

// WebAffiliateResolveCode (GET /api/v1/web/affiliate/codes/{code}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateResolveCode(ctx context.Context, params gen.WebAffiliateResolveCodeParams) (gen.WebAffiliateResolveCodeRes, error) {
	out := &gen.WebAffiliateCode{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		f, ok, err := affiliate.ResolveCode(ctx, tx, params.Code)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		if ok {
			out.Valid, out.Code = true, f.Code.String
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("tra mã CTV: %w", err)
	}
	return out, nil
}

// WebAffiliateRecordClick (POST /api/v1/web/affiliate/clicks): ghi một lượt bấm link CTV; gửi lại cùng clickId không
// thành lượt thứ hai.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateRecordClick(ctx context.Context, req *gen.WebAffiliateClickRequest, _ gen.WebAffiliateRecordClickParams,
) (gen.WebAffiliateRecordClickRes, error) {
	key, err := hex.DecodeString(req.SessionKeyHash)
	if err != nil || len(key) != 32 {
		return nil, &affiliate.InputError{Field: "sessionKey"}
	}
	in := affiliate.ClickInput{
		ClickID: req.ClickId, Code: req.Code, LandingPath: req.LandingPath, SessionKey: key,
		UserAgent: req.UserAgent.Or(""), OccurredAt: req.OccurredAt,
	}
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "ghi lượt bấm CTV", func(tx pgx.Tx, _ identity.AuthUser, w affiliate.Writer) (any, error) {
		r, err := w.RecordClick(ctx, tx, in, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return &gen.WebAffiliateClickResult{Valid: r.Valid, Counted: r.Counted, Code: r.Code, WindowDays: int32(r.WindowDays)}, nil //nolint:gosec // G115: ngày nhỏ
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.WebAffiliateClickResult), nil //nolint:forcetypeassert // fn trên trả *gen.WebAffiliateClickResult
}

// WebAffiliateCurrentTerms (GET /api/v1/web/affiliate/terms/current).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateCurrentTerms(ctx context.Context) (gen.WebAffiliateCurrentTermsRes, error) {
	var out *gen.AffiliateTerms
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		t, ok, err := affiliate.CurrentTerms(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		if !ok {
			return affiliate.ErrNotFound
		}
		body := termsOut(t)
		out = &body
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc điều khoản CTV: %w", err)
	}
	return out, nil
}

// WebAffiliateApply (POST /api/v1/web/affiliate/applications): tài khoản người mua đăng ký CTV và chấp nhận điều khoản.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateApply(ctx context.Context, req *gen.WebAffiliateApplyRequest, params gen.WebAffiliateApplyParams,
) (gen.WebAffiliateApplyRes, error) {
	phone, err := customer.NormalizePhone(string(req.Phone))
	if err != nil {
		return nil, &affiliate.InputError{Field: "phone"}
	}
	in := affiliate.Input{
		FullName: req.FullName, Phone: phone, Email: req.Email.Or(""), Channels: req.Channels.Or(""), WebAccountID: params.XWebAccountID,
	}
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "đăng ký CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		f, err := w.Apply(ctx, tx, in, req.TermsId, webAffActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body, err := webAffiliateMe(ctx, tx, f)
		if err != nil {
			return nil, err
		}
		return body, auditService(ctx, tx, u, "affiliate.apply", "affiliate", f.ID, nil, affiliate.AuditFields(f))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.WebAffiliateMe), nil //nolint:forcetypeassert // fn trên trả *gen.WebAffiliateMe
}

// WebAffiliateMe (GET /api/v1/web/affiliate/me): chưa đăng ký → 404 not_affiliate.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateMe(ctx context.Context, params gen.WebAffiliateMeParams) (gen.WebAffiliateMeRes, error) {
	var out *gen.WebAffiliateMe
	err := h.webAffiliateRead(ctx, params.XWebAccountID, "đọc CTV của tài khoản", func(tx pgx.Tx, f affiliate.Affiliate) error {
		var err error
		out, err = webAffiliateMe(ctx, tx, f)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// WebAffiliateAcceptTerms (POST /api/v1/web/affiliate/me/terms-acceptances).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateAcceptTerms(ctx context.Context, req *gen.WebAcceptTermsRequest, params gen.WebAffiliateAcceptTermsParams,
) (gen.WebAffiliateAcceptTermsRes, error) {
	out, err := h.webAffiliateWrite(ctx, http.StatusOK, "chấp nhận điều khoản CTV", params.XWebAccountID, func(tx pgx.Tx, u identity.AuthUser, f affiliate.Affiliate, w affiliate.Writer) (any, error) {
		after, err := w.AcceptTerms(ctx, tx, f.ID, req.TermsId, affiliate.ViaWeb, webAffActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body, err := webAffiliateMe(ctx, tx, after)
		if err != nil {
			return nil, err
		}
		return body, auditService(ctx, tx, u, "affiliate.accept_terms", "affiliate", f.ID, nil, map[string]any{"termsId": req.TermsId.String()})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.WebAffiliateMe), nil //nolint:forcetypeassert // fn trên trả *gen.WebAffiliateMe
}

// WebAffiliatePutPayoutProfile (PUT /api/v1/web/affiliate/me/payout-profile): trả hồ sơ đã che.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliatePutPayoutProfile(ctx context.Context, req *gen.PayoutProfileInput, params gen.WebAffiliatePutPayoutProfileParams,
) (gen.WebAffiliatePutPayoutProfileRes, error) {
	out, err := h.webAffiliateWrite(ctx, http.StatusOK, "nhập hồ sơ nhận tiền", params.XWebAccountID, func(tx pgx.Tx, u identity.AuthUser, f affiliate.Affiliate, w affiliate.Writer) (any, error) {
		r, err := putProfile(ctx, tx, w, f.ID, req, webAffActor(u), h.now())
		if err != nil {
			return nil, err
		}
		return r.body, auditService(ctx, tx, u, "affiliate.payout_profile.put", "affiliate", f.ID, nil, r.audit)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.MaskedPayoutProfile), nil //nolint:forcetypeassert // fn trên trả *gen.MaskedPayoutProfile
}

// WebAffiliateListLinks (GET /api/v1/web/affiliate/me/links).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateListLinks(ctx context.Context, params gen.WebAffiliateListLinksParams) (gen.WebAffiliateListLinksRes, error) {
	out := &gen.WebAffiliateLinkList{Items: []gen.WebAffiliateLink{}}
	if err := h.webAffiliateRead(ctx, params.XWebAccountID, "đọc link CTV", func(tx pgx.Tx, f affiliate.Affiliate) error {
		links, err := affiliate.ListLinks(ctx, tx, f.ID, h.now())
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		for _, l := range links {
			out.Items = append(out.Items, linkOut(l))
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return out, nil
}

// WebAffiliateCreateLink (POST /api/v1/web/affiliate/me/links).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateCreateLink(ctx context.Context, req *gen.WebCreateLinkRequest, params gen.WebAffiliateCreateLinkParams,
) (gen.WebAffiliateCreateLinkRes, error) {
	out, err := h.webAffiliateWrite(ctx, http.StatusCreated, "tạo link CTV", params.XWebAccountID, func(tx pgx.Tx, _ identity.AuthUser, f affiliate.Affiliate, w affiliate.Writer) (any, error) {
		l, err := w.CreateLink(ctx, tx, f.ID, req.LandingPath, req.Label.Or(""), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		return &gen.WebAffiliateLink{ID: l.ID, LandingPath: l.LandingPath, Label: l.Label, CreatedAt: l.CreatedAt}, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.WebAffiliateLink), nil //nolint:forcetypeassert // fn trên trả *gen.WebAffiliateLink
}

// WebAffiliateArchiveLink (DELETE /api/v1/web/affiliate/me/links/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateArchiveLink(ctx context.Context, params gen.WebAffiliateArchiveLinkParams) (gen.WebAffiliateArchiveLinkRes, error) {
	_, err := h.webAffiliateWrite(ctx, http.StatusNoContent, "lưu trữ link CTV", params.XWebAccountID, func(tx pgx.Tx, _ identity.AuthUser, f affiliate.Affiliate, w affiliate.Writer) (any, error) {
		return &gen.WebAffiliateArchiveLinkNoContent{}, w.ArchiveLink(ctx, tx, f.ID, params.ID, h.now())
	})
	if err != nil {
		return nil, err
	}
	return &gen.WebAffiliateArchiveLinkNoContent{}, nil
}

// webOrderState suy trạng thái hiển thị của một đơn: bị giữ, không tính, đã hủy, rồi theo hoa hồng tiến xa nhất.
func webOrderState(o affiliate.PortalOrder) (gen.WebAffiliateOrderState, string) {
	switch {
	case o.ReviewStatus == "held":
		return gen.WebAffiliateOrderStateHeld, ""
	case o.ReviewStatus == "rejected":
		return gen.WebAffiliateOrderStateNotCounted, "not_counted" // không nói vì sao: lý do chỉ cho nhân viên
	case o.CancelReason != "" && o.Estimated+o.Pending+o.Approved+o.Paid == 0:
		return gen.WebAffiliateOrderStateCancelled, o.CancelReason
	case o.Paid > 0:
		return gen.WebAffiliateOrderStatePaid, ""
	case o.Approved > 0:
		return gen.WebAffiliateOrderStateApproved, ""
	case o.Pending > 0:
		return gen.WebAffiliateOrderStatePending, ""
	}
	return gen.WebAffiliateOrderStateEstimated, ""
}

// WebAffiliateOrders (GET /api/v1/web/affiliate/me/orders): mã đơn che, không dữ liệu khách.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateOrders(ctx context.Context, params gen.WebAffiliateOrdersParams) (gen.WebAffiliateOrdersRes, error) {
	before, err := affiliateCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	limit := pageLimit(params.Limit)
	out := &gen.WebAffiliateOrderList{Items: []gen.WebAffiliateOrder{}}
	if err := h.webAffiliateRead(ctx, params.XWebAccountID, "đọc đơn của CTV", func(tx pgx.Tx, f affiliate.Affiliate) error {
		rows, err := affiliate.PortalOrders(ctx, tx, f.ID, before, limit+1)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		rows, out.NextCursor = cutPage(rows, limit, func(r affiliate.PortalOrder) uuid.UUID { return r.ID })
		for _, r := range rows {
			state, reason := webOrderState(r)
			o := gen.WebAffiliateOrder{
				ID: r.ID, OrderCodeMasked: "DH•••" + last4(r.OrderCode), CreatedAt: r.AttributedAt, State: state, Reason: reason,
				EligibleAmount: gen.Money(r.EligibleAmount), Commission: gen.Money(r.Commission),
			}
			switch t := r.ApproveAfter.(type) {
			case time.Time:
				o.ApproveAfter = gen.NewOptDateTime(t)
			case *time.Time:
				o.ApproveAfter = optTime(t)
			}
			out.Items = append(out.Items, o)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return out, nil
}

// WebAffiliatePayouts (GET /api/v1/web/affiliate/me/payouts): khoản chi theo kỳ, chỉ 4 số cuối mã tham chiếu.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliatePayouts(ctx context.Context, params gen.WebAffiliatePayoutsParams) (gen.WebAffiliatePayoutsRes, error) {
	out := &gen.WebAffiliatePayoutList{Items: []gen.WebAffiliatePayout{}}
	if err := h.webAffiliateRead(ctx, params.XWebAccountID, "đọc khoản chi của CTV", func(tx pgx.Tx, f affiliate.Affiliate) error {
		rows, err := affiliate.PortalPayouts(ctx, tx, f.ID)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		for _, r := range rows {
			p := r.AffiliatePayout
			out.Items = append(out.Items, gen.WebAffiliatePayout{
				Period: r.Period, Gross: gen.SignedMoney(p.Gross), TaxWithheld: gen.Money(p.TaxWithheld), Net: gen.SignedMoney(p.Net),
				Status: p.Status, PaidAt: optTime(p.PaidAt), ReferenceLast4: last4(p.BankReference.String),
			})
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return out, nil
}

// WebAffiliateStats (GET /api/v1/web/affiliate/me/stats): lượt bấm, đơn theo ngày, khoảng tối đa 92 ngày.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) WebAffiliateStats(ctx context.Context, params gen.WebAffiliateStatsParams) (gen.WebAffiliateStatsRes, error) {
	if params.To.Sub(params.From) > webAffiliateMaxDays*24*time.Hour {
		return nil, &affiliate.InputError{Field: "range"}
	}
	out := &gen.WebAffiliateStats{ByDay: []gen.AffiliateDayRow{}}
	if err := h.webAffiliateRead(ctx, params.XWebAccountID, "thống kê CTV", func(tx pgx.Tx, f affiliate.Affiliate) error {
		_, days, err := affiliate.Report(ctx, tx, params.From, params.To, &f.ID)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của affiliate
		}
		for _, d := range days {
			out.ByDay = append(out.ByDay, gen.AffiliateDayRow{Day: d.Day, Clicks: d.Clicks, Orders: d.Orders})
			out.Clicks += d.Clicks
			out.Orders += d.Orders
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return out, nil
}
