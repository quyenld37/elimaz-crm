package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// pulled tải một giao dịch không mã đơn về qua "Tải giao dịch" rồi trả dòng của nó trong danh sách.
func (e *orderAPIEnv) pulled(bank *opsBank, key string, amount int64, content string) map[string]any {
	e.t.Helper()
	id := uuid.NewString()
	bank.txns = []cash.Incoming{{ProviderTxnID: id, Amount: amount, OccurredAt: time.Now().UTC(), Content: logging.Text(content), BankRef: "FT" + key}}
	today := time.Now().In(vnZone()).Format(time.DateOnly)
	mustOK(e.t, "tải giao dịch", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/bank-transactions/pull", opsCashier, key,
		fmt.Sprintf(`{"from":%q,"to":%q}`, today, today)), http.StatusOK)
	page := mustOK(e.t, "đọc danh sách", serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/bank-transactions?tab=review&q="+id, opsCashier, "", ""), http.StatusOK)
	items, _ := page["items"].([]any)
	if len(items) != 1 {
		e.t.Fatalf("danh sách sau khi tải: %v", page)
	}
	row, _ := items[0].(map[string]any)
	return row
}

// paidRow đọc tab Đã thanh toán bằng người user, lọc theo mã giao dịch providerTxnID; đòi đúng một dòng và trả dòng đó.
func (e *orderAPIEnv) paidRow(user string, providerTxnID any) map[string]any {
	e.t.Helper()
	page := mustOK(e.t, "đọc tab Đã thanh toán", serveAs(e.srv, e.keys, http.MethodGet,
		fmt.Sprintf("/api/v1/bank-transactions?tab=paid&q=%v", providerTxnID), user, "", ""), http.StatusOK)
	items, _ := page["items"].([]any)
	if len(items) != 1 {
		e.t.Fatalf("tab Đã thanh toán không có đúng một dòng: %v", page)
	}
	row, _ := items[0].(map[string]any)
	return row
}

func txnAction(e *orderAPIEnv, email, key string, id any, action, body string) map[string]any {
	rec := serveAs(e.srv, e.keys, http.MethodPost, fmt.Sprintf("/api/v1/bank-transactions/%v/%s", id, action), email, key, body)
	out := decodeJSON(e.t, rec)
	out["_status"] = float64(rec.Code)
	return out
}

// Màn Xác nhận thanh toán: cần cash.payments.record; danh sách, số đếm, tình trạng nối không lộ số tài khoản; đóng một dòng
// cần ghi chú, version cũ → 409; audit không có nội dung chuyển khoản hay ghi chú.
func TestBankTransactions_HTTP(t *testing.T) {
	t.Parallel()
	e, bank := newPayOpsEnv(t)
	for _, path := range []string{"/api/v1/bank-transactions", "/api/v1/bank-transactions/counts", "/api/v1/payments/connection-status"} {
		expect(t, "không có cash.payments.record: "+path, serveAs(e.srv, e.keys, http.MethodGet, path, opsOwner, "", ""), http.StatusForbidden, "forbidden")
	}
	conn := serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/payments/connection-status", opsCashier, "", "")
	if body := conn.Body.String(); conn.Code != http.StatusOK || !strings.Contains(body, `"connected":true`) || strings.Contains(body, payAccountNo) ||
		strings.Contains(body, "sepay") {
		t.Errorf("tình trạng nối: %d %s", conn.Code, body)
	}
	// Mất kết nối: trả nguyên nhân cho băng, vẫn không có tên nhà cung cấp hay số tài khoản.
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE cash.payment_provider_accounts SET last_check_result = 'sepay_bank_inactive', lost_since = now()`)
	lost := serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/payments/connection-status", opsCashier, "", "")
	if body := lost.Body.String(); lost.Code != http.StatusOK || !strings.Contains(body, `"connected":false`) ||
		!strings.Contains(body, `"cause":"bank_inactive"`) || !strings.Contains(body, `"since":`) || strings.Contains(body, "sepay") ||
		strings.Contains(body, payAccountNo) {
		t.Errorf("tình trạng nối khi mất: %d %s", lost.Code, body)
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE cash.payment_provider_accounts SET last_check_result = 'ok', lost_since = NULL`)

	row := e.pulled(bank, "bt1", 70000, "khong co ma don")
	if row["state"] != "review" || row["reviewReason"] != "unmatched" || row["content"] != "khong co ma don" || row["amount"] != float64(70000) {
		t.Fatalf("dòng không khớp: %v", row)
	}
	counts := mustOK(t, "số đếm", serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/bank-transactions/counts", opsCashier, "", ""), http.StatusOK)
	if counts["all"] != float64(1) || counts["review"] != float64(1) || counts["paid"] != float64(0) || counts["waiting"] != float64(0) {
		t.Errorf("số đếm: %v", counts)
	}
	bankTxnResolveCases(t, e, row)
	bankTxnAttachAndExport(t, e, bank)
}

// bankTxnResolveCases: đóng dòng không khớp row qua HTTP: cấm, thiếu ghi chú, version cũ, cách đóng sai lý do, id lạ, rồi đóng
// được; audit không có nội dung chuyển khoản, ghi chú, số tài khoản.
func bankTxnResolveCases(t *testing.T, e *orderAPIEnv, row map[string]any) {
	t.Helper()
	id, version := row["id"], row["version"]
	expect(t, "không quyền", serveAs(e.srv, e.keys, http.MethodPost, fmt.Sprintf("/api/v1/bank-transactions/%v/resolve", id), opsOwner, "bt2",
		fmt.Sprintf(`{"resolution":"not_order_money","note":"tien nha chuyen nham","version":%v}`, version)), http.StatusForbidden, "forbidden")
	if got := txnAction(e, opsCashier, "bt3", id, "resolve", fmt.Sprintf(`{"resolution":"not_order_money","version":%v}`, version)); got["_status"] != float64(http.StatusUnprocessableEntity) || got["error"] != "invalid_input" {
		t.Errorf("thiếu ghi chú: %v", got)
	}
	if got := txnAction(e, opsCashier, "bt4", id, "resolve", `{"resolution":"not_order_money","note":"tien nha chuyen nham","version":99}`); got["_status"] != float64(http.StatusConflict) || got["error"] != "version_conflict" {
		t.Errorf("version cũ: %v", got)
	}
	if got := txnAction(e, opsCashier, "bt5", id, "resolve", fmt.Sprintf(`{"resolution":"waiting_more","version":%v}`, version)); got["_status"] != float64(http.StatusConflict) || got["error"] != "invalid_transition" {
		t.Errorf("cách đóng không hợp lý do: %v", got)
	}
	if got := txnAction(e, opsCashier, "bt6", uuid.NewString(), "resolve", `{"resolution":"duplicate","version":1}`); got["_status"] != float64(http.StatusNotFound) {
		t.Errorf("giao dịch lạ: %v", got)
	}
	done := txnAction(e, opsCashier, "bt7", id, "resolve", fmt.Sprintf(`{"resolution":"not_order_money","note":"tien nha chuyen nham","version":%v}`, version))
	if done["_status"] != float64(http.StatusOK) || done["state"] != "resolved" || done["resolution"] != "not_order_money" {
		t.Fatalf("đóng dòng: %v", done)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.bank_transaction.resolve' AND entity_id = $1::text
		AND strpos(audit_logs::text, 'khong co ma') = 0 AND strpos(audit_logs::text, 'chuyen nham') = 0
		AND strpos(audit_logs::text, $2) = 0`, id, payAccountNo); n != 1 {
		t.Errorf("%d dòng audit đóng giao dịch (không nội dung, không ghi chú), muốn 1", n)
	}
}

// bankTxnAttachAndExport: gắn vào đơn (đủ tiền thì đơn hết thu hộ, dòng đóng), đơn đã trả đủ thì từ chối; tệp xuất đủ dòng, audit
// chỉ có số dòng.
func bankTxnAttachAndExport(t *testing.T, e *orderAPIEnv, bank *opsBank) {
	t.Helper()
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("bt8", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)))
	row := e.pulled(bank, "bt9", 500000, "tra tien ao")
	got := txnAction(e, opsCashier, "bt10", row["id"], "attach", fmt.Sprintf(`{"orderId":%q,"version":%v}`, o["id"], row["version"]))
	if got["_status"] != float64(http.StatusOK) || got["state"] != "resolved" || got["resolution"] != "attached" || got["orderId"] != o["id"] {
		t.Fatalf("gắn vào đơn: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND prepaid_total = 500000 AND cod_amount = 0`, o["id"]); n != 1 {
		t.Error("gắn xong mà đơn chưa nhận tiền")
	}
	row = e.pulled(bank, "bt11", 10000, "them tien")
	if got := txnAction(e, opsCashier, "bt12", row["id"], "attach", fmt.Sprintf(`{"orderId":%q,"version":%v}`, o["id"], row["version"])); got["_status"] != float64(http.StatusConflict) || got["error"] != "order_already_paid" {
		t.Errorf("đơn đã trả đủ: %v", got)
	}

	// Tệp xuất: đủ dòng, có nội dung; audit chỉ có số dòng.
	exp := mustOK(t, "xuất", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/bank-transactions/export", opsCashier, "bt13", `{"tab":"all"}`), http.StatusOK)
	if csv, _ := exp["csv"].(string); exp["rows"] != float64(3) || !strings.Contains(csv, "tra tien ao") || !strings.Contains(csv, fmt.Sprint(o["code"])) {
		t.Errorf("tệp xuất: %v", exp)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.bank_transactions.export'
		AND strpos(audit_logs::text, 'tra tien ao') = 0`); n != 1 {
		t.Errorf("%d dòng audit xuất tệp, muốn 1", n)
	}
}

// Chuyển thiếu rồi chuyển nốt: dòng thiếu tự đóng (paid_later, không có người xác nhận), rời Cần xử lý; audit của hệ thống chỉ có
// mã, không nội dung chuyển khoản. Dòng thiếu còn treo trên đơn đã đủ tiền: chờ thêm, chuyển sang thu hộ → 409 order_already_paid.
func TestBankTransactions_AutoCloseUnderpaid(t *testing.T) {
	t.Parallel()
	e, bank := newPayOpsEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("ac1", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)))
	row := e.pulled(bank, "ac2", 200000, "tra truoc mot phan")
	short := txnAction(e, opsCashier, "ac3", row["id"], "attach", fmt.Sprintf(`{"orderId":%q,"version":%v}`, o["id"], row["version"]))
	if short["_status"] != float64(http.StatusOK) || short["state"] != "review" || short["reviewReason"] != "underpaid" {
		t.Fatalf("gắn khoản thiếu: %v", short)
	}
	row = e.pulled(bank, "ac4", 300000, "tra not")
	if got := txnAction(e, opsCashier, "ac5", row["id"], "attach", fmt.Sprintf(`{"orderId":%q,"version":%v}`, o["id"], row["version"])); got["_status"] != float64(http.StatusOK) || got["resolution"] != "attached" {
		t.Fatalf("gắn phần còn lại: %v", got)
	}
	closed := e.paidRow(opsCashier, short["providerTxnId"])
	if _, by := closed["confirmedBy"]; closed["state"] != "resolved" || closed["resolution"] != "paid_later" || by {
		t.Errorf("dòng thiếu sau khi đơn đủ tiền: %v", closed)
	}
	counts := mustOK(t, "số đếm", serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/bank-transactions/counts", opsCashier, "", ""), http.StatusOK)
	if counts["review"] != float64(0) || counts["paid"] != float64(2) {
		t.Errorf("số đếm sau khi tự đóng: %v", counts)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'cash.bank_transaction.auto_close' AND entity_id = $1::text
		AND actor_type = 'system' AND after ->> 'orderId' = $2::text AND strpos(audit_logs::text, 'tra truoc') = 0
		AND strpos(audit_logs::text, $3) = 0`, short["id"], o["id"], payAccountNo); n != 1 {
		t.Errorf("%d dòng audit tự đóng (có mã đơn, không nội dung), muốn 1", n)
	}
	if got := txnAction(e, opsCashier, "ac6", short["id"], "resolve", fmt.Sprintf(`{"resolution":"waiting_more","version":%v}`, short["version"])); got["_status"] != float64(http.StatusConflict) || got["error"] != "version_conflict" {
		t.Errorf("chờ thêm với version cũ sau khi tự đóng: %v", got)
	}

	// Dòng treo của bản cũ: còn ở Cần xử lý trên đơn đã đủ tiền.
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE cash.bank_transactions SET state = 'review', resolution = NULL, resolved_at = NULL WHERE id = $1`, short["id"])
	for key, call := range map[string][2]string{
		"ac7": {"resolve", fmt.Sprintf(`{"resolution":"waiting_more","version":%v}`, closed["version"])},
		"ac8": {"resolve", fmt.Sprintf(`{"resolution":"refund_opened","version":%v}`, closed["version"])},
		"ac9": {"convert-to-cod", fmt.Sprintf(`{"version":%v}`, closed["version"])},
	} {
		if got := txnAction(e, opsCashier, key, short["id"], call[0], call[1]); got["_status"] != float64(http.StatusConflict) || got["error"] != "order_already_paid" {
			t.Errorf("%s trên đơn đã đủ tiền: %v", call[0], got)
		}
	}
}
