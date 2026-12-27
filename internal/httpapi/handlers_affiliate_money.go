package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Module CTV, phần tiền (Task 293–301): ghi nhận, hoa hồng, sổ, kỳ chi, đối soát, báo cáo.

func attributionOut(r affiliate.AttributionRow) gen.Attribution {
	a := r.AffiliateAffiliateAttribution
	return gen.Attribution{
		ID: a.ID, OrderId: a.OrderID, OrderCode: r.OrderCode, OrderStatus: r.OrderStatus, AffiliateId: a.AffiliateID,
		AffiliateCode: r.AffiliateCode.String, AffiliateName: r.AffiliateName, SourceType: gen.AttributionSourceType(a.SourceType),
		Model: a.Model, WindowDays: a.WindowDays, ReviewStatus: gen.AttributionReviewStatus(a.ReviewStatus), ReviewReason: a.ReviewReason,
		AttributedAt: a.AttributedAt, GrandTotal: gen.NewOptMoney(gen.Money(r.GrandTotal)), Commission: gen.Money(r.Commission), Version: a.Version,
		ReviewNote: nonEmpty(a.ReviewNote), ReviewedBy: optUUIDOut(a.ReviewedBy), ReviewedByName: nonEmpty(r.ReviewedByName), ReviewedAt: optTime(a.ReviewedAt),
	}
}

// attributionRow đọc lại một ghi nhận ở dạng dòng danh sách (kèm mã đơn, CTV).
func attributionRow(ctx context.Context, tx pgx.Tx, id uuid.UUID) (gen.Attribution, error) {
	a, err := affiliateAttributionByID(ctx, tx, id)
	if err != nil {
		return gen.Attribution{}, err
	}
	return attributionOut(a), nil
}

func affiliateAttributionByID(ctx context.Context, tx pgx.Tx, id uuid.UUID) (affiliate.AttributionRow, error) {
	att, err := affiliate.AttributionByID(ctx, tx, id)
	if err != nil {
		return affiliate.AttributionRow{}, err //nolint:wrapcheck // sentinel của affiliate
	}
	rows, err := affiliate.ListAttributions(ctx, tx, "", nil, &att.OrderID, nil, 1)
	if err != nil {
		return affiliate.AttributionRow{}, err //nolint:wrapcheck // affiliate đã bọc
	}
	if len(rows) == 0 {
		return affiliate.AttributionRow{}, affiliate.ErrNotFound
	}
	return rows[0], nil
}

// ListAffiliateAttributions (GET /api/v1/affiliate-attributions).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateAttributions(ctx context.Context, params gen.ListAffiliateAttributionsParams) (gen.ListAffiliateAttributionsRes, error) {
	before, err := affiliateCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	limit := pageLimit(params.Limit)
	out := &gen.AttributionList{Items: []gen.Attribution{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListAttributions(ctx, tx, string(params.ReviewStatus.Or("")), optUUID(params.AffiliateId), optUUID(params.OrderId), before, limit+1)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		rows, out.NextCursor = cutPage(rows, limit, func(r affiliate.AttributionRow) uuid.UUID { return r.AffiliateAffiliateAttribution.ID })
		for _, r := range rows {
			out.Items = append(out.Items, attributionOut(r))
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("danh sách ghi nhận: %w", err)
	}
	return out, nil
}

// attributionAction chạy change (đổi một ghi nhận) rồi trả ghi nhận dạng danh sách kèm audit. Lý do nhân viên nhập là chữ tự
// do, có thể có dữ liệu cá nhân: chỉ ở review_note, không vào audit.
func (h *handler) attributionAction(ctx context.Context, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Attribution, map[string]any, error),
) (*gen.Attribution, error) {
	type changed struct {
		a     affiliate.Attribution
		audit map[string]any
	}
	out, err := affiliateDo(ctx, h, action, "affiliate_attribution", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (changed, error) {
		a, audit, err := change(tx, u, w)
		return changed{a, audit}, err
	}, func(tx pgx.Tx, c changed) (actionResult, error) {
		body, err := attributionRow(ctx, tx, c.a.ID)
		return actionResult{body: &body, id: c.a.ID, audit: c.audit}, err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Attribution), nil //nolint:forcetypeassert // fn trên trả *gen.Attribution
}

// ReviewAffiliateAttribution (POST /api/v1/affiliate-attributions/{id}/review).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ReviewAffiliateAttribution(ctx context.Context, req *gen.ReviewAttributionRequest, params gen.ReviewAffiliateAttributionParams,
) (gen.ReviewAffiliateAttributionRes, error) {
	perm := identity.Permission("affiliate.attribution.manage")
	if req.Release {
		perm = "affiliate.attribution.release"
	}
	if u, _ := authUser(ctx); !identity.Can(u, perm, nil) { // kiểm trước refreshReview: người không quyền không được ghi gì
		return nil, errForbiddenTarget
	}
	out, err := h.attributionAction(ctx, "affiliate.attribution.review", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Attribution, map[string]any, error) {
		a, err := w.ReviewAttribution(ctx, tx, params.ID, req.Version, req.Release, req.Reason.Or(""), affActor(u), h.now())
		return a, map[string]any{"release": req.Release, "reviewStatus": a.ReviewStatus}, err //nolint:wrapcheck // sentinel của affiliate
	})
	if errors.Is(err, affiliate.ErrVersionConflict) {
		if rerr := h.refreshReview(ctx, params.ID); rerr != nil {
			return nil, rerr
		}
	}
	return out, err
}

// refreshReview lưu kết quả xét mới của ghi nhận id sau một lần bấm bị từ chối vì số đã đổi: lần bấm đó đã lùi, không lưu ở
// đây thì tải lại vẫn thấy số cũ và bấm mãi không được.
func (h *handler) refreshReview(ctx context.Context, id uuid.UUID) error {
	u, ok := authUser(ctx)
	if !ok {
		return errNoAuthUser
	}
	if err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error {
		return h.affiliateWriter().RefreshReview(ctx, tx, u.TenantID, id, h.now()) //nolint:wrapcheck // sentinel của affiliate
	}); err != nil {
		return fmt.Errorf("lưu kết quả xét mới: %w", err)
	}
	return nil
}

// GetAffiliateOrderAttribution (GET /api/v1/affiliate-attributions/by-order/{orderId}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateOrderAttribution(ctx context.Context, params gen.GetAffiliateOrderAttributionParams) (gen.GetAffiliateOrderAttributionRes, error) {
	var out gen.Attribution
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListAttributions(ctx, tx, "", nil, &params.OrderId, nil, 1)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		if len(rows) == 0 {
			return affiliate.ErrNotFound
		}
		out = attributionOut(rows[0])
		return nil
	}); err != nil {
		return nil, fmt.Errorf("ghi nhận của đơn: %w", err)
	}
	return &out, nil
}

// SetAffiliateOrderAttribution (PUT /api/v1/affiliate-attributions/by-order/{orderId}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) SetAffiliateOrderAttribution(ctx context.Context, req *gen.SetAttributionRequest, params gen.SetAffiliateOrderAttributionParams,
) (gen.SetAffiliateOrderAttributionRes, error) {
	return h.attributionAction(ctx, "affiliate.attribution.set", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Attribution, map[string]any, error) {
		override := identity.Can(u, "affiliate.attribution.override", nil)
		actor, err := ownerActor(ctx, tx, u)
		if err != nil {
			return affiliate.Attribution{}, nil, err
		}
		a, err := w.SetOrderAttribution(ctx, tx, params.OrderId, optUUID(req.AffiliateId), req.Version.Or(0), req.Reason, override, actor, h.now())
		return a, map[string]any{"affiliateId": a.AffiliateID, "reviewStatus": a.ReviewStatus, "override": override}, err //nolint:wrapcheck // sentinel của affiliate
	})
}

func commissionOut(r affiliate.CommissionRow) gen.Commission {
	c := r.AffiliateCommission
	out := gen.Commission{
		ID: c.ID, OrderId: c.OrderID, OrderCode: r.OrderCode, OrderItemId: c.OrderItemID, AffiliateId: c.AffiliateID,
		AffiliateCode: r.AffiliateCode.String, AffiliateName: r.AffiliateName, Sku: r.Sku, ProductName: r.ProductName, Quantity: c.Quantity,
		EligibleAmount: gen.Money(c.EligibleAmount), ReversedAmount: gen.Money(c.ReversedAmount), ReturnedQty: c.ReturnedQty,
		Status: gen.CommissionStatus(c.Status), CancelReason: c.CancelReason, ReviewStatus: gen.AttributionReviewStatus(r.ReviewStatus),
		DeliveredAt: optTime(c.DeliveredAt), ApproveAfter: optTime(c.ApproveAfter), ApprovedAt: optTime(c.ApprovedAt), PaidAt: optTime(c.PaidAt),
		CreatedAt: c.CreatedAt,
	}
	if c.RateBp.Valid {
		out.RateBp = gen.NewOptInt32(c.RateBp.Int32)
	}
	if c.Amount.Valid {
		out.Amount = gen.NewOptMoney(gen.Money(c.Amount.Int64))
	}
	return out
}

// ListAffiliateCommissions (GET /api/v1/affiliate-commissions).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateCommissions(ctx context.Context, params gen.ListAffiliateCommissionsParams) (gen.ListAffiliateCommissionsRes, error) {
	before, err := affiliateCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	limit := pageLimit(params.Limit)
	out := &gen.CommissionList{Items: []gen.Commission{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		filter := affiliate.CommissionFilter{
			Status: string(params.Status.Or("")), Search: params.Q.Or(""), MissingRule: params.MissingRule.Or(false),
			AffiliateID: optUUID(params.AffiliateId), OrderID: optUUID(params.OrderId), Before: before, Limit: limit + 1,
		}
		total, err := affiliate.CountCommissions(ctx, tx, filter)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Total = int32(total) //nolint:gosec // G115: số dòng hoa hồng
		rows, err := affiliate.ListCommissions(ctx, tx, filter)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		rows, out.NextCursor = cutPage(rows, limit, func(r affiliate.CommissionRow) uuid.UUID { return r.AffiliateCommission.ID })
		for _, r := range rows {
			out.Items = append(out.Items, commissionOut(r))
		}
		if before != nil {
			return nil
		}
		m, err := affiliate.CommissionSummaryAt(ctx, tx, h.now())
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Summary = gen.NewOptCommissionSummary(gen.CommissionSummary{
			Estimated: gen.Money(m.Estimated), EstimatedItems: m.EstimatedItems, Pending: gen.Money(m.Pending), PendingItems: m.PendingItems,
			Approved: gen.Money(max(m.Approved, 0)), ApprovedItems: m.ApprovedItems, PaidMonth: gen.Money(m.PaidMonth),
			PaidMonthAffiliates: m.PaidMonthAffiliates,
		})
		return nil
	}); err != nil {
		return nil, fmt.Errorf("danh sách hoa hồng: %w", err)
	}
	return out, nil
}

// ExportAffiliateCommissions (GET /api/v1/affiliate-commissions/export): tệp Excel sổ hoa hồng, không dữ liệu khách.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ExportAffiliateCommissions(ctx context.Context, params gen.ExportAffiliateCommissionsParams) (gen.ExportAffiliateCommissionsRes, error) {
	var body []byte
	var name string
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		body, name, err = affiliate.ExportCommissions(ctx, tx, affiliate.CommissionFilter{
			Status: string(params.Status.Or("")), AffiliateID: optUUID(params.AffiliateId),
		}, h.now())
		return err //nolint:wrapcheck // affiliate đã bọc
	}); err != nil {
		return nil, fmt.Errorf("xuất sổ hoa hồng: %w", err)
	}
	return &gen.ExportAffiliateCommissionsOKHeaders{
		ContentDisposition: gen.NewOptString(`attachment; filename="` + name + `"`),
		Response:           gen.ExportAffiliateCommissionsOK{Data: bytes.NewReader(body)},
	}, nil
}

func ledgerOut(ctx context.Context, tx pgx.Tx, rows []affiliate.LedgerRow) ([]gen.LedgerEntry, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		if r.ActorID != nil {
			ids = append(ids, *r.ActorID)
		}
	}
	names, err := staffNames(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]gen.LedgerEntry, 0, len(rows))
	for _, r := range rows {
		e := gen.LedgerEntry{
			ID: r.ID, Kind: gen.LedgerEntryKind(r.Kind), Reason: r.Reason, ActorType: r.ActorType, CreatedAt: r.CreatedAt,
			CommissionId: optUUIDOut(r.CommissionID), PayoutId: optUUIDOut(r.PayoutID), OrderCode: r.OrderCode,
			Pending: gen.SignedMoney(r.Pending), Approved: gen.SignedMoney(r.Approved), Paid: gen.SignedMoney(r.Paid), TaxWithheld: gen.SignedMoney(r.TaxWithheld),
		}
		if code := affiliate.ReasonCode(r); code != "" {
			e.ReasonCode = gen.NewOptLedgerEntryReasonCode(gen.LedgerEntryReasonCode(code))
		}
		if r.ActorID != nil {
			e.ActorName = nonEmpty(names[*r.ActorID])
		}
		out = append(out, e)
	}
	return out, nil
}

// GetAffiliateLedger (GET /api/v1/affiliates/{id}/ledger).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateLedger(ctx context.Context, params gen.GetAffiliateLedgerParams) (gen.GetAffiliateLedgerRes, error) {
	before, err := affiliateCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	limit := pageLimit(params.Limit)
	out := &gen.AffiliateLedger{Items: []gen.LedgerEntry{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		if _, err := affiliate.Get(ctx, tx, params.ID); err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		rows, err := affiliate.Ledger(ctx, tx, &params.ID, nil, before, limit+1)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		if len(rows) > limit {
			out.NextCursor = gen.NewOptString(rows[limit-1].ID.String())
			rows = rows[:limit]
		}
		if out.Items, err = ledgerOut(ctx, tx, rows); err != nil {
			return err
		}
		b, err := affiliate.GetBalances(ctx, tx, params.ID)
		out.Balances = balancesOut(b)
		return err //nolint:wrapcheck // affiliate đã bọc
	}); err != nil {
		return nil, fmt.Errorf("sổ CTV: %w", err)
	}
	return out, nil
}

// CreateAffiliateAdjustment (POST /api/v1/affiliates/{id}/adjustments).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliateAdjustment(ctx context.Context, req *gen.AdjustmentRequest, params gen.CreateAffiliateAdjustmentParams,
) (gen.CreateAffiliateAdjustmentRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "điều chỉnh hoa hồng", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		a, err := ownerActor(ctx, tx, u)
		if err != nil {
			return nil, err
		}
		id, err := w.Adjust(ctx, tx, params.ID, int64(req.Amount), req.Reason, params.IdempotencyKey, a, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		b, err := affiliate.GetBalances(ctx, tx, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // affiliate đã bọc
		}
		body := balancesOut(b)
		return &body, h.audit(ctx, tx, u, "affiliate.adjust", "affiliate", params.ID, nil,
			map[string]any{"transferId": id, "amount": req.Amount}) // lý do là chữ tự do: chỉ ở sổ, đề nghị
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateBalances), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateBalances
}

// GetAffiliateCommission (GET /api/v1/affiliate-commissions/{id}): hoa hồng kèm truy vết.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateCommission(ctx context.Context, params gen.GetAffiliateCommissionParams) (gen.GetAffiliateCommissionRes, error) {
	out := &gen.CommissionDetail{Ledger: []gen.LedgerEntry{}, Payouts: []gen.CommissionPayoutRef{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListCommissions(ctx, tx, affiliate.CommissionFilter{ID: &params.ID, Limit: 1})
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		if len(rows) == 0 {
			return affiliate.ErrNotFound
		}
		out.Commission = commissionOut(rows[0])
		if id := rows[0].AffiliateCommission.RuleID; id != nil {
			name, err := affiliate.RuleName(ctx, tx, *id)
			if err != nil {
				return err //nolint:wrapcheck // affiliate đã bọc
			}
			out.RuleName = gen.NewOptString(name)
		}
		att, err := affiliateAttributionByID(ctx, tx, rows[0].AffiliateCommission.AttributionID)
		if err != nil {
			return err
		}
		out.Attribution = attributionOut(att)
		led, err := affiliate.Ledger(ctx, tx, nil, &params.ID, nil, 100)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		if out.Ledger, err = ledgerOut(ctx, tx, led); err != nil {
			return err
		}
		ps, err := affiliate.CommissionPayouts(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		for _, p := range ps {
			out.Payouts = append(out.Payouts, gen.CommissionPayoutRef{PayoutId: p.ID, Period: p.Period, Status: p.Status, PaidAt: optTime(p.PaidAt), ReferenceLast4: p.ReferenceLast4})
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("hoa hồng: %w", err)
	}
	return out, nil
}

func runOut(r affiliate.Run, t affiliate.RunTotals) gen.PayoutRun {
	var tax affiliate.TaxPolicy
	_ = json.Unmarshal(r.TaxPolicy, &tax)
	return gen.PayoutRun{
		ID: r.ID, Period: r.Period, Kind: gen.PayoutRunKind(r.Kind), Status: gen.PayoutRunStatus(r.Status), Threshold: gen.Money(r.Threshold),
		Tax:        gen.AffiliateTaxPolicy{RateBp: int32(tax.RateBP), Threshold: gen.Money(tax.Threshold), ConfirmedAt: optTime(tax.ConfirmedAt)}, //nolint:gosec // G115: ≤ 3000
		PreparedBy: gen.NewOptUUID(r.PreparedBy), PreparedAt: r.PreparedAt, ApprovedBy: optUUIDOut(r.ApprovedBy), ApprovedAt: optTime(r.ApprovedAt),
		Note: nonEmpty(r.Note), ClosedAt: optTime(r.ClosedAt), Payable: t.Payable, NetTotal: gen.Money(max(t.Net, 0)), PaidCount: t.Paid, Version: r.Version,
		GrossTotal: gen.NewOptMoney(gen.Money(t.Gross)), TaxTotal: gen.NewOptMoney(gen.Money(t.Tax)),
	}
}

func payoutOut(p affiliate.Payout, code, name string, v affiliate.PayoutReview) gen.Payout {
	labels := make([]string, 0, len(p.BlockedReasons))
	for _, b := range p.BlockedReasons {
		labels = append(labels, affiliate.BlockedLabel(b))
	}
	return gen.Payout{
		ID: p.ID, RunId: p.RunID, AffiliateId: p.AffiliateID, AffiliateCode: code, AffiliateName: name, Trial: p.Trial,
		Gross: gen.SignedMoney(p.Gross), TaxWithheld: gen.Money(p.TaxWithheld), Net: gen.SignedMoney(p.Net), Status: gen.PayoutStatus(p.Status),
		BlockedReasons: p.BlockedReasons, BlockedLabels: labels, CarryReason: p.CarryReason, BankReference: nonEmpty(p.BankReference.String),
		PaidAt: optTime(p.PaidAt), FailedReason: p.FailedReason, Version: p.Version,
		OrderCount: int32(v.Orders), RecipientCount: int32(v.Recipients), //nolint:gosec // G115: số đơn của một khoản
		StaffAssignedCount: int32(v.StaffAssigned), ReleasedCount: int32(v.Released), //nolint:gosec // G115: như trên
	}
}

func runDetail(ctx context.Context, tx pgx.Tx, id uuid.UUID) (*gen.PayoutRunDetail, error) {
	r, ps, err := affiliate.GetRun(ctx, tx, id)
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của affiliate
	}
	ids := make([]uuid.UUID, 0, len(ps))
	for _, p := range ps {
		ids = append(ids, p.AffiliatePayout.ID)
	}
	reviews, err := affiliate.PayoutReviews(ctx, tx, ids)
	if err != nil {
		return nil, err //nolint:wrapcheck // affiliate đã bọc
	}
	out := &gen.PayoutRunDetail{Payouts: make([]gen.Payout, 0, len(ps))}
	for _, p := range ps {
		x := p.AffiliatePayout
		o := payoutOut(x, p.AffiliateCode.String, p.AffiliateName, reviews[x.ID])
		o.BankName, o.AccountLast4, o.AccountHolder = nonEmpty(p.BankName), nonEmpty(p.AccountLast4), nonEmpty(p.AccountHolder)
		out.Payouts = append(out.Payouts, o)
	}
	out.Run = runOut(r, affiliate.SumPayouts(ps))
	return out, nil
}

// ListAffiliatePayoutRuns (GET /api/v1/affiliate-payout-runs).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliatePayoutRuns(ctx context.Context) (gen.ListAffiliatePayoutRunsRes, error) {
	out := &gen.PayoutRunList{Items: []gen.PayoutRun{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListRuns(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Items = out.Items[:0]
		for _, r := range rows {
			o := runOut(r.AffiliatePayoutRun, affiliate.RunTotals{
				Payable: r.Payable, Paid: r.PaidCount, Gross: r.GrossTotal, Tax: r.TaxTotal, Net: r.NetTotal,
			})
			o.BlockedCount = gen.NewOptInt32(r.BlockedCount)
			o.PreparedByName, o.ApprovedByName = nonEmpty(r.PreparedByName), nonEmpty(r.ApprovedByName)
			out.Items = append(out.Items, o)
		}
		y, err := affiliate.PaidThisYear(ctx, tx, h.now())
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Year = gen.NewOptPayoutYear(gen.PayoutYear{Net: gen.Money(max(y.Net, 0)), Tax: gen.Money(y.Tax), Runs: y.Runs})
		return nil
	}); err != nil {
		return nil, fmt.Errorf("kỳ chi: %w", err)
	}
	return out, nil
}

// CreateAffiliatePayoutRun (POST /api/v1/affiliate-payout-runs).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CreateAffiliatePayoutRun(ctx context.Context, req *gen.CreatePayoutRunRequest, _ gen.CreateAffiliatePayoutRunParams,
) (gen.CreateAffiliatePayoutRunRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "lập kỳ chi", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		r, err := w.CreateRun(ctx, tx, req.Period, string(req.Kind), affActor(u), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body, err := runDetail(ctx, tx, r.ID)
		if err != nil {
			return nil, err
		}
		return body, h.audit(ctx, tx, u, "affiliate.payout_run.create", "payout_run", r.ID, nil, map[string]any{"period": r.Period, "kind": r.Kind})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PayoutRunDetail), nil //nolint:forcetypeassert // fn trên trả *gen.PayoutRunDetail
}

// GetAffiliatePayoutRun (GET /api/v1/affiliate-payout-runs/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliatePayoutRun(ctx context.Context, params gen.GetAffiliatePayoutRunParams) (gen.GetAffiliatePayoutRunRes, error) {
	var out *gen.PayoutRunDetail
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		out, err = runDetail(ctx, tx, params.ID)
		return err
	}); err != nil {
		return nil, fmt.Errorf("kỳ chi: %w", err)
	}
	return out, nil
}

func (h *handler) runChange(ctx context.Context, _ uuid.UUID, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Run, error),
) (*gen.PayoutRunDetail, error) {
	out, err := affiliateDo(ctx, h, action, "payout_run", change, func(tx pgx.Tx, r affiliate.Run) (actionResult, error) {
		body, err := runDetail(ctx, tx, r.ID)
		return actionResult{body: body, id: r.ID, audit: map[string]any{"period": r.Period, "kind": r.Kind, "status": r.Status}}, err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PayoutRunDetail), nil //nolint:forcetypeassert // fn trên trả *gen.PayoutRunDetail
}

// RefreshAffiliatePayoutRun (POST …/refresh).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) RefreshAffiliatePayoutRun(ctx context.Context, req *gen.AffiliateVersionRequest, params gen.RefreshAffiliatePayoutRunParams) (gen.RefreshAffiliatePayoutRunRes, error) {
	return h.runChange(ctx, params.ID, "affiliate.payout_run.refresh", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Run, error) {
		return w.RefreshRun(ctx, tx, params.ID, req.Version, affActor(u), h.now())
	})
}

// CancelAffiliatePayoutRun (POST …/cancel).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CancelAffiliatePayoutRun(ctx context.Context, req *gen.AffiliateVersionRequest, params gen.CancelAffiliatePayoutRunParams) (gen.CancelAffiliatePayoutRunRes, error) {
	return h.runChange(ctx, params.ID, "affiliate.payout_run.cancel", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Run, error) {
		return w.CancelRun(ctx, tx, params.ID, req.Version, affActor(u), h.now())
	})
}

// ApproveAffiliatePayoutRun (POST …/approve).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ApproveAffiliatePayoutRun(ctx context.Context, req *gen.AffiliateVersionRequest, params gen.ApproveAffiliatePayoutRunParams) (gen.ApproveAffiliatePayoutRunRes, error) {
	return h.runChange(ctx, params.ID, "affiliate.payout_run.approve", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Run, error) {
		return w.ApproveRun(ctx, tx, params.ID, req.Version, affActor(u), h.now())
	})
}

// CompleteAffiliatePayoutTrial (POST …/complete-trial).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) CompleteAffiliatePayoutTrial(ctx context.Context, req *gen.CompleteTrialRequest, params gen.CompleteAffiliatePayoutTrialParams) (gen.CompleteAffiliatePayoutTrialRes, error) {
	return h.runChange(ctx, params.ID, "affiliate.payout_run.complete_trial", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Run, error) {
		return w.CompleteTrial(ctx, tx, params.ID, req.Version, req.Note, affActor(u), h.now())
	})
}

// ExportAffiliatePayoutRun (GET …/export): tệp Excel, ghi nhật ký vì có số tài khoản đầy đủ.
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ExportAffiliatePayoutRun(ctx context.Context, params gen.ExportAffiliatePayoutRunParams) (gen.ExportAffiliatePayoutRunRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var body []byte
	var name string
	w := h.affiliateWriter()
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		if body, name, err = w.Export(ctx, tx, params.ID, affActor(u)); err != nil {
			return err //nolint:wrapcheck // sentinel của affiliate
		}
		return h.audit(ctx, tx, u, "affiliate.payout_run.export", "payout_run", params.ID, nil, map[string]any{"bytes": len(body)})
	}, db.TxAPI)
	if err != nil {
		return nil, fmt.Errorf("xuất kỳ chi: %w", err)
	}
	return &gen.ExportAffiliatePayoutRunOKHeaders{
		ContentDisposition: gen.NewOptString(`attachment; filename="` + name + `"`),
		Response:           gen.ExportAffiliatePayoutRunOK{Data: bytes.NewReader(body)},
	}, nil
}

func (h *handler) payoutChange(ctx context.Context, _ uuid.UUID, action string,
	change func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Payout, error),
) (*gen.Payout, error) {
	out, err := affiliateDo(ctx, h, action, "payout", change, func(tx pgx.Tx, p affiliate.Payout) (actionResult, error) {
		reviews, err := affiliate.PayoutReviews(ctx, tx, []uuid.UUID{p.ID})
		if err != nil {
			return actionResult{}, err //nolint:wrapcheck // affiliate đã bọc
		}
		f, err := affiliate.Get(ctx, tx, p.AffiliateID)
		body := payoutOut(p, f.Code.String, f.FullName, reviews[p.ID])
		return actionResult{body: &body, id: p.ID, audit: map[string]any{"status": p.Status, "net": p.Net, "referenceLast4": last4(p.BankReference.String)}}, err //nolint:wrapcheck // sentinel của affiliate
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Payout), nil //nolint:forcetypeassert // fn trên trả *gen.Payout
}

func last4(s string) string {
	if len(s) <= 4 {
		return s
	}
	return s[len(s)-4:]
}

// RecordAffiliatePayoutPaid (POST /api/v1/affiliate-payouts/{id}/paid).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) RecordAffiliatePayoutPaid(ctx context.Context, req *gen.RecordPaidRequest, params gen.RecordAffiliatePayoutPaidParams) (gen.RecordAffiliatePayoutPaidRes, error) {
	return h.payoutChange(ctx, params.ID, "affiliate.payout.paid", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Payout, error) {
		return w.RecordPaid(ctx, tx, params.ID, req.Version, req.BankReference, req.PaidAt, affActor(u), h.now())
	})
}

// MarkAffiliatePayoutFailed (POST /api/v1/affiliate-payouts/{id}/failed).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) MarkAffiliatePayoutFailed(ctx context.Context, req *gen.FailPayoutRequest, params gen.MarkAffiliatePayoutFailedParams) (gen.MarkAffiliatePayoutFailedRes, error) {
	return h.payoutChange(ctx, params.ID, "affiliate.payout.failed", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (affiliate.Payout, error) {
		return w.MarkFailed(ctx, tx, params.ID, req.Version, req.Reason, affActor(u), h.now())
	})
}

func reconcileOut(r affiliate.ReconcileRun) gen.AffiliateReconcileRun {
	out := gen.AffiliateReconcileRun{ID: r.ID, RanAt: r.RanAt, Ok: r.Ok, Findings: make([]gen.AffiliateReconcileFinding, 0, len(r.Findings))}
	for _, f := range r.Findings {
		out.Findings = append(out.Findings, gen.AffiliateReconcileFinding{Check: f.Check, RefId: f.RefID, Got: gen.SignedMoney(f.Got), Want: gen.SignedMoney(f.Want)})
	}
	return out
}

// ListAffiliateReconcileRuns (GET /api/v1/affiliate-reconcile-runs).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) ListAffiliateReconcileRuns(ctx context.Context) (gen.ListAffiliateReconcileRunsRes, error) {
	out := &gen.ReconcileRunList{Items: []gen.AffiliateReconcileRun{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, err := affiliate.ListReconcileRuns(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Items = out.Items[:0]
		for _, r := range rows {
			out.Items = append(out.Items, reconcileOut(r))
		}
		s, _, err := affiliate.LoadSettings(ctx, tx)
		out.PayoutsLocked = s.PayoutsLocked
		return err //nolint:wrapcheck // affiliate đã bọc
	}); err != nil {
		return nil, fmt.Errorf("lần đối soát: %w", err)
	}
	return out, nil
}

// RunAffiliateReconcile (POST /api/v1/affiliate-reconcile-runs).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) RunAffiliateReconcile(ctx context.Context, _ gen.RunAffiliateReconcileParams) (gen.RunAffiliateReconcileRes, error) {
	out, err := h.affiliateWrite(ctx, http.StatusCreated, "đối soát sổ CTV", func(tx pgx.Tx, u identity.AuthUser, w affiliate.Writer) (any, error) {
		r, err := w.Reconcile(ctx, tx, u.TenantID, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của affiliate
		}
		body := reconcileOut(r)
		return &body, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AffiliateReconcileRun), nil //nolint:forcetypeassert // fn trên trả *gen.AffiliateReconcileRun
}

// GetAffiliateReport (GET /api/v1/affiliate-reports/summary).
//
//nolint:ireturn // chữ ký do ogen sinh
func (h *handler) GetAffiliateReport(ctx context.Context, params gen.GetAffiliateReportParams) (gen.GetAffiliateReportRes, error) {
	out := &gen.AffiliateReport{ByAffiliate: []gen.AffiliateReportRow{}, ByDay: []gen.AffiliateDayRow{}}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		rows, days, err := affiliate.Report(ctx, tx, params.From, params.To, optUUID(params.AffiliateId))
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		for _, r := range rows {
			out.ByAffiliate = append(out.ByAffiliate, gen.AffiliateReportRow{
				AffiliateId: r.ID, Code: r.Code, FullName: r.FullName, Tier: gen.AffiliateTier(r.Tier), Clicks: r.Clicks, Orders: r.Orders,
				ReturningOrders: r.ReturningOrders, CancelledOrders: r.CancelledOrders, DeliveredAmount: gen.Money(r.DeliveredAmount),
				Estimated: gen.Money(r.Estimated), Pending: gen.Money(r.Pending), Approved: gen.Money(max(r.Approved, 0)), Paid: gen.Money(r.Paid),
				DeliveredOrders: r.DeliveredOrders, KeptOrders: r.KeptOrders, Commission: gen.Money(max(r.Commission, 0)),
			})
		}
		for _, d := range days {
			out.ByDay = append(out.ByDay, gen.AffiliateDayRow{Day: d.Day, Clicks: d.Clicks, Orders: d.Orders, Commission: gen.Money(max(d.Commission, 0))})
		}
		if params.AffiliateId.Set {
			return nil
		}
		// Cả chương trình: đơn đi tới đâu, và tổng của khoảng ngay trước (cùng độ dài) để so.
		f, err := affiliate.Funnel(ctx, tx, params.From, params.To)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Funnel = gen.NewOptAffiliateFunnel(gen.AffiliateFunnel{
			Orders: f.Orders, NotCancelled: f.NotCancelled, Delivered: f.Delivered, Kept: f.Kept,
			ShopOrders: f.ShopOrders, ShopKept: f.ShopKept, ShopDelivered: gen.Money(max(f.ShopDelivered, 0)),
		})
		prev, pdays, err := affiliate.Report(ctx, tx, params.From.Add(-params.To.Sub(params.From)), params.From, nil)
		if err != nil {
			return err //nolint:wrapcheck // affiliate đã bọc
		}
		out.Previous = gen.NewOptAffiliateReportTotals(reportTotals(prev, pdays))
		return nil
	}); err != nil {
		return nil, fmt.Errorf("báo cáo CTV: %w", err)
	}
	return out, nil
}

// reportTotals cộng lượt bấm, đơn, doanh thu đã giao, hoa hồng của một khoảng báo cáo.
func reportTotals(rows []affiliate.ReportRow, days []affiliate.DayRow) gen.AffiliateReportTotals {
	var t gen.AffiliateReportTotals
	for _, d := range days {
		t.Clicks += d.Clicks
		t.Orders += d.Orders
	}
	var delivered, commission int64
	for _, r := range rows {
		delivered += r.DeliveredAmount
		commission += r.Commission
	}
	t.DeliveredAmount, t.Commission = gen.Money(max(delivered, 0)), gen.Money(max(commission, 0))
	return t
}
