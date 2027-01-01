package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Tài khoản ngân hàng nhận tiền hoàn của khách qua HTTP (migration 0916).

const (
	bankCS      = "cskh-tai-khoan@elimaz.test"                      // chỉ có customer.write
	bankKeys    = "k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" // 32 byte 0 (base64), chỉ dùng trong test
	bankNumberA = "190312345678"
	bankNumberB = "0071000999888"
	bankBodyA   = `{"bankBin":"970436","bankName":"Vietcombank","bankAccount":"` + bankNumberA + `","accountHolder":"nguyen thi lan"}`
	bankBodyB   = `{"bankBin":"970407","bankName":"Techcombank","bankAccount":"` + bankNumberB + `","accountHolder":"TRAN VAN BINH"}`
)

func newBankEnv(t *testing.T) *m3Env {
	t.Helper()
	return newM3EnvWith(t, func(e *m3Env, d *Deps) {
		keys, err := fieldcrypt.ParseKeyring(logging.Secret(bankKeys))
		if err != nil {
			t.Fatal(err)
		}
		d.ChannelKeys, d.Events = keys, e.events
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, bankCS, "active"), []string{"customer.write"}, "all", "")
	})
}

// openDebt trả nghĩa vụ đang mở duy nhất của danh sách (kế toán đọc) và nguyên văn thân trả lời.
func (e *m3Env) openDebt() (map[string]any, string) {
	e.t.Helper()
	code, page := e.send(http.MethodGet, "/api/v1/refund-obligations?status=open", m3Accounter, "")
	items, _ := page["items"].([]any)
	if code != http.StatusOK || len(items) != 1 {
		e.t.Fatalf("danh sách mở: %d %v", code, page)
	}
	ob, _ := items[0].(map[string]any)
	return ob, fmt.Sprint(page)
}

// snapshots đếm phiếu chi hoàn số tiền amount (đồng, dương) của nghĩa vụ id mang ảnh chụp tài khoản có 4 số cuối last4;
// last4 rỗng: phiếu không có ảnh chụp.
func (e *m3Env) snapshots(id string, amount int64, last4 string) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM cash.payments
		WHERE refund_obligation_id = $1 AND amount = $2 AND coalesce(refund_account_last4, '') = $3
		  AND (refund_account_id IS NULL) = ($3 = '')`, id, -amount, last4)
}

// Quyền từng chiều: customer.write lưu qua đường của khách, cash.refunds.record lưu và xem số qua khoản hoàn đang mở, đổi
// chéo → 403. Không còn đường xem số theo mã khách: người ghi hoàn tiền chỉ chạm được khách của khoản hoàn có thật. Danh
// sách "Cần hoàn khách" kèm hồ sơ khách và tài khoản dạng che, không bao giờ có số đầy đủ. Xem số ghi một dòng audit không
// giá trị. Khách lạ, khoản hoàn lạ → 404; số tài khoản sai dạng → 400.
func TestCustomerBankAccountAPI_PermissionsAndMasking(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	o := e.cancelledDepositOrder(t)
	ob, _ := e.openDebt()
	if ob["customerId"] != o.CustomerID.String() || ob["bankAccount"] != nil {
		t.Fatalf("chưa có tài khoản: %v", ob)
	}
	id, _ := ob["id"].(string)
	byCustomer := "/api/v1/customers/" + o.CustomerID.String() + "/bank-account"
	byRefund := "/api/v1/refund-obligations/" + id + "/bank-account"
	strange := "/api/v1/refund-obligations/" + uuid.NewString() + "/bank-account"
	for _, c := range []struct {
		name, method, path, email, body string
		status                          int
	}{
		{"kế toán lưu qua đường của khách", http.MethodPut, byCustomer, m3Accounter, bankBodyA, http.StatusForbidden},
		{"CSKH lưu qua khoản hoàn", http.MethodPut, byRefund, bankCS, bankBodyA, http.StatusForbidden},
		{"CSKH xem số", http.MethodPost, byRefund + "/reveal", bankCS, "", http.StatusForbidden},
		{"Kho lưu", http.MethodPut, byCustomer, m3Warehouse, bankBodyA, http.StatusForbidden},
		{"xem khi chưa có", http.MethodPost, byRefund + "/reveal", m3Accounter, "", http.StatusNotFound},
		{"xem số theo mã khách: không có đường này", http.MethodPost, byCustomer + "/reveal", m3Accounter, "", http.StatusNotFound},
		{"khách lạ", http.MethodPut, "/api/v1/customers/" + uuid.NewString() + "/bank-account", bankCS, bankBodyA, http.StatusNotFound},
		{"khoản hoàn lạ, lưu", http.MethodPut, strange, m3Accounter, bankBodyA, http.StatusNotFound},
		{"khoản hoàn lạ, xem số", http.MethodPost, strange + "/reveal", m3Accounter, "", http.StatusNotFound},
		{"số sai dạng", http.MethodPut, byCustomer, bankCS, strings.Replace(bankBodyA, bankNumberA, "12ab", 1), http.StatusBadRequest},
	} {
		if code, b := e.send(c.method, c.path, c.email, c.body); code != c.status {
			t.Errorf("%s: %d %v, mong %d", c.name, code, b, c.status)
		}
	}
	code, saved := e.send(http.MethodPut, byCustomer, bankCS, bankBodyA)
	if code != http.StatusOK || saved["bankLast4"] != "5678" || saved["accountHolder"] != "NGUYEN THI LAN" || saved["id"] == nil ||
		saved["bankBin"] != "970436" || saved["bankName"] != "Vietcombank" || saved["savedAt"] == nil || saved["bankAccount"] != nil {
		t.Fatalf("CSKH lưu: %d %v", code, saved)
	}
	ob, raw := e.openDebt()
	acct, _ := ob["bankAccount"].(map[string]any)
	if acct["bankLast4"] != "5678" || acct["accountHolder"] != "NGUYEN THI LAN" || acct["bankName"] != "Vietcombank" || acct["id"] != saved["id"] {
		t.Errorf("danh sách kèm tài khoản: %v", ob)
	}
	if strings.Contains(raw, bankNumberA) || strings.Contains(fmt.Sprint(saved), bankNumberA) {
		t.Errorf("câu trả lời dạng che lộ số đầy đủ: %s %v", raw, saved)
	}
	code, full := e.send(http.MethodPost, byRefund+"/reveal", m3Accounter, "")
	if code != http.StatusOK || full["bankAccount"] != bankNumberA || full["bankLast4"] != "5678" {
		t.Fatalf("kế toán xem số: %d", code)
	}
	if n, revealed := e.auditAfter("customer.bank_account.revealed", o.CustomerID.String(), "revealed"); n != 1 || revealed != "true" {
		t.Errorf("audit xem số: %d dòng, revealed %q", n, revealed)
	}
	if code, b := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyB); code != http.StatusOK || b["bankLast4"] != "9888" || b["id"] == saved["id"] {
		t.Fatalf("kế toán thay tài khoản: %d %v", code, b)
	}
	if ob, _ := e.openDebt(); ob["bankAccount"].(map[string]any)["bankLast4"] != "9888" { //nolint:forcetypeassert // test
		t.Errorf("danh sách sau khi thay: %v", ob)
	}
	var leaked int
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM identity.audit_logs a
			WHERE row_to_json(a)::text ~ $1`, bankNumberA+"|"+bankNumberB+"|NGUYEN THI LAN|TRAN VAN BINH|combank").Scan(&leaked)
	})
	if leaked != 0 {
		t.Errorf("%d dòng audit lộ số tài khoản, chủ tài khoản hay ngân hàng", leaked)
	}
}

// Hồ sơ khách đọc tài khoản dạng che (customer.detail), cả khi khách không có khoản hoàn nào: chưa có → storable, không kèm
// tài khoản; có → 4 số cuối, không lộ số đầy đủ; hồ sơ đã xóa → không lưu được, không kèm tài khoản; khách lạ → 404; chỉ
// có customer.write → 403.
func TestGetCustomerBankAccount(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	o := e.cancelledDepositOrder(t)
	path := "/api/v1/customers/" + o.CustomerID.String() + "/bank-account"
	if code, b := e.send(http.MethodGet, path, m3Owner, ""); code != http.StatusOK || b["storable"] != true || b["bankAccount"] != nil {
		t.Fatalf("chưa có tài khoản: %d %v", code, b)
	}
	if code, b := e.send(http.MethodGet, path, bankCS, ""); code != http.StatusForbidden {
		t.Errorf("thiếu customer.detail: %d %v, mong 403", code, b)
	}
	strange := "/api/v1/customers/" + uuid.NewString() + "/bank-account"
	if code, b := e.send(http.MethodGet, strange, m3Owner, ""); code != http.StatusNotFound {
		t.Errorf("khách lạ: %d %v, mong 404", code, b)
	}
	code, saved := e.send(http.MethodPut, path, bankCS, bankBodyA)
	if code != http.StatusOK {
		t.Fatalf("lưu: %d %v", code, saved)
	}
	code, b := e.send(http.MethodGet, path, m3Owner, "")
	acct, _ := b["bankAccount"].(map[string]any)
	if code != http.StatusOK || acct["id"] != saved["id"] || acct["bankLast4"] != "5678" || acct["accountHolder"] != "NGUYEN THI LAN" {
		t.Errorf("đã có tài khoản: %d %v", code, b)
	}
	if strings.Contains(fmt.Sprint(b), bankNumberA) {
		t.Errorf("lộ số đầy đủ: %v", b)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET deleted_at = now() WHERE id = $1`, o.CustomerID)
	if code, b := e.send(http.MethodGet, path, m3Owner, ""); code != http.StatusOK || b["storable"] != false || b["bankAccount"] != nil {
		t.Errorf("hồ sơ đã xóa: %d %v", code, b)
	}
}

// Ghi đã trả bằng chuyển khoản chụp tài khoản đang lưu vào phiếu chi; khách đổi tài khoản sau đó thì phiếu cũ giữ nguyên,
// lần chuyển khoản sau chụp tài khoản mới. Người ghi phải gửi lại đúng mã bản tài khoản đã xem (bankAccountId): khách vừa
// thêm hay đổi tài khoản → 409 version_conflict, không ghi phiếu. Tiền mặt, không gửi method: phiếu không có ảnh chụp, như
// trước. Audit của lần chi chỉ thêm mã dòng tài khoản. Khoản đã đóng: không lưu, không xem số tài khoản qua nó nữa.
func TestPaymentsAPI_RefundSnapshotsBankAccount(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	e.cancelledDepositOrder(t)
	ob, _ := e.openDebt()
	id, _ := ob["id"].(string)
	pay := "/api/v1/refund-obligations/" + id + "/payments"
	byRefund := "/api/v1/refund-obligations/" + id + "/bank-account"
	transfer := func(amount int, account any) string {
		if account == nil {
			return fmt.Sprintf(`{"amount":%d,"reference":"Chuyển khoản","method":"transfer"}`, amount)
		}
		return fmt.Sprintf(`{"amount":%d,"reference":"Chuyển khoản","method":"transfer","bankAccountId":"%v"}`, amount, account)
	}
	conflict := func(what, body string) {
		t.Helper()
		if code, b := e.send(http.MethodPost, pay, m3Accounter, body); code != http.StatusConflict || b["error"] != "version_conflict" {
			t.Errorf("%s: %d %v, mong 409 version_conflict", what, code, b)
		}
	}
	// Khách chưa có tài khoản: chuyển khoản vẫn ghi được, không có ảnh chụp; gửi mã tài khoản lạ thì từ chối.
	conflict("gửi mã tài khoản khi khách chưa có", transfer(10000, uuid.NewString()))
	if code, b := e.send(http.MethodPost, pay, m3Accounter, transfer(10000, nil)); code != http.StatusOK {
		t.Fatalf("chuyển khoản khi chưa có tài khoản: %d %v", code, b)
	}
	code, a := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyA)
	if code != http.StatusOK {
		t.Fatalf("lưu tài khoản: %d %v", code, a)
	}
	// Màn còn thấy "chưa có tài khoản" mà khách vừa được thêm: không chép tài khoản người ghi chưa thấy.
	conflict("khách vừa có tài khoản", transfer(50000, nil))
	for _, body := range []string{
		transfer(50000, a["id"]),
		`{"amount":30000,"reference":"Tiền mặt","method":"cash"}`,
		`{"amount":20000,"reference":"CK-HOAN"}`,
	} {
		if code, b := e.send(http.MethodPost, pay, m3Accounter, body); code != http.StatusOK {
			t.Fatalf("chi %s: %d %v", body, code, b)
		}
	}
	code, b2 := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyB)
	if code != http.StatusOK {
		t.Fatalf("đổi tài khoản: %d %v", code, b2)
	}
	conflict("khách vừa đổi tài khoản", transfer(90000, a["id"]))
	code, got := e.send(http.MethodPost, pay, m3Accounter, transfer(90000, b2["id"]))
	if code != http.StatusOK || got["status"] != "paid" || got["paidAmount"] != float64(200000) {
		t.Fatalf("chi nốt: %d %v", code, got)
	}
	e.checkRefundSnapshots(id, byRefund)
}

// checkRefundSnapshots kiểm năm phiếu chi của TestPaymentsAPI_RefundSnapshotsBankAccount và việc khoản đã đóng không còn
// cho lưu, xem tài khoản.
func (e *m3Env) checkRefundSnapshots(id, byRefund string) {
	t := e.t
	t.Helper()
	for _, c := range []struct {
		amount int64
		last4  string
	}{{10000, ""}, {50000, "5678"}, {30000, ""}, {20000, ""}, {90000, "9888"}} {
		if n := e.snapshots(id, c.amount, c.last4); n != 1 {
			t.Errorf("phiếu chi %d với ảnh chụp %q: %d dòng, muốn 1", c.amount, c.last4, n)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM cash.payments WHERE refund_obligation_id = $1`, id); n != 5 {
		t.Errorf("lần bị từ chối không được ghi phiếu: %d phiếu, muốn 5", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM cash.payments p
		JOIN customer.customer_bank_accounts b ON b.id = p.refund_account_id
		WHERE p.refund_obligation_id = $1 AND b.bank_account_last4 = p.refund_account_last4
		  AND b.account_holder = p.refund_account_holder AND b.bank_bin = p.refund_bank_bin`, id); n != 2 {
		t.Errorf("ảnh chụp phải trỏ đúng dòng tài khoản lúc chuyển: %d, muốn 2", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
		WHERE action = 'cash.refund.pay' AND after->>'refund_account_id' IS NOT NULL`); n != 2 {
		t.Errorf("audit chi có mã dòng tài khoản: %d, muốn 2", n)
	}
	// Khoản đã chi đủ: tài khoản của khách không còn lưu hay xem được qua khoản này.
	for _, c := range []struct{ method, path, body string }{
		{http.MethodPut, byRefund, bankBodyA}, {http.MethodPost, byRefund + "/reveal", ""},
	} {
		if code, b := e.send(c.method, c.path, m3Accounter, c.body); code != http.StatusConflict || b["error"] != "invalid_transition" {
			t.Errorf("%s %s sau khi khoản đóng: %d %v, mong 409 invalid_transition", c.method, c.path, code, b)
		}
	}
}

// askMsg là một tin shop gửi (direction out) chèn thẳng vào hội thoại conv để thử nhắn xin tài khoản.
type askMsg struct {
	conv, kind, origin string
	status             any
	at, body           string
}

// say chèn các tin msgs trên Page page.
func (e *m3Env) say(page uuid.UUID, msgs ...askMsg) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		for _, m := range msgs {
			if _, err := tx.Exec(e.t.Context(), `INSERT INTO conversation.messages
				(tenant_id, conversation_id, channel_account_id, direction, kind, origin, body, send_status, sent_at)
				VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'out', $3, $4, $5, $6, $7::timestamptz)`,
				m.conv, page, m.kind, m.origin, m.body, m.status, m.at); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
}

// askChats tạo cho khách customerID một hội thoại hộp thư và một hội thoại comment trên Page page, trả mã của hai hội thoại.
func (e *m3Env) askChats(page, customerID uuid.UUID) (inbox, comment string) {
	e.t.Helper()
	ctx := e.t.Context()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		var post *string
		for _, c := range []struct {
			id        *string
			kind, ref string
		}{{&inbox, "inbox", "psid-hoan"}, {&comment, "comment", "post-hoan:psid-hoan"}} {
			if c.kind == "comment" {
				if err := tx.QueryRow(ctx, `INSERT INTO conversation.posts (tenant_id, channel_account_id, external_id, kind, snippet)
					VALUES (current_setting('app.tenant_id')::uuid, $1, 'post-hoan', 'post', 'Váy') RETURNING id::text`, page).Scan(&post); err != nil {
					return err //nolint:wrapcheck // test
				}
			}
			if err := tx.QueryRow(ctx, `INSERT INTO conversation.conversations
				(tenant_id, channel_account_id, customer_id, kind, external_thread_ref, post_id, last_message_at)
				VALUES (current_setting('app.tenant_id')::uuid, $1, $2, $3, $4, $5::uuid, now()) RETURNING id`,
				page, customerID, c.kind, c.ref, post).Scan(c.id); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	return inbox, comment
}

// debtOf trả nghĩa vụ duy nhất của đơn orderID như người email thấy ở danh sách.
func (e *m3Env) debtOf(email string, orderID uuid.UUID) map[string]any {
	e.t.Helper()
	code, list := e.send(http.MethodGet, "/api/v1/refund-obligations?orderId="+orderID.String(), email, "")
	items, _ := list["items"].([]any)
	if code != http.StatusOK || len(items) != 1 {
		e.t.Fatalf("danh sách của %s: %d %v", email, code, list)
	}
	ob, _ := items[0].(map[string]any)
	return ob
}

// Nhắn xin tài khoản trên danh sách "Cần hoàn khách": khoản đang mở chưa có tài khoản kèm cuộc chat hộp thư của khách
// (chỉ người đọc được Hộp chat) và mốc shop đã nhắn xin, đọc từ tin đã tới khách từ lúc khoản được ghi, có mã đơn và chữ
// "tài khoản". Ghi chú, tin đang chờ, tin cũ, tin thiếu mã đơn hay thiếu chữ "tài khoản", tin ở hội thoại comment không
// tính. Mốc đã nhắn thì người không đọc Hộp chat (kế toán) cũng thấy. Có tài khoản rồi thì thôi cả hai.
func TestRefundObligations_AccountAsk(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	o := e.cancelledDepositOrder(t)
	if ob, _ := e.openDebt(); ob["chat"] != nil || ob["accountAskedAt"] != nil {
		t.Fatalf("khách chưa có hội thoại: %v", ob)
	}
	page := e.staff.ChannelAccount(t, e.tenant, "facebook", "page-hoan", "Page hoàn")
	inbox, comment := e.askChats(page, o.CustomerID)
	ask := "Dạ shop hoàn tiền đơn " + strings.ToLower(o.Code) + " ạ. Chị gửi giúp shop số Tài Khoản nhé."
	e.say(page,
		askMsg{inbox, "note", "staff", nil, "2098-01-01T00:00:00Z", ask},
		askMsg{inbox, "message", "staff", "queued", "2098-01-02T00:00:00Z", ask},
		askMsg{inbox, "message", "staff", "failed", "2098-01-03T00:00:00Z", ask},
		askMsg{inbox, "message", "staff", "sent", "2020-01-01T00:00:00Z", ask},
		askMsg{inbox, "message", "staff", "sent", "2098-01-04T00:00:00Z", "Đơn " + o.Code + " shop đã hủy ạ"},
		askMsg{inbox, "message", "staff", "sent", "2098-01-05T00:00:00Z", "Chị gửi shop số tài khoản nhé"},
		askMsg{comment, "comment", "staff", "sent", "2098-01-06T00:00:00Z", ask},
	)
	ob := e.debtOf(m3Owner, o.ID)
	if chat, _ := ob["chat"].(map[string]any); chat["id"] != inbox || ob["accountAskedAt"] != nil {
		t.Fatalf("có hội thoại, chưa nhắn xin: %v", ob)
	}
	if ob := e.debtOf(m3Accounter, o.ID); ob["chat"] != nil || ob["accountAskedAt"] != nil {
		t.Errorf("người không đọc Hộp chat thấy cuộc chat: %v", ob)
	}
	e.say(page,
		askMsg{inbox, "message", "staff", "sent", "2099-01-01T00:00:00Z", ask},
		askMsg{inbox, "message", "page_external", nil, "2099-01-02T00:00:00Z", ask},
	)
	for _, email := range []string{m3Owner, m3Accounter} {
		if ob := e.debtOf(email, o.ID); ob["accountAskedAt"] != "2099-01-02T00:00:00Z" {
			t.Errorf("%s: mốc đã nhắn xin %v, mong tin gần nhất 2099-01-02", email, ob["accountAskedAt"])
		}
	}
	if code, b := e.send(http.MethodPut, "/api/v1/customers/"+o.CustomerID.String()+"/bank-account", bankCS, bankBodyA); code != http.StatusOK {
		t.Fatalf("lưu tài khoản: %d %v", code, b)
	}
	if ob := e.debtOf(m3Owner, o.ID); ob["chat"] != nil || ob["accountAskedAt"] != nil || ob["bankAccount"] == nil {
		t.Errorf("đã có tài khoản mà còn mời nhắn xin: %v", ob)
	}
}
