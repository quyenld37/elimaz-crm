package affiliate_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/xlsx"
	"elimaz.com.vn/crm/internal/testkit"
)

// Trọn luồng CTV trên PostgreSQL thật (CT01–CT10, TD10): đơn, giao, trả qua module order như màn hình; module CTV chỉ
// nghe mã đơn (OnOrderEvent) và đọc lại qua view.

// t0: lúc khách đặt (tháng 1/2027). Kỳ chi 2027-01 lập được từ 01/02/2027 00:00 giờ Việt Nam.
var t0 = time.Date(2027, 1, 10, 3, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // mốc giờ của test

const testKeys = "k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" // 32 byte 0 (base64)

type flowEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	tenant uuid.UUID
	shop   *invtest.Shop
	oa     order.Actor
	sa     affiliate.Actor // nhân viên (người lập)
	sb     affiliate.Actor // nhân viên thứ hai (người duyệt)
	w      affiliate.Writer
	v1, v2 uuid.UUID // biến thể 250.000 và 180.000
	cccds  map[uuid.UUID]string
}

// cccd là số CCCD mẫu của CTV id: mỗi người một số (CTV-9), người đầu tiên là 001090012345.
func (e *flowEnv) cccd(id uuid.UUID) string {
	if e.cccds == nil {
		e.cccds = map[uuid.UUID]string{}
	}
	if _, ok := e.cccds[id]; !ok {
		e.cccds[id] = fmt.Sprintf("%012d", 1090012345+len(e.cccds))
	}
	return e.cccds[id]
}

func newFlowEnv(t *testing.T) *flowEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	s.SeedAdminUnits(t)
	keys, err := fieldcrypt.ParseKeyring(logging.Secret(testKeys))
	if err != nil {
		t.Fatal(err)
	}
	e := &flowEnv{t: t, staff: s, tenant: s.Tenant(t, "A")}
	e.oa = order.Actor{TenantID: e.tenant, UserID: s.User(t, e.tenant, "nv1@elimaz.test", "active")}
	e.sa = affiliate.Actor{TenantID: e.tenant, StaffID: e.oa.UserID}
	e.sb = affiliate.Actor{TenantID: e.tenant, StaffID: s.User(t, e.tenant, "nv2@elimaz.test", "active")}
	e.w = affiliate.Writer{Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}, Keys: keys}
	s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		e.shop = invtest.NewShop(t, tx, e.tenant)
		e.v1 = e.shop.Variant(t, tx, e.shop.Seller, 250000, 50)
		e.v2 = e.shop.Variant(t, tx, e.shop.Seller, 180000, 50)
		return order.EnsureDefaults(t.Context(), tx, e.tenant)
	})
	return e
}

func (e *flowEnv) app(fn func(tx pgx.Tx) error) {
	e.t.Helper()
	if err := e.try(fn); err != nil {
		e.t.Fatal(err)
	}
}

func (e *flowEnv) try(fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, fn) //nolint:wrapcheck // test
}

func (e *flowEnv) ow() order.Writer {
	return order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
}

// open bật chương trình: điều khoản phát hành, quy tắc mặc định 3% và nhóm ctv 4% đã duyệt, chế độ pilot; còn lại theo mặc định.
func (e *flowEnv) open() affiliate.Terms {
	e.t.Helper()
	var terms affiliate.Terms
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		t, err := e.w.CreateTerms(ctx, tx, "2027-01-01", "Điều khoản CTV", "Một tầng, không phí tham gia.", e.sa, t0)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if terms, err = e.w.PublishTerms(ctx, tx, t.ID, e.sa, t0); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, in := range []affiliate.RuleInput{
			{Name: "Mặc định", Scope: "default", RateBP: 300},
			{Name: "Nhóm CTV", Scope: "tier", Tier: "ctv", RateBP: 400},
		} {
			r, err := e.w.CreateRule(ctx, tx, in, e.sa, t0)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			if _, err := e.w.ApproveRule(ctx, tx, r.ID, e.sb, t0); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		s, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.Mode = affiliate.ModePilot
		_, _, err = e.w.SaveSettings(ctx, tx, s, v, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	return terms
}

// ctv đăng ký qua web, xác thực, duyệt → CTV đang hoạt động mã NAM001.
func (e *flowEnv) ctv(terms affiliate.Terms, account, name, phone string) affiliate.Affiliate {
	e.t.Helper()
	return e.join(terms, account, name, phone, true)
}

// join đăng ký qua web rồi duyệt; verified: xác thực danh tính trước khi duyệt.
func (e *flowEnv) join(terms affiliate.Terms, account, name, phone string, verified bool) affiliate.Affiliate {
	e.t.Helper()
	var f affiliate.Affiliate
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		ph, _ := customer.NormalizePhone(phone)
		var err error
		if f, err = e.w.Apply(ctx, tx, affiliate.Input{FullName: name, Phone: ph, WebAccountID: account}, terms.ID, affiliate.Actor{TenantID: e.tenant}, t0); err != nil {
			return err //nolint:wrapcheck // test
		}
		if verified {
			if f, err = e.w.VerifyIdentity(ctx, tx, f.ID, f.Version, "video_call", "gọi video, khớp ảnh", e.sa, t0); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		f, err = e.w.Approve(ctx, tx, f.ID, f.Version, "", "", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	return f
}

func (e *flowEnv) click(code string, at time.Time) uuid.UUID {
	e.t.Helper()
	id := uuid.New()
	key := sha256.Sum256([]byte("phien-" + id.String()))
	e.app(func(tx pgx.Tx) error {
		r, err := e.w.RecordClick(e.t.Context(), tx, affiliate.ClickInput{
			ClickID: id, Code: code, LandingPath: "/san-pham/vay-hoa", SessionKey: key[:],
			UserAgent: "Mozilla/5.0 (iPhone) Safari", OccurredAt: at,
		}, at)
		if err == nil && !r.Valid {
			err = errors.New("lượt bấm không hợp lệ")
		}
		return err
	})
	return id
}

// webOrder tạo đơn web confirmed của khách phone với referral ref (nil: không), các dòng (v1 ×2 giảm 20.000, v2 ×1).
func (e *flowEnv) webOrder(ref map[string]string, phone string, at time.Time) order.Order {
	e.t.Helper()
	return e.place(e.webInput(ref, phone), at)
}

// webInput là đầu vào của webOrder, để ca thử đổi món, địa chỉ trước khi đặt (place).
func (e *flowEnv) webInput(ref map[string]string, phone string) order.CreateInput {
	var raw json.RawMessage
	if ref != nil {
		raw, _ = json.Marshal(ref)
	}
	return order.CreateInput{
		IdempotencyKey: uuid.New(), Channel: order.ChannelWeb, Intent: order.IntentConfirmed, SellerID: e.shop.Seller,
		WarehouseID: e.shop.Warehouse,
		Customer:    customer.OrderCustomerInput{FullName: "Chị Mai", Phone: phone, Source: "web"},
		Lines:       []order.LineInput{{VariantID: e.v1, Quantity: 2, LineDiscount: 20000}, {VariantID: e.v2, Quantity: 1}},
		ShippingFee: 30000, ReferralRef: raw,
		ShipAddress: &order.ShipAddress{Name: "Chị Mai", Phone: logging.Phone(phone), Line: "12 Lê Lợi", ProvinceCode: "T01", WardCode: "T01001"},
	}
}

// place tạo đơn in lúc at rồi giao sự kiện của nó cho module CTV.
func (e *flowEnv) place(in order.CreateInput, at time.Time) order.Order {
	e.t.Helper()
	var o order.Order
	e.app(func(tx pgx.Tx) error {
		res, err := e.ow().Create(e.t.Context(), tx, in, e.oa, at)
		o = res.Order
		return err //nolint:wrapcheck // test
	})
	e.sync(o.ID, at)
	return o
}

// changeAccount: CTV tự sửa số tài khoản nhận tiền trên website (hồ sơ về chưa duyệt).
func (e *flowEnv) changeAccount(id uuid.UUID, account string, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.PutProfile(e.t.Context(), tx, id, affiliate.ProfileInput{
			IDNumber: e.cccd(id), BankBIN: "970436", BankName: "Vietcombank", BankAccount: account, AccountHolder: "NGUYEN VAN NAM",
		}, affiliate.Actor{TenantID: e.tenant}, at)
		return err //nolint:wrapcheck // test
	})
}

// verifyProfile: kế toán (sb) duyệt lại hồ sơ nhận tiền.
func (e *flowEnv) verifyProfile(id uuid.UUID, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		p, err := affiliate.GetMaskedProfile(e.t.Context(), tx, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.VerifyProfile(e.t.Context(), tx, id, p.Version, "", e.sb, at)
		return err //nolint:wrapcheck // test
	})
}

// sync giao sự kiện đơn cho module CTV (như consumer).
func (e *flowEnv) sync(orderID uuid.UUID, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error { return e.w.OnOrderEvent(e.t.Context(), tx, e.tenant, orderID, at) })
}

func (e *flowEnv) deliver(o order.Order, at time.Time) uuid.UUID {
	e.t.Helper()
	s := e.ship(o, order.StepDelivered, at)
	e.sync(o.ID, at)
	return s
}

// ship gắn vận đơn mới cho đơn o rồi báo bước step của hãng; trả mã vận đơn.
func (e *flowEnv) ship(o order.Order, step order.ShipmentStep, at time.Time) uuid.UUID {
	e.t.Helper()
	s := uuid.New()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error { testkit.StubShipment(e.t, tx, o.ID, s); return nil })
	carrier := order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
	e.app(func(tx pgx.Tx) error {
		if err := e.ow().AttachShipmentBy(e.t.Context(), tx, e.shop.Seller, o.ID, s, e.oa, at); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := e.ow().OnShipmentEvent(e.t.Context(), tx, e.shop.Seller, o.ID, s, step, carrier, at)
		return err //nolint:wrapcheck // test
	})
	return s
}

// openReturn: khách báo trả qty chiếc của dòng i, kho chưa nhận.
func (e *flowEnv) openReturn(o order.Order, i, qty int, at time.Time) order.Return {
	e.t.Helper()
	in := order.CreateReturnInput{
		Kind: order.ReturnCustomer, Reason: "không vừa", Lines: []order.ReturnLineInput{{OrderItemID: o.Items[i].ID, Quantity: qty}},
	}
	var r order.Return
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.ow().CreateReturn(e.t.Context(), tx, e.shop.Seller, o.ID, in, e.oa, at)
		return err //nolint:wrapcheck // test
	})
	return r
}

// ret: khách trả qty chiếc của dòng i, kho nhận (tốt).
func (e *flowEnv) ret(o order.Order, i, qty int, at time.Time) {
	e.t.Helper()
	r := e.openReturn(o, i, qty, at)
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().ReceiveReturnQty(e.t.Context(), tx, e.shop.Seller, r.ID, r.Version,
			[]order.ReceiveQtyLine{{OrderItemID: o.Items[i].ID, Sellable: int32(qty)}}, e.oa, at) //nolint:gosec // test
		return err //nolint:wrapcheck // test
	})
	e.sync(o.ID, at)
}

// reverse: hãng sửa "đã giao" của vận đơn s, đơn về đã xác nhận; sự kiện chưa tới module CTV (gọi sync).
func (e *flowEnv) reverse(o order.Order, s uuid.UUID, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		applied, err := e.ow().ReverseDelivery(e.t.Context(), tx, e.shop.Seller, o.ID, s, uuid.New(), "carrier_corrected", e.oa, at)
		if err == nil && !applied {
			err = errors.New("đảo giao không áp dụng")
		}
		return err
	})
}

func (e *flowEnv) commissions(orderID uuid.UUID) []affiliate.CommissionRow {
	e.t.Helper()
	var rows []affiliate.CommissionRow
	e.app(func(tx pgx.Tx) (err error) {
		rows, err = affiliate.ListCommissions(e.t.Context(), tx, affiliate.CommissionFilter{OrderID: &orderID, Limit: 10})
		return err //nolint:wrapcheck // test
	})
	return rows
}

func (e *flowEnv) balances(id uuid.UUID) affiliate.Balances {
	e.t.Helper()
	var b affiliate.Balances
	e.app(func(tx pgx.Tx) (err error) { b, err = affiliate.GetBalances(e.t.Context(), tx, id); return err }) //nolint:wrapcheck // test
	return b
}

func (e *flowEnv) wantBalances(label string, id uuid.UUID, want affiliate.Balances) {
	e.t.Helper()
	if got := e.balances(id); got != want {
		e.t.Fatalf("%s: số dư %+v, muốn %+v", label, got, want)
	}
}

func (e *flowEnv) reconcileOK(label string) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		r, err := e.w.Reconcile(e.t.Context(), tx, e.tenant, t0)
		if err == nil && !r.Ok {
			e.t.Fatalf("%s: đối soát lệch %+v", label, r.Findings)
		}
		return err //nolint:wrapcheck // test
	})
}

func TestFlow_LinkOrderDeliverReturnApprovePay(t *testing.T) { //nolint:gocognit,funlen // một kịch bản đọc liền từ đầu tới cuối
	e := newFlowEnv(t)
	terms := e.open()
	a1 := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912 345 678")
	if a1.Code.String != "NAM001" || a1.Status != affiliate.StatusActive {
		t.Fatalf("CTV sau duyệt: %+v", a1)
	}

	// [CT01] Khách bấm link rồi đặt: ghi nhận link, hai dòng hoa hồng dự kiến 4%: 480.000 → 19.200, 180.000 → 7.200.
	click := e.click("NAM001", t0.Add(time.Hour)) // sau khi duyệt mới có mã
	o := e.webOrder(map[string]string{"linkCode": "NAM001", "clickId": click.String()}, "0901111222", t0.Add(2*time.Hour))
	cs := e.commissions(o.ID)
	if len(cs) != 2 {
		t.Fatalf("muốn 2 hoa hồng, có %d", len(cs))
	}
	var total int64
	for _, c := range cs {
		if c.AffiliateCommission.Status != "estimated" || !c.AffiliateCommission.Amount.Valid {
			t.Fatalf("hoa hồng dự kiến: %+v", c.AffiliateCommission)
		}
		total += c.AffiliateCommission.Amount.Int64
	}
	if total != 26400 {
		t.Fatalf("tổng hoa hồng dự kiến %d, muốn 26400", total)
	}
	e.wantBalances("dự kiến", a1.ID, affiliate.Balances{Estimated: 26400})

	// Sự kiện lặp: không đổi gì.
	e.sync(o.ID, t0.Add(2*time.Hour))
	e.wantBalances("lặp", a1.ID, affiliate.Balances{Estimated: 26400})

	// [CT02] Giao xong: chờ duyệt, hạn duyệt = giao + 14 ngày.
	deliveredAt := t0.Add(48 * time.Hour)
	e.deliver(o, deliveredAt)
	e.wantBalances("giao xong", a1.ID, affiliate.Balances{Pending: 26400})
	e.sync(o.ID, deliveredAt)
	e.wantBalances("giao xong lặp", a1.ID, affiliate.Balances{Pending: 26400})

	// [CT05] Khách trả 1 trong 2 chiếc dòng 1: đảo 9.600, không dư đồng.
	e.ret(o, 0, 1, deliveredAt.Add(time.Hour))
	e.wantBalances("trả 1 chiếc", a1.ID, affiliate.Balances{Pending: 16800})

	// [CT03] Duyệt: chưa tới hạn → 0; tới hạn → được duyệt.
	e.app(func(tx pgx.Tx) error {
		n, err := e.w.ApproveDue(e.t.Context(), tx, e.tenant, deliveredAt.AddDate(0, 0, 13))
		if err == nil && n["approved"] != 0 {
			t.Fatalf("duyệt sớm: %v", n)
		}
		return err //nolint:wrapcheck // test
	})
	e.app(func(tx pgx.Tx) error {
		n, err := e.w.ApproveDue(e.t.Context(), tx, e.tenant, deliveredAt.AddDate(0, 0, 14))
		if err == nil && n["approved"] != 2 {
			t.Fatalf("duyệt đúng hạn: %v", n)
		}
		return err //nolint:wrapcheck // test
	})
	e.wantBalances("đã duyệt", a1.ID, affiliate.Balances{Approved: 16800})
	e.reconcileOK("sau duyệt")

	// [CT04, CT10] Kỳ chi: kỳ thật cần kỳ thử xong; kỳ thử lập được; thiếu hồ sơ → không chi được (nhưng dưới ngưỡng → dồn).
	feb := time.Date(2027, 2, 2, 3, 0, 0, 0, time.UTC)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.CreateRun(e.t.Context(), tx, "2027-01", affiliate.RunReal, e.sa, feb)
		if !errors.Is(err, affiliate.ErrTrialRequired) {
			t.Fatalf("kỳ thật trước kỳ thử: %v", err)
		}
		_, err = e.w.CreateRun(e.t.Context(), tx, "2027-02", affiliate.RunTrial, e.sa, feb)
		if !errors.Is(err, affiliate.ErrPeriodNotEnded) {
			t.Fatalf("tháng chưa hết: %v", err)
		}
		return nil
	})
	var trial affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		trial, err = e.w.CreateRun(e.t.Context(), tx, "2027-01", affiliate.RunTrial, e.sa, feb)
		return err //nolint:wrapcheck // test
	})
	e.app(func(tx pgx.Tx) error {
		_, ps, err := affiliate.GetRun(e.t.Context(), tx, trial.ID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(ps) != 1 || ps[0].AffiliatePayout.Status != affiliate.PayoutCarried || ps[0].AffiliatePayout.CarryReason != "below_threshold" {
			t.Fatalf("kỳ thử: 16.800 < ngưỡng 200.000 phải dồn, có %+v", ps)
		}
		_, err = e.w.CompleteTrial(e.t.Context(), tx, trial.ID, trial.Version, "đã đối chiếu với kế toán ngày 03/02", e.sb, feb)
		return err //nolint:wrapcheck // test
	})

	// Hạ ngưỡng, thêm điều chỉnh +200.000 để đủ chi; hồ sơ nhận tiền chưa có → bị chặn; nhập hồ sơ, duyệt → chi được.
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		s, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.PayoutThreshold = 100000
		if _, _, err = e.w.SaveSettings(ctx, tx, s, v, e.sa, feb); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.Adjust(ctx, tx, a1.ID, 200000, "thưởng KOC tháng 1 theo thỏa thuận", "adj-1", asOwner(e.sa), t0.AddDate(0, 0, 20))
		return err //nolint:wrapcheck // test
	})
	var run affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		run, err = e.w.CreateRun(e.t.Context(), tx, "2027-01", affiliate.RunReal, e.sa, feb)
		return err //nolint:wrapcheck // test
	})
	e.app(func(tx pgx.Tx) error {
		_, ps, err := affiliate.GetRun(e.t.Context(), tx, run.ID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(ps) != 1 || ps[0].AffiliatePayout.Status != affiliate.PayoutBlocked {
			t.Fatalf("chưa hồ sơ, thuế chưa xác nhận: phải bị chặn, có %+v", ps)
		}
		want := map[string]bool{affiliate.BlockNoProfile: true, affiliate.BlockTax: true}
		for _, r := range ps[0].AffiliatePayout.BlockedReasons {
			delete(want, r)
		}
		if len(want) != 0 {
			t.Fatalf("thiếu lý do chặn %v trong %v", want, ps[0].AffiliatePayout.BlockedReasons)
		}
		return nil
	})
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		p, err := e.w.PutProfile(ctx, tx, a1.ID, affiliate.ProfileInput{
			IDNumber: "001090012345", BankBIN: "970436", BankName: "Vietcombank", BankAccount: "0123456789012", AccountHolder: "NGUYEN VAN NAM",
		}, affiliate.Actor{TenantID: e.tenant}, feb)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if !p.HolderMatches || p.BankLast4 != "9012" || p.IDLast4 != "2345" {
			t.Fatalf("hồ sơ che: %+v", p)
		}
		if _, err = e.w.VerifyProfile(ctx, tx, a1.ID, p.Version, "", e.sb, feb); err != nil {
			return err //nolint:wrapcheck // test
		}
		full, err := e.w.Reveal(ctx, tx, a1.ID, e.sb)
		if err != nil || full.BankAccount != "0123456789012" || full.TaxCode != "001090012345" {
			t.Fatalf("xem đầy đủ: %+v %v", full, err)
		}
		s, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err = e.w.ConfirmTax(ctx, tx, v, "kế toán Lan xác nhận 03/02/2027", e.sa, feb); err != nil {
			return err //nolint:wrapcheck // test
		}
		_ = s
		run, err = e.w.RefreshRun(ctx, tx, run.ID, run.Version, e.sa, feb)
		return err //nolint:wrapcheck // test
	})
	// Không có dữ liệu cá nhân thô trong bảng hồ sơ.
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM affiliate.affiliate_payout_profiles WHERE encode(bank_account_enc,'escape') LIKE '%0123456789012%' OR account_holder LIKE '%0123456789012%'"); n != 0 {
		t.Fatalf("số tài khoản thô trong bảng")
	}
	// Sửa số tài khoản sau khi lập kỳ: hồ sơ về chưa duyệt → duyệt kỳ bị chặn tới khi kế toán duyệt lại hồ sơ.
	e.changeAccount(a1.ID, "0999888777666", feb)
	e.app(func(tx pgx.Tx) error {
		if _, err := e.w.ApproveRun(e.t.Context(), tx, run.ID, run.Version, e.sb, feb); !errors.Is(err, affiliate.ErrProfileUnverified) {
			t.Fatalf("duyệt kỳ khi hồ sơ vừa đổi: %v", err)
		}
		return nil
	})
	e.verifyProfile(a1.ID, feb)
	// Người lập tự duyệt → bị chặn; người khác duyệt → được.
	e.app(func(tx pgx.Tx) error {
		if _, err := e.w.ApproveRun(e.t.Context(), tx, run.ID, run.Version, e.sa, feb); !errors.Is(err, affiliate.ErrSelfApproval) {
			t.Fatalf("tự duyệt: %v", err)
		}
		var err error
		run, err = e.w.ApproveRun(e.t.Context(), tx, run.ID, run.Version, e.sb, feb)
		return err //nolint:wrapcheck // test
	})
	var payout affiliate.Payout
	e.app(func(tx pgx.Tx) error {
		_, ps, err := affiliate.GetRun(e.t.Context(), tx, run.ID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		payout = ps[0].AffiliatePayout
		if payout.Status != affiliate.PayoutApproved || payout.Gross != 216800 || payout.TaxWithheld != 0 || payout.Net != 216800 {
			t.Fatalf("khoản đã duyệt: %+v", payout)
		}
		return nil
	})
	// Sửa tài khoản sau khi kỳ đã duyệt: bảng chuyển khoản không xuất được tới khi duyệt lại hồ sơ.
	e.changeAccount(a1.ID, "0123456789012", feb)
	e.app(func(tx pgx.Tx) error {
		if _, _, err := e.w.Export(e.t.Context(), tx, run.ID, e.sb); !errors.Is(err, affiliate.ErrProfileUnverified) {
			t.Fatalf("xuất khi hồ sơ vừa đổi: %v", err)
		}
		return nil
	})
	e.verifyProfile(a1.ID, feb)
	e.app(func(tx pgx.Tx) error {
		body, name, err := e.w.Export(e.t.Context(), tx, run.ID, e.sb)
		if err != nil || len(body) < 1000 || name != "hoa-hong-ctv-2027-01-real.xlsx" {
			t.Fatalf("xuất: %d byte %s %v", len(body), name, err)
		}
		return nil
	})
	e.app(func(tx pgx.Tx) error {
		p, err := e.w.RecordPaid(e.t.Context(), tx, payout.ID, payout.Version, "FT27033123456789", feb, e.sb, feb)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if p.Status != affiliate.PayoutPaid {
			t.Fatalf("ghi đã trả: %+v", p)
		}
		r, _, err := affiliate.GetRun(e.t.Context(), tx, run.ID)
		if err == nil && r.Status != affiliate.RunClosed {
			t.Fatalf("kỳ phải đóng khi mọi khoản xong: %s", r.Status)
		}
		return err //nolint:wrapcheck // test
	})
	e.wantBalances("đã trả", a1.ID, affiliate.Balances{Paid: 216800})
	for _, c := range e.commissions(o.ID) {
		if c.AffiliateCommission.Status != "paid" {
			t.Fatalf("hoa hồng sau khi trả: %+v", c.AffiliateCommission)
		}
	}
	e.reconcileOK("sau trả")

	// [CT07] Đã trả rồi khách trả nốt chiếc còn lại của dòng 1: thu hồi 9.600, số dư được duyệt âm, kỳ sau dồn.
	e.ret(o, 0, 1, feb.Add(time.Hour))
	e.wantBalances("thu hồi", a1.ID, affiliate.Balances{Approved: -9600, Paid: 216800})
	e.reconcileOK("sau thu hồi")
	mar := time.Date(2027, 3, 2, 3, 0, 0, 0, time.UTC)
	e.app(func(tx pgx.Tx) error {
		r, err := e.w.CreateRun(e.t.Context(), tx, "2027-02", affiliate.RunReal, e.sa, mar)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, ps, err := affiliate.GetRun(e.t.Context(), tx, r.ID)
		if err == nil && (len(ps) != 1 || ps[0].AffiliatePayout.CarryReason != "negative_balance") {
			t.Fatalf("số âm phải dồn kỳ sau: %+v", ps)
		}
		return err //nolint:wrapcheck // test
	})
}

// reopenThenCancel mở lại đơn đã hủy o (ADR-51): hoa hồng của ctv tính lại; hủy lần nữa: hoa hồng lại hủy.
func (e *flowEnv) reopenThenCancel(o order.Order, ctv uuid.UUID) {
	e.t.Helper()
	step := func(do func(tx pgx.Tx, version int64) error) {
		e.t.Helper()
		e.app(func(tx pgx.Tx) error {
			cur, err := order.Get(e.t.Context(), tx, e.shop.Seller, o.ID)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			return do(tx, cur.Version)
		})
		e.sync(o.ID, t0)
	}
	step(func(tx pgx.Tx, version int64) error {
		_, err := e.ow().Reopen(e.t.Context(), tx, e.shop.Seller, o.ID, order.ReopenInput{Version: version}, e.oa, t0)
		return err //nolint:wrapcheck // test
	})
	e.wantStatuses("mở lại đơn", o.ID, ctv, 2, "estimated", "")
	step(func(tx pgx.Tx, version int64) error {
		_, err := e.ow().Cancel(e.t.Context(), tx, e.shop.Seller, o.ID, version, "", order.CancelCustomerChangedMind, "", e.oa, t0)
		return err //nolint:wrapcheck // test
	})
	e.wantStatuses("hủy lần hai", o.ID, ctv, 2, "cancelled", "order_cancelled")
}

func TestFlow_CancelReturnBeforeDelivery_SelfPurchase_Idempotent(t *testing.T) {
	e := newFlowEnv(t)
	terms := e.open()
	a1 := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")

	// Mã khách tự nhập thắng link; đơn hủy → hoa hồng hủy, sổ trống.
	o := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0901111222", t0)
	e.app(func(tx pgx.Tx) error {
		a, err := affiliate.AttributionByOrder(e.t.Context(), tx, o.ID)
		if err == nil && a.SourceType != affiliate.SourceCode {
			t.Fatalf("mã nhập: %+v", a)
		}
		_, err = e.ow().Cancel(e.t.Context(), tx, e.shop.Seller, o.ID, o.Version, "", order.CancelCustomerChangedMind, "", e.oa, t0)
		return err //nolint:wrapcheck // test
	})
	e.sync(o.ID, t0)
	for _, c := range e.commissions(o.ID) {
		if c.AffiliateCommission.Status != "cancelled" || c.AffiliateCommission.CancelReason != "order_cancelled" {
			t.Fatalf("đơn hủy: %+v", c.AffiliateCommission)
		}
	}
	e.wantBalances("đơn hủy", a1.ID, affiliate.Balances{})

	e.reopenThenCancel(o, a1.ID)

	// [QĐ35] Tự mua: SĐT nhận là SĐT CTV → không tính.
	o2 := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0912345678", t0)
	e.app(func(tx pgx.Tx) error {
		a, err := affiliate.AttributionByOrder(e.t.Context(), tx, o2.ID)
		if err == nil && (a.ReviewStatus != affiliate.ReviewRejected || a.ReviewReason != "self_purchase") {
			t.Fatalf("tự mua: %+v", a)
		}
		return err //nolint:wrapcheck // test
	})
	if cs := e.commissions(o2.ID); len(cs) != 0 {
		t.Fatalf("tự mua không có hoa hồng, có %d", len(cs))
	}

	// Mã lạ, lượt bấm bịa → không ghi nhận; đơn kênh tay không ghi nhận.
	o3 := e.webOrder(map[string]string{"linkCode": "NAM001", "clickId": uuid.NewString()}, "0901111333", t0)
	e.app(func(tx pgx.Tx) error {
		if _, err := affiliate.AttributionByOrder(e.t.Context(), tx, o3.ID); !errors.Is(err, affiliate.ErrNotFound) {
			t.Fatalf("lượt bấm bịa: %v", err)
		}
		return nil
	})

	// Chương trình tắt sau khi đã ghi nhận: khoản đã hứa vẫn đi tiếp (giao → chờ duyệt).
	o4 := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0901111444", t0)
	e.app(func(tx pgx.Tx) error {
		s, v, err := affiliate.LoadSettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.Mode = affiliate.ModeOff
		_, _, err = e.w.SaveSettings(e.t.Context(), tx, s, v, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	e.deliver(o4, t0.Add(time.Hour))
	e.wantBalances("tắt vẫn ghi", a1.ID, affiliate.Balances{Pending: 26400})
	e.reconcileOK("cuối")
}

func TestFlow_DeliveryReversedThenRedelivered(t *testing.T) {
	e := newFlowEnv(t)
	terms := e.open()
	a1 := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	o := e.webOrder(map[string]string{"typedCode": "NAM001"}, "0901111222", t0)
	s := e.deliver(o, t0.Add(time.Hour))
	e.wantBalances("giao", a1.ID, affiliate.Balances{Pending: 26400})
	// [TD10] Hãng sửa "đã giao": về dự kiến, sổ về 0; giao lại: ghi nhận lần hai với khóa mới.
	e.reverse(o, s, t0.Add(2*time.Hour))
	e.sync(o.ID, t0.Add(2*time.Hour))
	e.wantBalances("đảo giao", a1.ID, affiliate.Balances{Estimated: 26400})
	// Giao lại cùng vận đơn thì sổ tồn của module order không cho (khóa bước); đường thật là hãng hoàn về → đơn hủy.
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM affiliate.affiliate_transfers"); n != 4 {
		t.Fatalf("muốn 4 bút toán (2 dòng × ghi nhận, đảo), có %d", n)
	}
	for _, c := range e.commissions(o.ID) {
		if c.AffiliateCommission.Status != "estimated" || c.AffiliateCommission.ApproveAfter != nil {
			t.Fatalf("sau đảo giao hoa hồng phải về dự kiến: %+v", c.AffiliateCommission)
		}
	}
	e.reconcileOK("cuối")
}

// Hãng báo đã giao, sửa lại thành hoàn, kho nhận hàng về: hoa hồng hủy, mọi ngăn về 0, không lượt duyệt nào nhặt lại. Kết
// quả như nhau dù hoa hồng đã Được duyệt hay chưa, dù sự kiện chạy từng cái hay dồn một lần.
func TestFlow_DeliveryReversedThenReturned(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name             string
		approved, atOnce bool
		entries          int
	}{
		{name: "chờ duyệt", entries: 8},
		{name: "chờ duyệt, sự kiện dồn", atOnce: true, entries: 8},
		{name: "được duyệt", approved: true, entries: 12},
		{name: "được duyệt, sự kiện dồn", approved: true, atOnce: true, entries: 12},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			f, o, shipment, due := e.deliveredOrder()
			if c.approved {
				e.wantApprove("trước khi đảo", due, 2, 0)
			}
			at := due.Add(time.Hour)
			e.reverse(o, shipment, at)
			if !c.atOnce {
				e.sync(o.ID, at)
				e.wantMoney("đảo giao", f.ID, affiliate.Balances{Estimated: orderCommission}, c.entries)
			}
			e.returnToShop(o, shipment, at)
			e.wantOrderStatus(o.ID, order.StatusReturned)
			for range 2 { // sự kiện lặp không đổi gì
				e.sync(o.ID, at)
				e.wantStatuses("hoàn về", o.ID, f.ID, 2, "cancelled", "returned_before_delivery")
				e.wantMoney("hoàn về", f.ID, affiliate.Balances{}, c.entries)
			}
			e.wantApprove("hết 14 ngày mới", at.AddDate(0, 0, 15), 0, 0)
			e.wantMoney("hết 14 ngày mới", f.ID, affiliate.Balances{}, c.entries)
			e.reconcileOK("cuối")
		})
	}
}

// onlyOrder đọc lại đơn duy nhất có hoa hồng của CTV id.
func (e *flowEnv) onlyOrder(id uuid.UUID) order.Order {
	e.t.Helper()
	var o order.Order
	e.app(func(tx pgx.Tx) error {
		rows, err := affiliate.ListCommissions(e.t.Context(), tx, affiliate.CommissionFilter{AffiliateID: &id, Limit: 1})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		o, err = order.Get(e.t.Context(), tx, e.shop.Seller, rows[0].AffiliateCommission.OrderID)
		return err //nolint:wrapcheck // test
	})
	return o
}

// Hoa hồng đã chi rồi đơn mới bị đảo và hoàn: khoản đã trả giữ nguyên trong sổ, số được duyệt âm để trừ kỳ sau.
func TestFlow_PaidThenReversedAndReturned(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	r := e.approvedRun("2027-01", inFeb)
	_, ps := e.run(r.ID)
	e.pay(ps[f.ID], inFeb)
	e.wantMoney("đã trả", f.ID, affiliate.Balances{Paid: orderCommission}, 10)

	o := e.onlyOrder(f.ID)
	e.reverse(o, *o.CurrentShipmentID, inMar)
	e.returnToShop(o, *o.CurrentShipmentID, inMar)
	e.sync(o.ID, inMar)
	e.wantStatuses("hoàn về", o.ID, f.ID, 2, "cancelled", "returned_before_delivery")
	e.wantMoney("hoàn về", f.ID, affiliate.Balances{Approved: -orderCommission, Paid: orderCommission}, 14)
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM affiliate.affiliate_transfers WHERE kind = 'clawback'"); n != 2 {
		t.Fatalf("muốn 2 bút toán thu hồi, có %d", n)
	}
	e.reconcileOK("cuối")
}

func TestFlow_PilotCapAndRules(t *testing.T) {
	e := newFlowEnv(t)
	terms := e.open()
	e.app(func(tx pgx.Tx) error {
		s, v, err := affiliate.LoadSettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.PilotMaxActive = 1
		_, _, err = e.w.SaveSettings(e.t.Context(), tx, s, v, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	err := e.try(func(tx pgx.Tx) error {
		ph, _ := customer.NormalizePhone("0987654321")
		f, err := e.w.Apply(e.t.Context(), tx, affiliate.Input{FullName: "Trần Thị Lan", Phone: ph, WebAccountID: "wa_2"}, terms.ID, affiliate.Actor{TenantID: e.tenant}, t0)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err = e.w.VerifyIdentity(e.t.Context(), tx, f.ID, f.Version, "vneid", "CCCD 001234567890", e.sa, t0); err == nil {
			t.Fatal("ghi chú có số giấy tờ phải bị từ chối")
		}
		if f, err = e.w.VerifyIdentity(e.t.Context(), tx, f.ID, f.Version, "vneid", "khớp VNeID", e.sa, t0); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.Approve(e.t.Context(), tx, f.ID, f.Version, "", "", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, affiliate.ErrPilotFull) {
		t.Fatalf("giới hạn pilot: %v", err)
	}
	// Quy tắc không hồi tố; bản 2 hiệu lực sau thì đơn cũ giữ bản 1 [CT09].
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		rules, err := affiliate.ListRules(ctx, tx, t0)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		var tier affiliate.Rule
		for _, r := range rules {
			if r.AffiliateCommissionRule.Scope == "tier" {
				tier = r.AffiliateCommissionRule
			}
		}
		past := t0.Add(-48 * time.Hour)
		r, err := e.w.CreateRule(ctx, tx, affiliate.RuleInput{RuleKey: &tier.RuleKey, Name: "Nhóm CTV v2", Scope: "tier", Tier: "ctv", RateBP: 450, ValidFrom: &past}, e.sa, t0)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := e.w.ApproveRule(ctx, tx, r.ID, e.sb, t0); !errors.Is(err, affiliate.ErrRetroactiveRule) {
			t.Fatalf("hồi tố: %v", err)
		}
		return nil
	})
}

// Số của các màn CTV (Task 711, mockup ux-ctv): ô đầu Danh sách, Sổ, báo cáo đi tới đâu, số đơn đã áp quy tắc; quy tắc
// mặc định không ngừng được khi chương trình đang chạy.
func TestFlow_ScreenNumbers(t *testing.T) { //nolint:gocognit // một kịch bản đọc liền
	e := newFlowEnv(t)
	terms := e.open()
	a1 := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912 345 678")
	click := e.click("NAM001", t0.Add(time.Hour))
	o := e.webOrder(map[string]string{"linkCode": "NAM001", "clickId": click.String()}, "0901111222", t0.Add(2*time.Hour))
	deliveredAt := t0.Add(48 * time.Hour)
	e.deliver(o, deliveredAt)
	e.ret(o, 0, 1, deliveredAt.Add(time.Hour)) // hoa hồng còn 9.600 + 7.200; tiền tính vẫn 480.000 + 180.000
	now := t0.AddDate(0, 0, 3)
	e.app(func(tx pgx.Tx) error {
		ctx := e.t.Context()
		m, err := affiliate.Summary(ctx, tx, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if m.ApprovedTotal != 0 || m.ReadyCount != 0 || m.ActiveRecent != 1 || m.MonthDelivered != 660000 || m.PrevMonthDelivered != 0 {
			t.Fatalf("ô số danh sách: %+v", m)
		}
		rows, err := affiliate.List(ctx, tx, affiliate.ListFilter{}, nil, 10, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(rows) != 1 || rows[0].AffiliateAffiliate.ID != a1.ID || rows[0].OrdersRecent != 1 || rows[0].DeliveredRecent != 660000 {
			t.Fatalf("dòng danh sách: %+v", rows)
		}
		if rows, err = affiliate.List(ctx, tx, affiliate.ListFilter{}, nil, 10, now.AddDate(0, 0, affiliate.RecentDays)); err != nil || rows[0].OrdersRecent != 0 {
			t.Fatalf("ngoài 30 ngày không đếm: %+v %v", rows, err)
		}
		c, err := affiliate.CommissionSummaryAt(ctx, tx, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if c.Estimated != 0 || c.Pending != 16800 || c.PendingItems != 2 || c.Approved != 0 || c.PaidMonth != 0 {
			t.Fatalf("ô số sổ: %+v", c)
		}
		f, err := affiliate.Funnel(ctx, tx, t0, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if f.Orders != 1 || f.NotCancelled != 1 || f.Delivered != 1 || f.ShopOrders != 1 || f.Kept != f.ShopKept {
			t.Fatalf("đơn đi tới đâu: %+v", f)
		}
		rep, days, err := affiliate.Report(ctx, tx, t0, now, nil)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(rep) != 1 || rep[0].DeliveredOrders != 1 || rep[0].Commission != 16800 || len(days) != 1 || days[0].Commission != 16800 {
			t.Fatalf("báo cáo: %+v %+v", rep, days)
		}
		rules, err := affiliate.ListRules(ctx, tx, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		var def affiliate.Rule
		for _, r := range rules {
			switch r.AffiliateCommissionRule.Scope {
			case "tier":
				if r.OrdersRecent != 1 {
					t.Fatalf("quy tắc nhóm đã áp 1 đơn: %+v", r)
				}
			case "default":
				def = r.AffiliateCommissionRule
				if r.OrdersRecent != 0 {
					t.Fatalf("quy tắc mặc định chưa áp đơn nào: %+v", r)
				}
			}
		}
		if _, err := e.w.RetireRule(ctx, tx, def.ID, e.sa, now); !errors.Is(err, affiliate.ErrDefaultRuleNeeded) {
			t.Fatalf("ngừng quy tắc mặc định khi đang thử: %v", err)
		}
		checkCommissionExport(t, tx, o.Code, now)
		y, err := affiliate.PaidThisYear(ctx, tx, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if y.Net != 0 || y.Runs != 0 {
			t.Fatalf("chưa chi gì trong năm: %+v", y)
		}
		return nil
	})
}

// checkCommissionExport: tệp Excel sổ có tiêu đề cột, hai món của đơn orderCode (mã đơn, CTV, giai đoạn); lọc "Đã trả"
// thì chỉ còn dòng tiêu đề.
func checkCommissionExport(t *testing.T, tx pgx.Tx, orderCode string, now time.Time) {
	t.Helper()
	ctx := t.Context()
	body, name, err := affiliate.ExportCommissions(ctx, tx, affiliate.CommissionFilter{}, now)
	if err != nil {
		t.Fatalf("xuất sổ: %v", err)
	}
	xs, err := xlsx.ReadRows(bytes.NewReader(body), int64(len(body)), xlsx.DefaultLimits())
	if err != nil || name != "so-hoa-hong-2027-01-13.xlsx" || len(xs) != 3 {
		t.Fatalf("tệp sổ: %s %d dòng %v", name, len(xs), err)
	}
	if xs[0].Cells[1] != "Mã đơn" || xs[0].Cells[11] != "Giai đoạn" || xs[1].Cells[1] != orderCode || xs[1].Cells[2] != "NAM001" ||
		xs[1].Cells[11] != "Chờ duyệt" {
		t.Fatalf("nội dung tệp sổ: %+v", xs[:2])
	}
	for i, r := range sheetRows(t, body, "xl/worksheets/sheet1.xml") {
		for col, c := range map[string]int{"H": 7, "J": 9, "K": 10} { // tiền tính, hoa hồng, đã trừ
			wantNumber(t, r, fmt.Sprintf("%s%d", col, i+2), xs[i+1].Cells[c])
		}
	}
	if body, _, err = affiliate.ExportCommissions(ctx, tx, affiliate.CommissionFilter{Status: "paid"}, now); err != nil {
		t.Fatalf("xuất sổ: %v", err)
	}
	if xs, err = xlsx.ReadRows(bytes.NewReader(body), int64(len(body)), xlsx.DefaultLimits()); err != nil || len(xs) != 1 {
		t.Fatalf("lọc rỗng: chỉ dòng tiêu đề, có %d %v", len(xs), err)
	}
}

// Biểu đồ theo ngày và bảng theo CTV đếm cùng một số đơn: đơn đã xóa không có ở cả hai, lượt bấm vẫn còn.
func TestReport_DeletedOrderCountedNowhere(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912 345 678")
	click := e.click("NAM001", t0.Add(time.Hour))
	ref := map[string]string{"linkCode": "NAM001", "clickId": click.String()}
	e.webOrder(ref, "0901111222", t0.Add(2*time.Hour))
	gone := e.webOrder(ref, "0903333444", t0.Add(3*time.Hour))
	want := func(label string, orders int32) {
		t.Helper()
		e.app(func(tx pgx.Tx) error {
			rows, days, err := affiliate.Report(t.Context(), tx, t0, t0.AddDate(0, 0, 3), nil)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			if len(rows) != 1 || len(days) != 1 || rows[0].Orders != orders || days[0].Orders != orders || days[0].Clicks != 1 {
				t.Fatalf("%s, muốn %d đơn: %+v %+v", label, orders, rows, days)
			}
			return nil
		})
	}
	want("trước khi xóa", 2)
	e.deleteOrder(gone.ID)
	want("sau khi xóa", 1)
}
