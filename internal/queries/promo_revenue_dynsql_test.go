package queries_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// promoOrders dựng các đơn của doanh số mang về (Task 636): mỗi đơn là tiền hàng sau giảm của đơn đã giao.
type promoOrders struct {
	twoLines, delivered, open, other, partner uuid.UUID
}

func (c *countSeed) promoOrders() promoOrders {
	step := func(to ...string) []reportseed.Step {
		h := make([]reportseed.Step, 0, len(to))
		for _, s := range to {
			h = append(h, reportseed.Step{To: s, At: c.at})
		}
		return h
	}
	item := func(price int64) []reportseed.Item {
		return []reportseed.Item{{Variant: c.dress, Qty: 1, Price: price}}
	}
	done := step("new", "confirmed", "delivered")
	partner := c.seed.Seller("DOITAC-PR", "partner")
	pv := c.seed.Variant(partner, "Đầm đối tác 2", "P2-S")
	return promoOrders{
		// hai dòng cùng một chiến dịch/đợt: đơn vẫn tính một lần
		twoLines: c.seed.Order(reportseed.OrderSpec{
			Items:    []reportseed.Item{{Variant: c.dress, Qty: 1, Price: 300000}, {Variant: c.shirt, Qty: 1, Price: 200000}},
			Discount: 50000, History: done,
		}),
		delivered: c.seed.Order(reportseed.OrderSpec{Items: item(300000), History: done}),
		open:      c.seed.Order(reportseed.OrderSpec{Items: item(900000), History: step("new", "confirmed")}),
		other:     c.seed.Order(reportseed.OrderSpec{Items: item(120000), History: done}),
		partner: c.seed.Order(reportseed.OrderSpec{
			Seller: partner, Items: []reportseed.Item{{Variant: pv, Qty: 1, Price: 777000}}, History: done,
		}),
	}
}

// Doanh số mang về của chiến dịch (Task 636): tiền hàng sau giảm của đơn ĐÃ GIAO có dòng thuộc chiến dịch, mỗi đơn
// một lần dù nhiều dòng; đơn chưa giao, đơn của người bán khác, chiến dịch không có đơn: không tính (không có khóa).
func TestCampaignDeliveredGoods(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	o := c.promoOrders()
	campA, campB, campNone := uuid.New(), uuid.New(), uuid.New()
	tag := func(order, campaign uuid.UUID) {
		c.staff.ExecSQL(t, c.tenant, `UPDATE ord.order_items SET web_campaign_id = $2, web_campaign_revision = 1,
			web_campaign_percent = 10, web_campaign_discount = 0 WHERE order_id = $1`, order, campaign)
	}
	tag(o.twoLines, campA)
	tag(o.delivered, campA)
	tag(o.open, campA)
	tag(o.partner, campA)
	tag(o.other, campB)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.CampaignDeliveredGoods(t.Context(), tx, c.own, []uuid.UUID{campA, campB, campNone})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(got) != 2 || got[campA] != 450000+300000 || got[campB] != 120000 {
			t.Errorf("doanh số chiến dịch: %v", got)
		}
		if empty, err := queries.CampaignDeliveredGoods(t.Context(), tx, c.own, nil); err != nil || len(empty) != 0 {
			t.Errorf("không có mã: %v %v", empty, err)
		}
		return nil
	})
}

// Doanh số mang về của đợt flash sale (Task 636): cùng định nghĩa; đợt có hai món cùng nằm trong một đơn → đơn tính một
// lần; đợt khác tính riêng.
func TestFlashSaleDeliveredGoods(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	o := c.promoOrders()
	wh := c.seed.Warehouse("K-FLASH")
	sale := func(name string) (saleID uuid.UUID, items [2]uuid.UUID) {
		c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
			if err := tx.QueryRow(t.Context(), `INSERT INTO promotion.flash_sales (tenant_id, name, starts_at, ends_at, created_by)
				VALUES ($1, $2, now(), now() + interval '2 hours', $3) RETURNING id`, c.tenant, name, uuid.New()).Scan(&saleID); err != nil {
				return err //nolint:wrapcheck // test
			}
			for i, v := range []uuid.UUID{c.dress, c.shirt} {
				if err := tx.QueryRow(t.Context(), `INSERT INTO promotion.flash_sale_items (tenant_id, flash_sale_id, seller_id,
					variant_id, warehouse_id, sale_price, quantity) VALUES ($1, $2, $3, $4, $5, 100000, 5) RETURNING id`,
					c.tenant, saleID, c.own, v, wh).Scan(&items[i]); err != nil {
					return err //nolint:wrapcheck // test
				}
			}
			return nil
		})
		return saleID, items
	}
	saleA, itemsA := sale("Đợt A")
	saleB, itemsB := sale("Đợt B")
	saleNone, _ := sale("Đợt không đơn")
	tag := func(order, item uuid.UUID, variant uuid.UUID) {
		c.staff.ExecSQL(t, c.tenant, `UPDATE ord.order_items SET flash_sale_item_id = $2 WHERE order_id = $1 AND variant_id = $3`,
			order, item, variant)
	}
	tag(o.twoLines, itemsA[0], c.dress) // đơn hai dòng: món 1 của đợt A…
	tag(o.twoLines, itemsA[1], c.shirt) // …và món 2 của đợt A
	tag(o.delivered, itemsA[0], c.dress)
	tag(o.open, itemsA[0], c.dress)
	tag(o.other, itemsB[0], c.dress)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.FlashSaleDeliveredGoods(t.Context(), tx, c.own, []uuid.UUID{saleA, saleB, saleNone})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(got) != 2 || got[saleA] != 450000+300000 || got[saleB] != 120000 {
			t.Errorf("doanh số đợt flash: %v", got)
		}
		return nil
	})
}
