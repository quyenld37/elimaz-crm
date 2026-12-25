package queries_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/queries"
)

// extraSeed: mẫu "Đầm" có hai biến thể (Đen S, Be M) và hai ảnh (ảnh đầu không màu, ảnh màu Be ở vị trí 2), tồn ở kho
// wh (Đen S 3, Be M −1 sau giữ 2) và ở kho other (Đen S 7); mẫu "Áo" không ảnh, không số dư.
type extraSeed struct {
	wh, other              uuid.UUID
	dress, shirt           uuid.UUID // mẫu
	black, beige, shirtV   uuid.UUID // biến thể
	firstImage, beigeImage uuid.UUID
}

func newExtraSeed(t *testing.T, c *countSeed) extraSeed {
	t.Helper()
	e := extraSeed{wh: c.seed.Warehouse("Kho A"), other: c.seed.Warehouse("Kho B"), black: c.dress, beige: c.dress2, shirtV: c.shirt}
	e.dress, e.shirt = c.productOf(t, c.dress), c.productOf(t, c.shirt)
	c.exec(t, "UPDATE catalog.variants SET color = 'Đen', size = 'S' WHERE id = $1", e.black)
	c.exec(t, "UPDATE catalog.variants SET color = 'Be', size = 'M' WHERE id = $1", e.beige)
	c.seed.Ledger(e.black, e.wh, "on_hand", 3, "import", c.at)
	c.seed.Ledger(e.beige, e.wh, "on_hand", 1, "import", c.at)
	c.seed.Ledger(e.beige, e.wh, "held", 2, "order", c.at)
	c.seed.Ledger(e.black, e.other, "on_hand", 7, "import", c.at)
	c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
		for _, img := range []struct {
			dst   *uuid.UUID
			color *string
			pos   int
		}{{&e.firstImage, nil, 1}, {&e.beigeImage, new("Be"), 2}} {
			f := filestest.Image(t, tx, c.tenant, "product_image")
			if err := tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position, color)
				VALUES ($1, $2, $3, $4, $5) RETURNING id`, c.tenant, e.dress, f, img.pos, img.color).Scan(img.dst); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	return e
}

// Ảnh và có thể bán của dòng bán chạy (Task 587): mức biến thể lấy ảnh cùng màu (Be → ảnh màu Be), không có ảnh cùng
// màu thì ảnh đầu (Đen); mức mẫu lấy ảnh đầu; có thể bán ở đúng kho của bộ lọc (kho khác không cộng; âm giữ nguyên; biến
// thể chưa có số dư 0), mức mẫu = cột available của ListProducts cùng kho; không kho → Available nil; mẫu không ảnh →
// Cover nil; khóa của người bán khác, tenant khác: không có trong kết quả.
func TestItemExtras(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	e := newExtraSeed(t, c)
	partnerV := c.seed.Variant(c.seed.Seller("NCC2", "partner"), "Áo đối tác", "PX-1")
	partnerKey := queries.ItemKey{ProductID: c.productOf(t, partnerV), VariantID: partnerV}
	keys := []queries.ItemKey{
		{ProductID: e.dress, VariantID: e.black},
		{ProductID: e.dress, VariantID: e.beige},
		{ProductID: e.dress},
		{ProductID: e.shirt, VariantID: e.shirtV},
		{ProductID: e.shirt},
		partnerKey,
	}
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.ItemExtras(t.Context(), tx, c.own, e.wh, keys)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(got) != 5 {
			t.Errorf("số khóa = %d, mong 5 (không có khóa của người bán khác): %v", len(got), got)
		}
		checkExtras(t, got, keys, []extraWant{{&e.firstImage, 3}, {&e.beigeImage, -1}, {&e.firstImage, 2}, {nil, 0}, {nil, 0}})
		checkExtrasMatchList(t, tx, c.own, e.wh, got)
		noWh, err := queries.ItemExtras(t.Context(), tx, c.own, uuid.Nil, keys[:1])
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if x := noWh[keys[0]]; x.Available != nil || x.Cover == nil {
			t.Errorf("không kho: %+v", x)
		}
		if empty, err := queries.ItemExtras(t.Context(), tx, c.own, e.wh, nil); err != nil || len(empty) != 0 {
			t.Errorf("không khóa: %v %v", empty, err)
		}
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		got, err := queries.ItemExtras(t.Context(), tx, c.own, e.wh, keys)
		if err == nil && len(got) != 0 {
			t.Errorf("tenant B thấy %v", got)
		}
		return err //nolint:wrapcheck // test
	})
}

// extraWant là ảnh (nil: không ảnh) và số có thể bán mong đợi của một khóa.
type extraWant struct {
	cover *uuid.UUID
	avail int64
}

func checkExtras(t *testing.T, got map[queries.ItemKey]queries.ItemExtra, keys []queries.ItemKey, want []extraWant) {
	t.Helper()
	for i, w := range want {
		x := got[keys[i]]
		if (w.cover == nil) != (x.Cover == nil) || (x.Cover != nil && x.Cover.ImageID != *w.cover) {
			t.Errorf("khóa %d: ảnh %+v, mong %v", i, x.Cover, w.cover)
		}
		if x.Available == nil || *x.Available != w.avail {
			t.Errorf("khóa %d: có thể bán %v, mong %d", i, x.Available, w.avail)
		}
	}
}

// checkExtrasMatchList: có thể bán mức mẫu = cột available của ListProducts cùng kho.
func checkExtrasMatchList(t *testing.T, tx pgx.Tx, seller, wh uuid.UUID, got map[queries.ItemKey]queries.ItemExtra) {
	t.Helper()
	rows, _, _, err := queries.ListProducts(t.Context(), tx, queries.ProductFilter{SellerID: seller, WarehouseID: wh, Limit: 100})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if x, ok := got[queries.ItemKey{ProductID: r.ProductID}]; ok && *x.Available != *r.Available {
			t.Errorf("mẫu %s: có thể bán %d ≠ cột available của danh sách %d", r.Name, *x.Available, *r.Available)
		}
	}
}

// Còn bán được theo size (Task 587, HV18): mỗi size của các biến thể đang bán một dòng, cộng mọi màu cùng size ở đúng
// kho (âm giữ nguyên, chưa có số dư 0), thứ tự theo vị trí nhỏ nhất của biến thể; biến thể ngừng bán không có; Colors là
// số màu của biến thể đang bán; mẫu không biến thể đang bán, mẫu của người bán khác: không có khóa; tenant khác rỗng.
func TestProductSizes(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	e := newExtraSeed(t, c)
	// Thêm Be S (2 ở kho A) đứng sau: size S = Đen S 3 + Be S 2 = 5; Đen L ngừng bán (không có size L).
	beigeS := c.seed.Variant(c.own, "Đầm", "D-BS")
	c.exec(t, "UPDATE catalog.variants SET color = 'Be', size = 'S' WHERE id = $1", beigeS)
	c.seed.Ledger(beigeS, e.wh, "on_hand", 2, "import", c.at)
	blackL := c.seed.Variant(c.own, "Đầm", "D-DL")
	c.exec(t, "UPDATE catalog.variants SET color = 'Đen', size = 'L', status = 'discontinued' WHERE id = $1", blackL)
	c.seed.Ledger(blackL, e.wh, "on_hand", 9, "import", c.at)
	c.exec(t, "UPDATE catalog.variants SET status = 'discontinued' WHERE id = $1", e.shirtV)
	partnerV := c.seed.Variant(c.seed.Seller("NCC2", "partner"), "Áo đối tác", "PX-1")
	ids := []uuid.UUID{e.dress, e.shirt, c.productOf(t, partnerV)}
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		got, err := queries.ProductSizes(t.Context(), tx, c.own, e.wh, ids)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		d, ok := got[e.dress]
		want := []queries.SizeStock{{Size: "S", Available: 5}, {Size: "M", Available: -1}}
		if !ok || d.Colors != 2 || len(d.Sizes) != len(want) {
			t.Fatalf("Đầm: %+v (mong 2 màu, %v)", d, want)
		}
		for i := range want {
			if d.Sizes[i] != want[i] {
				t.Errorf("size %d = %+v, mong %+v", i, d.Sizes[i], want[i])
			}
		}
		if len(got) != 1 {
			t.Errorf("có khóa ngoài Đầm: %v", got)
		}
		other, err := queries.ProductSizes(t.Context(), tx, c.own, e.other, ids[:1])
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if s := other[e.dress].Sizes; len(s) != 2 || s[0] != (queries.SizeStock{Size: "S", Available: 7}) || s[1].Available != 0 {
			t.Errorf("kho B: %+v", s)
		}
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		got, err := queries.ProductSizes(t.Context(), tx, c.own, e.wh, ids)
		if err == nil && len(got) != 0 {
			t.Errorf("tenant B thấy %v", got)
		}
		return err //nolint:wrapcheck // test
	})
}
