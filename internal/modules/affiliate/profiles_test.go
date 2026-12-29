package affiliate_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
)

// Duyệt hồ sơ nhận tiền trên PostgreSQL thật (CTV-6): giữ nguyên văn lý do, ai duyệt, lúc nào.

const spouseNote = "Chị Hoa là vợ, đã gọi video xác nhận"

// putHolder: CTV id nhập hồ sơ nhận tiền có tên chủ tài khoản holder.
func (e *flowEnv) putHolder(id uuid.UUID, holder string, commitment bool, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.PutProfile(e.t.Context(), tx, id, affiliate.ProfileInput{
			IDNumber: e.cccd(id), BankBIN: "970436", BankName: "Vietcombank", BankAccount: "0123456789012",
			AccountHolder: holder, TaxCommitment: commitment,
		}, affiliate.Actor{TenantID: e.tenant}, at)
		return err //nolint:wrapcheck // test
	})
}

// newHolderEnv dựng CTV Nguyễn Văn Nam đang hoạt động, hồ sơ nhận tiền tên holder chờ duyệt (version 1).
func newHolderEnv(t *testing.T, holder string) (*flowEnv, affiliate.Affiliate) {
	t.Helper()
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.putHolder(f.ID, holder, false, t0)
	return e, f
}

func (e *flowEnv) staffProfile(id uuid.UUID) affiliate.StaffProfile {
	e.t.Helper()
	var p affiliate.StaffProfile
	e.app(func(tx pgx.Tx) (err error) {
		p, err = affiliate.GetStaffProfile(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	})
	return p
}

// verifyBecause: kế toán (sb) duyệt hồ sơ của CTV id ở version, kèm lý do reason.
func (e *flowEnv) verifyBecause(id uuid.UUID, version int64, reason string, at time.Time) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.VerifyProfile(e.t.Context(), tx, id, version, reason, e.sb, at)
		return err //nolint:wrapcheck // test
	}
}

// wantApproved đòi hồ sơ của CTV id đã duyệt lúc at bởi sb với đúng lý do note.
func (e *flowEnv) wantApproved(label string, id uuid.UUID, note string, at time.Time) {
	e.t.Helper()
	p := e.staffProfile(id)
	if !p.Verified || p.VerifiedAt == nil || !p.VerifiedAt.Equal(at) || p.ApproveNote != note ||
		p.VerifiedBy == nil || *p.VerifiedBy != e.sb.StaffID || p.VerifiedByName == "" {
		e.t.Fatalf("%s: %+v", label, p)
	}
}

// Lý do được giữ nguyên văn (bỏ khoảng trắng hai đầu); tên khớp thì lý do tùy chọn nhưng có thì vẫn lưu.
func TestVerifyProfile_KeepsNote(t *testing.T) {
	t.Parallel()
	at := t0.Add(time.Hour)
	for _, c := range []struct{ name, holder, reason, note string }{
		{name: "tên khác", holder: "TRAN THI HOA", reason: "  " + spouseNote + "\n", note: spouseNote},
		{name: "đúng 10 ký tự", holder: "TRAN THI HOA", reason: strings.Repeat("ố", 10), note: strings.Repeat("ố", 10)},
		{name: "đúng 500 ký tự", holder: "TRAN THI HOA", reason: strings.Repeat("ố", 500), note: strings.Repeat("ố", 500)},
		{name: "8 chữ số", holder: "TRAN THI HOA", reason: "sinh ngày 12.05-1990, vợ CTV", note: "sinh ngày 12.05-1990, vợ CTV"},
		{name: "tên khớp có lý do", holder: "NGUYEN VAN NAM", reason: "đã gọi", note: "đã gọi"},
		{name: "tên khớp không lý do", holder: "NGUYEN VAN NAM"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e, f := newHolderEnv(t, c.holder)
			if p := e.staffProfile(f.ID); p.Verified || p.ApproveNote != "" || p.VerifiedBy != nil || p.VerifiedByName != "" {
				t.Fatalf("chưa duyệt: %+v", p)
			}
			e.app(e.verifyBecause(f.ID, 1, c.reason, at))
			e.wantApproved("sau duyệt", f.ID, c.note, at)
		})
	}
}

// Sửa hồ sơ đã duyệt thì về Chờ duyệt và mất lý do cũ; duyệt lại phải có lý do mới, và lưu lý do mới.
func TestPutProfile_DropsNote(t *testing.T) {
	t.Parallel()
	e, f := newHolderEnv(t, "TRAN THI HOA")
	e.app(e.verifyBecause(f.ID, 1, spouseNote, t0))
	e.putHolder(f.ID, "LE THI LAN", false, t0)
	if p := e.staffProfile(f.ID); p.Verified || p.ApproveNote != "" || p.VerifiedBy != nil || p.Version != 3 {
		t.Fatalf("lý do cũ dính sang bản mới: %+v", p)
	}
	e.refused("duyệt lại không lý do", affiliate.ErrHolderMismatch, e.verifyBecause(f.ID, 3, "", t0))
	e.app(e.verifyBecause(f.ID, 3, "chị Lan là mẹ của CTV", t0))
	e.wantApproved("duyệt lại", f.ID, "chị Lan là mẹ của CTV", t0)
}

// Lý do thiếu, quá ngắn (đếm ký tự, không đếm byte), quá dài hay chứa số giấy tờ, số tài khoản: từ chối, hồ sơ không đổi.
func TestVerifyProfile_NoteRefused(t *testing.T) {
	t.Parallel()
	e, f := newHolderEnv(t, "TRAN THI HOA")
	for name, reason := range map[string]string{"trống": "", "toàn khoảng trắng": strings.Repeat(" ", 20), "9 ký tự": strings.Repeat("ố", 9)} {
		e.refused(name, affiliate.ErrHolderMismatch, e.verifyBecause(f.ID, 1, reason, t0))
	}
	bad := map[string]string{
		"501 ký tự": strings.Repeat("ố", 501), "9 chữ số": "CMND cũ 123456789 của vợ", "dấu cách": "CCCD 001 090 012 345 của vợ",
		"dấu chấm": "CCCD 001.090.012.345 của vợ", "dấu gạch": "tài khoản 0123-4567-89 của vợ", "gạch dài": "tài khoản 0123–4567–89 của vợ",
		"khoảng trắng không ngắt": "CCCD 001\u00a0090\u00a0012\u00a0345 của vợ", "xuống dòng": "tài khoản 01234\n56789 của vợ",
	}
	for name, reason := range bad {
		e.refusedField(name, "reason", e.verifyBecause(f.ID, 1, reason, t0))
	}
	if p := e.staffProfile(f.ID); p.Verified || p.ApproveNote != "" || p.Version != 1 {
		t.Fatalf("hồ sơ bị đổi khi lý do sai: %+v", p)
	}
	// Tên khớp: số giấy tờ trong lý do vẫn bị từ chối.
	e.putHolder(f.ID, "NGUYEN VAN NAM", false, t0)
	e.refusedField("tên khớp", "reason", e.verifyBecause(f.ID, 2, bad["dấu cách"], t0))
}

// Duyệt CTV không cần xác thực trước; kỳ chi chặn tới khi duyệt hồ sơ nhận tiền khớp tên. Khác tên thì duyệt hồ sơ không
// thay được xác thực, kể cả khi hồ sơ khớp tên cũ rồi CTV mới đổi tên.
func TestVerifyProfile_ProvesIdentity(t *testing.T) { //nolint:gocognit // test bảng, đọc liền một kịch bản
	t.Parallel()
	for _, c := range []struct {
		name, holder, reason, rename string
		proven                       bool
	}{
		{name: "khớp tên", holder: "NGUYEN VAN NAM", proven: true},
		{name: "khác tên", holder: "TRAN THI HOA", reason: spouseNote},
		{name: "khớp tên cũ", holder: "NGUYEN VAN NAM", reason: spouseNote, rename: "Lê Văn Tám"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			terms := e.open()
			ph, _ := customer.NormalizePhone("0912345678")
			var f affiliate.Affiliate
			e.app(func(tx pgx.Tx) (err error) {
				ctx := t.Context()
				if f, err = e.w.Apply(ctx, tx, affiliate.Input{FullName: "Nguyễn Văn Nam", Phone: ph, WebAccountID: "wa_1"}, terms.ID, affiliate.Actor{TenantID: e.tenant}, t0); err != nil {
					return err //nolint:wrapcheck // test
				}
				f, err = e.w.Approve(ctx, tx, f.ID, f.Version, "", "", e.sa, t0)
				return err //nolint:wrapcheck // test
			})
			if f.Status != affiliate.StatusActive || !f.Code.Valid || f.IdentityVerifiedAt != nil {
				t.Fatalf("duyệt khi chưa xác thực: %+v", f)
			}
			e.putHolder(f.ID, c.holder, false, t0)
			if c.rename != "" {
				e.app(func(tx pgx.Tx) (err error) {
					f, err = e.w.Update(t.Context(), tx, f.ID, f.Version, affiliate.Input{FullName: c.rename, Phone: ph, Tier: f.Tier}, e.sa, t0)
					return err //nolint:wrapcheck // test
				})
			}
			e.app(func(tx pgx.Tx) error {
				p, err := e.w.VerifyProfile(t.Context(), tx, f.ID, 1, c.reason, e.sb, t0.Add(time.Hour))
				if err == nil && p.IdentityProven != c.proven {
					t.Errorf("cờ ghi audit = %v, muốn %v", p.IdentityProven, c.proven)
				}
				return err //nolint:wrapcheck // test
			})
			e.app(func(tx pgx.Tx) (err error) {
				f, err = affiliate.Get(t.Context(), tx, f.ID)
				return err //nolint:wrapcheck // test
			})
			if got := f.IdentityVerifiedAt != nil; got != c.proven {
				t.Fatalf("đã xác thực = %v, muốn %v", got, c.proven)
			}
			if c.proven && (f.IdentityVerifiedBy == nil || *f.IdentityVerifiedBy != e.sb.StaffID) {
				t.Fatalf("người xác thực: %v", f.IdentityVerifiedBy)
			}
		})
	}
}
