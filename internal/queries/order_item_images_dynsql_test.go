package queries_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// productImages thêm hai ảnh cho mẫu của biến thể variant: ảnh "Đen" đứng đầu, ảnh "Mặc định" (cùng màu với biến thể
// của reportseed) đứng sau; trả hai mã ảnh.
func (c *countSeed) productImages(t *testing.T, variant uuid.UUID) (first, sameColor uuid.UUID) {
	t.Helper()
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		var product uuid.UUID
		if err := tx.QueryRow(t.Context(), "SELECT product_id FROM catalog.variants WHERE id = $1", variant).Scan(&product); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, img := range []struct {
			dst   *uuid.UUID
			color string
			pos   int
		}{{&first, "Đen", 1}, {&sameColor, "Mặc định", 2}} {
			f := filestest.Image(t, tx, c.tenant, "product_image")
			if err := tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position, color)
				VALUES ($1, $2, $3, $4, $5) RETURNING id`, c.tenant, product, f, img.pos, img.color).Scan(img.dst); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	return first, sameColor
}

// itemIDs là mã các dòng của đơn o theo position.
func (c *countSeed) itemIDs(t *testing.T, o uuid.UUID) []uuid.UUID {
	t.Helper()
	var ids []uuid.UUID
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), "SELECT id FROM ord.order_items WHERE order_id = $1 ORDER BY position, id", o)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		ids, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
		return err //nolint:wrapcheck // test
	})
	return ids
}

// threeLineOrder dựng một đơn ba dòng (váy ×2, áo, váy màu khác) cho test ảnh món (OrderLineThumbs, OrderItemImages).
func (c *countSeed) threeLineOrder() uuid.UUID {
	return c.seed.Order(reportseed.OrderSpec{Items: []reportseed.Item{
		{Variant: c.dress, Qty: 2, Price: 100000},
		{Variant: c.shirt, Qty: 1, Price: 50000},
		{Variant: c.dress2, Qty: 1, Price: 100000},
	}, History: []reportseed.Step{{To: "new", At: c.at}}})
}

// Ảnh từng dòng của chi tiết đơn (Task 593): mọi dòng (không giới hạn 2), ảnh cùng màu với biến thể trước ảnh đứng
// đầu (cùng luật OrderLineThumbs); dòng của mẫu không ảnh không có khóa; đơn của người bán khác, tenant khác: rỗng.
func TestOrderItemImages(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	three := c.threeLineOrder()
	first, sameColor := c.productImages(t, c.dress)
	items := c.itemIDs(t, three)
	if len(items) != 3 {
		t.Fatalf("đơn có %d dòng", len(items))
	}
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.OrderItemImages(t.Context(), tx, c.own, three)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(got) != 2 || got[items[0]].ImageID != sameColor || got[items[2]].ImageID != sameColor {
			t.Errorf("ảnh dòng: %+v (cùng màu %s, ảnh đầu %s, dòng %v)", got, sameColor, first, items)
		}
		if _, ok := got[items[1]]; ok {
			t.Errorf("dòng của mẫu không ảnh có ảnh: %+v", got[items[1]])
		}
		if other, err := queries.OrderItemImages(t.Context(), tx, c.own, c.partnerOrder); err != nil || len(other) != 0 {
			t.Errorf("đơn của người bán khác: %v, %v", other, err)
		}
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		if got, err := queries.OrderItemImages(t.Context(), tx, c.own, three); err != nil || len(got) != 0 {
			t.Errorf("tenant B thấy ảnh dòng của A: %v, %v", got, err)
		}
		return nil
	})
}

// Dòng danh sách đơn (Task 593): số giao xong, hoàn của khách gốc (số M2 ở customers_v) cho "Nhận d/n"; cờ đơn hủy qua
// hãng của đơn cancelled.
func TestOrderList_CustomerDeliveryAndCarrierCancel(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	var cancelled uuid.UUID
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(t.Context(), `UPDATE ord.orders SET cancelled_via_carrier = true
			WHERE seller_id = $1 AND status = 'cancelled' RETURNING id`, c.own).Scan(&cancelled); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET delivered_count = 3, returned_count = 2
			WHERE id IN (SELECT r.root_id FROM customer.customers r JOIN ord.orders o ON o.customer_id = r.id
			WHERE o.seller_id = $1)`, c.own)
		return err //nolint:wrapcheck // test
	})
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		rows, _, err := queries.OrderList(t.Context(), tx, queries.OrderFilter{SellerID: c.own}, queries.OrderCursor{}, 100)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(rows) != 10 {
			t.Fatalf("%d dòng, muốn 10", len(rows))
		}
		for _, r := range rows {
			if r.CustomerDelivered != 3 || r.CustomerReturned != 2 {
				t.Errorf("đơn %s: nhận %d, hoàn %d; muốn 3, 2", r.Code, r.CustomerDelivered, r.CustomerReturned)
			}
			if r.CancelledViaCarrier != (r.ID == cancelled) {
				t.Errorf("đơn %s (%s): qua hãng %v", r.Code, r.Status, r.CancelledViaCarrier)
			}
		}
		return nil
	})
}
