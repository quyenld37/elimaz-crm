package catalog_test

import (
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
)

// Sửa, xóa thuộc tính và giá trị (PR SP-4).

func (e *catalogEnv) attribute(code string, values ...string) (catalog.Attribute, []catalog.AttributeValue) {
	e.t.Helper()
	var a catalog.Attribute
	var vs []catalog.AttributeValue
	e.must(func(tx pgx.Tx) error {
		var err error
		a, err = e.writer().CreateAttribute(e.t.Context(), tx, catalog.AttributeInput{Code: code, Name: "Thuộc tính " + code}, e.actor)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		vs = nil
		for _, s := range values {
			v, err := e.writer().AddAttributeValue(e.t.Context(), tx, a.ID, catalog.AttributeValueInput{Value: s}, e.actor)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			vs = append(vs, v)
		}
		return nil
	})
	return a, vs
}

func (e *catalogEnv) updateAttribute(id uuid.UUID, version int64, p catalog.AttributePatch) (catalog.Attribute, error) {
	var out catalog.Attribute
	err := e.app(func(tx pgx.Tx) error {
		var err error
		out, err = e.writer().UpdateAttribute(e.t.Context(), tx, id, version, p, e.actor)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *catalogEnv) updateValue(id uuid.UUID, version int64, p catalog.AttributeValuePatch) (catalog.AttributeValue, error) {
	var out catalog.AttributeValue
	err := e.app(func(tx pgx.Tx) error {
		var err error
		out, err = e.writer().UpdateAttributeValue(e.t.Context(), tx, id, version, p, e.actor)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *catalogEnv) deleteAttribute(id uuid.UUID, version int64) error {
	return e.app(func(tx pgx.Tx) error {
		return e.writer().DeleteAttribute(e.t.Context(), tx, id, version, e.actor)
	})
}

func (e *catalogEnv) deleteValue(id uuid.UUID, version int64) error {
	return e.app(func(tx pgx.Tx) error {
		return e.writer().DeleteAttributeValue(e.t.Context(), tx, id, version, e.actor)
	})
}

func (e *catalogEnv) addValue(attributeID uuid.UUID, value string) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := e.writer().AddAttributeValue(e.t.Context(), tx, attributeID, catalog.AttributeValueInput{Value: value}, e.actor)
		return err //nolint:wrapcheck // test
	})
}

// attributeByID đọc thuộc tính id qua ListAttributes; không có → Attribute rỗng.
func (e *catalogEnv) attributeByID(id uuid.UUID) catalog.Attribute {
	e.t.Helper()
	var all []catalog.Attribute
	e.must(func(tx pgx.Tx) error {
		var err error
		all, err = catalog.ListAttributes(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	for _, a := range all {
		if a.ID == id {
			return a
		}
	}
	return catalog.Attribute{}
}

// coloured tạo mẫu code có một biến thể cho mỗi cặp (màu, size).
func (e *catalogEnv) coloured(code string, options ...[2]string) catalog.Product {
	e.t.Helper()
	in := catalog.ProductInput{SellerID: e.seller, Code: code, Name: "Mẫu " + code}
	for i, o := range options {
		in.Variants = append(in.Variants, catalog.VariantInput{
			SKU: code + "-" + string(rune('A'+i)), Color: o[0], Size: o[1], Price: 1000,
		})
	}
	return e.mustCreate(in)
}

// orderLineSQL chèn kho, khách, đơn và một dòng đơn trong một câu ($1 tenant, $2 người bán, $3 biến thể, $4 tên).
const orderLineSQL = `WITH w AS (
	INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name) VALUES ($1, $2, 'KSP4', 'Kho')
	RETURNING id
), c AS (
	INSERT INTO customer.customers (id, tenant_id, root_id, full_name) VALUES ($1, $1, $1, 'Khách thử') RETURNING id
), o AS (
	INSERT INTO ord.orders (tenant_id, seller_id, code, customer_id, channel, idempotency_key, status, ship_address,
		subtotal, cod_amount, grand_total, warehouse_id)
	SELECT $1, $2, 'DH0000001', c.id, 'manual', gen_random_uuid(), 'confirmed', '{}', 0, 0, 0, w.id FROM w, c
	RETURNING id
)
INSERT INTO ord.order_items (tenant_id, seller_id, order_id, position, variant_id, sku_snapshot, name_snapshot,
	quantity, unit_price, net_amount)
SELECT $1, $2, o.id, 1, $3, 'SKU', $4, 1, 0, 0 FROM o`

// orderLine chèn (bằng chủ bảng) một đơn có một dòng của biến thể, tên chụp lại là name.
func (e *catalogEnv) orderLine(variantID uuid.UUID, name string) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, orderLineSQL, e.tenant, e.seller, variantID, name)
}

func (e *catalogEnv) link(p catalog.Product, values ...uuid.UUID) {
	e.t.Helper()
	if _, err := e.setClassification(p.ID, e.version(p.ID), catalog.Classification{AttributeValueIDs: values}); err != nil {
		e.t.Fatalf("gán giá trị: %v", err)
	}
}

func wantInUse(t *testing.T, what string, err error, products int) {
	t.Helper()
	inUse, ok := errors.AsType[*catalog.AttributeInUseError](err)
	if !ok || !errors.Is(err, catalog.ErrAttributeInUse) || inUse.Products != products {
		t.Errorf("%s: mong AttributeInUseError{Products: %d}, có %v", what, products, err)
	}
}

func TestRenameValue_UpdatesVariantsAndImages(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	color, vals := e.attribute("color", "Đỏ đô", "Đen")
	p := e.coloured("SP4A", [2]string{"Đỏ đô", "S"}, [2]string{"Đỏ đô", "M"}, [2]string{"Đen", "S"})
	img := e.mustAttach(p.ID, e.image(), ptr("Đỏ đô"))
	e.orderLine(p.Variants[0].ID, "Mẫu SP4A - Đỏ đô / S")
	before := e.version(p.ID)

	got, err := e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr(" Đỏ mận ")})
	if err != nil {
		t.Fatal(err)
	}
	if got.Value != "Đỏ mận" || got.Version != 2 || got.ProductCount != 1 || got.AttributeID != color.ID {
		t.Errorf("giá trị trả về: %+v", got)
	}
	after, err := e.get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []struct {
		color   string
		version int64
	}{{"Đỏ mận", 2}, {"Đỏ mận", 2}, {"Đen", 1}} {
		v := after.Variants[i]
		if v.Color != want.color || v.Version != want.version || v.SKU != p.Variants[i].SKU || v.Barcode != p.Variants[i].Barcode {
			t.Errorf("biến thể %d: %+v, mong màu %q version %d, SKU và mã vạch không đổi", i, v, want.color, want.version)
		}
	}
	if im := e.images(p.ID); len(im) != 1 || im[0].ID != img.ID || im[0].Color == nil || *im[0].Color != "Đỏ mận" {
		t.Errorf("ảnh gắn màu: %+v", im)
	}
	if vs := e.attributeByID(color.ID).Values; len(vs) != 2 || (vs[0].Value != "Đỏ mận" && vs[1].Value != "Đỏ mận") {
		t.Errorf("danh sách giá trị: %+v", vs)
	}
	if after.Version != before+1 {
		t.Errorf("version mẫu: mong %d, có %d", before+1, after.Version)
	}
	if n := e.count("SELECT count(*) FROM ord.order_items WHERE name_snapshot = 'Mẫu SP4A - Đỏ đô / S'"); n != 1 {
		t.Errorf("tên hàng trong đơn cũ phải giữ nguyên, có %d dòng", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'catalog.attribute.update_value'
		AND entity_id = $1 AND after->>'products' = '1'`, color.ID.String()); n != 1 {
		t.Errorf("mong 1 dòng audit có số sản phẩm, có %d", n)
	}
}

// Đổi tên size: chỉ biến thể mang size đó đổi, màu giữ nguyên.
func TestRenameValue_Size(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	_, vals := e.attribute("size", "S", "M")
	p := e.coloured("SP4S", [2]string{"Đen", "S"}, [2]string{"Đen", "M"})
	before := e.version(p.ID)

	got, err := e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr("Free")})
	if err != nil {
		t.Fatal(err)
	}
	if got.Value != "Free" || got.ProductCount != 1 {
		t.Errorf("giá trị trả về: %+v", got)
	}
	after, err := e.get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []string{"Free", "M"} {
		if v := after.Variants[i]; v.Size != want || v.Color != "Đen" {
			t.Errorf("biến thể %d: %+v, mong size %q màu Đen", i, v, want)
		}
	}
	if after.Version != before+1 {
		t.Errorf("version mẫu: mong %d, có %d", before+1, after.Version)
	}
}

func TestRenameValue_CollisionRollsBack(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	color, vals := e.attribute("color", "Đỏ đô")
	clean := e.coloured("SP4B", [2]string{"Đỏ đô", "S"})
	clash := e.coloured("SP4C", [2]string{"Đỏ đô", "S"}, [2]string{"Đỏ mận", "S"})
	if _, err := e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr("Đỏ mận")}); !errors.Is(err, catalog.ErrDuplicateOption) {
		t.Fatalf("mong ErrDuplicateOption, có %v", err)
	}
	for _, p := range []catalog.Product{clean, clash} {
		got, err := e.get(p.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Version != p.Version || got.Variants[0].Color != "Đỏ đô" || got.Variants[0].Version != 1 {
			t.Errorf("không dòng nào được đổi: %+v", got)
		}
	}
	if v := e.attributeByID(color.ID).Values[0]; v.Value != "Đỏ đô" || v.Version != 1 {
		t.Errorf("giá trị không được đổi: %+v", v)
	}
}

func TestRenameValue_DuplicateFold(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	color, vals := e.attribute("color", "đen")
	if _, err := e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr("Đen")}); err != nil {
		t.Fatalf("đổi hoa thường của chính nó phải được: %v", err)
	}
	if err := e.addValue(color.ID, "den"); !errors.Is(err, catalog.ErrAlreadyExists) {
		t.Errorf("thêm \"den\" khi có \"Đen\": mong ErrAlreadyExists, có %v", err)
	}
	if err := e.addValue(color.ID, "Đèn"); err != nil {
		t.Errorf("thêm \"Đèn\" khi có \"Đen\" (khác dấu) phải được: %v", err)
	}
	// Dữ liệu cũ: "Den" lọt vào trước khi so bằng Fold.
	var den uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO catalog.attribute_values (tenant_id, attribute_id, value)
			VALUES ($1, $2, 'Den') RETURNING id`, e.tenant, color.ID).Scan(&den)
	})
	if _, err := e.updateValue(den, 1, catalog.AttributeValuePatch{Value: ptr("đen")}); !errors.Is(err, catalog.ErrAlreadyExists) {
		t.Errorf("đổi \"Den\" thành \"đen\": mong ErrAlreadyExists, có %v", err)
	}
	// Chỉ đổi vị trí thì không so tên.
	if v, err := e.updateValue(den, 1, catalog.AttributeValuePatch{Position: ptr(5)}); err != nil || v.Position != 5 || v.Value != "Den" {
		t.Errorf("đổi vị trí: %+v, %v", v, err)
	}
	// Màu, size lưu ở biến thể tối đa 50 ký tự; ";" tách giá trị trong ô Excel.
	for name, s := range map[string]string{"quá 50 ký tự": strings.Repeat("a", 51), "có ;": "a;b", "rỗng": "  "} {
		if _, err := e.updateValue(den, 2, catalog.AttributeValuePatch{Value: ptr(s)}); !errors.Is(err, catalog.ErrInvalidInput) {
			t.Errorf("%s: mong ErrInvalidInput, có %v", name, err)
		}
	}
}

func TestDeleteValue_InUse(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	color, vals := e.attribute("color", "Đỏ", "Xanh", "Vàng", "Tím")
	red, green, yellow, unused := vals[0], vals[1], vals[2], vals[3]
	both := e.coloured("SP4D", [2]string{"Đỏ", "S"}) // vừa dòng nối vừa biến thể: tính một lần
	e.link(both, red.ID)
	linked := e.coloured("SP4E", [2]string{"Đen", "S"})
	e.link(linked, red.ID)
	e.coloured("SP4F", [2]string{"Xanh", "S"}) // màu chỉ có ở biến thể
	gone := e.coloured("SP4G", [2]string{"Đỏ", "S"}, [2]string{"Vàng", "S"})
	e.link(gone, red.ID, yellow.ID)
	if _, err := e.deleteProduct(gone.ID, e.version(gone.ID)); err != nil {
		t.Fatal(err)
	}

	got := e.attributeByID(color.ID)
	counts := map[uuid.UUID]int{}
	for _, v := range got.Values {
		counts[v.ID] = v.ProductCount
	}
	if got.ProductCount != 3 || counts[red.ID] != 2 || counts[green.ID] != 1 || counts[yellow.ID] != 0 || counts[unused.ID] != 0 {
		t.Errorf("productCount: thuộc tính %d, giá trị %v", got.ProductCount, counts)
	}
	wantInUse(t, "2 sản phẩm dùng", e.deleteValue(red.ID, 1), 2)
	wantInUse(t, "chỉ có ở biến thể", e.deleteValue(green.ID, 1), 1)
	for _, v := range []catalog.AttributeValue{yellow, unused} {
		if err := e.deleteValue(v.ID, 1); err != nil {
			t.Errorf("xóa %q (không sản phẩm chưa xóa nào dùng): %v", v.Value, err)
		}
	}
	if n := e.count("SELECT count(*) FROM catalog.attribute_values WHERE attribute_id = $1", color.ID); n != 2 {
		t.Errorf("còn %d giá trị, mong 2", n)
	}
	if n := e.count("SELECT count(*) FROM catalog.product_attribute_values WHERE attribute_value_id = $1", yellow.ID); n != 0 {
		t.Errorf("còn %d dòng nối của giá trị đã xóa", n)
	}
}

func TestDeleteAttribute(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	for _, code := range []string{"color", "size"} {
		a, _ := e.attribute(code)
		if err := e.deleteAttribute(a.ID, 1); !errors.Is(err, catalog.ErrAttributeProtected) {
			t.Errorf("xóa %s: mong ErrAttributeProtected, có %v", code, err)
		}
	}
	// Thuộc tính bắt buộc để lên kệ (0703) không xóa được dù chưa mẫu nào dùng; xóa một giá trị của nó thì được.
	shelf, shelfValues := e.attribute("kieu-dang", "Suông", "Ôm")
	e.staff.ExecSQL(t, e.tenant, "UPDATE catalog.attributes SET required_for_shelf = true WHERE id = $1", shelf.ID)
	if err := e.deleteAttribute(shelf.ID, 1); !errors.Is(err, catalog.ErrAttributeProtected) {
		t.Errorf("xóa thuộc tính bắt buộc để lên kệ: mong ErrAttributeProtected, có %v", err)
	}
	if n := e.count("SELECT count(*) FROM catalog.attributes WHERE id = $1", shelf.ID); n != 1 {
		t.Errorf("thuộc tính bắt buộc để lên kệ phải còn, có %d dòng", n)
	}
	if err := e.deleteValue(shelfValues[0].ID, 1); err != nil {
		t.Errorf("xóa một giá trị của thuộc tính bắt buộc: %v", err)
	}
	a, vals := e.attribute("chat-lieu", "Lụa", "Thun")
	p := e.coloured("SP4H", [2]string{"Đỏ", "S"})
	e.link(p, vals[0].ID, vals[1].ID)
	wantInUse(t, "thuộc tính đang dùng", e.deleteAttribute(a.ID, 1), 1)
	if _, err := e.deleteProduct(p.ID, e.version(p.ID)); err != nil {
		t.Fatal(err)
	}
	if err := e.deleteAttribute(a.ID, 1); err != nil {
		t.Fatalf("chỉ sản phẩm đã xóa dùng thì xóa được: %v", err)
	}
	if n := e.count("SELECT count(*) FROM catalog.attribute_values WHERE attribute_id = $1", a.ID); n != 0 {
		t.Errorf("còn %d giá trị", n)
	}
	if got := e.attributeByID(a.ID); got.ID != uuid.Nil {
		t.Errorf("thuộc tính còn trong danh sách: %+v", got)
	}
	if n := e.count("SELECT count(*) FROM identity.audit_logs WHERE action = 'catalog.attribute.delete'"); n != 1 {
		t.Errorf("mong 1 dòng audit xóa, có %d", n)
	}
}

func TestAttributeEdit_VersionConflict(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	a, vals := e.attribute("chat-lieu", "Lụa")
	got, err := e.updateAttribute(a.ID, 1, catalog.AttributePatch{Name: ptr("Vải"), Position: ptr(3)})
	if err != nil || got.Name != "Vải" || got.Position != 3 || got.Version != 2 || got.Code != "chat-lieu" || len(got.Values) != 1 {
		t.Fatalf("sửa thuộc tính: %+v, %v", got, err)
	}
	if _, err := e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr("Lụa tơ")}); err != nil {
		t.Fatal(err)
	}
	for name, c := range map[string]struct {
		err  error
		want error
	}{
		"sửa thuộc tính": {second(e.updateAttribute(a.ID, 1, catalog.AttributePatch{Name: ptr("x")})), catalog.ErrVersionConflict},
		"xóa thuộc tính": {e.deleteAttribute(a.ID, 1), catalog.ErrVersionConflict},
		"sửa giá trị":    {second(e.updateValue(vals[0].ID, 1, catalog.AttributeValuePatch{Value: ptr("x")})), catalog.ErrVersionConflict},
		"xóa giá trị":    {e.deleteValue(vals[0].ID, 1), catalog.ErrVersionConflict},
		"thuộc tính lạ":  {e.deleteAttribute(uuid.New(), 1), catalog.ErrNotFound},
		"giá trị lạ":     {e.deleteValue(uuid.New(), 1), catalog.ErrNotFound},
		"tên rỗng":       {second(e.updateAttribute(a.ID, 2, catalog.AttributePatch{Name: ptr(" ")})), catalog.ErrInvalidInput},
	} {
		if !errors.Is(c.err, c.want) {
			t.Errorf("%s: mong %v, có %v", name, c.want, c.err)
		}
	}
}

func second[T any](_ T, err error) error { return err }

// TestRenameValue_RaceWithUpdateVariant: đổi tên màu song song với sửa biến thể và gán phân loại của cùng mẫu
// (ADR-46 nhóm 4): không deadlock; một bên có thể thua vì version.
func TestRenameValue_RaceWithUpdateVariant(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	_, vals := e.attribute("color", "Màu 0")
	p := e.coloured("SP4I", [2]string{"Màu 0", "S"})
	other := e.coloured("SP4J", [2]string{"Màu 0", "S"})
	names := []string{"Màu 1", "Màu 0"}
	for i := range 10 {
		cur, err := e.get(p.ID)
		if err != nil {
			t.Fatal(err)
		}
		productVersion := e.version(other.ID)
		var errs [3]error
		var wg sync.WaitGroup
		wg.Add(3)
		go func() {
			defer wg.Done()
			_, errs[0] = e.updateValue(vals[0].ID, int64(i+1), catalog.AttributeValuePatch{Value: &names[i%2]})
		}()
		go func() {
			defer wg.Done()
			_, errs[1] = e.updateVariant(cur.Variants[0].ID, cur.Variants[0].Version, catalog.VariantPatch{Price: ptr(int64(2000 + i))})
		}()
		go func() {
			defer wg.Done()
			_, errs[2] = e.setClassification(other.ID, productVersion, catalog.Classification{AttributeValueIDs: []uuid.UUID{vals[0].ID}})
		}()
		wg.Wait()
		if errs[0] != nil {
			t.Fatalf("lượt %d, đổi tên: %v", i, errs[0])
		}
		for _, err := range errs[1:] {
			if err != nil && !errors.Is(err, catalog.ErrVersionConflict) {
				t.Fatalf("lượt %d: %v", i, err)
			}
		}
	}
}
