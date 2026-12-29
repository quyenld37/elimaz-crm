package affiliate

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Hồ sơ nhận tiền (Task 290): số định danh, mã số thuế, số tài khoản mã hóa từng trường bằng fieldcrypt, AAD gắn đúng
// bảng, cột, dòng. Chỉ Reveal trả số đầy đủ; mọi đường khác trả 4 số cuối.

const (
	profileTable   = "affiliate.affiliate_payout_profiles"
	colIDNumber    = "id_number_enc"
	colBankAccount = "bank_account_enc"
)

var (
	digits12 = regexp.MustCompile(`^[0-9]{12}$`)
	taxCode  = regexp.MustCompile(`^([0-9]{10}|[0-9]{13})?$`)
	bankAcct = regexp.MustCompile(`^[0-9]{6,20}$`)
	bankBIN  = regexp.MustCompile(`^[0-9]{6}$`)
)

// ProfileInput là hồ sơ nhận tiền CTV gửi. LogValue che toàn bộ.
type ProfileInput struct {
	IDNumber, TaxCode, BankBIN, BankName, BankAccount, AccountHolder string
	TaxCommitment                                                    bool
}

// String che giá trị để không lọt vào log hay lỗi.
func (ProfileInput) String() string { return "[Redacted]" }

// MaskedProfile là hồ sơ dạng che: chỉ 4 số cuối.
type MaskedProfile struct {
	Exists, Verified, HolderMatches, TaxCommitment      bool
	IDLast4, TaxCodeLast4, BankLast4, BankBIN, BankName string
	AccountHolder                                       string
	VerifiedAt, UpdatedAt                               *time.Time
	Version                                             int64
}

// StaffProfile là hồ sơ dạng che cho nhân viên, kèm lần duyệt gần nhất: ai duyệt, nguyên văn lý do. ApproveNote là chữ tự
// do, có thể chứa dữ liệu cá nhân: không ghi log, không đưa vào audit, không trả cho CTV.
type StaffProfile struct {
	MaskedProfile
	ApproveNote, VerifiedByName string
	VerifiedBy                  *uuid.UUID
	// SharedBank: CTV khác dùng cùng tài khoản ngân hàng; chỉ VerifyProfile điền, nơi khác gọi Writer.SharedBank.
	SharedBank []ProfileTwin
	// IdentityProven: lần duyệt này vừa ghi CTV đã xác thực danh tính; chỉ VerifyProfile điền, để ghi audit.
	IdentityProven bool
}

// FullProfile là hồ sơ đầy đủ, chỉ trả qua Reveal (có audit).
type FullProfile struct {
	MaskedProfile
	IDNumber, TaxCode, BankAccount string
}

func masked(p store.AffiliateAffiliatePayoutProfile) MaskedProfile {
	return MaskedProfile{
		Exists: true, Verified: p.VerifiedAt != nil, HolderMatches: p.HolderMatches, TaxCommitment: p.TaxCommitment,
		IDLast4: p.IDNumberLast4, TaxCodeLast4: p.TaxCodeLast4, BankLast4: p.BankAccountLast4, BankBIN: p.BankBin,
		BankName: p.BankName, AccountHolder: p.AccountHolder, VerifiedAt: p.VerifiedAt, UpdatedAt: &p.UpdatedAt,
		Version: p.Version,
	}
}

func last4(s string) string {
	if len(s) < 4 {
		return ""
	}
	return s[len(s)-4:]
}

// PutProfile lưu hồ sơ của CTV (CTV tự nhập hay nhân viên nhập hộ). Mọi lần sửa phải duyệt lại. Tên chủ tài khoản phải
// trùng họ tên CTV (bỏ dấu, hoa thường); khác → HolderMatches false (duyệt cần lý do). Giữ lại nhân viên nhập, để người đó
// không tự duyệt; CTV tự nhập (StaffID rỗng) thì không có.
func (w Writer) PutProfile(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, in ProfileInput, a Actor, now time.Time) (MaskedProfile, error) {
	if w.Keys == nil {
		return MaskedProfile{}, ErrKeysMissing
	}
	in.BankName, in.AccountHolder = strings.Join(strings.Fields(in.BankName), " "), strings.Join(strings.Fields(in.AccountHolder), " ")
	in.TaxCode = strings.TrimSpace(in.TaxCode)
	switch {
	case !digits12.MatchString(in.IDNumber):
		return MaskedProfile{}, invalid("idNumber")
	case !taxCode.MatchString(in.TaxCode):
		return MaskedProfile{}, invalid("taxCode")
	case !bankBIN.MatchString(in.BankBIN):
		return MaskedProfile{}, invalid("bankBin")
	case in.BankName == "" || len(in.BankName) > 120:
		return MaskedProfile{}, invalid("bankName")
	case !bankAcct.MatchString(in.BankAccount):
		return MaskedProfile{}, invalid("bankAccount")
	case in.AccountHolder == "" || len(in.AccountHolder) > 120:
		return MaskedProfile{}, invalid("accountHolder")
	}
	if in.TaxCode == "" { // cá nhân dùng số định danh làm mã số thuế
		in.TaxCode = in.IDNumber
	}
	f, err := store.New(tx).LockAffiliate(ctx, affiliateID)
	if err := found(err, ErrNotFound, "khóa CTV"); err != nil {
		return MaskedProfile{}, err
	}
	if f.ErasedAt != nil || f.Status == StatusClosed || f.Status == StatusRejected {
		return MaskedProfile{}, ErrInvalidTransition
	}
	seal := func(col, plain string) ([]byte, string, error) {
		return w.Keys.Seal([]byte(plain), fieldcrypt.AAD{TenantID: a.TenantID, Table: profileTable, Column: col, RowID: affiliateID})
	}
	idEnc, idKid, err := seal(colIDNumber, in.IDNumber)
	if err != nil {
		return MaskedProfile{}, fmt.Errorf("mã hóa số định danh: %w", err)
	}
	taxEnc, taxKid, err := seal("tax_code_enc", in.TaxCode)
	if err != nil {
		return MaskedProfile{}, fmt.Errorf("mã hóa mã số thuế: %w", err)
	}
	acctEnc, acctKid, err := seal(colBankAccount, in.BankAccount)
	if err != nil {
		return MaskedProfile{}, fmt.Errorf("mã hóa số tài khoản: %w", err)
	}
	p, err := store.New(tx).PutProfile(ctx, store.PutProfileParams{
		AffiliateID: affiliateID, IDNumberEnc: idEnc, IDNumberKid: idKid, IDNumberLast4: last4(in.IDNumber),
		TaxCodeEnc: taxEnc, TaxCodeKid: taxKid, TaxCodeLast4: last4(in.TaxCode), TaxCommitment: in.TaxCommitment,
		BankBin: in.BankBIN, BankName: in.BankName, BankAccountEnc: acctEnc, BankAccountKid: acctKid,
		BankAccountLast4: last4(in.BankAccount), AccountHolder: in.AccountHolder,
		HolderMatches: textnorm.Fold(in.AccountHolder) == textnorm.Fold(f.FullName), Now: now, EnteredBy: staffID(a),
	})
	if err != nil {
		return MaskedProfile{}, fmt.Errorf("lưu hồ sơ nhận tiền: %w", err)
	}
	return masked(p), w.signal(ctx, tx, a.TenantID)
}

// GetMaskedProfile đọc hồ sơ dạng che; chưa có → Exists false.
func GetMaskedProfile(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID) (MaskedProfile, error) {
	p, err := store.New(tx).GetProfile(ctx, affiliateID)
	if errors.Is(err, pgx.ErrNoRows) {
		return MaskedProfile{}, nil
	}
	if err != nil {
		return MaskedProfile{}, fmt.Errorf("đọc hồ sơ nhận tiền: %w", err)
	}
	return masked(p), nil
}

// GetStaffProfile đọc hồ sơ dạng che kèm lần duyệt gần nhất; chưa có → Exists false.
func GetStaffProfile(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID) (StaffProfile, error) {
	r, err := store.New(tx).GetStaffProfile(ctx, affiliateID)
	if errors.Is(err, pgx.ErrNoRows) {
		return StaffProfile{}, nil
	}
	if err != nil {
		return StaffProfile{}, fmt.Errorf("đọc hồ sơ nhận tiền: %w", err)
	}
	p := r.AffiliateAffiliatePayoutProfile
	return StaffProfile{MaskedProfile: masked(p), ApproveNote: p.ApproveNote, VerifiedBy: p.VerifiedBy, VerifiedByName: r.VerifiedByName}, nil
}

// openField giải mã trường col của hồ sơ CTV affiliateID; trống → chuỗi rỗng. Lỗi không mang giá trị.
func (w Writer) openField(tenant, affiliateID uuid.UUID, col string, ct []byte, kid string) (string, error) {
	if len(ct) == 0 {
		return "", nil
	}
	if w.Keys == nil {
		return "", ErrKeysMissing
	}
	b, err := w.Keys.Open(ct, kid, fieldcrypt.AAD{TenantID: tenant, Table: profileTable, Column: col, RowID: affiliateID})
	if err != nil {
		return "", fmt.Errorf("giải mã %s: %w", col, err)
	}
	return string(b), nil
}

// Reveal giải mã hồ sơ đầy đủ (bên gọi ghi audit). Khóa đã đổi → mã hóa lại bằng khóa hiện hành.
func (w Writer) Reveal(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, a Actor) (FullProfile, error) {
	if w.Keys == nil {
		return FullProfile{}, ErrKeysMissing
	}
	p, err := store.New(tx).GetProfile(ctx, affiliateID)
	if err := found(err, ErrNotFound, "đọc hồ sơ nhận tiền"); err != nil {
		return FullProfile{}, err
	}
	open := func(col string, ct []byte, kid string) (string, error) {
		return w.openField(a.TenantID, affiliateID, col, ct, kid)
	}
	out := FullProfile{MaskedProfile: masked(p)}
	if out.IDNumber, err = open(colIDNumber, p.IDNumberEnc, p.IDNumberKid); err != nil {
		return FullProfile{}, err
	}
	if out.TaxCode, err = open("tax_code_enc", p.TaxCodeEnc, p.TaxCodeKid); err != nil {
		return FullProfile{}, err
	}
	if out.BankAccount, err = open(colBankAccount, p.BankAccountEnc, p.BankAccountKid); err != nil {
		return FullProfile{}, err
	}
	return out, nil
}

// identityByProfile là ghi chú xác thực khi danh tính được kiểm cùng lúc duyệt hồ sơ nhận tiền.
const identityByProfile = "Kiểm cùng lúc duyệt thông tin nhận tiền"

// approveNoteMin là độ dài tối thiểu (ký tự) của lý do khi tên chủ tài khoản khác tên CTV, khớp mô tả trong openapi.yaml.
const approveNoteMin = 10

// VerifyProfile ghi nhân viên đã đối chiếu hồ sơ và giữ nguyên văn lý do. Người nhập hồ sơ không tự duyệt, trừ Chủ shop →
// ErrSelfApproval. Tên chủ tài khoản khác tên CTV cần lý do ít nhất
// approveNoteMin ký tự; tên khớp thì lý do tùy chọn, có thì vẫn lưu. Lý do quá dài hay chứa số giấy tờ, số tài khoản → lỗi
// ô reason. CCCD đang dùng ở CTV khác → *DuplicateIdentityError (checkTwins); trùng tài khoản ngân hàng thì vẫn duyệt, trả
// SharedBank. Tên chủ tài khoản khớp tên CTV hiện tại thì ghi luôn đã xác thực danh tính; khác tên thì phải xác thực riêng.
func (w Writer) VerifyProfile(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, version int64, reason string, a Actor, now time.Time) (StaffProfile, error) {
	reason, err := reviewNote(reason, 0)
	if err != nil {
		return StaffProfile{}, err
	}
	if hasLongNumber(reason) {
		return StaffProfile{}, invalid("reason")
	}
	q := store.New(tx)
	if err := q.LockIdentity(ctx); err != nil { // trước mọi khóa dòng (ADR-46)
		return StaffProfile{}, fmt.Errorf("khóa duyệt hồ sơ nhận tiền: %w", err)
	}
	f, err := lockAny(ctx, tx, affiliateID)
	if err != nil {
		return StaffProfile{}, err
	}
	if f.ErasedAt != nil {
		return StaffProfile{}, ErrInvalidTransition
	}
	p, err := q.GetProfile(ctx, affiliateID)
	if err := found(err, ErrNotFound, "đọc hồ sơ nhận tiền"); err != nil {
		return StaffProfile{}, err
	}
	if p.Version != version {
		return StaffProfile{}, ErrVersionConflict
	}
	if p.EnteredBy != nil && *p.EnteredBy == a.StaffID && !a.Owner {
		return StaffProfile{}, ErrSelfApproval
	}
	shared, err := w.checkTwins(ctx, tx, p, a.TenantID)
	if err != nil {
		return StaffProfile{}, err
	}
	if !p.HolderMatches && utf8.RuneCountInString(reason) < approveNoteMin {
		return StaffProfile{}, ErrHolderMismatch
	}
	_, err = q.VerifyProfile(ctx, store.VerifyProfileParams{Now: now, By: a.StaffID, ApproveNote: reason, AffiliateID: affiliateID, Version: version})
	if err := found(err, ErrVersionConflict, "duyệt hồ sơ"); err != nil {
		return StaffProfile{}, err
	}
	// So lại với tên hiện tại: HolderMatches là kết quả lúc lưu hồ sơ, tên CTV có thể đã đổi sau đó.
	proven := f.IdentityVerifiedAt == nil && f.Status != StatusClosed && f.Status != StatusRejected &&
		textnorm.Fold(p.AccountHolder) == textnorm.Fold(f.FullName)
	if proven {
		f.IdentityMethod, f.IdentityNote, f.IdentityVerifiedAt, f.IdentityVerifiedBy = text("other"), identityByProfile, &now, staffID(a)
		if _, err := w.save(ctx, tx, f, a, now); err != nil {
			return StaffProfile{}, err
		}
	}
	out, err := GetStaffProfile(ctx, tx, affiliateID)
	if err != nil {
		return StaffProfile{}, err
	}
	out.SharedBank, out.IdentityProven = shared, proven
	return out, w.signal(ctx, tx, a.TenantID)
}
