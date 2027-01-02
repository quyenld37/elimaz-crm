package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Tách khóa quyền Sản phẩm, Kho hàng, Cài đặt (PR PQ-2; docs/plan/ky-thuat/phan-quyen-may-chu.md, "Khóa quyền mới").

// splitStockRoutes là phần Sản phẩm, Kho hàng, Cài đặt của bảng (khóa, operationId). Route dùng chung cho nhiều dòng giữ
// khóa kèm; khóa chính của chúng kiểm trong handler và có test riêng ở tệp này.
func splitStockRoutes() []splitRoute {
	return slices.Concat(splitCatalogRoutes(), []splitRoute{
		{"inventory.balance.read", "listBalances"},
		{"inventory.balance.read", "countBalances"},
		{"inventory.documents.read", "listStockDocuments"},
		{"inventory.documents.read", "listStockMoves"},
		{"inventory.documents.detail", "getStockDocument"},
		{"inventory.documents.detail", "getStockMove"},
		{"inventory.documents.create", "createStockDocument"},
		{"inventory.documents.create", "replaceStockDocumentLines"},
		{"inventory.documents.create", "cancelStockDocument"},
		{"inventory.documents.post", "postStockDocument"},
		{"inventory.documents.post", "editPostedStockDocument"},
		{"inventory.documents.delete", "deletePostedStockDocument"},
		{"inventory.move_lines.read", "listStockMoveLines"},
		{"inventory.stocktake.read", "listStocktakes"},
		{"inventory.stocktake.read", "getStocktake"},
		{"inventory.stocktake", "startStocktake"},
		{"inventory.stocktake.apply", "applyStocktake"},
		{"order.source.manage", "createTrafficSource"},
		{"order.source.manage", "updateTrafficSource"},
		{"order.settings.manage", "updateOrderSettings"},
		{"shop.settings.manage", "putShopProfile"},
		{"shop.settings.manage", "getWarehousePickup"},
		{"shop.settings.manage", "setWarehousePickup"},
		{"fulfillment.settings.manage", "listFeeRules"},
		{"fulfillment.settings.manage", "createFeeRule"},
		{"fulfillment.settings.manage", "updateFeeRule"},
		{"fulfillment.settings.manage", "deleteFeeRule"},
		{"print.templates.read", "listPrintTemplateHistory"},
		{"print.templates.read", "getPrintTemplateVersion"},
		{"print.templates.manage", "savePrintTemplate"},
	})
}

func splitCatalogRoutes() []splitRoute {
	return []splitRoute{
		{"catalog.read", "listProducts"},
		{"catalog.detail", "getProduct"},
		{"catalog.detail", "getProductClassification"},
		{"catalog.create", "createProduct"},
		{"catalog.manage", "updateProduct"},
		{"catalog.update", "addVariant"},
		{"catalog.update", "updateVariant"},
		{"catalog.update", "reorderProductVariants"},
		{"catalog.update", "reorderProductImages"},
		{"catalog.update", "setProductImageColor"},
		{"catalog.update", "getOriginalImageURL"},
		{"catalog.update", "setProductClassification"},
		{"catalog.update", "createTag"},
		{"catalog.delete", "deleteProduct"},
		{"catalog.delete", "restoreProduct"},
		{"catalog.delete", "listDeletedProducts"},
		{"catalog.image.upload", "attachProductImage"},
		{"catalog.image.delete", "deleteProductImage"},
		{"catalog.image.delete", "restoreProductImage"},
		{"catalog.attribute.manage", "createAttribute"},
		{"catalog.attribute.manage", "updateAttribute"},
		{"catalog.attribute.manage", "deleteAttribute"},
		{"catalog.attribute_value.manage", "addAttributeValue"},
		{"catalog.attribute_value.manage", "updateAttributeValue"},
		{"catalog.attribute_value.manage", "deleteAttributeValue"},
		{"catalog.brand.manage", "createBrand"},
		{"catalog.brand.manage", "updateBrand"},
		{"catalog.brand.manage", "deleteBrand"},
		{"catalog.log.read", "listProductHistory"},
		{"catalog.category.manage", "createCategory"},
		{"catalog.category.manage", "updateCategory"},
		{"catalog.category.manage", "archiveCategory"},
	}
}

// splitStockPairs là bảng cặp của migration 0832: khóa cũ → các khóa mới tách ra từ nó.
func splitStockPairs() map[string][]string {
	return map[string][]string{
		"catalog.read": {"catalog.detail"},
		"catalog.manage": {
			"catalog.create", "catalog.update", "catalog.status", "catalog.delete", "catalog.image.upload", "catalog.image.delete",
			"catalog.attribute.manage", "catalog.attribute_value.manage", "catalog.category.manage",
		},
		"inventory.read": {
			"inventory.balance.read", "inventory.documents.read", "inventory.documents.detail", "inventory.stocktake.read",
			"inventory.move_lines.read",
		},
		"inventory.documents.create": {"inventory.receipt.create", "inventory.supplier_return.create"},
		"inventory.documents.post": {
			"inventory.receipt.create", "inventory.supplier_return.create", "inventory.documents.update",
			"inventory.supplier_documents.update", "inventory.documents.note", "inventory.documents.delete",
			"inventory.move_lines.update", "inventory.move_lines.delete",
		},
		"order.settings.manage": {"order.source.manage"},
	}
}

// withSplit là perms thêm các khóa tách ra từ chúng: bộ quyền của một vai trò cũ sau migration 0832.
func withSplit(perms ...string) []string {
	out := slices.Clone(perms)
	for _, p := range perms {
		out = append(out, splitStockPairs()[p]...)
	}
	slices.Sort(out)
	return slices.Compact(out)
}

// Migration 0832: mỗi khóa cũ sinh đúng các khóa mới của bảng cặp, ở mọi shop; fulfillment.settings.manage không sinh khóa
// nào (0817 đã cấp shop.settings.manage); chạy lại không đổi gì. Vai trò cũ chỉ ghi sổ vẫn ghi sổ được phiếu của nhà cung
// cấp sau khi chạy.
func TestSplitKeys_StockMigrationKeepsAccess(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	pairs, otherPairs := splitStockPairs(), map[string][]string{"catalog.read": {"catalog.detail"}}
	pairs["fulfillment.settings.manage"] = nil
	other := e.staff.Tenant(t, "C")
	users, otherUsers := oldRoleUsers(t, e.staff, e.tenant, pairs), map[string]uuid.UUID{}
	otherUsers["catalog.read"] = e.staff.User(t, other, "cu-shop-c@elimaz.test", "active")
	e.staff.GrantOld(t, other, otherUsers["catalog.read"], []string{"catalog.read"}, "all", "")
	id, ver := e.supplierDraft("import", e.w1, e.variant(e.w1, 0))
	const oldPoster = "cu-inventory.documents.post@elimaz.test"
	expect(t, "trước migration", e.post(id, ver, oldPoster, "m1"), http.StatusForbidden, "forbidden")

	runSplitBackfill(t, e.staff, "0832_split_permissions_stock.sql")
	wantSplitKeys(t, e.staff, e.tenant, users, pairs)
	wantSplitKeys(t, e.staff, other, otherUsers, otherPairs)
	mustOK(t, "ghi sổ sau migration", e.post(id, ver, oldPoster, "m1"), http.StatusOK)
}

// Không cần database: tạo mẫu ở trạng thái khác draft cần catalog.status.
func TestCreateProductAllowed(t *testing.T) {
	t.Parallel()
	for _, status := range []catalog.ProductStatus{"", catalog.StatusDraft, catalog.StatusActive, catalog.StatusOutOfStock, catalog.StatusDiscontinued} {
		for _, perms := range [][]identity.Permission{{"catalog.create"}, {"catalog.create", "catalog.status"}} {
			u := identity.AuthUser{}
			for _, p := range perms {
				u.Grants = append(u.Grants, identity.Grant{Permission: p, Scope: identity.Scope{Type: identity.ScopeAll}})
			}
			err := createProductAllowed(u, status)
			want := len(perms) == 1 && status != "" && status != catalog.StatusDraft
			if (err != nil) != want || (err != nil && !errors.Is(err, errForbiddenTarget)) {
				t.Errorf("%v tạo mẫu trạng thái %q: lỗi %v, mong bị chặn: %v", perms, status, err, want)
			}
		}
	}
}

// Người chỉ có catalog.create tạo được mẫu Mới (draft hay bỏ trống trạng thái); trạng thái khác → 403, không mẫu nào được
// tạo; thêm catalog.status thì tạo được mẫu hết hàng (mẫu đang bán còn đòi đủ điều kiện lên kệ, SP-6).
func TestCreateProduct_StatusNeedsKey(t *testing.T) {
	t.Parallel()
	e := newCatalogAPIEnv(t)
	const creator, full = "chi-them@elimaz.test", "them-va-trang-thai@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, creator, "active"), []string{"catalog.create"}, "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, full, "active"), []string{"catalog.create", "catalog.status"}, "all", "")
	products := 0
	for i, c := range []struct {
		who, fields, status string // status rỗng: bị chặn
	}{
		{creator, `,"status":"draft"`, "draft"},
		{creator, ``, "draft"},
		{creator, `,"status":"active"`, ""},
		{creator, `,"status":"out_of_stock"`, ""},
		{creator, `,"status":"discontinued"`, ""},
		{full, `,"status":"out_of_stock"`, "out_of_stock"},
	} {
		rec := e.do(http.MethodPost, "/api/v1/catalog/products", c.who, fmt.Sprintf("cs-%d", i),
			fmt.Sprintf(`{"code":"TT%d","name":"Áo","variants":[]%s}`, i, c.fields))
		if c.status == "" {
			expect(t, c.who+c.fields, rec, http.StatusForbidden, "forbidden")
		} else {
			products++
			if got := mustOK(t, c.who+c.fields, rec, http.StatusCreated); got["status"] != c.status {
				t.Errorf("%s%s: trạng thái %v, mong %s", c.who, c.fields, got["status"], c.status)
			}
		}
		if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM catalog.products`); n != products {
			t.Fatalf("%s%s: có %d mẫu, mong %d", c.who, c.fields, n, products)
		}
	}
}

// Người chỉ có catalog.status đổi được trạng thái (kể cả khi thân gửi lại tên đang lưu), đổi tên → 403; người chỉ có
// catalog.update thì ngược lại; chỉ có khóa kèm catalog.manage → 403. Bị từ chối thì mẫu không đổi.
func TestUpdateProduct_StatusOnly(t *testing.T) {
	t.Parallel()
	e := newCatalogAPIEnv(t)
	path := fmt.Sprintf("/api/v1/catalog/products/%v", e.createDam01()["id"])
	const status, update, neither = "chi-trang-thai@elimaz.test", "chi-sua@elimaz.test", "chi-khoa-kem@elimaz.test"
	for email, perms := range map[string][]string{
		status: {"catalog.manage", "catalog.status"}, update: {"catalog.manage", "catalog.update"}, neither: {"catalog.manage"},
	} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), perms, "all", "")
	}
	version := 1
	for i, c := range []struct {
		name, who, fields string
		want              int
	}{
		{"chỉ trạng thái, đổi tên", status, `"name":"Đầm mới"`, http.StatusForbidden},
		{"chỉ trạng thái, đổi cả hai", status, `"name":"Đầm mới","status":"out_of_stock"`, http.StatusForbidden},
		{"chỉ trạng thái, bỏ bài viết", status, `"article":[]`, http.StatusForbidden},
		{"chỉ sửa, đổi trạng thái", update, `"status":"out_of_stock"`, http.StatusForbidden},
		{"chỉ khóa kèm", neither, `"status":"draft"`, http.StatusForbidden},
		{"chỉ trạng thái, gửi lại tên cũ", status, `"name":"Đầm lụa xòe","status":"out_of_stock"`, http.StatusOK},
		{"chỉ sửa, gửi lại trạng thái cũ", update, `"name":"Đầm mới","status":"out_of_stock"`, http.StatusOK},
	} {
		rec := e.do(http.MethodPatch, path, c.who, fmt.Sprintf("up-%d", i), fmt.Sprintf(`{"version":%d,%s}`, version, c.fields))
		if c.want == http.StatusForbidden {
			expect(t, c.name, rec, c.want, "forbidden")
			continue
		}
		got := mustOK(t, c.name, rec, c.want)
		if version++; got["version"] != float64(version) || got["status"] != "out_of_stock" {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

// supplierDocBody là thân createStockDocument của phiếu nhà cung cấp loại kind ở kho wh.
func supplierDocBody(kind string, wh uuid.UUID) string {
	return fmt.Sprintf(`{"warehouseId":%q,"kind":%q,"party":"supplier"}`, wh, kind)
}

// createDoc gửi createStockDocument bằng email.
func (e *invAPIEnv) createDoc(email, body string) *httptest.ResponseRecorder {
	return e.do(http.MethodPost, "/api/v1/inventory/documents", email, "cd-"+uuid.NewString(), body)
}

// supplierDraft: invManager lập phiếu nháp của nhà cung cấp loại kind ở kho wh, một dòng v × 2; trả (id, version).
func (e *invAPIEnv) supplierDraft(kind string, wh, v uuid.UUID) (string, int) {
	e.t.Helper()
	d := mustOK(e.t, "phiếu nhà cung cấp", e.createDoc(invManager, supplierDocBody(kind, wh)), http.StatusCreated)
	id := fmt.Sprint(d["id"])
	mustOK(e.t, "dòng phiếu nhà cung cấp", e.putLines(invManager, id, 1, v), http.StatusOK)
	return id, 2
}

// putLines thay dòng của phiếu nháp id bằng v × 2.
func (e *invAPIEnv) putLines(email, id string, version int, v uuid.UUID) *httptest.ResponseRecorder {
	return e.do(http.MethodPut, "/api/v1/inventory/documents/"+id+"/lines", email, "pl-"+uuid.NewString(),
		fmt.Sprintf(`{"version":%d,"lines":[{"variantId":%q,"quantity":2}]}`, version, v))
}

// wantDraftForbidden: email không ghi dòng, ghi sổ, hủy được phiếu nháp id; phiếu còn nguyên.
func (e *invAPIEnv) wantDraftForbidden(name, email, id string, version int, v uuid.UUID) {
	e.t.Helper()
	expect(e.t, name+", ghi dòng", e.putLines(email, id, version, v), http.StatusForbidden, "forbidden")
	expect(e.t, name+", ghi sổ", e.post(id, version, email, "wp-"+uuid.NewString()), http.StatusForbidden, "forbidden")
	expect(e.t, name+", hủy", e.do(http.MethodPost, "/api/v1/inventory/documents/"+id+"/cancel", email, "wc-"+uuid.NewString(),
		fmt.Sprintf(`{"version":%d}`, version)), http.StatusForbidden, "forbidden")
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM inventory.stock_documents
		WHERE id = $1 AND status = 'draft' AND version = $2`, id, version); n != 1 {
		e.t.Errorf("%s: phiếu đổi sau khi bị từ chối", name)
	}
}

// Người chỉ có inventory.receipt.create (cùng khóa kèm) lập, ghi sổ được phiếu nhập nhà cung cấp; phiếu trả nhà cung cấp
// → 403 ở mọi đường ghi; phiếu không phải của nhà cung cấp giữ luật cũ. Phiếu lập trước cột đối tác (party other mà có nhà
// cung cấp) vẫn là phiếu của nhà cung cấp.
func TestStockDocument_KeyByKind(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	const receiver, returner = "nhap-ncc@elimaz.test", "tra-ncc@elimaz.test"
	for email, key := range map[string]string{receiver: "inventory.receipt.create", returner: "inventory.supplier_return.create"} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"),
			[]string{"inventory.documents.create", "inventory.documents.post", key}, "warehouse", e.w1.String())
	}
	v := e.variant(e.w1, 10)
	receipt := mustOK(t, "lập phiếu nhập", e.createDoc(receiver, supplierDocBody("import", e.w1)), http.StatusCreated)
	id := fmt.Sprint(receipt["id"])
	mustOK(t, "ghi dòng phiếu nhập", e.putLines(receiver, id, 1, v), http.StatusOK)
	mustOK(t, "ghi sổ phiếu nhập", e.post(id, 2, receiver, "k1"), http.StatusOK)
	expect(t, "lập phiếu trả", e.createDoc(receiver, supplierDocBody("export", e.w1)), http.StatusForbidden, "forbidden")
	expect(t, "người trả lập phiếu nhập", e.createDoc(returner, supplierDocBody("import", e.w1)), http.StatusForbidden, "forbidden")
	mustOK(t, "phiếu xuất khác", e.createDoc(receiver, fmt.Sprintf(`{"warehouseId":%q,"kind":"export"}`, e.w1)), http.StatusCreated)

	back, ver := e.supplierDraft("export", e.w1, v)
	e.wantDraftForbidden("phiếu trả", receiver, back, ver, v)
	mustOK(t, "người trả ghi sổ phiếu trả", e.post(back, ver, returner, "k2"), http.StatusOK)

	s := mustOK(t, "createSupplier", e.do(http.MethodPost, "/api/v1/inventory/suppliers", invManager, "ncc", `{"name":"Xưởng cũ"}`),
		http.StatusCreated)
	old, ver := e.draft(invManager, "import", e.w1, fmt.Sprint(s["id"]), fmt.Sprintf(`[{"variantId":%q,"quantity":1}]`, v))
	e.staff.ExecSQL(t, e.tenant, `UPDATE inventory.stock_documents SET party = 'other' WHERE id = $1`, old)
	e.wantDraftForbidden("phiếu nhập cũ", returner, old, ver, v)
	if got := e.onHand(v, e.w1); got != 10 {
		t.Errorf("tồn %d, mong 10 (nhập 2, trả 2)", got)
	}
}

// Mọi khóa chỉ có hiệu lực ở kho w1 (kho của người này, ADR-50): phiếu nhà cung cấp ở kho w2 → 403 ở mọi đường ghi, kể cả sửa, xóa phiếu đã
// ghi sổ; kho lấy từ phiếu đang lưu.
func TestStockDocument_KeyAtOtherWarehouse(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	const keeper = "kho-1@elimaz.test"
	user := e.staff.User(t, e.tenant, keeper, "active")
	e.staff.Grant(t, e.tenant, user, withSplit("inventory.documents.create", "inventory.documents.post"), "warehouse", e.w1.String())
	v := e.variant(e.w1, 0)
	expect(t, "lập ở w2", e.createDoc(keeper, supplierDocBody("import", e.w2)), http.StatusForbidden, "forbidden")
	mustOK(t, "lập ở w1", e.createDoc(keeper, supplierDocBody("import", e.w1)), http.StatusCreated)
	id, ver := e.supplierDraft("import", e.w2, v)
	e.wantDraftForbidden("phiếu ở w2", keeper, id, ver, v)

	mustOK(t, "quản lý ghi sổ", e.post(id, ver, invManager, "o1"), http.StatusOK)
	lines := fmt.Sprintf(`[{"variantId":%q,"quantity":3}]`, v)
	expect(t, "sửa phiếu ở w2", e.editPosted(id, ver+1, keeper, "", lines), http.StatusForbidden, "forbidden")
	expect(t, "xóa phiếu ở w2", e.deletePosted(id, ver+1, keeper), http.StatusForbidden, "forbidden")
	if got := e.onHand(v, e.w2); got != 2 {
		t.Errorf("tồn %d, mong 2", got)
	}
}

// Sửa phiếu đã ghi sổ: người có mọi khóa trừ một → 403 đúng ở phần sửa của khóa đó, phiếu không đổi; phần khác vẫn sửa được.
func TestEditPosted_KeyByChange(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	a, b := e.variant(e.w1, 0), e.variant(e.w1, 0)
	line := func(v uuid.UUID, qty int) string { return fmt.Sprintf(`{"variantId":%q,"quantity":%d}`, v, qty) }
	both := line(a, 10) + "," + line(b, 10)
	id, ver := e.posted("import", e.w1, "["+both+"]")
	mustOK(t, "thành phiếu nhà cung cấp", e.editPosted(id, ver, invManager, "cũ", "["+both+"]"), http.StatusOK)
	ver++
	edit := func(who string, version int, party, note, lines string) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, "/api/v1/inventory/documents/"+id+"/posted", who, "ek-"+uuid.NewString(),
			fmt.Sprintf(`{"version":%d,"party":%q,"note":%q,"lines":[%s]}`, version, party, note, lines))
	}
	lacking := func(key string) string { return "thieu-" + key + "@elimaz.test" }
	for _, c := range []struct{ name, key, party, note, lines string }{
		{"phiếu nhà cung cấp", "inventory.supplier_documents.update", "supplier", "cũ", both},
		{"đổi sang đối tác khác", "inventory.documents.update", "other", "cũ", both},
		{"đổi ghi chú", "inventory.documents.note", "supplier", "mới", both},
		{"đổi số lượng", "inventory.move_lines.update", "supplier", "cũ", line(a, 11) + "," + line(b, 10)},
		{"bỏ dòng", "inventory.move_lines.delete", "supplier", "cũ", line(a, 10)},
	} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, lacking(c.key), "active"), allBut(identity.Permission(c.key)), "all", "")
		expect(t, c.name, edit(lacking(c.key), ver, c.party, c.note, c.lines), http.StatusForbidden, "forbidden")
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM inventory.stock_documents
		WHERE id = $1 AND version = $2 AND note = 'cũ' AND party = 'supplier'`, id, ver); n != 1 || e.onHand(a, e.w1) != 10 {
		t.Error("phiếu đổi sau các lần bị từ chối")
	}
	mustOK(t, "thiếu khóa ghi chú, đổi số lượng", edit(lacking("inventory.documents.note"), ver, "supplier", "cũ", line(a, 11)+","+line(b, 10)), http.StatusOK)
	mustOK(t, "thiếu khóa dòng, đổi ghi chú", edit(lacking("inventory.move_lines.update"), ver+1, "supplier", "mới", line(a, 11)+","+line(b, 10)), http.StatusOK)
}

// Đổi phiếu nhập, xuất khác thành phiếu của nhà cung cấp cũng là thêm phiếu nhà cung cấp: người có mọi khóa trừ khóa thêm
// của loại đó → 403, phiếu không đổi; thiếu khóa thêm của loại kia thì đổi được.
func TestEditPosted_ToSupplierNeedsCreateKey(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v := e.variant(e.w1, 10)
	lines := fmt.Sprintf(`[{"variantId":%q,"quantity":2}]`, v)
	const noReceipt, noReturn = "thieu-nhap@elimaz.test", "thieu-tra@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, noReceipt, "active"), allBut("inventory.receipt.create"), "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, noReturn, "active"), allBut("inventory.supplier_return.create"), "all", "")
	for _, c := range []struct{ kind, lacks, has string }{{"import", noReceipt, noReturn}, {"export", noReturn, noReceipt}} {
		id, ver := e.posted(c.kind, e.w1, lines)
		expect(t, c.kind+" thiếu khóa thêm", e.editPosted(id, ver, c.lacks, "", lines), http.StatusForbidden, "forbidden")
		if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM inventory.stock_documents
			WHERE id = $1 AND version = $2 AND party = 'other'`, id, ver); n != 1 {
			t.Errorf("%s: phiếu đổi sau khi bị từ chối", c.kind)
		}
		mustOK(t, c.kind+" có khóa thêm", e.editPosted(id, ver, c.has, "", lines), http.StatusOK)
		mustOK(t, c.kind+" đã là phiếu nhà cung cấp", e.editPosted(id, ver+1, c.lacks, "mới", lines), http.StatusOK)
	}
}

// Khóa xem kho tách theo dòng kiểm đúng kho: có ở w1 thì w2 → 403; danh sách không lọc kho
// chỉ có phiếu ở w1; mở phiếu của danh sách gộp ở w2 → 404 như không có.
func TestStockReads_KeyAtOtherWarehouse(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.grantStocktake()
	const reader = "xem-kho-1@elimaz.test"
	user := e.staff.User(t, e.tenant, reader, "active")
	e.staff.Grant(t, e.tenant, user, withSplit("inventory.read"), "warehouse", e.w1.String())
	v := e.variant(e.w1, 0)
	docs, takes := map[uuid.UUID]string{}, map[uuid.UUID]string{}
	for _, wh := range []uuid.UUID{e.w1, e.w2} {
		docs[wh], _ = e.posted("import", wh, fmt.Sprintf(`[{"variantId":%q,"quantity":2}]`, v))
		takes[wh] = fmt.Sprint(mustOK(t, "mở phiên kiểm", e.startStk(stkApply, wh, "st-"+wh.String()), http.StatusCreated)["id"])
	}
	get := func(path string) *httptest.ResponseRecorder {
		return e.do(http.MethodGet, "/api/v1/inventory/"+path, reader, "", "")
	}
	for name, path := range map[string]func(wh uuid.UUID) string{
		"tồn kho":              func(wh uuid.UUID) string { return "balances?warehouseId=" + wh.String() },
		"đếm tồn":              func(wh uuid.UUID) string { return "balances/counts?warehouseId=" + wh.String() },
		"danh sách phiếu":      func(wh uuid.UUID) string { return "documents?warehouseId=" + wh.String() },
		"một phiếu":            func(wh uuid.UUID) string { return "documents/" + docs[wh] },
		"danh sách gộp":        func(wh uuid.UUID) string { return "moves?warehouseId=" + wh.String() },
		"sản phẩm xuất nhập":   func(wh uuid.UUID) string { return "move-lines?warehouseId=" + wh.String() },
		"danh sách phiên kiểm": func(wh uuid.UUID) string { return "stocktakes?warehouseId=" + wh.String() },
		"một phiên kiểm":       func(wh uuid.UUID) string { return "stocktakes/" + takes[wh] },
	} {
		mustOK(t, name+" ở w1", get(path(e.w1)), http.StatusOK)
		expect(t, name+" ở w2", get(path(e.w2)), http.StatusForbidden, "forbidden")
	}
	mustOK(t, "một phiếu gộp ở w1", get("moves/doc:"+docs[e.w1]), http.StatusOK)
	expect(t, "một phiếu gộp ở w2", get("moves/doc:"+docs[e.w2]), http.StatusNotFound, "not_found")
	for _, path := range []string{"documents", "moves", "move-lines", "stocktakes"} {
		if items := listOf(t, mustOK(t, path, get(path), http.StatusOK), "items"); len(items) != 1 {
			t.Errorf("%s không lọc kho: %d dòng, mong 1 (kho w1)", path, len(items))
		}
	}
}
