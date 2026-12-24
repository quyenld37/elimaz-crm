package webcatalog_test

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries/webcatalog"
)

// flashOf tạo một đợt flash sale đã lên lịch có một món là biến thể v.
func (e *env) flashOf(v uuid.UUID, now time.Time) {
	e.t.Helper()
	sale := uuid.New()
	e.exec(`INSERT INTO promotion.flash_sales (id, tenant_id, name, starts_at, ends_at, status, created_by)
		VALUES ($1, $2, 'Đợt thử', $3, $4, 'scheduled', $5)`, sale, e.tenant, now.Add(time.Hour), now.Add(2*time.Hour), uuid.New())
	e.exec(`INSERT INTO promotion.flash_sale_items (tenant_id, flash_sale_id, seller_id, variant_id, warehouse_id,
		sale_price, quantity) VALUES ($1, $2, $3, $4, $5, 1000, 5)`, e.tenant, sale, e.seller, v, e.warehouse)
}

// Hàng Mới (draft) nhân viên bán được nhưng website không được thấy ở đâu (plan Sản phẩm, SP-1): còn hàng, có đơn trong
// 30 ngày, có món flash sale mà vẫn không có trong trang, theo mã, còn hàng, đã bán, đợt flash sale. Báo giá: gói
// order; banner, bộ phối: gói content; chiến dịch: gói promotion (cùng tên test).
func TestWeb_DraftStaysHidden(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	p := e.productsOfSeller[e.seller][0]
	v := e.variantsOf(p)[0]
	now := e.dbNow()
	e.stock(v, 5)
	e.order(e.seller, "confirmed", now.Add(-time.Hour), map[uuid.UUID]int{v: 2})
	e.flashOf(v, now)
	check := func(status string, want bool) {
		t.Helper()
		e.exec("UPDATE catalog.products SET status = $1 WHERE id = $2", status, p)
		ids, _ := e.pages(200)
		var in []uuid.UUID
		var sold []webcatalog.WebSold
		var sales []webcatalog.WebFlashSale
		e.read(func(tx pgx.Tx) (err error) {
			if in, err = webcatalog.InStock(t.Context(), tx, []uuid.UUID{p}); err != nil {
				return err //nolint:wrapcheck // test
			}
			if sold, err = webcatalog.Sold30(t.Context(), tx, now); err != nil {
				return err //nolint:wrapcheck // test
			}
			sales, err = webcatalog.FlashCurrent(t.Context(), tx, now)
			return err //nolint:wrapcheck // test
		})
		for where, got := range map[string]bool{
			"trang": slices.Contains(ids, p), "theo mã": len(e.byID([]uuid.UUID{p})) == 1, "còn hàng": len(in) == 1,
			"đã bán": len(sold) == 1, "flash sale": len(sales) == 1,
		} {
			if got != want {
				t.Errorf("mẫu %s, %s: có mặt %v, mong %v", status, where, got, want)
			}
		}
	}
	check("active", true)
	check("draft", false)
}

// Mẫu Hết hàng mà kho còn hàng: website vẫn xem được trang mẫu (status active, biến thể đang bán sellable true: website bỏ
// biến thể sellable false và bỏ luôn mẫu không còn biến thể), nhưng mọi nơi đều báo hết hàng: biến thể của mẫu, còn/hết
// theo mã, bộ phối. Biến thể ngừng bán vẫn sellable false. Báo giá, đặt đơn, mua flash bị từ chối: gói order.
func TestWebProduct_OutOfStockStatus(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	p := e.productsOfSeller[e.seller][0]
	vs := e.variantsOf(p)
	stopped := vs[2]
	e.stock(vs[0], 5)
	e.stock(vs[1], 2) // 1..LowStockMax: không được báo "Chỉ còn 2"
	e.exec("UPDATE catalog.variants SET status = 'discontinued' WHERE id = $1", stopped)
	if got := e.availability(vs[:2]); len(got) != 2 || !got[0].Available || !got[1].Low {
		t.Fatalf("khi còn Đang bán: %+v", got)
	}
	e.exec("UPDATE catalog.products SET status = 'out_of_stock' WHERE id = $1", p)
	ps := e.byID([]uuid.UUID{p})
	if len(ps) != 1 || ps[0].Status != "active" || ps[0].Preview || len(ps[0].Variants) != 3 {
		t.Fatalf("mẫu Hết hàng: %+v", ps)
	}
	for _, v := range ps[0].Variants {
		if v.Sellable != (v.ID != stopped) || v.Available || v.LowQuantity != 0 {
			t.Errorf("biến thể %s: sellable %v, available %v, còn %d", v.SKU, v.Sellable, v.Available, v.LowQuantity)
		}
	}
	got := e.availability(vs)
	if len(got) != 3 {
		t.Fatalf("còn/hết: mong 3 dòng, có %+v", got)
	}
	for _, g := range got {
		if g.Available || g.Low || g.LowQuantity != 0 {
			t.Errorf("còn/hết của mẫu Hết hàng: %+v", g)
		}
	}
	e.read(func(tx pgx.Tx) error {
		in, err := webcatalog.InStock(t.Context(), tx, []uuid.UUID{p})
		if len(in) != 0 {
			t.Errorf("InStock: mong rỗng, có %v", in)
		}
		return err //nolint:wrapcheck // test
	})
}
