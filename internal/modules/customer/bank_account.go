package customer

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
)

// Tài khoản ngân hàng nhận tiền hoàn của khách (migration 0916). Mỗi khách (hồ sơ gốc) một tài khoản đang dùng; sửa là
// thay dòng mới, dòng cũ giữ lại cho phiếu chi đã ghi. Số tài khoản mã hóa bằng fieldcrypt, AAD gắn đúng bảng, cột, dòng;
// chỉ RevealBankAccount trả số đầy đủ, mọi đường khác trả 4 số cuối. Hồ sơ đã gộp: lưu và đọc ở gốc hiện tại của hồ sơ.

const (
	bankAccountTable  = "customer.customer_bank_accounts"
	bankAccountColumn = "bank_account_enc"
	maxBankTextRunes  = 120
)

var (
	bankBINPattern     = regexp.MustCompile(`^[0-9]{6}$`)
	bankAccountPattern = regexp.MustCompile(`^[0-9]{6,19}$`)
)

// ErrKeysMissing là lỗi khi chưa đặt khóa mã hóa trường (FIELD_ENC_KEYS) nên không lưu, không xem được số tài khoản.
var ErrKeysMissing = errors.New("customer: chưa có khóa mã hóa trường")

// BankAccountInput là tài khoản nhân viên nhập. Number là số tài khoản đầy đủ (6–19 chữ số). Ghi log luôn ra "[Redacted]".
type BankAccountInput struct {
	BankBIN, BankName, Number, Holder string
}

// String che giá trị để không lọt vào log hay lỗi.
func (BankAccountInput) String() string { return redacted }

// LogValue che toàn bộ.
func (BankAccountInput) LogValue() slog.Value { return slog.StringValue(redacted) }

// BankAccount là tài khoản dạng che: ngân hàng, 4 số cuối, chủ tài khoản. CustomerID là hồ sơ gốc giữ tài khoản.
type BankAccount struct {
	ID, CustomerID           uuid.UUID
	BankBIN, BankName, Last4 string
	Holder                   Name
	SavedAt                  time.Time
	SavedBy                  *uuid.UUID
}

// LogValue chỉ để lại mã dòng.
func (b BankAccount) LogValue() slog.Value { return slog.StringValue("bank_account:" + b.ID.String()) }

// BankAccountSlot là chỗ lưu tài khoản của một hồ sơ: RootID là hồ sơ gốc; Storable sai khi gốc đã xóa hay là hồ sơ
// "Khách lẻ" dùng chung; Account nil khi chưa lưu.
type BankAccountSlot struct {
	RootID   uuid.UUID
	Storable bool
	Account  *BankAccount
}

func bankAccountOf(r store.CustomerCustomerBankAccount) BankAccount {
	out := BankAccount{
		ID: r.ID, CustomerID: r.CustomerID, BankBIN: r.BankBin, BankName: r.BankName, Last4: r.BankAccountLast4,
		Holder: Name(r.AccountHolder), SavedAt: r.SavedAt,
	}
	if r.SavedBy.Valid {
		id := uuid.UUID(r.SavedBy.Bytes)
		out.SavedBy = &id
	}
	return out
}

// lockBankOwner khóa hồ sơ gốc của customerID (ADR-46 nhóm 5) và kiểm gốc còn lưu được tài khoản: đã xóa mềm hay là hồ
// sơ "Khách lẻ" → ErrNotFound (như lockOwner với hồ sơ đã xóa).
func lockBankOwner(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (tenantID, rootID uuid.UUID, err error) {
	root, err := lockRoot(ctx, tx, customerID)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	o, err := store.New(tx).BankAccountOwner(ctx, root.rootID)
	if err != nil {
		return uuid.Nil, uuid.Nil, fmt.Errorf("đọc hồ sơ giữ tài khoản: %w", err)
	}
	if !o.Storable {
		return uuid.Nil, uuid.Nil, ErrNotFound
	}
	return o.TenantID, root.rootID, nil
}

// SaveBankAccount lưu tài khoản nhận tiền hoàn cho khách customerID (ở hồ sơ gốc), thay tài khoản đang dùng nếu có.
// Mã ngân hàng 6 chữ số, số tài khoản 6–19 chữ số, tên ngân hàng và chủ tài khoản 1–120 ký tự (chủ tài khoản viết hoa;
// không buộc trùng tên khách: tài khoản người thân được phép) → sai là ErrInvalidInput. Hồ sơ không có, đã xóa hay là
// "Khách lẻ" → ErrNotFound. Ghi audit customer.bank_account.save (chỉ tên trường), báo hiệu customer.changed.
func (w Writer) SaveBankAccount(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, in BankAccountInput, a Actor,
	now time.Time,
) (BankAccount, error) {
	if err := w.check(); err != nil {
		return BankAccount{}, err
	}
	if w.Keys == nil {
		return BankAccount{}, ErrKeysMissing
	}
	in.BankName = strings.Join(strings.Fields(in.BankName), " ")
	in.Holder = strings.ToUpper(strings.Join(strings.Fields(in.Holder), " "))
	in.Number = strings.TrimSpace(in.Number)
	if !bankBINPattern.MatchString(in.BankBIN) || !bankAccountPattern.MatchString(in.Number) ||
		!validBankText(in.BankName) || !validBankText(in.Holder) {
		return BankAccount{}, ErrInvalidInput
	}
	tenantID, rootID, err := lockBankOwner(ctx, tx, customerID)
	if err != nil {
		return BankAccount{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return BankAccount{}, fmt.Errorf("sinh mã tài khoản: %w", err)
	}
	enc, kid, err := w.Keys.Seal([]byte(in.Number), bankAccountAAD(tenantID, id))
	if err != nil {
		return BankAccount{}, fmt.Errorf("mã hóa số tài khoản: %w", err)
	}
	q := store.New(tx)
	if err := q.ReplaceBankAccount(ctx, store.ReplaceBankAccountParams{Now: now, CustomerID: rootID}); err != nil {
		return BankAccount{}, fmt.Errorf("thay tài khoản cũ: %w", err)
	}
	row, err := q.InsertBankAccount(ctx, store.InsertBankAccountParams{
		ID: id, CustomerID: rootID, BankBin: in.BankBIN, BankName: in.BankName, BankAccountEnc: enc, BankAccountKid: kid,
		BankAccountLast4: in.Number[len(in.Number)-4:], AccountHolder: in.Holder, Now: now, SavedBy: a.createdBy(),
	})
	if err != nil {
		return BankAccount{}, fmt.Errorf("ghi tài khoản: %w", err)
	}
	after := fieldsAudit([]string{"bank_bin", "bank_account", "account_holder"})
	after["account_id"] = id.String()
	if err := w.audit(ctx, tx, tenantID, a, "customer.bank_account.save", rootID, nil, after); err != nil {
		return BankAccount{}, err
	}
	if err := w.signal(ctx, tx, tenantID, rootID); err != nil {
		return BankAccount{}, err
	}
	return bankAccountOf(row), nil
}

// RevealBankAccount giải mã số tài khoản đang dùng của khách customerID và ghi audit customer.bank_account.revealed
// ({"revealed": true}, không giá trị). Chưa có tài khoản, không có khách, hồ sơ đã xóa hay là "Khách lẻ" → ErrNotFound.
func (w Writer) RevealBankAccount(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, a Actor) (BankAccount, string, error) {
	if w.Keys == nil {
		return BankAccount{}, "", ErrKeysMissing
	}
	root, err := RootOf(ctx, tx, customerID)
	if err != nil {
		return BankAccount{}, "", err
	}
	if err := bankOwnerStorable(ctx, tx, root); err != nil {
		return BankAccount{}, "", err
	}
	row, err := store.New(tx).CurrentBankAccount(ctx, root)
	if errors.Is(err, pgx.ErrNoRows) {
		return BankAccount{}, "", ErrNotFound
	}
	if err != nil {
		return BankAccount{}, "", fmt.Errorf("đọc tài khoản của khách: %w", err)
	}
	plain, err := w.Keys.Open(row.BankAccountEnc, row.BankAccountKid, bankAccountAAD(row.TenantID, row.ID))
	if err != nil {
		return BankAccount{}, "", fmt.Errorf("giải mã số tài khoản: %w", err)
	}
	if err := w.audit(ctx, tx, row.TenantID, a, "customer.bank_account.revealed", root, nil,
		map[string]any{"revealed": true, "account_id": row.ID.String()}); err != nil {
		return BankAccount{}, "", err
	}
	return bankAccountOf(row), string(plain), nil
}

// LockBankAccount khóa hồ sơ gốc của customerID (ADR-46 nhóm 5; bên gọi sau đó mới khóa đơn, tiền) và trả tài khoản đang
// dùng dạng che; chưa có → nil. Không có khách, hồ sơ đã xóa hay là "Khách lẻ" → ErrNotFound (danh sách cũng không hiện
// tài khoản của các hồ sơ này).
func LockBankAccount(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (*BankAccount, error) {
	root, err := lockRoot(ctx, tx, customerID)
	if err != nil {
		return nil, err
	}
	if err := bankOwnerStorable(ctx, tx, root.rootID); err != nil {
		return nil, err
	}
	row, err := store.New(tx).CurrentBankAccount(ctx, root.rootID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // chưa lưu tài khoản là kết quả hợp lệ
	}
	if err != nil {
		return nil, fmt.Errorf("đọc tài khoản của khách: %w", err)
	}
	out := bankAccountOf(row)
	return &out, nil
}

// BankAccountsOf đọc trong một câu chỗ lưu tài khoản (dạng che) của từng hồ sơ trong ids; hồ sơ không có thì không có
// trong kết quả.
func BankAccountsOf(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]BankAccountSlot, error) {
	out := make(map[uuid.UUID]BankAccountSlot, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).BankAccountsOf(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc tài khoản của các khách: %w", err)
	}
	for _, r := range rows {
		slot := BankAccountSlot{RootID: r.RootID, Storable: r.Storable}
		if r.AccountID.Valid {
			acct := BankAccount{
				ID: r.AccountID.Bytes, CustomerID: r.RootID, BankBIN: r.BankBin.String, BankName: r.BankName.String,
				Last4: r.BankAccountLast4.String, Holder: Name(r.AccountHolder.String), SavedAt: r.SavedAt.Time,
			}
			if r.SavedBy.Valid {
				id := uuid.UUID(r.SavedBy.Bytes)
				acct.SavedBy = &id
			}
			slot.Account = &acct
		}
		out[r.CustomerID] = slot
	}
	return out, nil
}

// bankOwnerStorable: hồ sơ gốc rootID còn dùng được tài khoản (chưa xóa, không phải "Khách lẻ"); không thì ErrNotFound.
func bankOwnerStorable(ctx context.Context, tx pgx.Tx, rootID uuid.UUID) error {
	o, err := store.New(tx).BankAccountOwner(ctx, rootID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !o.Storable) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("đọc hồ sơ giữ tài khoản: %w", err)
	}
	return nil
}

func bankAccountAAD(tenantID, accountID uuid.UUID) fieldcrypt.AAD {
	return fieldcrypt.AAD{TenantID: tenantID, Table: bankAccountTable, Column: bankAccountColumn, RowID: accountID}
}

func validBankText(s string) bool {
	n := utf8.RuneCountInString(s)
	return n >= 1 && n <= maxBankTextRunes && utf8.ValidString(s) && !strings.ContainsFunc(s, isControl)
}
