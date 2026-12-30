package invoice_test

import (
	"errors"
	"slices"
	"sync"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/invoice"
)

// Tên đã tắt, tên không có, sản phẩm không có hay của người bán khác: không ghép được, không để lại dòng ghép nào.
func TestMatch_InactiveNameRefused(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	_, vs := e.product(e.seller, "AO01", 2)
	_, theirs := e.product(e.partner, "DT01", 1)
	off, err := e.create(e.a, "Tên đã tắt", false)
	if err != nil {
		t.Fatal(err)
	}
	on := e.mustCreate("Áo sơ mi")
	for _, c := range []struct {
		what          string
		variant, name uuid.UUID
		want          error
	}{
		{"tên đã tắt", vs[0], off.ID, invoice.ErrNameInactive},
		{"tên không có", vs[0], uuid.New(), invoice.ErrNameNotFound},
		{"sản phẩm không có", uuid.New(), on.ID, invoice.ErrVariantNotFound},
		{"sản phẩm của người bán khác", theirs[0], on.ID, invoice.ErrVariantNotFound},
	} {
		if err := e.match(e.a, c.variant, c.name); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, mong %v", c.what, err, c.want)
		}
	}
	if _, un := e.counts(); un != 2 {
		t.Fatalf("sau các lần ghép bị từ chối còn %d sản phẩm chưa ghép, mong 2", un)
	}
	// Ghép được tên đang bật; ghép lại sang tên khác thì đổi, vẫn một dòng.
	other := e.mustCreate("Quần âu")
	e.mustMatch(on.ID, vs[0])
	e.mustMatch(other.ID, vs[0])
	items, _ := e.page(invoice.VariantFilter{NameID: &other.ID})
	if len(items) != 1 || items[0].VariantID != vs[0] || items[0].InvoiceName != "Quần âu" {
		t.Fatalf("sau khi đổi tên ghép: %+v", items)
	}
	// Tên vừa bị tắt giữa chừng: sản phẩm đang ghép tên khác giữ nguyên tên cũ.
	disable := false
	if _, _, err := e.update(e.a, on.ID, on.Version, invoice.NamePatch{Active: &disable}); err != nil {
		t.Fatal(err)
	}
	if err := e.match(e.a, vs[0], on.ID); !errors.Is(err, invoice.ErrNameInactive) {
		t.Errorf("ghép vào tên vừa tắt: %v", err)
	}
	if items, _ := e.page(invoice.VariantFilter{NameID: &other.ID}); len(items) != 1 {
		t.Errorf("lần ghép bị từ chối làm mất tên đang ghép: %+v", items)
	}
}

// Tắt tên và ghép vào tên đó chạy song song: xong cả hai, tên đã tắt không còn sản phẩm nào ghép (ghép trước thì bị gỡ,
// ghép sau thì bị từ chối), không deadlock.
func TestMatch_RaceWithDisable(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	_, vs := e.product(e.seller, "AO01", 6)
	for round := range 5 {
		n := e.mustCreate("Tên vòng " + skuOf(round))
		var wg sync.WaitGroup
		errs := make([]error, len(vs)+1)
		for i, v := range vs {
			wg.Go(func() { errs[i] = e.match(e.a, v, n.ID) })
		}
		off := false
		wg.Go(func() { _, _, errs[len(vs)] = e.update(e.a, n.ID, n.Version, invoice.NamePatch{Active: &off}) })
		wg.Wait()
		for i, err := range errs {
			if err != nil && !errors.Is(err, invoice.ErrNameInactive) {
				t.Fatalf("vòng %d, việc %d: %v", round, i, err)
			}
		}
		if items, _ := e.page(invoice.VariantFilter{NameID: &n.ID}); len(items) != 0 {
			t.Fatalf("vòng %d: tên đã tắt còn %d sản phẩm ghép", round, len(items))
		}
	}
}

// Đọc từng trang 3 dòng: không trùng, không sót, cùng thứ tự với đọc một lần; ghép, hủy ghép giữa hai trang không làm
// lệch trang sau; lọc theo tên sản phẩm, SKU, tên xuất hóa đơn.
func TestVariants_PagingStable(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	var want []uuid.UUID
	for _, code := range []string{"AO01", "AO02", "QUAN01"} {
		_, vs := e.product(e.seller, code, 4)
		want = append(want, vs...)
	}
	whole, pages := e.all(invoice.VariantFilter{Limit: 200})
	if pages != 1 || !sameSet(whole, want) {
		t.Fatalf("đọc một lần: %d trang, %d dòng, mong 1 trang %d dòng", pages, len(whole), len(want))
	}
	paged, pages := e.all(invoice.VariantFilter{Limit: 5})
	if pages != 3 || !slices.Equal(paged, whole) {
		t.Fatalf("đọc trang 5 dòng: %d trang, thứ tự %v; mong 3 trang, thứ tự %v", pages, paged, whole)
	}
	// Trang chẵn: 12 dòng, mỗi trang 4 thì trang cuối không còn con trỏ.
	if _, pages = e.all(invoice.VariantFilter{Limit: 4}); pages != 3 {
		t.Errorf("12 dòng, trang 4 dòng: đọc %d trang, mong 3", pages)
	}
	// Ghép dòng ở trang đầu sau khi đã đọc trang đầu: trang hai vẫn bắt đầu đúng chỗ.
	first, next := e.page(invoice.VariantFilter{Limit: 5})
	n := e.mustCreate("Áo sơ mi")
	e.mustMatch(n.ID, first[0].VariantID, whole[7])
	second, _ := e.page(invoice.VariantFilter{Limit: 5, Cursor: next})
	if len(second) != 5 || second[0].VariantID != whole[5] || second[2].NameID == nil || *second[2].NameID != n.ID {
		t.Fatalf("trang hai sau khi ghép: %+v", second)
	}
	if got, _ := e.all(invoice.VariantFilter{Q: "sku-1"}); !slices.Contains(got, want[0]) || slices.Contains(got, want[1]) {
		t.Errorf("tìm theo SKU bắt đầu bằng \"sku-1\": %v", got)
	}
	if got, _ := e.all(invoice.VariantFilter{Q: "ÁO THỬ"}); len(got) != len(want) {
		t.Errorf("tìm theo tên sản phẩm không dấu, hoa thường: %d dòng, mong %d", len(got), len(want))
	}
	if got, _ := e.all(invoice.VariantFilter{Q: "100%_"}); len(got) != 0 {
		t.Errorf("ký tự %% và _ trong ô tìm phải khớp nguyên chữ: %d dòng", len(got))
	}
	if got, _ := e.all(invoice.VariantFilter{NameID: &n.ID}); !sameSet(got, []uuid.UUID{first[0].VariantID, whole[7]}) {
		t.Errorf("lọc theo tên xuất hóa đơn: %v", got)
	}
}

// Tab Sản phẩm chưa ghép: chỉ dòng chưa ghép của người bán mặc định, mẫu chưa xóa; hủy ghép thì dòng quay lại tab.
func TestVariants_UnmatchedTab(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	_, vs := e.product(e.seller, "AO01", 3)
	gone, deleted := e.product(e.seller, "AO02", 2)
	e.product(e.partner, "DT01", 2)
	n := e.mustCreate("Áo sơ mi")
	e.mustMatch(n.ID, vs[0], vs[1], deleted[0])
	e.staff.ExecSQL(t, e.a, `UPDATE catalog.products SET deleted_at = now() WHERE id = $1`, gone)

	if ids, _ := e.all(invoice.VariantFilter{UnmatchedOnly: true}); !sameSet(ids, vs[2:]) {
		t.Fatalf("tab chưa ghép = %v, mong %v", ids, vs[2:])
	}
	if ids, _ := e.all(invoice.VariantFilter{}); !sameSet(ids, vs) {
		t.Fatalf("tab ghép = %v, mong %v (không có mẫu đã xóa, người bán khác)", ids, vs)
	}
	if all, un := e.counts(); all != 3 || un != 1 {
		t.Fatalf("đếm: tất cả %d, chưa ghép %d; mong 3, 1", all, un)
	}
	// Số đang ghép của tên không tính sản phẩm của mẫu đã xóa.
	if got := e.names(e.a, invoice.NameFilter{}); len(got) != 1 || got[0].MatchedCount != 2 {
		t.Errorf("số đang ghép của tên: %+v, mong 2", got)
	}
	items, _ := e.page(invoice.VariantFilter{})
	if v := items[len(items)-1]; v.Unit != "Chiếc" || v.Price != 150_000 || v.ProductCode != "AO01" || v.ProductName != "Áo thử" ||
		v.Color != "Đỏ" || v.CategoryName != "" {
		t.Errorf("dòng sản phẩm: %+v", v)
	}
	removed, err := e.unmatch(vs[0], vs[2], uuid.New())
	if err != nil || removed != 1 {
		t.Fatalf("hủy ghép một dòng đang ghép, một dòng chưa ghép, một mã lạ: gỡ %d, %v; mong 1", removed, err)
	}
	if ids, _ := e.all(invoice.VariantFilter{UnmatchedOnly: true}); !sameSet(ids, []uuid.UUID{vs[0], vs[2]}) {
		t.Errorf("tab chưa ghép sau khi hủy = %v", ids)
	}
	for _, n := range []int{0, invoice.MaxUnmatch + 1} {
		var field *invoice.SettingOutOfRangeError
		if _, err := e.unmatch(make([]uuid.UUID, n)...); !errors.As(err, &field) || field.Field != "variantIds" {
			t.Errorf("hủy ghép %d mã: %v, mong ErrSettingOutOfRange ô variantIds", n, err)
		}
	}
}
