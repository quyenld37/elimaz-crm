package reporting

import (
	"context"
	"fmt"
	"strings"
	"testing"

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

// text là một dòng sổ không kèm mã: mã do bộ dựng dữ liệu sinh, test chỉ kiểm tiền tố.
func (r LedgerRow) text() string {
	return fmt.Sprintf("%s %s %s tiền %d ship %d gtgt %d tncn %d", r.Day, r.Kind, r.Channel, r.Amount, r.Shipping, r.Vat, r.Pit)
}

// wantLedger so các dòng (cũ nhất trước) rồi dòng Tổng; dòng bán mang mã đơn DH, dòng trả mang mã phiếu TH.
func (e setEnv) wantLedger(t *testing.T, name string, s DataScope, p LedgerParams, want ...string) Ledger {
	t.Helper()
	r, err := runLedger(t.Context(), e.st.App, s, p)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	got := make([]string, 0, len(r.Rows)+1)
	for _, row := range r.Rows {
		got = append(got, row.text())
		if prefix := map[string]string{LedgerSale: "DH", LedgerReturn: "TH"}[row.Kind]; !strings.HasPrefix(row.Code, prefix) {
			t.Errorf("%s: dòng %s mang mã %q, mong tiền tố %q", name, row.Kind, row.Code, prefix)
		}
	}
	got = append(got, fmt.Sprintf("total: tiền %d ship %d gtgt %d tncn %d", r.Total.Amount, r.Total.Shipping, r.Total.Vat, r.Total.Pit))
	if g, w := strings.Join(got, "\n"), strings.Join(want, "\n"); g != w {
		t.Errorf("%s:\n%s\nmong:\n%s", name, g, w)
	}
	return r
}

// sameAsRevenue: tổng tiền hàng của sổ luôn bằng Doanh thu của báo cáo Doanh thu theo thời gian cùng kỳ, cùng phạm vi.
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

// Phạm vi: người có một Page chỉ thấy đơn của Page đó, không grant thì không có dòng nào; người bán khác không lọt vào.
func TestLedger_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	p1, p2 := e.seed.Page("P1"), e.seed.Page("P2")
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	add := func(seller, variant, page uuid.UUID, price int64) {
		e.seed.Order(reportseed.OrderSpec{
			Seller: seller, Channel: "facebook", Page: page, Items: []reportseed.Item{{Variant: variant, Qty: 1, Price: price}}, History: done,
		})
	}
	add(uuid.Nil, v, p1, 1_000)
	add(uuid.Nil, v, p2, 10_000)
	add(uuid.Nil, v, uuid.Nil, 100_000)
	_, partner := e.outsiders(t, p1)
	add(partner, e.seed.Variant(partner, "Hàng ký gửi", "KG-2"), p1, 7)
	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name string
		s    DataScope
		want int64
	}{{"mọi Page", e.all, 111_000}, {"một Page", onP1, 1_000}, {"không grant", none, 0}} {
		r, err := runLedger(t.Context(), e.st.App, c.s, ledgerOf(t, "2026-11-01", "2026-11-30"))
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if r.Total.Amount != c.want {
			t.Errorf("%s: tổng %d, mong %d", c.name, r.Total.Amount, c.want)
		}
	}
}
