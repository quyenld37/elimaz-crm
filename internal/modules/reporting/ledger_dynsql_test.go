package reporting

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runLedger chạy SalesLedger bằng crm_app trong ngữ cảnh tenant của s.
func runLedger(ctx context.Context, d *db.DB, s DataScope, p LedgerParams) (Ledger, error) {
	var out Ledger
	err := tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		r, err := SalesLedger(ctx, tx, s, p)
		out = r
		return err
	})
	if err != nil {
		return Ledger{}, fmt.Errorf("sổ doanh thu: %w", err)
	}
	return out, nil
}

// ledger chạy sổ, lỗi thì dừng test.
func (e setEnv) ledger(t *testing.T, name string, s DataScope, p LedgerParams) Ledger {
	t.Helper()
	r, err := runLedger(t.Context(), e.st.App, s, p)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return r
}

// text là một dòng sổ không kèm mã: mã do bộ dựng dữ liệu sinh, test chỉ kiểm tiền tố.
func (r LedgerRow) text() string {
	return fmt.Sprintf("%s %s %s tiền %d ship %d gtgt %d tncn %d", r.Day, r.Kind, r.Channel, r.Amount, r.Shipping, r.Vat, r.Pit)
}

// wantLedger so các dòng (cũ nhất trước) rồi dòng Tổng; dòng bán mang mã đơn DH, dòng trả mang mã phiếu TH.
func (e setEnv) wantLedger(t *testing.T, name string, s DataScope, p LedgerParams, want ...string) Ledger {
	t.Helper()
	r := e.ledger(t, name, s, p)
	var got []string
	for _, row := range r.Rows {
		got = append(got, row.text())
		if prefix := map[string]string{LedgerSale: "DH", LedgerReturn: "TH", LedgerReversal: "DH"}[row.Kind]; !strings.HasPrefix(row.Code, prefix) {
			t.Errorf("%s: dòng %s mang mã %q, mong tiền tố %q", name, row.Kind, row.Code, prefix)
		}
	}
	got = append(got, fmt.Sprintf("total: tiền %d ship %d gtgt %d tncn %d", r.Total.Amount, r.Total.Shipping, r.Total.Vat, r.Total.Pit))
	if g, w := strings.Join(got, "\n"), strings.Join(want, "\n"); g != w {
		t.Errorf("%s:\n%s\nmong:\n%s", name, g, w)
	}
	return r
}

// sameAsRevenue: không có lần giao bị đảo thì tổng tiền hàng của sổ bằng Doanh thu của báo cáo Doanh thu theo thời gian cùng
// kỳ, cùng phạm vi.
func (e setEnv) sameAsRevenue(t *testing.T, name string, s DataScope, from, to string, ledger Ledger) {
	t.Helper()
	rev, err := runRevenue(t.Context(), e.st.App, s, byDay(t, from, to))
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	if ledger.Total.Amount != rev.Total.Revenue {
		t.Errorf("%s: sổ %d, báo cáo Doanh thu %d", name, ledger.Total.Amount, rev.Total.Revenue)
	}
}

func ledgerOf(t *testing.T, from, to string) LedgerParams {
	t.Helper()
	return LedgerParams{Period: mustPeriod(t, from, to)}
}

// Số viết tay: A (Facebook) giao 2 × 300.000 giảm 60.000, khách trả phí ship 30.000; B (web) giao 1 × 200.000; hôm sau khách
// trả 1 món của A, hoàn 270.000. Doanh thu ghi ở ngày giao, không gồm phí ship; hàng trả ghi trừ ở ngày kho nhận, mang mã
// phiếu, mở về đơn gốc. Thuế tính từng dòng.
func TestLedger_Worked(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	a := e.seed.Order(reportseed.OrderSpec{
		Channel: "facebook", ShippingFee: 30_000, Discount: 60_000, History: done,
		Items:   []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "A"), Qty: 2, Price: 300_000}},
		Returns: []reportseed.ReturnSpec{received(novAt(18, 9, 0, 0), 1, 270_000)},
	})
	b := e.seed.Order(reportseed.OrderSpec{
		Channel: "web", History: done,
		Items: []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo B", "B"), Qty: 1, Price: 200_000}},
	})
	plain := e.wantLedger(t, "không thuế", e.all, ledgerOf(t, "2026-11-01", "2026-11-30"),
		"2026-11-17 sale facebook tiền 540000 ship 30000 gtgt 0 tncn 0",
		"2026-11-17 sale web tiền 200000 ship 0 gtgt 0 tncn 0",
		"2026-11-18 return facebook tiền -270000 ship 0 gtgt 0 tncn 0",
		"total: tiền 470000 ship 30000 gtgt 0 tncn 0")
	e.sameAsRevenue(t, "số viết tay", e.all, "2026-11-01", "2026-11-30", plain)
	if plain.Rows[0].ID != a || plain.Rows[0].OrderID != a || plain.Rows[1].ID != b || plain.Rows[2].OrderID != a || plain.Rows[2].ID == a {
		t.Errorf("mã dòng, đơn mở ra: %+v (A %s, B %s)", plain.Rows, a, b)
	}

	taxed := ledgerOf(t, "2026-11-01", "2026-11-30")
	taxed.VatRate, taxed.PitRate = rate(100), rate(50)
	e.wantLedger(t, "có thuế", e.all, taxed,
		"2026-11-17 sale facebook tiền 540000 ship 30000 gtgt 5400 tncn 2700",
		"2026-11-17 sale web tiền 200000 ship 0 gtgt 2000 tncn 1000",
		"2026-11-18 return facebook tiền -270000 ship 0 gtgt -2700 tncn -1350",
		"total: tiền 470000 ship 30000 gtgt 4700 tncn 2350")

	web := ledgerOf(t, "2026-11-01", "2026-11-30")
	web.Channels = []string{"web"}
	e.wantLedger(t, "lọc kênh web", e.all, web,
		"2026-11-17 sale web tiền 200000 ship 0 gtgt 0 tncn 0", "total: tiền 200000 ship 0 gtgt 0 tncn 0")

	// Hàng trả ghi ở tháng khách trả: kỳ chỉ có ngày 18 thì sổ chỉ có dòng trừ.
	e.wantLedger(t, "chỉ ngày trả", e.all, ledgerOf(t, "2026-11-18", "2026-11-18"),
		"2026-11-18 return facebook tiền -270000 ship 0 gtgt 0 tncn 0", "total: tiền -270000 ship 0 gtgt 0 tncn 0")
}

// Kỳ không có gì: không dòng nào, Tổng 0. Đơn chưa giao, đơn hủy, đơn đã hoàn không vào sổ.
func TestLedger_EmptyAndNotCounted(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	e.one(t, "MOI", 1, 100_000, 0, stepsAt(at, "new", "confirmed"))
	e.one(t, "HUY", 1, 100_000, 0, stepsAt(at, "new", "cancelled"))
	e.one(t, "HOAN", 1, 100_000, 0, stepsAt(at, "new", "confirmed", "returned"))
	r := e.wantLedger(t, "không có đơn giao", e.all, ledgerOf(t, "2026-11-01", "2026-11-30"), "total: tiền 0 ship 0 gtgt 0 tncn 0")
	if r.Rows == nil {
		t.Error("Rows là nil, mong mảng rỗng")
	}
}

// Một đơn nhiều dòng hàng là một dòng sổ; khách trả hai lần là hai dòng trừ; đổi hàng trừ món cũ ở ngày kho nhận và ghi đơn
// thay thế ở ngày giao, như báo cáo Doanh thu.
func TestLedger_OneRowPerDocument(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	swap := received(novAt(19, 9, 0, 0), 1, 100_000)
	swap.Kind = "exchange"
	e.seed.Order(reportseed.OrderSpec{
		History: stepsAt(novAt(16, 9, 0, 0), "new", "confirmed", "delivered"),
		Items: []reportseed.Item{
			{Variant: e.seed.Variant(e.seed.Own(), "Áo", "AO"), Qty: 3, Price: 100_000},
			{Variant: e.seed.Variant(e.seed.Own(), "Quần", "QUAN"), Qty: 1, Price: 250_000},
		},
		Returns: []reportseed.ReturnSpec{received(novAt(18, 9, 0, 0), 1, 100_000), swap},
	})
	fresh := e.one(t, "MOI", 1, 400_000, 0, stepsAt(novAt(20, 9, 0, 0), "new", "confirmed", "delivered"))
	e.setType(t, fresh, "exchange")
	r := e.wantLedger(t, "mỗi chứng từ một dòng", e.all, ledgerOf(t, "2026-11-01", "2026-11-30"),
		"2026-11-16 sale manual tiền 550000 ship 0 gtgt 0 tncn 0",
		"2026-11-18 return manual tiền -100000 ship 0 gtgt 0 tncn 0",
		"2026-11-19 return manual tiền -100000 ship 0 gtgt 0 tncn 0",
		"2026-11-20 sale manual tiền 400000 ship 0 gtgt 0 tncn 0",
		"total: tiền 750000 ship 0 gtgt 0 tncn 0")
	e.sameAsRevenue(t, "mỗi chứng từ một dòng", e.all, "2026-11-01", "2026-11-30", r)
}

// Ngày theo giờ Việt Nam: giao 23:30 ngày 30/11 giờ VN thuộc tháng 11, giao 00:30 ngày 01/12 thuộc tháng 12.
func TestLedger_VietnamDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.one(t, "CUOI", 1, 100_000, 0, stepsAt(novAt(30, 23, 30, 0), "new", "confirmed", "delivered"))
	e.one(t, "DAU", 1, 7_000, 0, stepsAt(novAt(31, 0, 30, 0), "new", "confirmed", "delivered"))
	e.wantLedger(t, "tháng 11", e.all, ledgerOf(t, "2026-11-01", "2026-11-30"),
		"2026-11-30 sale manual tiền 100000 ship 0 gtgt 0 tncn 0", "total: tiền 100000 ship 0 gtgt 0 tncn 0")
	e.wantLedger(t, "tháng 12", e.all, ledgerOf(t, "2026-12-01", "2026-12-31"),
		"2026-12-01 sale manual tiền 7000 ship 0 gtgt 0 tncn 0", "total: tiền 7000 ship 0 gtgt 0 tncn 0")
}

// Phạm vi: người có một Page chỉ thấy đơn của Page đó, không grant thì không có dòng nào; người bán khác không lọt vào, kể cả
// ở dòng của lần giao bị đảo.
func TestLedger_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	p1 := e.seed.Page("P1")
	_, partner := e.outsiders(t, p1)
	own := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	for _, o := range []struct {
		seller, variant, page uuid.UUID
		price                 int64
		reversed              bool
	}{
		{variant: own, page: p1, price: 1_000},
		{variant: own, page: e.seed.Page("P2"), price: 10_000},
		{variant: own, price: 100_000},
		{variant: own, page: p1, price: 5, reversed: true},
		{seller: partner, variant: e.seed.Variant(partner, "Hàng ký gửi", "KG-2"), page: p1, price: 7},
		{seller: partner, variant: e.seed.Variant(partner, "Hàng ký gửi", "KG-3"), page: p1, price: 70, reversed: true},
	} {
		steps := []string{"new", "confirmed", "delivered"}
		if o.reversed {
			steps = append(steps, "confirmed")
		}
		e.seed.Order(reportseed.OrderSpec{
			Seller: o.seller, Channel: "facebook", Page: o.page, History: stepsAt(novAt(17, 9, 0, 0), steps...),
			Items: []reportseed.Item{{Variant: o.variant, Qty: 1, Price: o.price}},
		})
	}
	onP1, none := e.pageScopes(p1)
	for name, c := range map[string]struct {
		s          DataScope
		rows       int
		sold, back int64
	}{"mọi Page": {e.all, 5, 111_005, -5}, "một Page": {onP1, 3, 1_005, -5}, "không grant": {none, 0, 0, 0}} {
		var sold, back int64
		r := e.ledger(t, name, c.s, ledgerOf(t, "2026-11-01", "2026-11-30"))
		for _, row := range r.Rows {
			if row.Amount > 0 {
				sold += row.Amount
			} else {
				back += row.Amount
			}
		}
		if len(r.Rows) != c.rows || sold != c.sold || back != c.back {
			t.Errorf("%s: %d dòng, bán %d, trừ %d; mong %d, %d, %d", name, len(r.Rows), sold, back, c.rows, c.sold, c.back)
		}
	}
}

// Lần giao bị đảo: giao ngày 17/11, ngày 03/12 hãng báo hoàn (đơn về Đã xác nhận), kho nhận lại ngày 05/12. Sổ tháng 11 vẫn có
// dòng bán và phí ship như lúc chưa đảo; sổ tháng 12 có một dòng trừ đúng số đó ở ngày đảo, không phải ngày kho nhận. Cộng
// hai tháng về 0. Báo cáo Doanh thu thì bỏ hẳn đơn này.
func TestLedger_Reversed(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	sold, back := novAt(17, 9, 0, 0), novAt(33, 9, 0, 0)
	o := e.seed.Order(reportseed.OrderSpec{
		Channel: "web", ShippingFee: 30_000, Discount: 20_000,
		Items: []reportseed.Item{
			{Variant: e.seed.Variant(e.seed.Own(), "Áo", "AO"), Qty: 2, Price: 100_000},
			{Variant: e.seed.Variant(e.seed.Own(), "Quần", "QUAN"), Qty: 1, Price: 250_000},
		},
		History: []reportseed.Step{
			{To: "new", At: sold.Add(-time.Hour)},
			{To: "confirmed", At: sold.Add(-time.Minute)},
			{To: "delivered", At: sold},
			{To: "confirmed", At: back},
			{To: "returned", At: novAt(35, 9, 0, 0)},
		},
	})
	taxed := ledgerOf(t, "2026-11-01", "2026-11-30")
	taxed.VatRate = rate(100)
	nov := e.wantLedger(t, "tháng đã giao", e.all, taxed,
		"2026-11-17 sale web tiền 430000 ship 30000 gtgt 4300 tncn 0", "total: tiền 430000 ship 30000 gtgt 4300 tncn 0")
	dec := e.wantLedger(t, "tháng bị đảo", e.all, ledgerOf(t, "2026-12-01", "2026-12-31"),
		"2026-12-03 reversal web tiền -430000 ship -30000 gtgt 0 tncn 0", "total: tiền -430000 ship -30000 gtgt 0 tncn 0")
	if nov.Rows[0].OrderID != o || dec.Rows[0].OrderID != o || nov.Rows[0].ID == dec.Rows[0].ID {
		t.Errorf("đơn mở ra, mã dòng: %+v, %+v (đơn %s)", nov.Rows[0], dec.Rows[0], o)
	}
	e.wantLedger(t, "cả hai tháng", e.all, ledgerOf(t, "2026-11-01", "2026-12-31"),
		"2026-11-17 sale web tiền 430000 ship 30000 gtgt 0 tncn 0",
		"2026-12-03 reversal web tiền -430000 ship -30000 gtgt 0 tncn 0",
		"total: tiền 0 ship 0 gtgt 0 tncn 0")
	e.wantRevenue(t, "báo cáo Doanh thu bỏ đơn đã đảo", e.all, byMonth(t, "2026-11-01", "2026-12-31"), zeroTotal)
}

// Giao, bị đảo rồi giao lại (chưa có đường thật, sổ vẫn phải đúng): lần giao đầu và lần đảo mỗi lần một dòng, lần giao cuối là
// dòng bán thường; giao và đảo trong cùng một giây vẫn ra đúng cặp.
func TestLedger_ReversedThenDelivered(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	e.one(t, "LAI", 1, 100_000, 0, []reportseed.Step{
		{To: "new", At: at}, {To: "delivered", At: at}, {To: "confirmed", At: at}, {To: "delivered", At: novAt(20, 9, 0, 0)},
	})
	e.wantLedger(t, "giao lại", e.all, ledgerOf(t, "2026-11-01", "2026-11-30"),
		"2026-11-17 sale manual tiền 100000 ship 0 gtgt 0 tncn 0",
		"2026-11-17 reversal manual tiền -100000 ship 0 gtgt 0 tncn 0",
		"2026-11-20 sale manual tiền 100000 ship 0 gtgt 0 tncn 0",
		"total: tiền 100000 ship 0 gtgt 0 tncn 0")
}
