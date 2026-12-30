package httpapi

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/pos"
)

// Sổ ca bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-2). Cần pos.shift (bảng route); riêng ca đang mở xem
// được với pos.sell hoặc pos.shift, handler tự kiểm. Audit chỉ có số tiền, không có lý do chi phí, ghi chú kết ca.

const auditPosShift = "pos.shift"

// GetCurrentPosShift (GET /api/v1/pos/shifts/current): chưa mở ca thì shift là null.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCurrentPosShift(ctx context.Context) (gen.GetCurrentPosShiftRes, error) {
	return careRead(ctx, h, "đọc ca đang mở", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosCurrentShift, error) {
		if !canAny(u, "pos.sell", "pos.shift") {
			return nil, errForbiddenTarget
		}
		s, err := pos.CurrentShift(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.PosCurrentShift{}
		if s == nil {
			out.Shift.SetToNull()
		} else {
			out.Shift.SetTo(posShiftOut(*s))
		}
		return out, nil
	})
}

// OpenPosShift (POST /api/v1/pos/shifts): đang có ca mở → 409 shift_already_open.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) OpenPosShift(ctx context.Context, req *gen.OpenPosShiftRequest, _ gen.OpenPosShiftParams) (gen.OpenPosShiftRes, error) {
	return posWrite(ctx, h, "mở ca", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosShift, error) {
		s, err := pos.OpenShift(ctx, tx, u, int64(req.OpeningCash), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của pos
		}
		return new(posShiftOut(s)), h.audit(ctx, tx, u, "pos.shift.open", auditPosShift, s.ID, nil, map[string]any{"openingCash": s.OpeningCash})
	})
}

// GetPosShift (GET /api/v1/pos/shifts/{id}): ca không còn mở → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPosShift(ctx context.Context, params gen.GetPosShiftParams) (gen.GetPosShiftRes, error) {
	return careRead(ctx, h, "đọc số của ca", func(tx pgx.Tx, _ identity.AuthUser) (*gen.PosShiftSummary, error) {
		s, err := pos.GetSummary(ctx, tx, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.PosShiftSummary{
			Shift: posShiftOut(s.Shift), Totals: posTotalsOut(s.Totals), Expenses: make([]gen.PosShiftExpense, 0, len(s.Expenses)),
		}
		for _, e := range s.Expenses {
			out.Expenses = append(out.Expenses, posExpenseOut(e))
		}
		return out, nil
	})
}

// AddPosShiftExpense (POST /api/v1/pos/shifts/{id}/expenses): ca đã kết → 409 shift_closed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AddPosShiftExpense(ctx context.Context, req *gen.AddPosShiftExpenseRequest, params gen.AddPosShiftExpenseParams) (gen.AddPosShiftExpenseRes, error) {
	return posWrite(ctx, h, "ghi chi phí của ca", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosShiftExpense, error) {
		e, err := pos.AddExpense(ctx, tx, u, params.ID, req.Amount, req.Reason, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của pos
		}
		return new(posExpenseOut(e)), h.audit(ctx, tx, u, "pos.shift.expense", auditPosShift, params.ID, nil,
			map[string]any{"expenseId": e.ID.String(), "amount": e.Amount})
	})
}

// ClosePosShift (POST /api/v1/pos/shifts/{id}/close): số của ca vừa đổi → 409 shift_changed; tiền lệch thiếu ghi chú → 422
// note_required; ca đã kết → 409 shift_closed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ClosePosShift(ctx context.Context, req *gen.ClosePosShiftRequest, params gen.ClosePosShiftParams) (gen.ClosePosShiftRes, error) {
	in := pos.CloseInput{CountedCash: int64(req.CountedCash), ExpectedCash: int64(req.ExpectedCash), Note: req.Note.Or("")}
	return posWrite(ctx, h, "kết ca", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosClosedShift, error) {
		c, err := pos.CloseShift(ctx, tx, u, params.ID, in, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của pos
		}
		return new(posClosedOut(c)), h.audit(ctx, tx, u, "pos.shift.close", auditPosShift, params.ID, nil, map[string]any{
			"expectedCash": in.ExpectedCash, "countedCash": c.CountedCash, "revenue": c.Totals.Revenue, "expenses": c.Totals.Expenses,
			"hasNote": c.Note != "",
		})
	})
}

// ListPosShifts (GET /api/v1/pos/shifts): ca đã kết theo ngày kết ca giờ Việt Nam, kèm tổng của mọi ca khớp bộ lọc.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPosShifts(ctx context.Context, params gen.ListPosShiftsParams) (gen.ListPosShiftsRes, error) {
	_, after, err := pageStart(ctx, params.Cursor)
	if err != nil {
		return nil, err
	}
	f := pos.ClosedFilter{After: after, Limit: int(params.Limit.Or(50))}
	if d, ok := params.From.Get(); ok {
		f.From = &d
	}
	if d, ok := params.To.Get(); ok {
		f.To = &d
	}
	return careRead(ctx, h, "liệt kê ca đã kết", func(tx pgx.Tx, _ identity.AuthUser) (*gen.PosClosedShiftPage, error) {
		p, err := pos.ListClosed(ctx, tx, f)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		t := posTotalsOut(p.Totals)
		out := &gen.PosClosedShiftPage{
			Items: make([]gen.PosClosedShift, 0, len(p.Items)),
			Summary: gen.PosShiftReportSummary{
				SaleCount: t.SaleCount, Revenue: t.Revenue, CashSales: t.CashSales, BankSales: t.BankSales,
				CashRefunds: t.CashRefunds, BankRefunds: t.BankRefunds, Expenses: t.Expenses,
				ShiftCount: p.ShiftCount, Variance: gen.SignedMoney(p.Variance),
			},
		}
		for _, c := range p.Items {
			out.Items = append(out.Items, posClosedOut(c))
		}
		if p.Next != nil {
			out.NextCursor = gen.NewOptString(p.Next.String())
		}
		return out, nil
	})
}

// posWrite chạy lệnh ghi fn của quầy trong một WriteTx, trả 201 và thân đã lưu theo khóa chống trùng.
func posWrite[T any](ctx context.Context, h *handler, what string, fn func(tx pgx.Tx, u identity.AuthUser) (*T, error)) (*T, error) {
	out, err := h.refusableWrite(ctx, http.StatusCreated, isPosRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		return fn(tx, u)
	})
	if err != nil {
		return nil, err
	}
	return out.(*T), nil //nolint:forcetypeassert // fn trả *T
}

func posShiftOut(s pos.Shift) gen.PosShift {
	return gen.PosShift{ID: s.ID, OpenedAt: s.OpenedAt, OpeningCash: gen.Money(s.OpeningCash), OpenedByName: s.OpenedByName}
}

func posTotalsOut(t pos.Totals) gen.PosShiftTotals {
	return gen.PosShiftTotals{
		SaleCount: t.SaleCount, Revenue: gen.Money(t.Revenue), CashSales: gen.Money(t.CashSales), BankSales: gen.Money(t.BankSales),
		CashRefunds: gen.Money(t.CashRefunds), BankRefunds: gen.Money(t.BankRefunds), Expenses: gen.Money(t.Expenses),
	}
}

func posExpenseOut(e pos.Expense) gen.PosShiftExpense {
	return gen.PosShiftExpense{ID: e.ID, At: e.At, Amount: gen.Money(e.Amount), Reason: e.Reason, ByName: e.ByName}
}

func posClosedOut(c pos.ClosedShift) gen.PosClosedShift {
	return gen.PosClosedShift{
		ID: c.Shift.ID, OpenedAt: c.Shift.OpenedAt, ClosedAt: c.ClosedAt, CashierName: c.Shift.OpenedByName,
		OpeningCash: gen.Money(c.Shift.OpeningCash), Totals: posTotalsOut(c.Totals), CountedCash: gen.Money(c.CountedCash), Note: c.Note,
	}
}
