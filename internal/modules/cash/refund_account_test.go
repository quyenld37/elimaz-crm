package cash_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
)

// refundSnapshots đọc ảnh chụp tài khoản trên các phiếu chi hoàn của nghĩa vụ id, cũ trước; phiếu không có ảnh chụp là
// chuỗi rỗng.
func (e *payEnv) refundSnapshots(id uuid.UUID) []string {
	e.t.Helper()
	var out []string
	if err := e.app(func(tx pgx.Tx) error {
		rows, err := tx.Query(e.t.Context(), `SELECT coalesce(refund_account_id::text || '|' || refund_bank_bin || '|' ||
				refund_bank_name || '|' || refund_account_holder || '|' || refund_account_last4, '')
			FROM cash.payments WHERE refund_obligation_id = $1 ORDER BY id`, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

// Chi hoàn bằng chuyển khoản tới tài khoản của khách: phiếu chi giữ ảnh chụp (mã dòng, ngân hàng, chủ tài khoản, 4 số
// cuối) ngay trong câu INSERT; lần chi sau tới tài khoản khác không đổi phiếu trước; chi không kèm tài khoản (tiền mặt,
// khách chưa có tài khoản) để trống cả năm cột như trước. Thiếu trường → ErrInvalidInput, không ghi gì.
func TestRefund_PayToAccountKeepsSnapshot(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	payTo := func(amount int64, to cash.RefundAccount) error {
		return e.app(func(tx pgx.Tx) error {
			_, err := e.svc.PayRefundTo(e.t.Context(), tx, e.tenant, ob.ID, amount, "Chuyển khoản", to, e.actor())
			return err //nolint:wrapcheck // test
		})
	}
	first := cash.RefundAccount{AccountID: uuid.New(), BankBIN: "970436", BankName: "Vietcombank", Holder: "NGUYEN THI LAN", Last4: "5678"}
	second := cash.RefundAccount{AccountID: uuid.New(), BankBIN: "970407", BankName: "Techcombank", Holder: "TRAN VAN BINH", Last4: "9888"}
	if err := payTo(50000, cash.RefundAccount{AccountID: first.AccountID, BankBIN: "970436"}); !errors.Is(err, cash.ErrInvalidInput) {
		t.Fatalf("thiếu trường: %v, muốn ErrInvalidInput", err)
	}
	if err := payTo(50000, first); err != nil {
		t.Fatal(err)
	}
	if _, err := e.pay(ob.ID, 30000); err != nil {
		t.Fatal(err)
	}
	if err := payTo(120000, second); err != nil {
		t.Fatal(err)
	}
	line := func(a cash.RefundAccount) string {
		return strings.Join([]string{a.AccountID.String(), a.BankBIN, a.BankName, a.Holder, a.Last4}, "|")
	}
	got := e.refundSnapshots(ob.ID)
	want := []string{line(first), "", line(second)}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("ảnh chụp trên phiếu chi = %q, muốn %q", got, want)
	}
	obs := e.obligations(o.ID)
	if len(obs) != 1 || obs[0].Status != cash.RefundPaid || obs[0].PaidAmount != 200000 {
		t.Errorf("nghĩa vụ sau ba lần chi = %+v", obs)
	}
	if s := fmt.Sprintf("%v %s", first, first); strings.Contains(s, "LAN") || strings.Contains(s, "Vietcombank") {
		t.Errorf("RefundAccount in ra giá trị: %s", s)
	}
}

// Nghĩa vụ mang khách của đơn (để lớp HTTP gắn tài khoản trong một câu) và RefundCustomer trả đúng khách đó; nghĩa vụ lạ
// → ErrObligationNotFound.
func TestRefund_ObligationCarriesCustomer(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	if ob.CustomerID == nil || *ob.CustomerID != o.CustomerID {
		t.Fatalf("khách của nghĩa vụ = %v, muốn %s", ob.CustomerID, o.CustomerID)
	}
	var got uuid.UUID
	if err := e.app(func(tx pgx.Tx) (err error) {
		got, err = e.svc.RefundCustomer(e.t.Context(), tx, ob.ID)
		return err //nolint:wrapcheck // test
	}); err != nil || got != o.CustomerID {
		t.Fatalf("RefundCustomer = %s, %v; muốn %s", got, err, o.CustomerID)
	}
	err := e.app(func(tx pgx.Tx) error {
		_, err := e.svc.RefundCustomer(e.t.Context(), tx, uuid.New())
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, cash.ErrObligationNotFound) {
		t.Errorf("nghĩa vụ lạ: %v, muốn ErrObligationNotFound", err)
	}
}
