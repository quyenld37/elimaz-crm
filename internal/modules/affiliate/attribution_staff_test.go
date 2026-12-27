package affiliate_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Nhân viên xử lý ghi nhận trên PostgreSQL thật: nhả hay từ chối ghi nhận tạm giữ, gắn, bỏ, đổi CTV của đơn
// (docs/plan/ctv.md việc 10). Mỗi ca kiểm cả số dư lẫn dòng sổ thô (wantMoney).

const staffReason = "khách xác nhận qua điện thoại"

func (e *flowEnv) attribution(orderID uuid.UUID) affiliate.Attribution {
	e.t.Helper()
	var a affiliate.Attribution
	e.app(func(tx pgx.Tx) (err error) {
		a, err = affiliate.AttributionByOrder(e.t.Context(), tx, orderID)
		return err //nolint:wrapcheck // test
	})
	return a
}

func (e *flowEnv) noAttribution(label string, orderID uuid.UUID) {
	e.t.Helper()
	e.refused(label, affiliate.ErrNotFound, func(tx pgx.Tx) error {
		_, err := affiliate.AttributionByOrder(e.t.Context(), tx, orderID)
		return err //nolint:wrapcheck // test
	})
}

// review xử lý ghi nhận a bằng nhân viên thứ hai.
func (e *flowEnv) review(a affiliate.Attribution, release bool, reason string, at time.Time) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.ReviewAttribution(e.t.Context(), tx, a.ID, a.Version, release, reason, e.sb, at)
		return err //nolint:wrapcheck // test
	}
}

// assign gắn CTV to (nil: bỏ) cho đơn orderID với lý do hợp lệ.
func (e *flowEnv) assign(orderID uuid.UUID, to *uuid.UUID, version int64, override bool) func(tx pgx.Tx) error {
	return e.assignBecause(staffReason, orderID, to, version, override)
}

// asOwner là người a khi đang ở nhóm Chủ shop.
func asOwner(a affiliate.Actor) affiliate.Actor {
	a.Owner = true
	return a
}

// assignBecause như assign với lý do reason; người làm là Chủ shop nên có hiệu lực ngay (CTV-8).
func (e *flowEnv) assignBecause(reason string, orderID uuid.UUID, to *uuid.UUID, version int64, override bool) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.SetOrderAttribution(e.t.Context(), tx, orderID, to, version, reason, override, asOwner(e.sb), t0.AddDate(0, 0, 3))
		return err //nolint:wrapcheck // test
	}
}

// wantNote kiểm ghi nhận của đơn giữ mã lý do code, nguyên văn lý do note, người xử lý (nhân viên thứ hai) và lúc xử lý at.
func (e *flowEnv) wantNote(label string, orderID uuid.UUID, code, note string, at time.Time) {
	e.t.Helper()
	a := e.attribution(orderID)
	if a.ReviewReason != code || a.ReviewNote != note {
		e.t.Fatalf("%s: mã %q, lý do %q; muốn %q, %q", label, a.ReviewReason, a.ReviewNote, code, note)
	}
	if a.ReviewedBy == nil || *a.ReviewedBy != e.sb.StaffID || a.ReviewedAt == nil || !a.ReviewedAt.Equal(at) {
		e.t.Fatalf("%s: xử lý bởi %v lúc %v, muốn %v lúc %v", label, a.ReviewedBy, a.ReviewedAt, e.sb.StaffID, at)
	}
}

// wantStatuses kiểm hoa hồng của CTV id ở đơn orderID: đúng n dòng, cùng trạng thái và lý do hủy.
func (e *flowEnv) wantStatuses(label string, orderID, id uuid.UUID, n int, status, cancelReason string) {
	e.t.Helper()
	got := 0
	for _, r := range e.commissions(orderID) {
		c := r.AffiliateCommission
		if c.AffiliateID != id {
			continue
		}
		got++
		if c.Status != status || c.CancelReason != cancelReason {
			e.t.Fatalf("%s: hoa hồng %s/%q, muốn %s/%q", label, c.Status, c.CancelReason, status, cancelReason)
		}
	}
	if got != n {
		e.t.Fatalf("%s: có %d hoa hồng, muốn %d", label, got, n)
	}
}

// heldOrder dựng một CTV có hai đơn 660.000đ của một người nhận với mốc 1.000.000đ: đơn đầu tính bình thường, đơn sau tạm
// giữ (buyer_total).
func (e *flowEnv) heldOrder() (f affiliate.Affiliate, first, held order.Order) {
	e.t.Helper()
	f = e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.changeSettings(t0, func(s *affiliate.Settings) { s.BuyerHoldAmount = 1_000_000 })
	ref := map[string]string{"typedCode": f.Code.String}
	first = e.webOrder(ref, "0901111222", t0)
	held = e.webOrder(ref, "0901111222", t0.Add(time.Hour))
	if a := e.attribution(first.ID); a.ReviewStatus != affiliate.ReviewOK {
		e.t.Fatalf("đơn đầu: %+v", a)
	}
	if a := e.attribution(held.ID); a.ReviewStatus != affiliate.ReviewHeld || a.ReviewReason != "buyer_total" {
		e.t.Fatalf("đơn thứ hai phải tạm giữ: %+v", a)
	}
	e.wantMoney("tạm giữ", f.ID, affiliate.Balances{Estimated: 2 * orderCommission}, 0)
	return f, first, held
}

// Đang giữ thì hoa hồng tới hạn vẫn chưa duyệt; nhả thì được duyệt.
func TestReview_Release(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, _, held := e.heldOrder()
	deliveredAt := t0.Add(2 * time.Hour)
	e.deliver(held, deliveredAt)
	due := deliveredAt.AddDate(0, 0, 14)
	if n := e.approveDue(due); n["approved"] != 0 || n["skipped"] != 2 {
		t.Fatalf("đang tạm giữ mà vẫn duyệt: %v", n)
	}
	e.wantMoney("đang giữ", f.ID, affiliate.Balances{Estimated: orderCommission, Pending: orderCommission}, 4)

	e.app(e.review(e.attribution(held.ID), true, "", due))
	a := e.attribution(held.ID)
	if a.ReviewStatus != affiliate.ReviewOK || a.ReviewReason != "" || a.AffiliateID != f.ID || a.SourceType != affiliate.SourceCode ||
		a.ReviewedBy == nil || *a.ReviewedBy != e.sb.StaffID || a.ReviewedAt == nil {
		t.Fatalf("ghi nhận sau nhả: %+v", a)
	}
	if n := e.approveDue(due); n["approved"] != 2 || n["skipped"] != 0 {
		t.Fatalf("nhả rồi phải duyệt được: %v", n)
	}
	e.wantStatuses("sau nhả", held.ID, f.ID, 2, "approved", "")
	e.wantMoney("sau nhả", f.ID, affiliate.Balances{Estimated: orderCommission, Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

// Từ chối: hoa hồng đã vào sổ bị đảo hết, đơn khác của CTV giữ nguyên.
func TestReview_RejectReversesLedger(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, first, held := e.heldOrder()
	at := t0.Add(2 * time.Hour)
	e.deliver(held, at)
	e.wantMoney("đã vào sổ", f.ID, affiliate.Balances{Estimated: orderCommission, Pending: orderCommission}, 4)

	e.app(e.review(e.attribution(held.ID), false, "đơn ảo", at))
	if a := e.attribution(held.ID); a.ReviewStatus != affiliate.ReviewRejected || a.ReviewReason != "manual" || a.AffiliateID != f.ID {
		t.Fatalf("ghi nhận sau từ chối: %+v", a)
	}
	e.wantStatuses("đơn bị từ chối", held.ID, f.ID, 2, "cancelled", "attribution_rejected")
	e.wantStatuses("đơn khác", first.ID, f.ID, 2, "estimated", "")
	e.wantMoney("sau từ chối", f.ID, affiliate.Balances{Estimated: orderCommission}, 8)

	// Sự kiện đơn tới lại không ghi thêm gì.
	e.sync(held.ID, at.Add(time.Hour))
	e.wantMoney("sự kiện lặp", f.ID, affiliate.Balances{Estimated: orderCommission}, 8)
	e.reconcileOK("cuối")
}

func TestReview_Refused(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, first, held := e.heldOrder()
	h := e.attribution(held.ID)
	for _, reason := range []string{"", "ab", "  ab  "} {
		e.refusedField("từ chối với lý do "+reason, "reason", e.review(h, false, reason, t0))
	}
	ok := e.attribution(first.ID)
	e.refused("nhả ghi nhận không giữ", affiliate.ErrInvalidTransition, e.review(ok, true, "", t0))
	e.refused("từ chối ghi nhận không giữ", affiliate.ErrInvalidTransition, e.review(ok, false, "đơn ảo", t0))
	if a := e.attribution(held.ID); a.ReviewStatus != affiliate.ReviewHeld || a.Version != h.Version {
		t.Fatalf("ghi nhận đang giữ bị đổi: %+v", a)
	}
	if a := e.attribution(first.ID); a.ReviewStatus != affiliate.ReviewOK || a.Version != ok.Version {
		t.Fatalf("ghi nhận đang tính bị đổi: %+v", a)
	}
	e.wantMoney("không đổi", f.ID, affiliate.Balances{Estimated: 2 * orderCommission}, 0)
}

// Lý do nhân viên nhập được giữ nguyên văn (bỏ khoảng trắng hai đầu), kèm ai và lúc nào; mã lý do không đổi nghĩa.
func TestReview_KeepsNote(t *testing.T) {
	t.Parallel()
	const note = "Đơn ảo: khách báo <không đặt>, đã gọi 2 lần"
	for _, c := range []struct {
		name, reason, note, code string
		release                  bool
		money                    affiliate.Balances
	}{
		{name: "không tính", reason: "  " + note + " ", note: note, code: "manual", money: affiliate.Balances{Estimated: orderCommission}},
		{name: "cho tính có lý do", reason: note, note: note, release: true, money: affiliate.Balances{Estimated: 2 * orderCommission}},
		{name: "cho tính không lý do", release: true, money: affiliate.Balances{Estimated: 2 * orderCommission}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			f, first, held := e.heldOrder()
			if a := e.attribution(held.ID); a.ReviewNote != "" || a.ReviewedBy != nil {
				t.Fatalf("máy tạm giữ thì chưa có lý do của người: %+v", a)
			}
			at := t0.Add(2 * time.Hour)
			e.app(e.review(e.attribution(held.ID), c.release, c.reason, at))
			e.wantNote("sau xử lý", held.ID, c.code, c.note, at)
			if a := e.attribution(first.ID); a.ReviewNote != "" {
				t.Fatalf("lý do lọt sang đơn khác: %+v", a)
			}
			e.wantMoney("sau xử lý", f.ID, c.money, 0)
		})
	}
}

// Lý do dài nhất 500 ký tự (không phải byte); dài hơn là lỗi ô reason, không phải lỗi CHECK của database.
func TestReview_NoteTooLong(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	_, _, held := e.heldOrder()
	h := e.attribution(held.ID)
	for name, release := range map[string]bool{"cho tính": true, "không tính": false} {
		e.refusedField(name+", 501 ký tự", "reason", e.review(h, release, strings.Repeat("\u1ed1", 501), t0))
	}
	if a := e.attribution(held.ID); a.ReviewStatus != affiliate.ReviewHeld || a.Version != h.Version || a.ReviewNote != "" {
		t.Fatalf("ghi nhận bị đổi khi lý do sai: %+v", a)
	}
	longest := strings.Repeat("\u1ed1", 500)
	e.app(e.review(h, false, longest, t0))
	e.wantNote("500 ký tự", held.ID, "manual", longest, t0)
}

// Đơn web không có mã giới thiệu: nhân viên gắn CTV thì có hoa hồng như đơn thường.
func TestSetAttribution_New(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	o := e.webOrder(nil, "0901111222", t0)
	e.noAttribution("đơn không mã", o.ID)

	e.app(e.assign(o.ID, &f.ID, 0, false))
	a := e.attribution(o.ID)
	if a.AffiliateID != f.ID || a.SourceType != affiliate.SourceStaff || a.ReviewStatus != affiliate.ReviewOK || a.ReviewReason != "" {
		t.Fatalf("ghi nhận mới: %+v", a)
	}
	e.wantStatuses("vừa gắn", o.ID, f.ID, 2, "estimated", "")
	e.wantMoney("vừa gắn", f.ID, affiliate.Balances{Estimated: orderCommission}, 0)
	e.deliver(o, t0.Add(time.Hour))
	e.wantMoney("giao xong", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.reconcileOK("cuối")
}

// Bỏ CTV: giữ CTV cũ trên ghi nhận nhưng không tính; giao xong cũng không vào sổ.
func TestSetAttribution_Remove(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111222", t0)
	e.wantMoney("trước khi bỏ", f.ID, affiliate.Balances{Estimated: orderCommission}, 0)

	e.app(e.assign(o.ID, nil, e.attribution(o.ID).Version, false))
	a := e.attribution(o.ID)
	if a.AffiliateID != f.ID || a.SourceType != affiliate.SourceCode || a.ReviewStatus != affiliate.ReviewRejected || a.ReviewReason != "manual" {
		t.Fatalf("ghi nhận sau khi bỏ: %+v", a)
	}
	e.wantMoney("sau khi bỏ", f.ID, affiliate.Balances{}, 0)
	e.deliver(o, t0.Add(time.Hour))
	e.wantStatuses("giao xong", o.ID, f.ID, 2, "cancelled", "attribution_rejected")
	e.wantMoney("giao xong", f.ID, affiliate.Balances{}, 0)
	e.reconcileOK("cuối")
}

// newTwoCTV mở chương trình với hai CTV đang hoạt động: from (người được ghi nhận) và to (người nhân viên đổi sang).
func newTwoCTV(t *testing.T) (e *flowEnv, from, to affiliate.Affiliate) {
	t.Helper()
	e = newFlowEnv(t)
	terms := e.open()
	from = e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	to = e.ctv(terms, "wa_2", "Trần Thị Lan", "0987654321")
	return e, from, to
}

func TestSetAttribution_Change(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, "0901111222", t0)

	e.app(e.assign(o.ID, &to.ID, e.attribution(o.ID).Version, false))
	a := e.attribution(o.ID)
	if a.AffiliateID != to.ID || a.SourceType != affiliate.SourceStaff || a.ReviewStatus != affiliate.ReviewOK || a.ReviewReason != "" {
		t.Fatalf("ghi nhận sau khi đổi: %+v", a)
	}
	e.wantStatuses("CTV cũ", o.ID, from.ID, 2, "cancelled", "attribution_changed")
	e.wantStatuses("CTV mới", o.ID, to.ID, 2, "estimated", "")
	e.wantMoney("CTV cũ", from.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV mới", to.ID, affiliate.Balances{Estimated: orderCommission}, 0)

	e.deliver(o, t0.Add(time.Hour))
	e.wantMoney("CTV cũ, giao xong", from.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV mới, giao xong", to.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.reconcileOK("cuối")
}

// Gắn, đổi rồi bỏ CTV: mỗi lần giữ đúng lý do của lần đó. Lý do quá dài thì từ chối ở cả đường gắn mới lẫn đường đổi.
func TestSetAttribution_KeepsNote(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(nil, "0901111222", t0)
	at := t0.AddDate(0, 0, 3)
	longest, tooLong := strings.Repeat("\u1ed1", 500), strings.Repeat("\u1ed1", 501)

	e.refusedField("gắn mới, 501 ký tự", "reason", e.assignBecause(tooLong, o.ID, &from.ID, 0, false))
	e.noAttribution("sau từ chối", o.ID)
	e.app(e.assignBecause("  "+staffReason+" ", o.ID, &from.ID, 0, false))
	e.wantNote("gắn mới", o.ID, "", staffReason, at)

	version := e.attribution(o.ID).Version
	e.refusedField("đổi, 501 ký tự", "reason", e.assignBecause(tooLong, o.ID, &to.ID, version, false))
	e.wantNote("sau từ chối", o.ID, "", staffReason, at)
	e.app(e.assignBecause(longest, o.ID, &to.ID, version, false))
	e.wantNote("đổi", o.ID, "", longest, at)

	const removed = "khách tự tìm thấy shop"
	e.app(e.assignBecause(removed, o.ID, nil, version+1, false))
	e.wantNote("bỏ", o.ID, "manual", removed, at)
	e.wantMoney("CTV đầu", from.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV sau", to.ID, affiliate.Balances{}, 0)
}

// carrierReturn: hãng lấy hàng, không giao được, kho nhận lại đủ → đơn returned.
func (e *flowEnv) carrierReturn(o order.Order, at time.Time) {
	e.t.Helper()
	e.returnToShop(o, e.ship(o, order.StepPickedUp, at), at)
	e.sync(o.ID, at)
}

// returnToShop: hãng hoàn vận đơn s của đơn đã xác nhận, kho nhận lại đủ → đơn returned; sự kiện chưa tới module CTV.
func (e *flowEnv) returnToShop(o order.Order, s uuid.UUID, at time.Time) {
	e.t.Helper()
	carrier := order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
	e.app(func(tx pgx.Tx) error {
		ctx, w, seller := e.t.Context(), e.ow(), e.shop.Seller
		if _, err := w.OnShipmentReturning(ctx, tx, seller, o.ID, s, carrier, at); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err := order.CarrierReturnFor(ctx, tx, seller, s)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		lines := make([]order.ReceiveQtyLine, 0, len(o.Items))
		for _, it := range o.Items {
			lines = append(lines, order.ReceiveQtyLine{OrderItemID: it.ID, Sellable: it.Qty})
		}
		_, err = w.ReceiveReturnQty(ctx, tx, seller, r.ID, r.Version, lines, e.oa, at)
		return err //nolint:wrapcheck // test
	})
}

// Đơn đã giao, hủy, hoàn: không có quyền ghi đè thì khóa, có quyền thì đổi được. Chỉ đơn đã giao có tiền để chuyển sang
// CTV mới.
func TestSetAttribution_Locked(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	at := t0.Add(time.Hour)
	for _, c := range []struct {
		status, phone string
		finish        func(o order.Order)
		// Sổ của CTV cũ trước và sau khi đổi, của CTV mới sau khi đổi (cộng dồn qua các ca).
		before     affiliate.Balances
		beforeRows int
		toBefore   affiliate.Balances
		toRows     int
	}{
		{
			status: order.StatusDelivered, phone: "0901111221",
			finish: func(o order.Order) { e.deliver(o, at) },
			before: affiliate.Balances{Pending: orderCommission}, beforeRows: 4,
		},
		{
			status: order.StatusCancelled, phone: "0901111222",
			finish: func(o order.Order) {
				e.app(func(tx pgx.Tx) error {
					_, err := e.ow().Cancel(e.t.Context(), tx, e.shop.Seller, o.ID, o.Version, "", order.CancelCustomerChangedMind, "", e.oa, at)
					return err //nolint:wrapcheck // test
				})
				e.sync(o.ID, at)
			},
			beforeRows: 8, toBefore: affiliate.Balances{Pending: orderCommission}, toRows: 4,
		},
		{
			status: order.StatusReturned, phone: "0901111223",
			finish:     func(o order.Order) { e.carrierReturn(o, at) },
			beforeRows: 8, toBefore: affiliate.Balances{Pending: orderCommission}, toRows: 4,
		},
	} {
		o := e.webOrder(map[string]string{"typedCode": from.Code.String}, c.phone, t0)
		c.finish(o)
		e.wantOrderStatus(o.ID, c.status)
		a := e.attribution(o.ID)
		for name, id := range map[string]*uuid.UUID{"đổi": &to.ID, "bỏ": nil} {
			e.refused(c.status+" không quyền ghi đè, "+name, affiliate.ErrAttributionLocked, e.assign(o.ID, id, a.Version, false))
		}
		if got := e.attribution(o.ID); got.AffiliateID != from.ID || got.Version != a.Version {
			t.Fatalf("%s: ghi nhận đã khóa bị đổi: %+v", c.status, got)
		}
		e.wantMoney(c.status+" đang khóa, CTV cũ", from.ID, c.before, c.beforeRows)
		e.wantMoney(c.status+" đang khóa, CTV mới", to.ID, c.toBefore, c.toRows)

		e.app(e.assign(o.ID, &to.ID, a.Version, true))
		if got := e.attribution(o.ID); got.AffiliateID != to.ID || got.SourceType != affiliate.SourceStaff || got.ReviewStatus != affiliate.ReviewOK {
			t.Fatalf("%s: ghi đè: %+v", c.status, got)
		}
		e.wantMoney(c.status+" ghi đè, CTV cũ", from.ID, affiliate.Balances{}, 8)
		e.wantMoney(c.status+" ghi đè, CTV mới", to.ID, affiliate.Balances{Pending: orderCommission}, 4)
	}
	e.reconcileOK("cuối")
}

func (e *flowEnv) wantOrderStatus(id uuid.UUID, want string) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		o, err := order.Get(e.t.Context(), tx, e.shop.Seller, id)
		if err == nil && o.Status != want {
			err = errors.New("đơn " + o.Status + ", muốn " + want)
		}
		return err
	})
}

// draftOrder: đơn nháp một dòng của kênh channel, chưa địa chỉ, không mã giới thiệu.
func (e *flowEnv) draftOrder(channel string) order.Order {
	e.t.Helper()
	var o order.Order
	e.app(func(tx pgx.Tx) error {
		res, err := e.ow().Create(e.t.Context(), tx, order.CreateInput{
			IdempotencyKey: uuid.New(), Channel: channel, Intent: order.IntentDraft, SellerID: e.shop.Seller, WarehouseID: e.shop.Warehouse,
			Customer: customer.OrderCustomerInput{FullName: "Chị Mai", Phone: "0901111333"},
			Lines:    []order.LineInput{{VariantID: e.v1, Quantity: 1}},
		}, e.oa, t0)
		o = res.Order
		return err //nolint:wrapcheck // test
	})
	return o
}

func TestSetAttribution_Refused(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	f := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345678")
	off := e.ctv(terms, "wa_2", "Trần Thị Lan", "0987654321")
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.SetStatus(e.t.Context(), tx, off.ID, off.Version, affiliate.StatusSuspended, "chờ kiểm tra đơn", e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	web := e.webOrder(nil, "0901111222", t0)

	for _, reason := range []string{"", "123456789", "  12345678  "} {
		e.refusedField("lý do ngắn "+reason, "reason", func(tx pgx.Tx) error {
			_, err := e.w.SetOrderAttribution(e.t.Context(), tx, web.ID, &f.ID, 0, reason, true, asOwner(e.sb), t0)
			return err //nolint:wrapcheck // test
		})
	}
	for _, channel := range []string{order.ChannelManual, order.ChannelFacebook} {
		o := e.draftOrder(channel)
		e.refused("đơn kênh "+channel, affiliate.ErrInvalidTransition, e.assign(o.ID, &f.ID, 0, true))
		e.noAttribution("đơn kênh "+channel, o.ID)
	}
	e.refused("CTV không hoạt động", affiliate.ErrInvalidTransition, e.assign(web.ID, &off.ID, 0, true))
	e.refused("bỏ khi chưa có ghi nhận", affiliate.ErrNotFound, e.assign(web.ID, nil, 0, true))
	e.noAttribution("đơn web", web.ID)
	e.wantMoney("CTV hoạt động", f.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV tạm dừng", off.ID, affiliate.Balances{}, 0)
}

func TestSetAttribution_Conflict(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, "0901111222", t0)
	stale := e.attribution(o.ID).Version
	e.app(e.assign(o.ID, &to.ID, stale, false)) // người khác vừa đổi trước

	e.refused("đổi bằng version cũ", affiliate.ErrVersionConflict, e.assign(o.ID, &from.ID, stale, false))
	e.refused("bỏ bằng version cũ", affiliate.ErrVersionConflict, e.assign(o.ID, nil, stale, false))
	if a := e.attribution(o.ID); a.AffiliateID != to.ID || a.ReviewStatus != affiliate.ReviewOK || a.Version != stale+1 {
		t.Fatalf("ghi nhận bị đổi: %+v", a)
	}
	e.wantMoney("CTV cũ", from.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV mới", to.ID, affiliate.Balances{Estimated: orderCommission}, 0)
	e.reconcileOK("cuối")
}
