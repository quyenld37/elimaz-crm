package catalog_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/testkit/shoptest"
)

// setStatus sửa trạng thái (và tên khi khác rỗng) của mẫu id bằng UpdateProduct; check là ProductPatch.CheckShelf.
func (e *launchEnv) setStatus(id uuid.UUID, name string, to catalog.ProductStatus, check bool) error {
	e.t.Helper()
	_, _, version, seller := e.state(id)
	patch := catalog.ProductPatch{Status: &to, CheckShelf: check}
	if name != "" {
		patch.Name = &name
	}
	return e.app(func(tx pgx.Tx) error {
		_, err := e.writer().UpdateProduct(e.t.Context(), tx, seller, id, version, patch, e.actor)
		return err //nolint:wrapcheck // test
	})
}

// [SP-6] Mới → Đang bán khi thiếu điều kiện: NotReadyForShelfError đúng lý do; tên gửi cùng lúc cũng không lưu, không sự
// kiện.
func TestUpdateProduct_ActivateNotReady(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	_, b, c, d, ee := e.fiveDrafts()
	f := e.draft(e.seller, "F1", shoptest.Lack{NoVariant: true, NoImage: true, NoCategory: true})
	for id, want := range map[uuid.UUID][]string{
		b: {"no_image"}, c: {"image_processing"}, d: {"no_price"}, ee: {"missing_attr:chat_lieu"},
		f: {"no_variant", "no_image", "no_category"},
	} {
		err := e.setStatus(id, "Tên mới", catalog.StatusActive, true)
		notReady, ok := errors.AsType[*catalog.NotReadyForShelfError](err)
		if !ok || !errors.Is(err, catalog.ErrNotReadyForShelf) || !slices.Equal(notReady.Reasons, want) {
			t.Errorf("mẫu %s: %v, mong lý do %v", id, err, want)
		}
		if st, pub, v, _ := e.state(id); st != "draft" || pub != nil || v != 1 || e.events(id) != 0 {
			t.Errorf("mẫu %s phải giữ nguyên: %s %v v%d, %d sự kiện", id, st, pub, v, e.events(id))
		}
		if n := e.count(`SELECT count(*) FROM catalog.products WHERE id = $1 AND name = 'Tên mới'`, id); n != 0 {
			t.Errorf("mẫu %s đã lưu tên dù bị từ chối", id)
		}
	}
}

// [SP-6] Đủ điều kiện (không cần nhãn): Đang bán, có published_at như Publish; về Mới thì published_at NULL như Unpublish.
func TestUpdateProduct_ActivateReady(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	a := e.draft(e.seller, "A1", shoptest.Lack{NoTag: true})
	if err := e.setStatus(a, "", catalog.StatusActive, true); err != nil {
		t.Fatalf("hiện mẫu đủ điều kiện: %v", err)
	}
	st, pub, v, _ := e.state(a)
	if st != "active" || pub == nil || v != 2 || e.events(a) != 1 {
		t.Fatalf("sau khi hiện: %s %v v%d, %d sự kiện", st, pub, v, e.events(a))
	}
	first := *pub
	if err := e.setStatus(a, "Tên mới", catalog.StatusActive, true); err != nil {
		t.Fatalf("sửa tên mẫu đang bán: %v", err)
	}
	if _, pub, _, _ = e.state(a); pub == nil || !pub.Equal(first) {
		t.Errorf("sửa tên làm đổi published_at: %v → %v", first, pub)
	}
	if err := e.setStatus(a, "", catalog.StatusDraft, true); err != nil {
		t.Fatalf("ẩn mẫu: %v", err)
	}
	if st, pub, _, _ = e.state(a); st != "draft" || pub != nil {
		t.Errorf("sau khi ẩn: %s %v", st, pub)
	}
}

// [SP-6] Chỉ kiểm lúc Mới → Đang bán: mẫu đang bán sẵn mà thiếu ảnh vẫn sửa được; từ Hết hàng, Ngừng bán về Đang bán
// không kiểm; Mới → Hết hàng không kiểm.
func TestUpdateProduct_ActiveStays(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	b := e.draft(e.seller, "B1", shoptest.Lack{NoImage: true})
	if err := e.setStatus(b, "", catalog.StatusActive, false); err != nil {
		t.Fatalf("dựng mẫu đang bán thiếu ảnh: %v", err)
	}
	for i, to := range []catalog.ProductStatus{
		catalog.StatusActive, catalog.StatusOutOfStock, catalog.StatusActive, catalog.StatusDiscontinued, catalog.StatusActive,
	} {
		if err := e.setStatus(b, "Áo", to, true); err != nil {
			t.Fatalf("bước %d sang %s: %v", i, to, err)
		}
		if st, _, _, _ := e.state(b); st != string(to) {
			t.Errorf("bước %d: %s, mong %s", i, st, to)
		}
	}
	d := e.draft(e.seller, "D1", shoptest.Lack{NoImage: true})
	if err := e.setStatus(d, "", catalog.StatusOutOfStock, true); err != nil {
		t.Errorf("Mới → Hết hàng: %v", err)
	}
}

// [SP-6] CreateProduct: CheckShelf với Đang bán luôn thiếu ảnh → từ chối, không mẫu nào được ghi; Mới thì tạo được;
// không CheckShelf (nhập Excel, nạp dữ liệu) thì tạo Đang bán như cũ.
func TestCreateProduct_ActiveNotReady(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	in := catalog.ProductInput{
		SellerID: e.seller, Code: "AO01", Name: "Áo", Status: catalog.StatusActive, CheckShelf: true,
		Variants: []catalog.VariantInput{{SKU: "AO01-S", Color: "Đỏ", Size: "S", Price: 100000}},
	}
	_, err := e.create(in)
	notReady, ok := errors.AsType[*catalog.NotReadyForShelfError](err)
	if !ok || !slices.Equal(notReady.Reasons, []string{"no_image", "no_category", "missing_attr:chat_lieu"}) {
		t.Fatalf("tạo Đang bán: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM catalog.products`); n != 0 {
		t.Fatalf("còn %d mẫu sau khi bị từ chối", n)
	}
	in.Status = catalog.StatusDraft
	if _, err := e.create(in); err != nil {
		t.Errorf("tạo Mới: %v", err)
	}
	in.Code, in.Status, in.CheckShelf = "AO02", catalog.StatusActive, false
	in.Variants[0].SKU = "AO02-S"
	if _, err := e.create(in); err != nil {
		t.Errorf("tạo Đang bán không kiểm kệ: %v", err)
	}
}
