package customer_test

import (
	"bytes"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Tài khoản ngân hàng nhận tiền hoàn của khách (migration 0916).

const (
	bankTestKeys = "k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" // 32 byte 0 (base64), chỉ dùng trong test
	bankNumberA  = "190312345678"
	bankNumberB  = "0071000999888"
)

func bankInput(number string) customer.BankAccountInput {
	return customer.BankAccountInput{BankBIN: "970436", BankName: "Vietcombank", Number: number, Holder: "  nguyen  thi lan "}
}

func newBankEnv(t *testing.T) *writeEnv {
	t.Helper()
	e := newWriteEnv(t)
	keys, err := fieldcrypt.ParseKeyring(logging.Secret(bankTestKeys))
	if err != nil {
		t.Fatal(err)
	}
	e.w.Keys = keys
	return e
}

func (e *writeEnv) saveBank(tenant, id uuid.UUID, in customer.BankAccountInput, now time.Time) (customer.BankAccount, error) {
	var b customer.BankAccount
	err := e.try(tenant, func(tx pgx.Tx) (err error) {
		b, err = e.w.SaveBankAccount(e.t.Context(), tx, id, in, e.actor, now)
		return err //nolint:wrapcheck // test
	})
	return b, err
}

func (e *writeEnv) revealBank(tenant, id uuid.UUID) (customer.BankAccount, string, error) {
	var b customer.BankAccount
	var number string
	err := e.try(tenant, func(tx pgx.Tx) (err error) {
		b, number, err = e.w.RevealBankAccount(e.t.Context(), tx, id, e.actor)
		return err //nolint:wrapcheck // test
	})
	return b, number, err
}

func (e *writeEnv) bankSlots(tenant uuid.UUID, ids ...uuid.UUID) map[uuid.UUID]customer.BankAccountSlot {
	e.t.Helper()
	var out map[uuid.UUID]customer.BankAccountSlot
	if err := e.try(tenant, func(tx pgx.Tx) (err error) {
		out, err = customer.BankAccountsOf(e.t.Context(), tx, ids)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("BankAccountsOf: %v", err)
	}
	return out
}

// Lưu rồi xem: câu trả lời và danh sách chỉ có 4 số cuối, chủ tài khoản viết hoa gọn khoảng trắng; database giữ bản mã
// (không có số thật); Reveal trả đúng số. Lưu lần hai thay tài khoản: còn đúng một dòng đang dùng, dòng cũ giữ lại.
func TestBankAccount_SaveReplaceReveal(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	first, err := e.saveBank(e.tenant, c.ID, bankInput(bankNumberA), e.now)
	if err != nil {
		t.Fatal(err)
	}
	if first.Last4 != "5678" || first.Holder != "NGUYEN THI LAN" || first.BankBIN != "970436" || first.BankName != "Vietcombank" ||
		!first.SavedAt.Equal(e.now) || first.SavedBy == nil || *first.SavedBy != e.actor.ID || first.CustomerID != c.ID {
		t.Fatalf("tài khoản vừa lưu = %#v", first)
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_bank_accounts
		WHERE position($1::bytea IN bank_account_enc) > 0 OR length(bank_account_enc) < 28`, []byte(bankNumberA)); n != 0 {
		t.Errorf("bản mã chứa số thật hoặc quá ngắn: %d dòng", n)
	}
	if _, number, err := e.revealBank(e.tenant, c.ID); err != nil || number != bankNumberA {
		t.Fatalf("Reveal = %q, %v; muốn số đã lưu", number, err)
	}
	later := e.now.Add(time.Hour)
	second, err := e.saveBank(e.tenant, c.ID, customer.BankAccountInput{
		BankBIN: "970407", BankName: "Techcombank", Number: bankNumberB, Holder: "TRAN VAN BINH",
	}, later)
	if err != nil {
		t.Fatal(err)
	}
	if second.ID == first.ID || second.Last4 != "9888" || second.Holder != "TRAN VAN BINH" {
		t.Fatalf("tài khoản thay = %#v", second)
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_bank_accounts WHERE customer_id = $1 AND replaced_at IS NULL`, c.ID); n != 1 {
		t.Errorf("số tài khoản đang dùng = %d, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_bank_accounts WHERE id = $1 AND replaced_at = $2`, first.ID, later); n != 1 {
		t.Errorf("dòng cũ phải còn và mang replaced_at: %d", n)
	}
	b, number, err := e.revealBank(e.tenant, c.ID)
	if err != nil || number != bankNumberB || b.ID != second.ID {
		t.Fatalf("Reveal sau khi thay = %q, %#v, %v", number, b, err)
	}
	slot := e.bankSlots(e.tenant, c.ID)[c.ID]
	if !slot.Storable || slot.RootID != c.ID || slot.Account == nil || slot.Account.ID != second.ID || slot.Account.Last4 != "9888" {
		t.Errorf("BankAccountsOf = %#v", slot)
	}
}

// Audit của lưu và xem chỉ có tên trường, mã dòng và {"revealed": true}: không số tài khoản, tên chủ tài khoản, tên ngân
// hàng. Kiểu nhập và kiểu che ghi log không ra giá trị.
func TestBankAccount_AuditAndLogCarryNoValues(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	b, err := e.saveBank(e.tenant, c.ID, bankInput(bankNumberA), e.now)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := e.revealBank(e.tenant, c.ID); err != nil {
		t.Fatal(err)
	}
	audit := e.auditText()
	for _, secret := range []string{bankNumberA, "NGUYEN THI LAN", "Vietcombank"} {
		if strings.Contains(audit, secret) {
			t.Errorf("audit lộ %q", secret)
		}
	}
	for _, want := range []string{"customer.bank_account.save", "customer.bank_account.revealed", `"revealed": true`, b.ID.String()} {
		if !strings.Contains(audit, want) && !strings.Contains(audit, strings.ReplaceAll(want, ": ", ":")) {
			t.Errorf("audit thiếu %q", want)
		}
	}
	var buf bytes.Buffer
	in := bankInput(bankNumberA)
	slog.New(slog.NewTextHandler(&buf, nil)).Info("thử", "in", in, "account", b)
	text := buf.String() + fmt.Sprintf("%v %s %+v", in, in, in)
	for _, secret := range []string{bankNumberA, "nguyen", "NGUYEN THI LAN"} {
		if strings.Contains(text, secret) {
			t.Errorf("log lộ %q: %s", secret, text)
		}
	}
}

// Từ chối: đầu vào sai → ErrInvalidInput; khách lạ, khách của tenant khác, khách đã xóa, hồ sơ "Khách lẻ" → ErrNotFound;
// Writer không có khóa → ErrKeysMissing. Không ca nào để lại dòng.
func TestBankAccount_Refusals(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	bad := []customer.BankAccountInput{
		{BankBIN: "97043", BankName: "Vietcombank", Number: bankNumberA, Holder: "LAN"},
		{BankBIN: "970436", BankName: "", Number: bankNumberA, Holder: "LAN"},
		{BankBIN: "970436", BankName: "Vietcombank", Number: "12345", Holder: "LAN"},
		{BankBIN: "970436", BankName: "Vietcombank", Number: "12345678901234567890", Holder: "LAN"},
		{BankBIN: "970436", BankName: "Vietcombank", Number: "1234 5678", Holder: "LAN"},
		{BankBIN: "970436", BankName: "Vietcombank", Number: bankNumberA, Holder: "   "},
		{BankBIN: "970436", BankName: "Vietcombank", Number: bankNumberA, Holder: strings.Repeat("A", 121)},
	}
	for i, in := range bad {
		if _, err := e.saveBank(e.tenant, c.ID, in, e.now); !errors.Is(err, customer.ErrInvalidInput) {
			t.Errorf("đầu vào sai #%d: %v, muốn ErrInvalidInput", i, err)
		}
	}
	if _, err := e.saveBank(e.tenant, uuid.New(), bankInput(bankNumberA), e.now); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách lạ: %v, muốn ErrNotFound", err)
	}
	if _, err := e.saveBank(e.other, c.ID, bankInput(bankNumberA), e.now); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách của tenant khác: %v, muốn ErrNotFound", err)
	}
	var walkIn customer.OrderCustomer
	e.inTx(func(tx pgx.Tx) (err error) {
		walkIn, err = e.w.FindOrCreateForOrder(e.t.Context(), tx, customer.OrderCustomerInput{WalkIn: true}, e.actor, e.now)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.saveBank(e.tenant, walkIn.CustomerID, bankInput(bankNumberA), e.now); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("hồ sơ Khách lẻ: %v, muốn ErrNotFound", err)
	}
	if slot := e.bankSlots(e.tenant, walkIn.CustomerID)[walkIn.CustomerID]; slot.Storable || slot.Account != nil {
		t.Errorf("hồ sơ Khách lẻ không được là chỗ lưu tài khoản: %#v", slot)
	}
	gone := e.create(customer.CreateInput{FullName: "Mai"})
	if _, err := e.deleteCustomer(e.tenant, gone.ID, gone.Version, e.now); err != nil {
		t.Fatal(err)
	}
	if _, err := e.saveBank(e.tenant, gone.ID, bankInput(bankNumberA), e.now); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách đã xóa: %v, muốn ErrNotFound", err)
	}
	noKeys := *e
	noKeys.w.Keys = nil
	if _, err := noKeys.saveBank(e.tenant, c.ID, bankInput(bankNumberA), e.now); !errors.Is(err, customer.ErrKeysMissing) {
		t.Errorf("không có khóa: %v, muốn ErrKeysMissing", err)
	}
	if _, _, err := e.revealBank(e.tenant, c.ID); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("xem khi chưa có tài khoản: %v, muốn ErrNotFound", err)
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_bank_accounts`); n != 0 {
		t.Errorf("các ca từ chối để lại %d dòng", n)
	}
}

// Tenant khác không đọc, không xem được tài khoản của tenant này (RLS).
func TestBankAccount_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	if _, err := e.saveBank(e.tenant, c.ID, bankInput(bankNumberA), e.now); err != nil {
		t.Fatal(err)
	}
	if slots := e.bankSlots(e.other, c.ID); len(slots) != 0 {
		t.Errorf("tenant khác thấy %#v", slots)
	}
	if _, _, err := e.revealBank(e.other, c.ID); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("tenant khác xem số: %v, muốn ErrNotFound", err)
	}
	if n := e.staff.CountIn(t, e.other, `SELECT count(*) FROM customer.customer_bank_accounts`); n != 0 {
		t.Errorf("RLS để tenant khác thấy %d dòng", n)
	}
}

// Hồ sơ đã gộp: tài khoản lưu và đọc ở gốc hiện tại. Lưu qua hồ sơ con → nằm ở gốc, hỏi bằng hồ sơ nào cũng ra; tài khoản
// hồ sơ con lưu trước khi gộp không hiện sau khi gộp (gốc quyết định).
func TestBankAccount_MergedProfilesUseRoot(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	root, child := e.create(customer.CreateInput{FullName: "Lan"}).ID, e.create(customer.CreateInput{FullName: "Lan 2"}).ID
	if _, err := e.saveBank(e.tenant, child, bankInput(bankNumberA), e.now); err != nil {
		t.Fatal(err)
	}
	e.mustMerge(root, child)
	for _, id := range []uuid.UUID{root, child} {
		if slot := e.bankSlots(e.tenant, id)[id]; slot.RootID != root || slot.Account != nil {
			t.Errorf("sau gộp, hỏi %s: %#v; muốn gốc %s, chưa có tài khoản", id, slot, root)
		}
	}
	saved, err := e.saveBank(e.tenant, child, bankInput(bankNumberB), e.now.Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if saved.CustomerID != root {
		t.Errorf("lưu qua hồ sơ con phải nằm ở gốc: %s", saved.CustomerID)
	}
	slots := e.bankSlots(e.tenant, root, child)
	for _, id := range []uuid.UUID{root, child} {
		if a := slots[id].Account; a == nil || a.ID != saved.ID {
			t.Errorf("hỏi %s: %#v, muốn tài khoản %s", id, a, saved.ID)
		}
	}
	if _, number, err := e.revealBank(e.tenant, root); err != nil || number != bankNumberB {
		t.Errorf("Reveal ở gốc = %q, %v", number, err)
	}
}

// LockBankAccount: chưa có → nil; có → tài khoản đang dùng dạng che; khách lạ → ErrNotFound. Xóa khách sau khi đã lưu:
// không khóa ra tài khoản, không xem được số (danh sách cũng đã ẩn tài khoản của hồ sơ đã xóa).
func TestLockBankAccount(t *testing.T) {
	t.Parallel()
	e := newBankEnv(t)
	c := e.create(customer.CreateInput{FullName: "Lan"})
	lock := func(id uuid.UUID) (*customer.BankAccount, error) {
		var b *customer.BankAccount
		err := e.try(e.tenant, func(tx pgx.Tx) (err error) {
			b, err = customer.LockBankAccount(e.t.Context(), tx, id)
			return err //nolint:wrapcheck // test
		})
		return b, err
	}
	if b, err := lock(c.ID); err != nil || b != nil {
		t.Fatalf("chưa có tài khoản: %#v, %v", b, err)
	}
	saved, err := e.saveBank(e.tenant, c.ID, bankInput(bankNumberA), e.now)
	if err != nil {
		t.Fatal(err)
	}
	if b, err := lock(c.ID); err != nil || b == nil || b.ID != saved.ID || b.Last4 != "5678" {
		t.Fatalf("có tài khoản: %#v, %v", b, err)
	}
	if _, err := lock(uuid.New()); !errors.Is(err, customer.ErrNotFound) {
		t.Errorf("khách lạ: %v, muốn ErrNotFound", err)
	}
	if _, err := e.deleteCustomer(e.tenant, c.ID, e.get(c.ID).Version, e.now); err != nil {
		t.Fatal(err)
	}
	if b, err := lock(c.ID); !errors.Is(err, customer.ErrNotFound) || b != nil {
		t.Errorf("khách đã xóa, khóa tài khoản: %#v, %v, muốn ErrNotFound", b, err)
	}
	if _, number, err := e.revealBank(e.tenant, c.ID); !errors.Is(err, customer.ErrNotFound) || number != "" {
		t.Errorf("khách đã xóa, xem số: %v, muốn ErrNotFound và không có số", err)
	}
	if slot := e.bankSlots(e.tenant, c.ID)[c.ID]; slot.Storable {
		t.Errorf("khách đã xóa không còn là chỗ lưu tài khoản: %#v", slot)
	}
}
