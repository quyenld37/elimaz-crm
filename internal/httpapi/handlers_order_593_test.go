package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
)

// productImageOf thêm một ảnh cho mẫu của biến thể v; trả mã ảnh.
func (e *orderAPIEnv) productImageOf(v uuid.UUID) uuid.UUID {
	e.t.Helper()
	var image uuid.UUID
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		f := filestest.Image(e.t, tx, e.shop.Tenant, "product_image")
		return tx.QueryRow(e.t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position)
			SELECT $1, product_id, $3, 1 FROM catalog.variants WHERE id = $2 RETURNING id`, e.shop.Tenant, v, f).Scan(&image)
	})
	return image
}

// Task 593: listOrders trả số giao xong, hoàn của khách gốc ("Nhận d/n") và cờ hủy qua hãng ("HVC hủy"); getOrder trả
// cờ và ảnh từng dòng (dòng của mẫu không ảnh: không có thumbnail).
func TestOrderRead_DeliveryCountsCarrierCancelThumbnails(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	withImage := e.variant(e.shop.Seller, 250000, 5)
	var noImage uuid.UUID // biến thể của một mẫu khác, không ảnh
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		p := catalogtest.Product(t, tx, e.shop.Tenant, e.shop.Seller, "KHONGANH")
		noImage = catalogtest.Variant(t, tx, e.shop.Tenant, e.shop.Seller, p, 900, 180000)
		invtest.SeedStock(t, tx, noImage, e.shop.Warehouse, 5)
		return nil
	})
	image := e.productImageOf(withImage)
	o := e.mustCreate("r593a", m2Body("new", fullAddr, 0, m2Line(withImage, 1, 0), m2Line(noImage, 1, 0)))
	id := fmt.Sprint(o["id"])
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE customer.customers SET delivered_count = 3, returned_count = 2
			WHERE id = (SELECT c.root_id FROM customer.customers c JOIN ord.orders o ON o.customer_id = c.id WHERE o.id = $1)`,
			id); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `UPDATE ord.orders SET cancelled_via_carrier = true WHERE id = $1`, id)
		return err //nolint:wrapcheck // test
	})

	rec := e.get(orderViewer, "/api/v1/orders?limit=10")
	items, _ := decodeJSON(t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 1 {
		t.Fatalf("danh sách: %d %s", rec.Code, rec.Body.String())
	}
	row := items[0].(map[string]any)
	if row["customerDeliveredCount"] != float64(3) || row["customerReturnedCount"] != float64(2) ||
		row["cancelledViaCarrier"] != true {
		t.Errorf("dòng danh sách: nhận %v, hoàn %v, qua hãng %v", row["customerDeliveredCount"],
			row["customerReturnedCount"], row["cancelledViaCarrier"])
	}

	rec = e.get(orderViewer, "/api/v1/orders/"+id)
	body := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || body["cancelledViaCarrier"] != true {
		t.Fatalf("getOrder: %d qua hãng %v", rec.Code, body["cancelledViaCarrier"])
	}
	lines, _ := body["items"].([]any)
	if len(lines) != 2 {
		t.Fatalf("dòng đơn: %v", body["items"])
	}
	for _, l := range lines {
		m := l.(map[string]any)
		th, has := m["thumbnail"].(map[string]any)
		switch m["variantId"] {
		case withImage.String():
			if !has || th["imageId"] != image.String() || th["status"] != "ready" {
				t.Errorf("dòng có ảnh: %v (ảnh %s)", m["thumbnail"], image)
			}
		case noImage.String():
			if has {
				t.Errorf("dòng của mẫu không ảnh có thumbnail: %v", th)
			}
		}
	}
}
