package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Vùng báo cáo: sổ kế toán đã lưu (docs/plan/ke-toan.md việc 3). Lưu là máy chủ tự tính lại sổ; màn không gửi số lên.

// SaveSalesLedger (POST /api/v1/reports/sales/ledgers).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SaveSalesLedger(ctx context.Context, req *gen.SaveLedgerRequest, _ gen.SaveSalesLedgerParams) (gen.SaveSalesLedgerRes, error) {
	in := reporting.SaveLedgerInput{
		Kind:     string(req.Ledger),
		Params:   reporting.LedgerReportParams{PeriodParams: reporting.PeriodParams{From: reportDay(req.From), To: reportDay(req.To)}},
		Industry: req.Industry.Or(""),
	}
	for _, c := range req.Channel {
		in.Params.Channels = append(in.Params.Channels, string(c))
	}
	if v, ok := req.VatRate.Get(); ok {
		in.Params.VatRate = new(int(v))
	}
	if v, ok := req.PitRate.Get(); ok {
		in.Params.PitRate = new(int(v))
	}
	out, err := h.refusableWrite(ctx, http.StatusCreated, isReportsDomainError, "lưu sổ",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			s, err := reporting.SaveLedger(ctx, tx, u, in, h.now())
			if err != nil {
				return nil, err //nolint:wrapcheck // lỗi đã bọc trong module
			}
			return new(savedLedgerOut(s)), nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.SavedLedger), nil //nolint:forcetypeassert // hàm trên trả *gen.SavedLedger
}

// ListSavedLedgers (GET /api/v1/reports/sales/ledgers).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListSavedLedgers(ctx context.Context) (gen.ListSavedLedgersRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var list []reporting.SavedLedger
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error {
		var err error
		list, err = reporting.ListSavedLedgers(ctx, tx, u)
		return err //nolint:wrapcheck // lỗi đã bọc trong module
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("liệt kê sổ đã lưu: %w", err)
	}
	out := &gen.SavedLedgerList{Items: make([]gen.SavedLedger, 0, len(list))}
	for _, s := range list {
		out.Items = append(out.Items, savedLedgerOut(s))
	}
	return out, nil
}

// GetSavedLedger (GET /api/v1/reports/sales/ledgers/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetSavedLedger(ctx context.Context, params gen.GetSavedLedgerParams) (gen.GetSavedLedgerRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var s reporting.SavedLedger
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error {
		var err error
		s, err = reporting.GetSavedLedger(ctx, tx, u, params.ID)
		return err //nolint:wrapcheck // lỗi đã bọc trong module
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("đọc sổ đã lưu: %w", err)
	}
	if s.Ledger == nil {
		return nil, fmt.Errorf("sổ đã lưu %s không có các dòng", s.ID)
	}
	report, err := salesLedgerOut(reporting.LedgerResult{Ledger: *s.Ledger, Period: s.Period, VatRate: s.VatRate, PitRate: s.PitRate})
	if err != nil {
		return nil, err
	}
	return &gen.SavedLedgerDetail{Saved: savedLedgerOut(s), Report: report}, nil
}

// savedLedgerOut đổi sổ đã lưu sang kiểu của hợp đồng, không kèm các dòng.
func savedLedgerOut(s reporting.SavedLedger) gen.SavedLedger {
	rate := func(r *int) gen.OptLedgerTaxRate {
		if r == nil {
			return gen.OptLedgerTaxRate{}
		}
		return gen.NewOptLedgerTaxRate(gen.LedgerTaxRate(*r))
	}
	tax := func(r *int, v int64) gen.OptSignedMoney {
		if r == nil {
			return gen.OptSignedMoney{}
		}
		return gen.NewOptSignedMoney(gen.SignedMoney(v))
	}
	out := gen.SavedLedger{
		ID: s.ID, Ledger: gen.LedgerForm(s.Kind), Period: reportPeriod(s.Period),
		Channel: make([]gen.OrderChannel, 0, len(s.Channels)), VatRate: rate(s.VatRate), PitRate: rate(s.PitRate),
		Industry: s.Industry, RowCount: s.RowCount,
		Total: gen.SalesLedgerTotal{
			Amount: gen.SignedMoney(s.Total.Amount), Shipping: gen.SignedMoney(s.Total.Shipping),
			Vat: tax(s.VatRate, s.Total.Vat), Pit: tax(s.PitRate, s.Total.Pit),
		},
		FullScope: s.FullScope, SavedBy: s.SavedBy, SavedByName: s.SavedByName, SavedAt: s.SavedAt,
	}
	for _, c := range s.Channels {
		out.Channel = append(out.Channel, gen.OrderChannel(c))
	}
	return out
}
