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
		row["cancelledViaCarrier"] != true || row["customerOftenReturns"] != true { // 2/5 = 40% ≥ 30% mặc định (Task 594)
		t.Errorf("dòng danh sách: nhận %v, hoàn %v, qua hãng %v", row["customerDeliveredCount"],
			row["customerReturnedCount"], row["cancelledViaCarrier"])
	}

	// Cùng ngưỡng returnRisk của cài đặt vận chuyển với getCustomerDeliveryStats: 2 hoàn / 11 đơn = 18% < 30% → không.
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET delivered_count = 9, returned_count = 2
			WHERE id = (SELECT c.root_id FROM customer.customers c JOIN ord.orders o ON o.customer_id = c.id WHERE o.id = $1)`, id)
		return err //nolint:wrapcheck // test
	})
	rec = e.get(orderViewer, "/api/v1/orders?limit=10")
	items, _ = decodeJSON(t, rec)["items"].([]any)
	if row, _ := items[0].(map[string]any); row["customerOftenReturns"] != false {
		t.Errorf("2/11 đơn hoàn không phải Hay hoàn: %v", row["customerOftenReturns"])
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

// Task 594 (ghi chú 593): ảnh món theo màu. Biến thể có ảnh cùng màu lấy ảnh đó; biến thể màu chưa có ảnh lấy ảnh đầu của
// mẫu (vị trí nhỏ nhất), ở cả danh sách đơn lẫn chi tiết đơn.
func TestOrderRead_ThumbnailFallsBackToFirstProductImage(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	var vBlue, vBlack, imgRed, imgBlue uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		p := catalogtest.Product(t, tx, e.shop.Tenant, e.shop.Seller, "NHIEUMAU")
		vBlue = catalogtest.Variant(t, tx, e.shop.Tenant, e.shop.Seller, p, 901, 180000)
		vBlack = catalogtest.Variant(t, tx, e.shop.Tenant, e.shop.Seller, p, 902, 180000)
		invtest.SeedStock(t, tx, vBlue, e.shop.Warehouse, 5)
		invtest.SeedStock(t, tx, vBlack, e.shop.Warehouse, 5)
		if _, err := tx.Exec(t.Context(), `UPDATE catalog.variants SET color = 'Xanh' WHERE id = $1`, vBlue); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := tx.Exec(t.Context(), `UPDATE catalog.variants SET color = 'Đen' WHERE id = $1`, vBlack); err != nil {
			return err //nolint:wrapcheck // test
		}
		add := func(color string, pos int) (id uuid.UUID, err error) {
			f := filestest.Image(t, tx, e.shop.Tenant, "product_image")
			err = tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, color, position)
				VALUES ($1, $2, $3, $4, $5) RETURNING id`, e.shop.Tenant, p, f, color, pos).Scan(&id)
			return id, err //nolint:wrapcheck // test
		}
		var err error
		if imgRed, err = add("Đỏ", 1); err != nil {
			return err
		}
		imgBlue, err = add("Xanh", 2)
		return err
	})
	o := e.mustCreate("r594a", m2Body("new", fullAddr, 0, m2Line(vBlue, 1, 0), m2Line(vBlack, 1, 0)))
	id := fmt.Sprint(o["id"])

	rec := e.get(orderViewer, "/api/v1/orders/"+id)
	lines, _ := decodeJSON(t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(lines) != 2 {
		t.Fatalf("getOrder: %d %s", rec.Code, rec.Body.String())
	}
	for _, l := range lines {
		m := l.(map[string]any)
		th, _ := m["thumbnail"].(map[string]any)
		want := imgRed // màu Đen chưa có ảnh: ảnh đầu của mẫu
		if m["variantId"] == vBlue.String() {
			want = imgBlue
		}
		if th["imageId"] != want.String() {
			t.Errorf("biến thể %v: ảnh %v, muốn %s", m["variantId"], th["imageId"], want)
		}
	}
}

// Ảnh trong danh sách đơn (PR 4 của plan đơn hàng máy chủ): mỗi dòng của lines mang ảnh của đúng mẫu mình (dòng của mẫu
// không ảnh: không có thumbnail); thumbnails chỉ lấy ảnh của 2 dòng đầu, bỏ dòng không ảnh (Task 576).
func TestOrderRead_ListLineThumbnails(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	a := e.variant(e.shop.Seller, 250000, 5)
	var none, b uuid.UUID // biến thể của hai mẫu khác: một không ảnh, một có ảnh riêng
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		p := catalogtest.Product(t, tx, e.shop.Tenant, e.shop.Seller, "KHONGANH")
		none = catalogtest.Variant(t, tx, e.shop.Tenant, e.shop.Seller, p, 910, 180000)
		p2 := catalogtest.Product(t, tx, e.shop.Tenant, e.shop.Seller, "COANH2")
		b = catalogtest.Variant(t, tx, e.shop.Tenant, e.shop.Seller, p2, 911, 120000)
		invtest.SeedStock(t, tx, none, e.shop.Warehouse, 5)
		invtest.SeedStock(t, tx, b, e.shop.Warehouse, 5)
		return nil
	})
	imgA, imgB := e.productImageOf(a), e.productImageOf(b)
	e.mustCreate("rl1", m2Body("new", fullAddr, 0, m2Line(none, 1, 0), m2Line(a, 1, 0), m2Line(b, 1, 0)))

	rec := e.get(orderViewer, "/api/v1/orders?limit=10")
	items, _ := decodeJSON(t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 1 {
		t.Fatalf("danh sách: %d %s", rec.Code, rec.Body.String())
	}
	row, _ := items[0].(map[string]any)
	lines, _ := row["lines"].([]any)
	if len(lines) != 3 || row["lineCount"] != float64(3) {
		t.Fatalf("lines: %v, lineCount %v", row["lines"], row["lineCount"])
	}
	for i, want := range []string{"", imgA.String(), imgB.String()} {
		l, _ := lines[i].(map[string]any)
		th, has := l["thumbnail"].(map[string]any)
		if (want == "") == has || (has && (th["imageId"] != want || th["status"] != "ready")) {
			t.Errorf("dòng %d: thumbnail %v, mong ảnh %q", i+1, l["thumbnail"], want)
		}
	}
	thumbs, _ := row["thumbnails"].([]any)
	if len(thumbs) != 1 {
		t.Fatalf("thumbnails: %v, mong đúng một ảnh (2 dòng đầu, dòng 1 không ảnh)", row["thumbnails"])
	}
	if m, _ := thumbs[0].(map[string]any); m["imageId"] != imgA.String() {
		t.Errorf("thumbnails[0]: %v, mong ảnh %s", m["imageId"], imgA)
	}
}
