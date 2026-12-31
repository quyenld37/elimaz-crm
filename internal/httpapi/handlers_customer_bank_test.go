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

// Quyền từng chiều: customer.write lưu qua đường của khách, cash.refunds.record lưu qua đường của hoàn tiền, đổi chéo → 403;
// xem số đầy đủ chỉ cash.refunds.record. Danh sách "Cần hoàn khách" kèm hồ sơ khách và tài khoản dạng che, không bao giờ
// có số đầy đủ. Xem số ghi một dòng audit không giá trị. Khách lạ → 404; số tài khoản sai dạng → 400.
func TestCustomerBankAccountAPI_PermissionsAndMasking(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	o := e.cancelledDepositOrder(t)
	ob, _ := e.openDebt()
	if ob["customerId"] != o.CustomerID.String() || ob["bankAccount"] != nil {
		t.Fatalf("chưa có tài khoản: %v", ob)
	}
	byCustomer := "/api/v1/customers/" + o.CustomerID.String() + "/bank-account"
	byRefund := "/api/v1/refund-obligations/customers/" + o.CustomerID.String() + "/bank-account"
	for _, c := range []struct {
		name, method, path, email, body string
		status                          int
	}{
		{"kế toán lưu qua đường của khách", http.MethodPut, byCustomer, m3Accounter, bankBodyA, http.StatusForbidden},
		{"CSKH lưu qua đường hoàn tiền", http.MethodPut, byRefund, bankCS, bankBodyA, http.StatusForbidden},
		{"CSKH xem số", http.MethodPost, byCustomer + "/reveal", bankCS, "", http.StatusForbidden},
		{"Kho lưu", http.MethodPut, byCustomer, m3Warehouse, bankBodyA, http.StatusForbidden},
		{"xem khi chưa có", http.MethodPost, byCustomer + "/reveal", m3Accounter, "", http.StatusNotFound},
		{"khách lạ", http.MethodPut, "/api/v1/customers/" + uuid.NewString() + "/bank-account", bankCS, bankBodyA, http.StatusNotFound},
		{"số sai dạng", http.MethodPut, byCustomer, bankCS, strings.Replace(bankBodyA, bankNumberA, "12ab", 1), http.StatusBadRequest},
	} {
		if code, b := e.send(c.method, c.path, c.email, c.body); code != c.status {
			t.Errorf("%s: %d %v, mong %d", c.name, code, b, c.status)
		}
	}
	code, saved := e.send(http.MethodPut, byCustomer, bankCS, bankBodyA)
	if code != http.StatusOK || saved["bankLast4"] != "5678" || saved["accountHolder"] != "NGUYEN THI LAN" ||
		saved["bankBin"] != "970436" || saved["bankName"] != "Vietcombank" || saved["savedAt"] == nil || saved["bankAccount"] != nil {
		t.Fatalf("CSKH lưu: %d %v", code, saved)
	}
	ob, raw := e.openDebt()
	acct, _ := ob["bankAccount"].(map[string]any)
	if acct["bankLast4"] != "5678" || acct["accountHolder"] != "NGUYEN THI LAN" || acct["bankName"] != "Vietcombank" {
		t.Errorf("danh sách kèm tài khoản: %v", ob)
	}
	if strings.Contains(raw, bankNumberA) || strings.Contains(fmt.Sprint(saved), bankNumberA) {
		t.Errorf("câu trả lời dạng che lộ số đầy đủ: %s %v", raw, saved)
	}
	code, full := e.send(http.MethodPost, byCustomer+"/reveal", m3Accounter, "")
	if code != http.StatusOK || full["bankAccount"] != bankNumberA || full["bankLast4"] != "5678" {
		t.Fatalf("kế toán xem số: %d", code)
	}
	if n, revealed := e.auditAfter("customer.bank_account.revealed", o.CustomerID.String(), "revealed"); n != 1 || revealed != "true" {
		t.Errorf("audit xem số: %d dòng, revealed %q", n, revealed)
	}
	if code, b := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyB); code != http.StatusOK || b["bankLast4"] != "9888" {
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

// Ghi đã trả bằng chuyển khoản chụp tài khoản đang lưu vào phiếu chi; khách đổi tài khoản sau đó thì phiếu cũ giữ nguyên,
// lần chuyển khoản sau chụp tài khoản mới. Tiền mặt, không gửi method: phiếu không có ảnh chụp, như trước. Audit của lần
// chi chỉ thêm mã dòng tài khoản.
func TestPaymentsAPI_RefundSnapshotsBankAccount(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	o := e.cancelledDepositOrder(t)
	ob, _ := e.openDebt()
	id, _ := ob["id"].(string)
	pay := "/api/v1/refund-obligations/" + id + "/payments"
	byRefund := "/api/v1/refund-obligations/customers/" + o.CustomerID.String() + "/bank-account"
	// Khách chưa có tài khoản: chuyển khoản vẫn ghi được, không có ảnh chụp.
	if code, b := e.send(http.MethodPost, pay, m3Accounter, `{"amount":10000,"reference":"Chuyển khoản","method":"transfer"}`); code != http.StatusOK {
		t.Fatalf("chuyển khoản khi chưa có tài khoản: %d %v", code, b)
	}
	if code, b := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyA); code != http.StatusOK {
		t.Fatalf("lưu tài khoản: %d %v", code, b)
	}
	for _, body := range []string{
		`{"amount":50000,"reference":"Chuyển khoản","method":"transfer"}`,
		`{"amount":30000,"reference":"Tiền mặt","method":"cash"}`,
		`{"amount":20000,"reference":"CK-HOAN"}`,
	} {
		if code, b := e.send(http.MethodPost, pay, m3Accounter, body); code != http.StatusOK {
			t.Fatalf("chi %s: %d %v", body, code, b)
		}
	}
	if code, b := e.send(http.MethodPut, byRefund, m3Accounter, bankBodyB); code != http.StatusOK {
		t.Fatalf("đổi tài khoản: %d %v", code, b)
	}
	code, got := e.send(http.MethodPost, pay, m3Accounter, `{"amount":90000,"reference":"Chuyển khoản","method":"transfer"}`)
	if code != http.StatusOK || got["status"] != "paid" || got["paidAmount"] != float64(200000) {
		t.Fatalf("chi nốt: %d %v", code, got)
	}
	for _, c := range []struct {
		amount int64
		last4  string
	}{{10000, ""}, {50000, "5678"}, {30000, ""}, {20000, ""}, {90000, "9888"}} {
		if n := e.snapshots(id, c.amount, c.last4); n != 1 {
			t.Errorf("phiếu chi %d với ảnh chụp %q: %d dòng, muốn 1", c.amount, c.last4, n)
		}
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
}
