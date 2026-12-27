package affiliate_test

import (
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Xóa CTV bằng cờ erased_at (CTV-3): dữ liệu còn nguyên, hồ sơ chỉ còn đọc, người đó đăng ký lại được thành hồ sơ mới.

func (e *flowEnv) get(id uuid.UUID) affiliate.Affiliate {
	e.t.Helper()
	var f affiliate.Affiliate
	e.app(func(tx pgx.Tx) (err error) { f, err = affiliate.Get(e.t.Context(), tx, id); return err }) //nolint:wrapcheck // test
	return f
}

func (e *flowEnv) setStatus(id uuid.UUID, to string) affiliate.Affiliate {
	e.t.Helper()
	f := e.get(id)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.SetStatus(e.t.Context(), tx, id, f.Version, to, "CTV xin nghỉ", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	return e.get(id)
}

func (e *flowEnv) erase(id uuid.UUID, version int64, at time.Time) (affiliate.Affiliate, error) {
	var f affiliate.Affiliate
	err := e.try(func(tx pgx.Tx) (err error) {
		f, err = e.w.ErasePersonalData(e.t.Context(), tx, id, version, e.sb, at)
		return err //nolint:wrapcheck // test
	})
	return f, err
}

// closeAndErase đóng rồi xóa CTV id, trả hồ sơ sau khi xóa.
func (e *flowEnv) closeAndErase(id uuid.UUID) affiliate.Affiliate {
	e.t.Helper()
	f := e.setStatus(id, affiliate.StatusClosed)
	f, err := e.erase(id, f.Version, t0.Add(time.Hour))
	if err != nil {
		e.t.Fatalf("xóa CTV đã đóng: %v", err)
	}
	return f
}

func (e *flowEnv) apply(terms affiliate.Terms, account, phone string) (affiliate.Affiliate, error) {
	ph, _ := customer.NormalizePhone(phone)
	var f affiliate.Affiliate
	err := e.try(func(tx pgx.Tx) (err error) {
		f, err = e.w.Apply(e.t.Context(), tx, affiliate.Input{FullName: "Nguyễn Văn Nam", Phone: ph, WebAccountID: account}, terms.ID,
			affiliate.Actor{TenantID: e.tenant}, t0.Add(2*time.Hour))
		return err //nolint:wrapcheck // test
	})
	return f, err
}

func TestErase_KeepsData(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	a := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.app(func(tx pgx.Tx) error {
		ph, _ := customer.NormalizePhone("0912345678")
		_, err := e.w.Update(t.Context(), tx, a.ID, a.Version, affiliate.Input{
			FullName: a.FullName, Phone: ph, Email: "nam@example.com", Channels: "facebook.com/nam", Tier: a.Tier,
		}, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	e.changeAccount(a.ID, "0123456789012", t0)
	e.verifyProfile(a.ID, t0)
	before := e.setStatus(a.ID, affiliate.StatusClosed)
	if before.Email == "" || before.Channels == "" || before.IdentityNote == "" || !before.WebAccountID.Valid {
		t.Fatal("hồ sơ mẫu phải đủ email, kênh, ghi chú, tài khoản web")
	}
	at := t0.Add(time.Hour)
	if _, err := e.erase(a.ID, before.Version, at); err != nil {
		t.Fatalf("xóa: %v", err)
	}
	after := e.get(a.ID)
	if after.ErasedAt == nil || !after.ErasedAt.Equal(at) {
		t.Fatalf("erased_at = %v, muốn %v", after.ErasedAt, at)
	}
	want := before
	want.ErasedAt, want.UpdatedAt, want.Version = after.ErasedAt, after.UpdatedAt, before.Version+1
	if !reflect.DeepEqual(after, want) {
		t.Fatalf("xóa chỉ được đặt cờ\n có  %+v\n muốn %+v", after, want)
	}
	e.app(func(tx pgx.Tx) error {
		p, err := e.w.Reveal(t.Context(), tx, a.ID, e.sb)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if p.IDNumber != "001090012345" || p.TaxCode != "001090012345" || p.BankAccount != "0123456789012" ||
			p.AccountHolder != "NGUYEN VAN NAM" || !p.Verified {
			t.Fatal("hồ sơ nhận tiền phải còn nguyên sau khi xóa")
		}
		return nil
	})
}

func TestErase_BalanceOpen(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	ctx := t.Context()
	estimated := e.ctv(terms, "wa_1", "Nguyễn Văn An", "0912000001")
	pending := e.ctv(terms, "wa_2", "Nguyễn Văn Bình", "0912000002")
	approved := e.ctv(terms, "wa_3", "Nguyễn Văn Chung", "0912000003")
	inRun := e.ctv(terms, "wa_4", "Nguyễn Văn Nam", "0912000004")
	byCode := func(f affiliate.Affiliate, phone string, at time.Time) order.Order {
		return e.webOrder(map[string]string{"typedCode": f.Code.String}, phone, at)
	}

	e.deliver(byCode(approved, "0901111001", t0), t0.Add(time.Hour))
	due := t0.Add(time.Hour).AddDate(0, 0, 14)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.ApproveDue(ctx, tx, e.tenant, due)
		return err //nolint:wrapcheck // test
	})
	e.deliver(byCode(pending, "0901111002", due), due.Add(time.Hour))
	byCode(estimated, "0901111003", due)

	// Kỳ thử còn nháp có khoản 200.000 của inRun; sau đó trừ hết nên số dư là 0, chỉ còn kỳ chi mở chặn.
	e.changeAccount(inRun.ID, "0123456789012", t0)
	e.verifyProfile(inRun.ID, t0)
	adjust := func(amount int64, key string, at time.Time) {
		e.app(func(tx pgx.Tx) error {
			_, err := e.w.Adjust(ctx, tx, inRun.ID, amount, "điều chỉnh để thử kỳ chi mở", key, asOwner(e.sa), at)
			return err //nolint:wrapcheck // test
		})
	}
	feb := time.Date(2027, 2, 2, 3, 0, 0, 0, time.UTC)
	adjust(200000, "erase-1", t0)
	var run affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		run, err = e.w.CreateRun(ctx, tx, "2027-01", affiliate.RunTrial, e.sa, feb)
		return err //nolint:wrapcheck // test
	})
	adjust(-200000, "erase-2", feb)

	e.wantBalances("dự kiến", estimated.ID, affiliate.Balances{Estimated: 26400})
	e.wantBalances("chờ duyệt", pending.ID, affiliate.Balances{Pending: 26400})
	e.wantBalances("được duyệt", approved.ID, affiliate.Balances{Approved: 26400})
	e.wantBalances("kỳ chi mở", inRun.ID, affiliate.Balances{})
	for _, tt := range []struct {
		name string
		id   uuid.UUID
	}{
		{"còn dự kiến", estimated.ID},
		{"còn chờ duyệt", pending.ID},
		{"còn được duyệt", approved.ID},
		{"còn kỳ chi mở", inRun.ID},
	} {
		f := e.setStatus(tt.id, affiliate.StatusClosed)
		if _, err := e.erase(tt.id, f.Version, feb); !errors.Is(err, affiliate.ErrBalanceOpen) {
			t.Errorf("%s: %v, muốn ErrBalanceOpen", tt.name, err)
		}
		if got := e.get(tt.id); !reflect.DeepEqual(got, f) {
			t.Errorf("%s: bị chặn mà hồ sơ vẫn đổi", tt.name)
		}
	}

	// Hủy kỳ rồi thì xóa được: đúng là kỳ chi mở đã chặn.
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.CancelRun(ctx, tx, run.ID, run.Version, e.sa, feb)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.erase(inRun.ID, e.get(inRun.ID).Version, feb); err != nil {
		t.Errorf("hủy kỳ rồi xóa: %v", err)
	}
}

func TestErase_ActiveRefused(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	refused := func(name string, f affiliate.Affiliate) {
		t.Helper()
		if _, err := e.erase(f.ID, f.Version, t0); !errors.Is(err, affiliate.ErrInvalidTransition) {
			t.Errorf("%s: %v, muốn ErrInvalidTransition", name, err)
		}
	}
	waiting, err := e.apply(terms, "wa_1", "0912000001")
	if err != nil {
		t.Fatal(err)
	}
	refused("chờ duyệt", waiting)
	active := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0912000002")
	refused("đang hoạt động", active)
	refused("tạm dừng", e.setStatus(active.ID, affiliate.StatusSuspended))

	rejected := e.setStatus(waiting.ID, affiliate.StatusRejected)
	if f, err := e.erase(rejected.ID, rejected.Version, t0); err != nil || f.ErasedAt == nil {
		t.Errorf("từ chối thì xóa được: %v", err)
	}
	closed := e.setStatus(active.ID, affiliate.StatusClosed)
	if _, err := e.erase(closed.ID, closed.Version-1, t0); !errors.Is(err, affiliate.ErrVersionConflict) {
		t.Errorf("version cũ: %v, muốn ErrVersionConflict", err)
	}
}

func TestErase_Twice(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	a := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	closed := e.setStatus(a.ID, affiliate.StatusClosed)
	if _, err := e.erase(a.ID, closed.Version, t0); err != nil {
		t.Fatal(err)
	}
	first := e.get(a.ID)
	// Bấm lại từ màn hình cũ (version trước khi xóa) hay màn hình mới: kết quả như nhau.
	for _, v := range []int64{closed.Version, first.Version} {
		f, err := e.erase(a.ID, v, t0.Add(time.Hour))
		if err != nil {
			t.Fatalf("xóa lần hai, version %d: %v", v, err)
		}
		if !reflect.DeepEqual(f, first) || !reflect.DeepEqual(e.get(a.ID), first) {
			t.Fatalf("xóa lần hai, version %d: hồ sơ đổi", v)
		}
	}
}

func TestErase_WritesRefused(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	a := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.changeAccount(a.ID, "0123456789012", t0)
	free := e.webOrder(nil, "0901111001", t0)
	// Đơn của CTV bị tạm giữ rồi khách hủy: ghi nhận vẫn nằm trong hàng chờ sau khi CTV bị xóa.
	held := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0901111002", t0)
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().Cancel(t.Context(), tx, e.shop.Seller, held.ID, held.Version, "", order.CancelCustomerChangedMind, "", e.oa, t0)
		return err //nolint:wrapcheck // test
	})
	e.sync(held.ID, t0)
	e.staff.ExecSQL(t, e.tenant, `UPDATE affiliate.affiliate_attributions SET review_status = 'held', review_reason = 'same_address'
		WHERE order_id = $1`, held.ID)
	var att affiliate.Attribution
	e.app(func(tx pgx.Tx) (err error) {
		att, err = affiliate.AttributionByOrder(t.Context(), tx, held.ID)
		return err //nolint:wrapcheck // test
	})
	f := e.closeAndErase(a.ID)

	ctx := t.Context()
	ph, _ := customer.NormalizePhone("0912345679")
	for _, tt := range []struct {
		name string
		do   func(tx pgx.Tx) error
	}{
		{"sửa", func(tx pgx.Tx) error {
			_, err := e.w.Update(ctx, tx, f.ID, f.Version, affiliate.Input{FullName: "Tên Khác", Phone: ph}, e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"xác thực", func(tx pgx.Tx) error {
			_, err := e.w.VerifyIdentity(ctx, tx, f.ID, f.Version, "in_person", "", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"duyệt", func(tx pgx.Tx) error {
			_, err := e.w.Approve(ctx, tx, f.ID, f.Version, "", "", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"đổi mã", func(tx pgx.Tx) error {
			_, err := e.w.ChangeCode(ctx, tx, f.ID, f.Version, "", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"kích hoạt lại", func(tx pgx.Tx) error {
			_, err := e.w.SetStatus(ctx, tx, f.ID, f.Version, affiliate.StatusActive, "", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"đóng lại", func(tx pgx.Tx) error {
			_, err := e.w.SetStatus(ctx, tx, f.ID, f.Version, affiliate.StatusClosed, "đóng lại", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"điều chỉnh số dư", func(tx pgx.Tx) error {
			_, err := e.w.Adjust(ctx, tx, f.ID, 100000, "thưởng thêm sau khi xóa", "erase-adj", asOwner(e.sa), t0)
			return err //nolint:wrapcheck // test
		}},
		{"gắn vào đơn", func(tx pgx.Tx) error {
			_, err := e.w.SetOrderAttribution(ctx, tx, free.ID, &f.ID, 0, "khách nói CTV này giới thiệu", false, asOwner(e.sa), t0)
			return err //nolint:wrapcheck // test
		}},
		{"tính đơn đang giữ", func(tx pgx.Tx) error {
			_, err := e.w.ReviewAttribution(ctx, tx, att.ID, att.Version, true, "", e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"chấp nhận điều khoản", func(tx pgx.Tx) error {
			_, err := e.w.AcceptTerms(ctx, tx, f.ID, terms.ID, affiliate.ViaStaff, e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"nhập hồ sơ nhận tiền", func(tx pgx.Tx) error {
			_, err := e.w.PutProfile(ctx, tx, f.ID, affiliate.ProfileInput{
				IDNumber: "001090012345", BankBIN: "970436", BankName: "Vietcombank", BankAccount: "0999888777666", AccountHolder: "NGUYEN VAN NAM",
			}, e.sa, t0)
			return err //nolint:wrapcheck // test
		}},
		{"duyệt hồ sơ nhận tiền", func(tx pgx.Tx) error {
			_, err := e.w.VerifyProfile(ctx, tx, f.ID, 1, "", e.sb, t0)
			return err //nolint:wrapcheck // test
		}},
	} {
		if err := e.try(tt.do); !errors.Is(err, affiliate.ErrInvalidTransition) {
			t.Errorf("%s: %v, muốn ErrInvalidTransition", tt.name, err)
		}
	}
	if got := e.get(f.ID); !reflect.DeepEqual(got, f) {
		t.Errorf("hồ sơ đã xóa bị đổi\n có  %+v\n muốn %+v", got, f)
	}
	e.wantBalances("sau các lệnh bị chặn", f.ID, affiliate.Balances{})
	// Từ chối đơn đang giữ vẫn được, để dọn hàng chờ.
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.ReviewAttribution(ctx, tx, att.ID, att.Version, false, "CTV đã xóa", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
}

func TestApply_AfterErase(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	ctx := t.Context()
	first := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.changeAccount(first.ID, "0123456789012", t0)
	erased := e.closeAndErase(first.ID)
	e.app(func(tx pgx.Tx) error {
		if _, err := affiliate.ByWebAccount(ctx, tx, "wa_1"); !errors.Is(err, affiliate.ErrNotAffiliate) {
			t.Fatalf("cổng web của người đã xóa: %v, muốn ErrNotAffiliate", err)
		}
		return nil
	})

	second, err := e.apply(terms, "wa_1", "0912345678")
	if err != nil {
		t.Fatalf("đăng ký lại sau khi xóa: %v", err)
	}
	e.wantFreshProfile(second, erased)

	if _, err := e.apply(terms, "wa_2", "0912345678"); !errors.Is(err, affiliate.ErrPhoneTaken) {
		t.Fatalf("hồ sơ thứ ba cùng SĐT: %v, muốn ErrPhoneTaken", err)
	}
	if _, err := e.apply(terms, "wa_1", "0912345679"); !errors.Is(err, affiliate.ErrAlreadyApplied) {
		t.Fatalf("hồ sơ thứ ba cùng tài khoản web: %v, muốn ErrAlreadyApplied", err)
	}

	// Mã cũ đã nghỉ không cấp lại, kể cả cho chính người đó; tự sinh thì ra mã kế tiếp.
	e.app(func(tx pgx.Tx) (err error) {
		second, err = e.w.VerifyIdentity(ctx, tx, second.ID, second.Version, "video_call", "", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	approve := func(code string) error {
		return e.try(func(tx pgx.Tx) error {
			f, err := e.w.Approve(ctx, tx, second.ID, second.Version, "", code, e.sa, t0)
			if err == nil {
				second = f
			}
			return err //nolint:wrapcheck // test
		})
	}
	if err := approve("NAM001"); !errors.Is(err, affiliate.ErrCodeTaken) {
		t.Fatalf("xin lại mã cũ: %v, muốn ErrCodeTaken", err)
	}
	if err := approve(""); err != nil || second.Code.String != "NAM002" {
		t.Fatalf("mã mới: %q %v, muốn NAM002", second.Code.String, err)
	}

	e.wantOldCodeRetired(second.ID)
}

// wantFreshProfile: hồ sơ second đăng ký lại sau khi xóa phải là hồ sơ mới, không lấy lại gì của hồ sơ erased.
func (e *flowEnv) wantFreshProfile(second, erased affiliate.Affiliate) {
	t, ctx := e.t, e.t.Context()
	t.Helper()
	if second.ID == erased.ID || second.Status != affiliate.StatusPending || second.Code.Valid || second.IdentityVerifiedAt != nil ||
		second.ApprovedAt != nil || second.ErasedAt != nil {
		t.Fatalf("phải là hồ sơ mới, chờ xác thực lại: %+v", second)
	}
	e.wantBalances("hồ sơ mới", second.ID, affiliate.Balances{})
	e.app(func(tx pgx.Tx) error {
		p, err := affiliate.GetMaskedProfile(ctx, tx, second.ID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if p.Exists {
			t.Fatal("hồ sơ mới không được có thông tin nhận tiền cũ")
		}
		me, err := affiliate.ByWebAccount(ctx, tx, "wa_1")
		if err == nil && me.ID != second.ID {
			t.Fatal("cổng web phải ra hồ sơ mới")
		}
		return err //nolint:wrapcheck // test
	})
	if got := e.get(erased.ID); !reflect.DeepEqual(got, erased) {
		t.Fatalf("đăng ký lại làm đổi hồ sơ đã xóa: %+v", got)
	}
}

// wantOldCodeRetired: đơn dùng mã cũ không được ghi nhận, đơn tự mua bằng mã mới bị loại trên hồ sơ id.
func (e *flowEnv) wantOldCodeRetired(id uuid.UUID) {
	t, ctx := e.t, e.t.Context()
	t.Helper()
	// Mã cũ không còn ghi nhận đơn; SĐT có hai hồ sơ thì chống tự mua vẫn chạy trên hồ sơ mới.
	oldCode := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0901111001", t0.Add(3*time.Hour))
	self := e.webOrder(map[string]string{"typedCode": "NAM002"}, "0912345678", t0.Add(3*time.Hour))
	e.app(func(tx pgx.Tx) error {
		if _, err := affiliate.AttributionByOrder(ctx, tx, oldCode.ID); !errors.Is(err, affiliate.ErrNotFound) {
			t.Fatalf("đơn dùng mã đã nghỉ: %v, muốn ErrNotFound", err)
		}
		at, err := affiliate.AttributionByOrder(ctx, tx, self.ID)
		if err == nil && (at.AffiliateID != id || at.ReviewStatus != affiliate.ReviewRejected || at.ReviewReason != "self_purchase") {
			t.Fatalf("tự mua: %+v", at)
		}
		return err //nolint:wrapcheck // test
	})
}
