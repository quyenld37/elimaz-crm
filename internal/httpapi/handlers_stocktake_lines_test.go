package httpapi

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Dòng phiếu kiểm tự trả tên, mã, màu, size, ảnh: ghi số đếm, đọc phiếu, hủy phiếu; biến thể ngừng bán và mẫu đã xóa
// vẫn còn dòng và còn tên. Phiếu trả người tạo (người mở phiên, không phải người đang đọc).
func TestStocktakeAPI_LineProductAndCreator(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.grantStocktake()
	v1, v2 := e.variant(e.w1, 5), e.variant(e.w1, 3)
	var opener uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM identity.users WHERE email = $1", stkCountW1).Scan(&opener)
	})

	s := mustOK(t, "startStocktake", e.startStk(stkCountW1, e.w1, "s1"), http.StatusCreated)
	id := s["id"].(string) //nolint:forcetypeassert // test
	assertStkCreator(t, "mở phiên", s, opener)

	l := mustOK(t, "đếm v1", e.countStk(stkApply, id, v1, `{"counted":5}`, "c1"), http.StatusOK)
	if img, ok := l["image"]; ok || l["sku"] != "QK01-1" {
		t.Fatalf("đếm v1 khi mẫu chưa có ảnh: sku %v, image %v; mong QK01-1, không có image", l["sku"], img)
	}
	red := e.colorImages()
	mustOK(t, "đếm v2", e.countStk(stkApply, id, v2, `{"counted":2}`, "c2"), http.StatusOK)

	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET status = 'discontinued' WHERE id = $1", v2); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), "UPDATE catalog.products SET deleted_at = now() WHERE id = $1", e.product)
		return err //nolint:wrapcheck // test
	})

	g := mustOK(t, "getStocktake", e.do(http.MethodGet, "/api/v1/inventory/stocktakes/"+id, stkApply, "", ""), http.StatusOK)
	assertStkCreator(t, "đọc phiếu", g, opener)
	e.assertStkLines("đọc phiếu", g, v1, v2, red)
	l = mustOK(t, "đếm lại v2", e.countStk(stkApply, id, v2, `{"counted":1,"lineVersion":1}`, "c3"), http.StatusOK)
	e.assertStkLine("đếm lại v2", l, v2, "QK01-2", "BC000002", "S2", red)

	c := mustOK(t, "cancelStocktake", e.do(http.MethodPost, "/api/v1/inventory/stocktakes/"+id+"/cancel", stkApply, "x1",
		`{"version":4}`), http.StatusOK)
	assertStkCreator(t, "hủy phiếu", c, opener)
	e.assertStkLines("hủy phiếu", c, v1, v2, red)
}

func assertStkCreator(t *testing.T, name string, s map[string]any, opener uuid.UUID) {
	t.Helper()
	by, _ := s["startedBy"].(map[string]any)
	if by["id"] != opener.String() || by["name"] == nil || by["name"] == "" {
		t.Fatalf("%s: startedBy %v, mong %s kèm tên", name, s["startedBy"], opener)
	}
}

// assertStkLines: phiếu còn đủ hai dòng, v1 rồi v2 (theo mã biến thể), mỗi dòng đủ thông tin sản phẩm.
func (e *invAPIEnv) assertStkLines(name string, s map[string]any, v1, v2, image uuid.UUID) {
	e.t.Helper()
	lines := listOf(e.t, s, "lines")
	if len(lines) != 2 {
		e.t.Fatalf("%s: mong 2 dòng, có %v", name, lines)
	}
	e.assertStkLine(name, lines[0].(map[string]any), v1, "QK01-1", "BC000001", "S1", image) //nolint:forcetypeassert // test
	e.assertStkLine(name, lines[1].(map[string]any), v2, "QK01-2", "BC000002", "S2", image) //nolint:forcetypeassert // test
}

func (e *invAPIEnv) assertStkLine(name string, line map[string]any, v uuid.UUID, sku, barcode, size string, image uuid.UUID) {
	e.t.Helper()
	for key, want := range map[string]any{
		"variantId": v.String(), "productId": e.product.String(), "productCode": "QK01", "productName": "Quần kho",
		"sku": sku, "barcode": barcode, "color": "Đỏ", "size": size,
	} {
		if line[key] != want {
			e.t.Errorf("%s: %s = %v, mong %v", name, key, line[key], want)
		}
	}
	got, _ := line["image"].(map[string]any)
	if got["imageId"] != image.String() || got["status"] != "ready" || len(listOf(e.t, got, "variants")) == 0 {
		e.t.Errorf("%s: ảnh %v, mong ảnh màu Đỏ %s", name, line["image"], image)
	}
}
