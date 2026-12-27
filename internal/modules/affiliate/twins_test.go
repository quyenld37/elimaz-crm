package affiliate_test

import (
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
)

// Mỗi CCCD một CTV (CTV-9), trên PostgreSQL thật.

const (
	sharedID  = "001090012345"
	sameLast4 = "079190002345" // người khác, cùng 4 số cuối
)

// putPaper: CTV id nhập hồ sơ nhận tiền với CCCD idNumber, tài khoản account ở ngân hàng bin.
func (e *flowEnv) putPaper(id uuid.UUID, idNumber, bin, account string) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.PutProfile(e.t.Context(), tx, id, affiliate.ProfileInput{
			IDNumber: idNumber, BankBIN: bin, BankName: "Ngân hàng", BankAccount: account, AccountHolder: "NGUYEN VAN NAM",
		}, affiliate.Actor{TenantID: e.tenant}, t0)
		return err //nolint:wrapcheck // test
	})
}

// pendingCTV: CTV vừa đăng ký trên website, chưa có mã.
func (e *flowEnv) pendingCTV(terms affiliate.Terms, account, phone string) affiliate.Affiliate {
	e.t.Helper()
	f, err := e.apply(terms, account, phone)
	if err != nil {
		e.t.Fatal(err)
	}
	return f
}

// wantDuplicate đòi duyệt hồ sơ version của CTV id bị từ chối vì trùng CCCD với other, hồ sơ không đổi, lỗi không lộ số.
func (e *flowEnv) wantDuplicate(label string, id uuid.UUID, version int64, other affiliate.Affiliate, debt int64) {
	e.t.Helper()
	err := e.try(e.verifyBecause(id, version, "", t0))
	dup, ok := errors.AsType[*affiliate.DuplicateIdentityError](err)
	if !ok || !errors.Is(err, affiliate.ErrDuplicateIdentity) {
		e.t.Fatalf("%s: %v, muốn ErrDuplicateIdentity", label, err)
	}
	if dup.AffiliateID != other.ID || dup.Code != other.Code.String || dup.Debt != debt {
		e.t.Fatalf("%s: %+v, muốn CTV %s nợ %d", label, dup, other.ID, debt)
	}
	if strings.Contains(err.Error(), sharedID) {
		e.t.Fatalf("%s: lỗi lộ số CCCD", label)
	}
	if p := e.staffProfile(id); p.Verified || p.Version != version {
		e.t.Fatalf("%s: hồ sơ bị đổi: %+v", label, p)
	}
}

func TestVerifyProfile_DuplicateID(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, idNumber string
		refused        bool
		setup          func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate // CTV kia, đã nhập hồ sơ
	}{
		{name: "chờ duyệt", idNumber: sharedID, refused: true, setup: func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate {
			f := e.pendingCTV(terms, "wa_1", "0912345678")
			e.putPaper(f.ID, sharedID, "970436", "111122223333")
			return f
		}},
		{name: "đang hoạt động", idNumber: sharedID, refused: true, setup: (*flowEnv).activeTwin},
		{name: "tạm dừng", idNumber: sharedID, refused: true, setup: func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate {
			return e.setStatus(e.activeTwin(terms).ID, affiliate.StatusSuspended)
		}},
		{name: "đã đóng, hết nợ", idNumber: sharedID, setup: func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate {
			return e.setStatus(e.activeTwin(terms).ID, affiliate.StatusClosed)
		}},
		{name: "bị từ chối", idNumber: sharedID, setup: func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate {
			f := e.pendingCTV(terms, "wa_1", "0912345678")
			e.putPaper(f.ID, sharedID, "970436", "111122223333")
			return e.setStatus(f.ID, affiliate.StatusRejected)
		}},
		{name: "đã xóa", idNumber: sharedID, setup: func(e *flowEnv, terms affiliate.Terms) affiliate.Affiliate {
			return e.closeAndErase(e.activeTwin(terms).ID)
		}},
		{name: "chỉ giống 4 số cuối", idNumber: sameLast4, setup: (*flowEnv).activeTwin},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			terms := e.open()
			other := c.setup(e, terms)
			f := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0987654321")
			e.putPaper(f.ID, c.idNumber, "970422", "444455556666")
			if c.refused {
				e.wantDuplicate(c.name, f.ID, 1, other, 0)
				return
			}
			e.app(e.verifyBecause(f.ID, 1, "", t0))
			e.wantApproved(c.name, f.ID, "", t0)
		})
	}
}

// activeTwin: CTV đang hoạt động đã duyệt hồ sơ với CCCD sharedID.
func (e *flowEnv) activeTwin(terms affiliate.Terms) affiliate.Affiliate {
	e.t.Helper()
	f := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.putPaper(f.ID, sharedID, "970436", "111122223333")
	e.app(e.verifyBecause(f.ID, 1, "", t0))
	return f
}

// Hai hồ sơ cùng CCCD duyệt song song: không hồ sơ nào qua, không deadlock; một bên bị từ chối thì bên kia duyệt được.
func TestVerifyProfile_DuplicateIDConcurrent(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	a := e.pendingCTV(terms, "wa_1", "0912345678")
	b := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0987654321")
	e.putPaper(a.ID, sharedID, "970436", "111122223333")
	e.putPaper(b.ID, sharedID, "970422", "444455556666")

	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i, id := range []uuid.UUID{a.ID, b.ID} {
		wg.Go(func() { errs[i] = e.try(e.verifyBecause(id, 1, "", t0)) })
	}
	wg.Wait()
	for i, err := range errs {
		if !errors.Is(err, affiliate.ErrDuplicateIdentity) {
			t.Fatalf("lần duyệt %d: %v, muốn ErrDuplicateIdentity", i, err)
		}
	}
	e.setStatus(a.ID, affiliate.StatusRejected)
	e.app(e.verifyBecause(b.ID, 1, "", t0))
	e.wantApproved("sau khi từ chối bên kia", b.ID, "", t0)
}

// CTV cũ đã đóng mà còn nợ: người đó lập hồ sơ mới không duyệt được, kèm số nợ; trả hết nợ thì được.
func TestVerifyProfile_ClosedWithDebt(t *testing.T) {
	t.Parallel()
	const debt = 50000
	e := newFlowEnv(t)
	terms := e.open()
	old := e.activeTwin(terms)
	adjust := func(amount int64, key string) {
		t.Helper()
		e.app(func(tx pgx.Tx) error {
			_, err := e.w.Adjust(t.Context(), tx, old.ID, amount, "khách hoàn hàng sau khi đã chi", key, asOwner(e.sa), t0)
			return err //nolint:wrapcheck // test
		})
	}
	adjust(-debt, "no-1")
	old = e.setStatus(old.ID, affiliate.StatusClosed)
	f := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0987654321")
	e.putPaper(f.ID, sharedID, "970422", "444455556666")
	e.wantDuplicate("còn nợ", f.ID, 1, old, debt)
	adjust(debt, "tra-1")
	e.app(e.verifyBecause(f.ID, 1, "", t0))
	e.wantApproved("đã trả nợ", f.ID, "", t0)
}

// Trùng tài khoản ngân hàng với CTV khác: vẫn duyệt, kèm CTV kia; khác ngân hàng hay chỉ giống 4 số cuối thì không báo.
func TestVerifyProfile_SharedBankWarns(t *testing.T) {
	t.Parallel()
	const account = "111122223333"
	e := newFlowEnv(t)
	terms := e.open()
	first := e.activeTwin(terms) // 970436, account
	want := []affiliate.ProfileTwin{{AffiliateID: first.ID, Code: first.Code.String}}
	f := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0987654321")
	shared := func(id uuid.UUID) (out []affiliate.ProfileTwin) {
		t.Helper()
		e.app(func(tx pgx.Tx) (err error) {
			out, err = e.w.SharedBank(t.Context(), tx, id, e.tenant)
			return err //nolint:wrapcheck // test
		})
		return out
	}
	for i, c := range []struct {
		name, bin, account string
		want               []affiliate.ProfileTwin
	}{
		{name: "khác ngân hàng", bin: "970422", account: account},
		{name: "giống 4 số cuối", bin: "970436", account: "999988883333"},
		{name: "trùng", bin: "970436", account: account, want: want},
	} {
		e.putPaper(f.ID, sameLast4, c.bin, c.account)
		if got := shared(f.ID); !slices.Equal(got, c.want) {
			t.Fatalf("%s, trước khi duyệt: %+v", c.name, got)
		}
		var p affiliate.StaffProfile
		e.app(func(tx pgx.Tx) (err error) {
			p, err = e.w.VerifyProfile(t.Context(), tx, f.ID, int64(2*i+1), "", e.sb, t0)
			return err //nolint:wrapcheck // test
		})
		if !p.Verified || !slices.Equal(p.SharedBank, c.want) {
			t.Fatalf("%s, sau khi duyệt: %+v", c.name, p)
		}
	}
	if got := shared(first.ID); len(got) != 1 || got[0].AffiliateID != f.ID {
		t.Fatalf("nhìn từ CTV kia: %+v", got)
	}
}

// CTV bị từ chối đăng ký lại: dấu đã duyệt cũ không còn hiệu lực, vì trong lúc đó người khác có thể đã dùng CCCD này.
func TestApply_AgainDropsProfileApproval(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	a := e.pendingCTV(terms, "wa_1", "0912345678")
	e.putPaper(a.ID, sharedID, "970436", "111122223333")
	e.app(e.verifyBecause(a.ID, 1, "đã gọi", t0))
	e.setStatus(a.ID, affiliate.StatusRejected)

	b := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0987654321")
	e.putPaper(b.ID, sharedID, "970422", "444455556666")
	e.app(e.verifyBecause(b.ID, 1, "", t0))

	if again, err := e.apply(terms, "wa_1", "0912345678"); err != nil || again.ID != a.ID || again.Status != affiliate.StatusPending {
		t.Fatalf("đăng ký lại: %+v %v", again, err)
	}
	if p := e.staffProfile(a.ID); p.Verified || p.VerifiedBy != nil || p.ApproveNote != "" || p.Version != 3 {
		t.Fatalf("dấu duyệt cũ còn: %+v", p)
	}
	e.wantDuplicate("đăng ký lại", a.ID, 3, b, 0)
}

// Hoa hồng đã chi của đơn: chưa chi thì không có, chi rồi thì đủ, khách trả một phần thì trừ phần đã thu hồi.
func TestCheckCommissionPaid(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	r := e.approvedRun("2027-01", inFeb)
	o := e.onlyOrder(f.ID)
	check := func(label string, want int64) {
		t.Helper()
		err := e.try(func(tx pgx.Tx) error { return affiliate.CheckCommissionPaid(t.Context(), tx, o.ID) }) //nolint:wrapcheck // test
		var got int64
		if paid, ok := errors.AsType[*affiliate.CommissionPaidError](err); ok {
			got = paid.Amount
		} else if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("%s: %d, muốn %d", label, got, want)
		}
	}
	check("đã duyệt, chưa chi", 0)
	_, ps := e.run(r.ID)
	e.pay(ps[f.ID], inFeb)
	check("đã chi", orderCommission)
	e.ret(o, 0, 1, inFeb.Add(time.Hour))
	check("đã thu hồi một chiếc", orderCommission-9600)
	e.ret(o, 0, 1, inFeb.Add(2*time.Hour))
	e.ret(o, 1, 1, inFeb.Add(3*time.Hour))
	check("đã thu hồi hết", 0)
}
