package httpapi

import (
	"bytes"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	invoicefake "elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/testkit"
)

// Phát hành, Cập nhật thông tin, tải tệp hóa đơn qua HTTP với hãng giả (plan hoa-don-dien-tu-may-chu, PR HD-4).

const (
	issueReader = "chi-xem-hoa-don@elimaz.test" // invoice.read, không có quyền xem SĐT
	issueMaker  = "chi-tao-hoa-don@elimaz.test" // invoice.draft.create, invoice.draft.delete
	issueOnly   = "chi-phat-hanh@elimaz.test"   // chỉ invoice.issue
	issuePass   = "mat-khau-hang-thu"           // mật khẩu hãng thử
	issuePhone  = "0907654321"                  // SĐT người mua thử
	issuePath   = invoicesPath + "/issue"
	refreshPath = invoicesPath + "/refresh"
	issueAudit  = `'invoice.issue', 'invoice.refresh'`
)

// invoiceIssueEnv là orderViewEnv có module hóa đơn nối hãng giả, khóa mã hóa k1 và worker chạy lệnh của module.
type invoiceIssueEnv struct {
	*orderViewEnv
	worker *queue.Worker
}

// newInvoiceIssueEnv: pháp nhân có tài khoản hãng đã kiểm (active), dòng Đơn hàng bật, tạo tay.
func newInvoiceIssueEnv(t *testing.T) *invoiceIssueEnv {
	t.Helper()
	e := &invoiceIssueEnv{orderViewEnv: newOrderViewEnv(t)}
	mod := einvModule(t, e.staff)
	deps := shipDeps(t, e.orderAPIEnv)
	deps.Invoice = mod.Service
	e.serveCash(deps)
	e.worker = queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "test/" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, mod.CommandHandlers()),
	})
	e.invoiceReady()
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		ent, err := invoice.GetEntity(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = mod.Service.SaveEntity(t.Context(), tx, e.shop.Tenant, ent.Version, invoice.EntityInput{
			Name: ent.Name, TaxCode: ent.TaxCode, Address: ent.Address, Active: true, Provider: invoicefake.Key,
			Username: "thu", Password: logging.Secret(issuePass), Series: "C26TEL",
		})
		return err //nolint:wrapcheck // test
	})
	e.drain()
	return e
}

func (e *invoiceIssueEnv) drain() {
	e.t.Helper()
	testkit.DrainDue(e.t, e.staff.Owner, e.worker)
}

// draft tạo một đơn đã giao và hóa đơn nháp của nó, người mua mang SĐT phone ("" là không có); trả mã hóa đơn.
func (e *invoiceIssueEnv) draft(phone string) string {
	e.t.Helper()
	orderID := e.order(viewSeller)
	e.deliver(orderID)
	inv := e.ok("tạo hóa đơn", viewSeller, http.MethodPost, invoicesPath, fmt.Sprintf(`{"orderId":%q}`, orderID), http.StatusOK)
	id := fmt.Sprint(inv["id"])
	e.staff.ExecSQL(e.t, e.shop.Tenant, `UPDATE invoice.invoices SET buyer_phone = $2 WHERE id = $1`, id, phone)
	return id
}

func idsBody(ids ...string) string { return `{"ids":["` + strings.Join(ids, `","`) + `"]}` }

// skipCode là mã bỏ qua duy nhất của một câu trả lời nhiều hóa đơn ("" khi không có đúng một dòng).
func skipCode(r map[string]any) string {
	skipped, _ := r["skipped"].([]any)
	if len(skipped) != 1 {
		return ""
	}
	one, _ := skipped[0].(map[string]any)
	return fmt.Sprint(one["code"])
}

// Bấm Phát hành trả 202, hóa đơn sang Đang phát hành; bấm lần nữa bị bỏ qua; lệnh chạy xong ra Đã phát hành có số và mã
// cơ quan thuế. Cập nhật thông tin trả 202. Tệp chỉ có khi đã phát hành. Audit ghi hai việc, không có SĐT người mua. Hãng
// không còn nhận tài khoản → 409 invoice_entity_inactive.
func TestInvoiceAPI_IssueFlow(t *testing.T) {
	t.Parallel()
	e := newInvoiceIssueEnv(t)
	id := e.draft(issuePhone)
	one := invoicesPath + "/" + id
	expect(t, "tệp của hóa đơn nháp", e.as(viewSeller, http.MethodGet, one+"/file", ""), http.StatusConflict, "invoice_not_issued")
	expect(t, "tệp của hóa đơn không có", e.as(viewSeller, http.MethodGet, invoicesPath+"/"+uuid.NewString()+"/file", ""), http.StatusNotFound, "not_found")

	r := e.ok("phát hành", viewSeller, http.MethodPost, issuePath, idsBody(id, uuid.NewString()), http.StatusAccepted)
	if r["done"] != float64(1) || skipCode(r) != "not_found" {
		t.Fatalf("phát hành: %v", r)
	}
	if got := e.ok("đang phát hành", viewSeller, http.MethodGet, one, "", http.StatusOK); got["status"] != "issuing" {
		t.Fatalf("sau khi bấm: %v", got["status"])
	}
	if r := e.ok("bấm lần nữa", viewSeller, http.MethodPost, issuePath, idsBody(id), http.StatusAccepted); r["done"] != float64(0) || skipCode(r) != "invoice_issued_locked" {
		t.Errorf("bấm lần nữa: %v", r)
	}
	e.drain()
	got := e.ok("đã phát hành", viewSeller, http.MethodGet, one, "", http.StatusOK)
	if got["status"] != "issued" || got["number"] != "00000001" || got["taxAuthCode"] == nil || got["issuedAt"] == nil {
		t.Fatalf("sau khi hãng cấp số: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1`, invoice.IssueKindName); n != 1 {
		t.Errorf("có %d lệnh phát hành, muốn 1", n)
	}
	if r := e.ok("cập nhật thông tin", viewSeller, http.MethodPost, refreshPath, idsBody(id), http.StatusAccepted); r["done"] != float64(1) {
		t.Errorf("cập nhật thông tin: %v", r)
	}
	e.drain()
	e.invoiceFile(one)
	if n := e.count(`SELECT count(DISTINCT action) FROM identity.audit_logs WHERE action IN (` + issueAudit + `)`); n != 2 {
		t.Errorf("audit có %d loại việc phát hành, muốn 2", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action IN (`+issueAudit+`)
		AND (coalesce(before::text, '') || coalesce(after::text, '')) LIKE $1`, "%"+issuePhone+"%"); n != 0 {
		t.Errorf("audit có %d dòng mang SĐT người mua", n)
	}
	if n := e.count(`SELECT count(*) FROM platform.jobs j WHERE j::text LIKE $1 OR j::text LIKE $2`, "%"+issuePhone+"%", "%"+issuePass+"%"); n != 0 {
		t.Errorf("việc nền có %d dòng mang SĐT người mua hoặc mật khẩu hãng", n)
	}

	other := e.draft("")
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE invoice.entities SET status = 'auth_failed'`)
	expect(t, "hãng không nhận tài khoản", e.as(viewSeller, http.MethodPost, issuePath, idsBody(other)), http.StatusConflict, "invoice_entity_inactive")
}

// invoiceFile: người đủ quyền tải được tệp PDF của hóa đơn đã phát hành ở đường one; người không có quyền xem SĐT bị 403
// khi hóa đơn có SĐT người mua, tải được khi hóa đơn không có SĐT.
func (e *invoiceIssueEnv) invoiceFile(one string) {
	t := e.t
	t.Helper()
	e.grantUser(issueReader, "invoice.read", "order.read")
	rec := e.as(viewSeller, http.MethodGet, one+"/file", "")
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" ||
		!strings.Contains(rec.Header().Get("Content-Disposition"), ".pdf") || !bytes.HasPrefix(rec.Body.Bytes(), []byte("%PDF")) {
		t.Fatalf("tải tệp: %d, %v, %d byte", rec.Code, rec.Header(), rec.Body.Len())
	}
	expect(t, "không có quyền xem SĐT", e.as(issueReader, http.MethodGet, one+"/file", ""), http.StatusForbidden, "forbidden")
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE invoice.invoices SET buyer_phone = '' WHERE id = $1`, strings.TrimPrefix(one, invoicesPath+"/"))
	if rec := e.as(issueReader, http.MethodGet, one+"/file", ""); rec.Code != http.StatusOK {
		t.Errorf("hóa đơn không có SĐT người mua: %d %s", rec.Code, rec.Body.String())
	}
}

// Quyền invoice.issue tách khỏi ba quyền của HD-3: người chỉ xem, người chỉ tạo và xóa nháp không phát hành, không cập
// nhật thông tin được; người chỉ có invoice.issue làm được cả hai nhưng không đọc danh sách, không tải tệp.
func TestInvoiceAPI_IssuePermissions(t *testing.T) {
	t.Parallel()
	e := newInvoiceIssueEnv(t)
	id := e.draft("")
	e.grantUser(issueReader, "invoice.read", "order.read")
	e.grantUser(issueMaker, "invoice.draft.create", "invoice.draft.delete", "order.read")
	e.grantUser(issueOnly, "invoice.issue")
	e.forbidden([]invoiceCall{
		{issueReader, http.MethodPost, issuePath, idsBody(id)},
		{issueReader, http.MethodPost, refreshPath, idsBody(id)},
		{issueMaker, http.MethodPost, issuePath, idsBody(id)},
		{issueMaker, http.MethodPost, refreshPath, idsBody(id)},
		{issueMaker, http.MethodGet, invoicesPath + "/" + id + "/file", ""},
		{issueOnly, http.MethodGet, invoicesPath, ""},
		{issueOnly, http.MethodGet, invoicesPath + "/" + id + "/file", ""},
		{issueOnly, http.MethodPost, invoicesPath + "/delete", idsBody(id)},
	})
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE kind IN ($1, $2)`, invoice.IssueKindName, invoice.LookupKindName); n != 0 {
		t.Fatalf("người không có quyền mà đã ghi %d lệnh", n)
	}
	if r := e.ok("chỉ có invoice.issue", issueOnly, http.MethodPost, issuePath, idsBody(id), http.StatusAccepted); r["done"] != float64(1) {
		t.Errorf("phát hành: %v", r)
	}
	if r := e.ok("cập nhật thông tin", issueOnly, http.MethodPost, refreshPath, idsBody(id), http.StatusAccepted); r["done"] != float64(1) {
		t.Errorf("cập nhật thông tin: %v", r)
	}
}
