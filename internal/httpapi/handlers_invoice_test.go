package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice"
)

// Hóa đơn nháp qua HTTP (plan hoa-don-dien-tu-may-chu, PR HD-3).

const invoicesPath = "/api/v1/invoice/invoices"

// invoiceReady bật dòng Đơn hàng (tạo tay, không luật chặn) và chèn pháp nhân đã kết nối cho shop của e.
func (e *orderViewEnv) invoiceReady() {
	e.t.Helper()
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		if _, err := tx.Exec(ctx, `INSERT INTO invoice.entities (tenant_id, name, tax_code, address, provider, username, series, status)
			VALUES ($1, 'Hộ kinh doanh thử', '0100000001', '1 Phố Thử', 'fake', 'thu', 'C26TEL', 'active')`, e.shop.Tenant); err != nil {
			return err //nolint:wrapcheck // test
		}
		s := invoice.DefaultSettings()
		s.Orders, s.StartDay, s.Apply, s.Block = true, "2020-01-01", invoice.ApplyManual, invoice.BlockRules{}
		s.BuyerName, s.BuyerPhone = "CUSTOMER_NAME", "CUSTOMER_MOBILE"
		return invoice.PutSettings(ctx, tx, 0, s, e.seller)
	})
}

// Tạo tay cho đơn đã giao, tạo lần nữa trả cùng hóa đơn; danh sách, số trên tab, chi tiết kèm lịch sử, hóa đơn của đơn;
// lưu thông tin xuất hóa đơn dựng lại nháp; tạo lại; xóa. Đơn chưa giao → 409 invoice_order_not_delivered. Audit không có
// tên, SĐT người mua.
func TestInvoiceAPI_DraftFlow(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	e.invoiceReady()
	pending, orderID := e.order(viewSeller), e.order(viewSeller)
	e.deliver(orderID)
	body := func(id uuid.UUID) string { return fmt.Sprintf(`{"orderId":%q}`, id) }
	expect(t, "đơn chưa giao", e.as(viewSeller, http.MethodPost, invoicesPath, body(pending)), http.StatusConflict, "invoice_order_not_delivered")
	expect(t, "đơn không có", e.as(viewSeller, http.MethodPost, invoicesPath, body(uuid.New())), http.StatusNotFound, "not_found")

	inv := e.ok("tạo hóa đơn", viewSeller, http.MethodPost, invoicesPath, body(orderID), http.StatusOK)
	id := fmt.Sprint(inv["id"])
	lines, _ := inv["lines"].([]any)
	if inv["status"] != "draft" || inv["orderId"] != orderID.String() || inv["total"] != float64(100000) || len(lines) != 1 || inv["kind"] != "sale" {
		t.Fatalf("hóa đơn vừa tạo: %v", inv)
	}
	if again := e.ok("tạo lần nữa", viewSeller, http.MethodPost, invoicesPath, body(orderID), http.StatusOK); again["id"] != id {
		t.Errorf("tạo lần nữa ra hóa đơn khác: %v", again["id"])
	}
	if got := e.ids(viewSeller, invoicesPath+"?tab=draft"); len(got) != 1 || got[0] != id {
		t.Errorf("tab nháp: %v", got)
	}
	if got := e.ids(viewSeller, invoicesPath+"?tab=todo"); len(got) != 0 {
		t.Errorf("tab cần xử lý: %v", got)
	}
	if c := e.ok("số trên tab", viewSeller, http.MethodGet, invoicesPath+"/counts", "", http.StatusOK); c["all"] != float64(1) || c["draft"] != float64(1) || c["todo"] != float64(0) {
		t.Errorf("số trên tab: %v", c)
	}
	if got := e.ids(viewSeller, "/api/v1/orders/"+orderID.String()+"/invoices"); len(got) != 1 || got[0] != id {
		t.Errorf("hóa đơn của đơn: %v", got)
	}
	expect(t, "hóa đơn không có", e.as(viewSeller, http.MethodGet, invoicesPath+"/"+uuid.NewString(), ""), http.StatusNotFound, "not_found")

	e.invoiceBuyerFlow(orderID, id)
	ids := fmt.Sprintf(`{"ids":[%q,%q]}`, id, uuid.New())
	if r := e.ok("tạo lại", viewSeller, http.MethodPost, invoicesPath+"/rebuild", ids, http.StatusOK); r["done"] != float64(1) || len(r["skipped"].([]any)) != 1 { //nolint:forcetypeassert // test
		t.Errorf("tạo lại: %v", r)
	}
	if r := e.ok("xóa", viewSeller, http.MethodPost, invoicesPath+"/delete", ids, http.StatusOK); r["done"] != float64(1) {
		t.Errorf("xóa: %v", r)
	}
	if left := e.ids(viewSeller, invoicesPath); len(left) != 0 {
		t.Errorf("sau khi xóa còn %v", left)
	}
	expect(t, "quá 100 mã", e.as(viewSeller, http.MethodPost, invoicesPath+"/delete", `{"ids":[`+strings.TrimSuffix(strings.Repeat(`"`+uuid.NewString()+`",`, 101), ",")+`]}`),
		http.StatusBadRequest, "")
	e.invoiceAuditClean()
}

// invoiceBuyerFlow: thông tin xuất hóa đơn của đơn chưa điền là bản trống; mã số thuế sai → 422; lưu xong thì hóa đơn
// nháp id của đơn mang người mua mới và thêm một dòng lịch sử.
func (e *orderViewEnv) invoiceBuyerFlow(orderID uuid.UUID, id string) {
	t := e.t
	t.Helper()
	buyerPath := "/api/v1/orders/" + orderID.String() + "/invoice-buyer"
	if b := e.ok("chưa điền", viewSeller, http.MethodGet, buyerPath, "", http.StatusOK); b["wantsInvoice"] != false || b["kind"] != "company" {
		t.Errorf("thông tin xuất hóa đơn chưa điền: %v", b)
	}
	const buyer = `{"wantsInvoice":true,"kind":"company","name":"Công ty Thử","taxCode":%q,"address":"2 Phố Thử","receiver":"","phone":"0901234567","email":""}`
	expect(t, "mã số thuế sai", e.as(viewSeller, http.MethodPut, buyerPath, fmt.Sprintf(buyer, "123")), http.StatusUnprocessableEntity, "invoice_tax_code_invalid")
	e.ok("lưu người mua", viewSeller, http.MethodPut, buyerPath, fmt.Sprintf(buyer, "0100000002"), http.StatusOK)
	got := e.ok("chi tiết", viewSeller, http.MethodGet, invoicesPath+"/"+id, "", http.StatusOK)
	b, _ := got["buyer"].(map[string]any)
	events, _ := got["events"].([]any)
	if b["name"] != "Công ty Thử" || b["taxCode"] != "0100000002" || b["phone"] != "0901234567" || len(events) != 2 {
		t.Errorf("chi tiết sau khi lưu người mua: người mua %v, %d dòng lịch sử", b, len(events))
	}
}

// invoiceAuditClean: audit có đủ bốn việc của hóa đơn nháp và không dòng nào mang tên, SĐT, địa chỉ, mã số thuế người mua.
func (e *orderViewEnv) invoiceAuditClean() {
	t := e.t
	t.Helper()
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action LIKE 'invoice.%'
		AND (coalesce(before::text, '') || coalesce(after::text, '')) ~ '(Công ty Thử|0901234567|Phố Thử|0100000002)'`); n != 0 {
		t.Errorf("audit có %d dòng mang dữ liệu người mua", n)
	}
	if n := e.count(`SELECT count(DISTINCT action) FROM identity.audit_logs WHERE action IN
		('invoice.draft.create', 'invoice.order_buyer.update', 'invoice.draft.rebuild', 'invoice.draft.delete')`); n != 4 {
		t.Errorf("audit thiếu việc: có %d loại, muốn 4", n)
	}
}

// invoiceCall là một yêu cầu của email.
type invoiceCall struct{ email, method, path, body string }

// forbidden: mọi yêu cầu trong calls phải bị 403 forbidden.
func (e *orderViewEnv) forbidden(calls []invoiceCall) {
	e.t.Helper()
	for _, c := range calls {
		expect(e.t, c.email+" "+c.method+" "+c.path, e.as(c.email, c.method, c.path, c.body), http.StatusForbidden, "forbidden")
	}
}

// Ba quyền tách nhau: thiếu invoice.read không đọc được; có invoice.read không tạo, không xóa được; có
// invoice.draft.create không xóa được.
func TestInvoiceAPI_Permissions(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	e.invoiceReady()
	orderID := e.order(viewSeller)
	e.deliver(orderID)
	const reader, maker = "xem-hoa-don@elimaz.test", "tao-hoa-don@elimaz.test"
	e.grantUser(reader, "invoice.read", "order.read")
	e.grantUser(maker, "invoice.draft.create", "order.read")
	create := fmt.Sprintf(`{"orderId":%q}`, orderID)
	ids := fmt.Sprintf(`{"ids":[%q]}`, uuid.New())
	buyerPath := "/api/v1/orders/" + orderID.String() + "/invoice-buyer"
	denied := []invoiceCall{
		{maker, http.MethodGet, invoicesPath, ""},
		{maker, http.MethodGet, invoicesPath + "/counts", ""},
		{maker, http.MethodGet, invoicesPath + "/" + uuid.NewString(), ""},
		{maker, http.MethodGet, "/api/v1/orders/" + orderID.String() + "/invoices", ""},
		{maker, http.MethodPost, invoicesPath + "/delete", ids},
		{reader, http.MethodPost, invoicesPath, create},
		{reader, http.MethodPost, invoicesPath + "/rebuild", ids},
		{reader, http.MethodPost, invoicesPath + "/delete", ids},
		{reader, http.MethodGet, buyerPath, ""},
		{reader, http.MethodPut, buyerPath, `{"wantsInvoice":false,"kind":"person","name":"","taxCode":"","address":"","receiver":"","phone":"","email":""}`},
	}
	e.forbidden(denied)
	e.ok("người tạo tạo được", maker, http.MethodPost, invoicesPath, create, http.StatusOK)
	if got := e.ids(reader, invoicesPath); len(got) != 1 {
		t.Errorf("người xem thấy %d hóa đơn, muốn 1", len(got))
	}
}

// Tạo lại hóa đơn nháp của đơn không còn Thành công (không còn gì để xuất). Người chỉ có invoice.draft.create: hóa đơn
// còn nguyên, bỏ qua với invoice_order_not_delivered, không có audit xóa. Người có thêm invoice.draft.delete: hóa đơn bị
// xóa, audit thêm đúng một dòng invoice.draft.delete cùng dạng với lệnh Xóa.
func TestInvoiceAPI_RebuildDeletesOnlyWithDeletePermission(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	e.invoiceReady()
	orderID := e.order(viewSeller)
	e.deliver(orderID)
	const maker, remover = "tao-hoa-don@elimaz.test", "tao-xoa-hoa-don@elimaz.test"
	e.grantUser(maker, "invoice.draft.create", "order.read")
	e.grantUser(remover, "invoice.draft.create", "invoice.draft.delete", "order.read")
	inv := e.ok("tạo hóa đơn", maker, http.MethodPost, invoicesPath, fmt.Sprintf(`{"orderId":%q}`, orderID), http.StatusOK)
	// Đường ghi thật cần cả luồng hãng hoàn: đặt thẳng trạng thái đơn, lệnh Tạo lại chỉ đọc trạng thái này.
	e.set(orderID, "status", "returned")
	ids := fmt.Sprintf(`{"ids":[%q]}`, inv["id"])
	const deletes = `SELECT count(*) FROM identity.audit_logs WHERE action = 'invoice.draft.delete'`

	r := e.ok("tạo lại, không có quyền xóa", maker, http.MethodPost, invoicesPath+"/rebuild", ids, http.StatusOK)
	skipped, _ := r["skipped"].([]any)
	_, hasDeleted := r["deleted"]
	if r["done"] != float64(0) || hasDeleted || len(skipped) != 1 || !strings.Contains(fmt.Sprint(skipped[0]), "invoice_order_not_delivered") {
		t.Fatalf("tạo lại không có quyền xóa: %v", r)
	}
	if left := e.ids(viewSeller, invoicesPath); len(left) != 1 || e.count(deletes) != 0 {
		t.Fatalf("không có quyền xóa: còn %d hóa đơn, %d dòng audit xóa", len(left), e.count(deletes))
	}

	r = e.ok("tạo lại, có quyền xóa", remover, http.MethodPost, invoicesPath+"/rebuild", ids, http.StatusOK)
	if skipped, _ := r["skipped"].([]any); r["done"] != float64(1) || r["deleted"] != float64(1) || len(skipped) != 0 {
		t.Fatalf("tạo lại có quyền xóa: %v", r)
	}
	if left := e.ids(viewSeller, invoicesPath); len(left) != 0 {
		t.Errorf("có quyền xóa mà còn %d hóa đơn", len(left))
	}
	if n := e.count(deletes + ` AND after->>'done' = '1' AND after->>'requested' = '1'`); n != 1 || e.count(deletes) != 1 {
		t.Errorf("audit xóa: %d dòng đúng dạng trên %d dòng, muốn 1 trên 1", n, e.count(deletes))
	}
}
