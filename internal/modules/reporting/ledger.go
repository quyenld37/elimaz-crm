package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Sổ doanh thu của Sổ kế toán (docs/plan/ke-toan.md việc 3; chủ shop chốt 30/12/2026): mỗi đơn khách đã nhận một dòng ở
// ngày giao cuối, mỗi phiếu khách trả hay đổi hàng một dòng trừ ở ngày kho nhận lại. Tiền hàng sau giảm giá, không gồm phí
// ship khách trả (phí ship là số riêng). Cùng dòng bán với Doanh thu theo thời gian (sales_lines), chỉ khác ở lần giao bị đảo
// (chủ shop giao tự quyết 30/12/2026): báo cáo Doanh thu bỏ lần giao đó khỏi tháng đã giao, còn sổ giữ dòng bán và ghi một dòng
// trừ ở ngày đảo, để tháng đã qua không đổi số. Cộng hết mọi kỳ thì hai bên bằng nhau. Ba sổ S1a, S2a, S2b dùng chung các
// dòng này, chỉ khác có cột thuế nào.

// Loại dòng sổ.
const (
	LedgerSale     = "sale"
	LedgerReturn   = "return"
	LedgerReversal = "reversal"
)

// maxLedgerRate là thuế suất lớn nhất, tính bằng phần vạn (100%).
const maxLedgerRate = 10_000

// LedgerParams là kỳ, các kênh của đơn (rỗng: mọi kênh) và thuế suất của các cột thuế, tính bằng phần vạn (1% là 100,
// 0,5% là 50); nil là sổ không có cột đó.
type LedgerParams struct {
	Period           Period
	Channels         []string
	VatRate, PitRate *int
}

// LedgerRow là một dòng sổ. ID là mã đơn (dòng bán), mã phiếu trả (dòng trả) hay mã sự kiện trạng thái (lần giao bị đảo và
// dòng đảo của nó); Code là số hiệu đơn hay phiếu trả. Day là ngày giờ Việt Nam YYYY-MM-DD. OrderID là đơn mở ra khi bấm số
// hiệu: đơn bán, hoặc đơn trả hàng của phiếu (phiếu cũ chưa có đơn trả thì là đơn gốc). Amount âm ở dòng trả và dòng đảo.
// Shipping là phí ship khách trả của đơn: 0 ở dòng trả, âm ở dòng đảo. Vat, Pit là thuế của dòng, 0 khi sổ không có cột đó.
type LedgerRow struct {
	ID               uuid.UUID
	Kind, Code, Day  string
	Channel          string
	OrderID          uuid.UUID
	Amount, Shipping int64
	Vat, Pit         int64
}

// LedgerTotal là dòng Tổng: cộng các dòng.
type LedgerTotal struct{ Amount, Shipping, Vat, Pit int64 }

// Ledger là các dòng (cũ nhất trước) và Tổng.
type Ledger struct {
	Rows  []LedgerRow
	Total LedgerTotal
}

func checkLedger(p LedgerParams) error {
	for _, c := range p.Channels {
		if !channelSet[c] {
			return fmt.Errorf("kênh %q: %w", c, ErrBadParams)
		}
	}
	for _, r := range []*int{p.VatRate, p.PitRate} {
		if r != nil && (*r < 0 || *r > maxLedgerRate) {
			return fmt.Errorf("thuế suất %d phần vạn: %w", *r, ErrBadParams)
		}
	}
	return nil
}

// ledgerTax là thuế của amount ở thuế suất rate phần vạn, làm tròn tới đồng, nửa đồng tròn ra xa 0: dòng trả trừ đúng số thuế
// đã tính lúc bán cùng số tiền.
func ledgerTax(amount int64, rate int) int64 {
	n := amount * int64(rate)
	if n < 0 {
		return (n - maxLedgerRate/2) / maxLedgerRate
	}
	return (n + maxLedgerRate/2) / maxLedgerRate
}

// foldLedger tính thuế từng dòng rồi cộng Tổng. Đây là chỗ duy nhất tính thuế của sổ.
func foldLedger(rows []LedgerRow, vat, pit *int) Ledger {
	out := Ledger{Rows: make([]LedgerRow, 0, len(rows))}
	for _, r := range rows {
		if vat != nil {
			r.Vat = ledgerTax(r.Amount, *vat)
		}
		if pit != nil {
			r.Pit = ledgerTax(r.Amount, *pit)
		}
		out.Rows = append(out.Rows, r)
		out.Total = LedgerTotal{
			out.Total.Amount + r.Amount, out.Total.Shipping + r.Shipping, out.Total.Vat + r.Vat, out.Total.Pit + r.Pit,
		}
	}
	return out
}

// SalesLedger tính sổ doanh thu của kỳ cho phạm vi s bằng một câu. Thiếu người bán, thiếu kỳ, kênh lạ, thuế suất ngoài
// 0–10000 → ErrBadParams.
func SalesLedger(ctx context.Context, tx pgx.Tx, s DataScope, p LedgerParams) (Ledger, error) {
	if err := checkLedger(p); err != nil {
		return Ledger{}, err
	}
	rows, err := ledgerRows(ctx, tx, s, p)
	if err != nil {
		return Ledger{}, err
	}
	return foldLedger(rows, p.VatRate, p.PitRate), nil
}

// LedgerReportParams là tham số JSON của sổ (GET và lần chạy nền).
type LedgerReportParams struct {
	PeriodParams
	Channels []string `json:"channel,omitempty"`
	VatRate  *int     `json:"vatRate,omitempty"`
	PitRate  *int     `json:"pitRate,omitempty"`
}

// Validate kiểm kỳ, kênh và thuế suất.
func (p *LedgerReportParams) Validate() error {
	if err := checkLedger(LedgerParams{Channels: p.Channels, VatRate: p.VatRate, PitRate: p.PitRate}); err != nil {
		return err
	}
	return p.PeriodParams.Validate()
}

// LedgerResult là sổ kèm kỳ và thuế suất đã dùng (nil: sổ không có cột đó).
type LedgerResult struct {
	Ledger
	Period           Period
	VatRate, PitRate *int
}

// ReportRows là số dòng cho thuộc tính report.rows của span.
func (r LedgerResult) ReportRows() int { return len(r.Rows) }

func ledgerDef() Def {
	d := newDef[LedgerReportParams](KeyLedger, FamilySales, permRevenueRead)
	d.JSON = func(ctx context.Context, tx pgx.Tx, s DataScope, p Params) (any, error) {
		lp, err := typed[LedgerReportParams](p)
		if err != nil {
			return nil, err
		}
		period, err := lp.Period()
		if err != nil {
			return nil, err
		}
		l, err := SalesLedger(ctx, tx, s, LedgerParams{Period: period, Channels: lp.Channels, VatRate: lp.VatRate, PitRate: lp.PitRate})
		if err != nil {
			return nil, err
		}
		return LedgerResult{Ledger: l, Period: period, VatRate: lp.VatRate, PitRate: lp.PitRate}, nil
	}
	return d
}
