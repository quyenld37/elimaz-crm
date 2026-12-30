package affiliate_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Xét đơn (CTV-7) trên PostgreSQL thật: docs/plan/ky-thuat/ctv-chong-gian-lan.md. Mỗi ca kiểm cả số dư lẫn dòng sổ thô.

const (
	ctvPhone   = "0912345678"
	otherPhone = "0901111222"
	million2   = int64(2_000_000)
	// Hoa hồng 4% của món 2.000.000đ.
	million2Commission = int64(80_000)
)

// oneCTV mở chương trình với một CTV đang hoạt động (nhóm ctv, 4%).
func oneCTV(t *testing.T) (*flowEnv, affiliate.Affiliate) {
	t.Helper()
	e := newFlowEnv(t)
	return e, e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", ctvPhone)
}

// tenPercent đặt cho riêng f mức hoa hồng 10%.
func (e *flowEnv) tenPercent(f affiliate.Affiliate) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		r, err := e.w.CreateRule(e.t.Context(), tx, affiliate.RuleInput{Name: "Riêng Nam", Scope: "affiliate", AffiliateID: &f.ID, RateBP: 1000}, e.sa, t0)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.ApproveRule(e.t.Context(), tx, r.ID, e.sb, t0)
		return err //nolint:wrapcheck // test
	})
}

// variant tạo biến thể giá price, tồn 60.
func (e *flowEnv) variant(price int64) uuid.UUID {
	e.t.Helper()
	var v uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		v = e.shop.Variant(e.t, tx, e.shop.Seller, price, 60)
		return nil
	})
	return v
}

// buy tạo đơn web một món variant qua mã của f, giao tới SĐT phone, dòng địa chỉ line.
func (e *flowEnv) buy(f affiliate.Affiliate, variant uuid.UUID, phone, line string, at time.Time) order.Order {
	e.t.Helper()
	in := e.webInput(map[string]string{"typedCode": f.Code.String}, phone)
	in.Lines = []order.LineInput{{VariantID: variant, Quantity: 1}}
	in.ShipAddress.Line = logging.Address(line)
	return e.place(in, at)
}

// rewrite sửa thẳng SĐT nhận của đơn trong database, sự kiện chưa tới module CTV.
func (e *flowEnv) rewrite(orderID uuid.UUID, phone string) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE ord.orders SET ship_phone = $2::text, ship_phone_reversed = reverse(ltrim($2::text, '+')),
		ship_address = ship_address || jsonb_build_object('phone', $2::text) WHERE id = $1`, orderID, "+84"+phone[1:])
}

// editAddress: nhân viên sửa SĐT nhận và dòng địa chỉ của đơn, sự kiện đã chạy.
func (e *flowEnv) editAddress(orderID uuid.UUID, phone, line string, at time.Time) {
	e.t.Helper()
	e.edit(orderID, at, func(in *order.EditInput, o order.Order) {
		addr := o.ShipAddress
		addr.Phone, addr.Line = logging.Phone(phone), logging.Address(line)
		in.ShipAddress = &addr
	})
}

func (e *flowEnv) edit(orderID uuid.UUID, at time.Time, change func(in *order.EditInput, o order.Order)) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		o, err := order.Get(e.t.Context(), tx, e.shop.Seller, orderID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		in := order.EditInput{Version: o.Version}
		change(&in, o)
		_, err = e.ow().Edit(e.t.Context(), tx, e.shop.Seller, orderID, in, e.oa, at)
		return err //nolint:wrapcheck // test
	})
	e.sync(orderID, at)
}

// exchange: khách đổi một chiếc của dòng đầu đơn o lấy một món variant giao tới phone, line; sự kiện của đơn đổi đã chạy.
func (e *flowEnv) exchange(o order.Order, variant uuid.UUID, phone, line string, at time.Time) (order.Order, order.Return) {
	e.t.Helper()
	repl := e.webInput(nil, phone)
	repl.Lines = []order.LineInput{{VariantID: variant, Quantity: 1}}
	repl.ShipAddress.Line = logging.Address(line)
	var out order.Order
	var r order.Return
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.ow().CreateReturn(e.t.Context(), tx, e.shop.Seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnExchange, Lines: []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}, Replacement: &repl,
		}, e.oa, at)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = order.Get(e.t.Context(), tx, e.shop.Seller, *r.ReplacementOrderID)
		return err //nolint:wrapcheck // test
	})
	e.sync(out.ID, at)
	return out, r
}

func (e *flowEnv) wantReview(label string, orderID uuid.UUID, status, reason string) {
	e.t.Helper()
	if a := e.attribution(orderID); a.ReviewStatus != status || a.ReviewReason != reason {
		e.t.Fatalf("%s: %s/%q, muốn %s/%q", label, a.ReviewStatus, a.ReviewReason, status, reason)
	}
}

func TestJudge_OwnPhone(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, ctvPhone, t0)
	e.wantReview("SĐT nhận của CTV", o.ID, affiliate.ReviewRejected, "self_purchase")
	e.deliver(o, t0.Add(time.Hour))
	e.wantStatuses("giao xong", o.ID, f.ID, 0, "", "")
	e.wantMoney("giao xong", f.ID, affiliate.Balances{}, 0)
}

// Khách của đơn mang SĐT của CTV chỉ sau khi CTV đăng ký: affiliates.customer_id không gắn, vẫn phải thấy lúc xét.
func TestJudge_OwnCustomerLinkedLater(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	ref := map[string]string{"typedCode": f.Code.String}
	first := e.webOrder(ref, otherPhone, t0)
	e.wantReview("chưa biết là CTV", first.ID, affiliate.ReviewOK, "")
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, source)
		SELECT tenant_id, customer_id, 'phone', $2, 'staff' FROM ord.orders WHERE id = $1`, first.ID, f.Phone)
	in := e.webInput(ref, otherPhone)
	in.Customer.CustomerID = &first.CustomerID // cùng hồ sơ khách; webInput mặc định tạo khách mới
	second := e.place(in, t0.Add(time.Hour))
	e.wantReview("đơn sau", second.ID, affiliate.ReviewRejected, "self_purchase")
	e.sync(first.ID, t0.Add(time.Hour))
	e.wantReview("đơn trước, xét lại", first.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
}

// Hai CTV đặt chéo mã của nhau: không tính. CTV đã đóng thì là khách thường.
func TestJudge_OtherAffiliate(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ status, review, reason string }{
		{affiliate.StatusActive, affiliate.ReviewRejected, "buyer_is_affiliate"},
		{affiliate.StatusSuspended, affiliate.ReviewRejected, "buyer_is_affiliate"},
		{affiliate.StatusClosed, affiliate.ReviewOK, ""},
	} {
		t.Run(c.status, func(t *testing.T) {
			t.Parallel()
			e, from, to := newTwoCTV(t)
			if c.status != affiliate.StatusActive {
				e.app(func(tx pgx.Tx) error {
					_, err := e.w.SetStatus(t.Context(), tx, to.ID, to.Version, c.status, "chờ kiểm tra đơn", e.sa, t0)
					return err //nolint:wrapcheck // test
				})
			}
			o := e.webOrder(map[string]string{"typedCode": from.Code.String}, "0987654321", t0)
			e.wantReview("người mua là CTV khác", o.ID, c.review, c.reason)
			want := affiliate.Balances{}
			if c.review == affiliate.ReviewOK {
				want.Estimated = orderCommission
			}
			e.wantMoney("người mua là CTV khác", from.ID, want, 0)
		})
	}
}

// Khách mua trước, sau đó mới thành CTV: đơn cũ vẫn tính.
func TestJudge_BuyerBecameAffiliateLater(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	f := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", ctvPhone)
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0)
	later := e.ctv(terms, "wa_2", "Trần Thị Lan", otherPhone)
	e.staff.ExecSQL(t, e.tenant, `UPDATE affiliate.affiliates SET approved_at = $2 WHERE id = $1`, later.ID, t0.Add(time.Hour))
	e.deliver(o, t0.Add(2*time.Hour))
	e.wantReview("thành CTV sau khi mua", o.ID, affiliate.ReviewOK, "")
	e.wantMoney("giao xong", f.ID, affiliate.Balances{Pending: orderCommission}, 4)

	after := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0.Add(3*time.Hour))
	e.wantReview("mua sau khi thành CTV", after.ID, affiliate.ReviewRejected, "buyer_is_affiliate")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
}

// Mẹ của CTV ở cùng nhà mua qua mã của con: tính bình thường.
func TestJudge_MotherSameAddress(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	e.webOrder(nil, ctvPhone, t0) // CTV từng tự mua: hồ sơ khách của CTV có địa chỉ nhà
	f := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", ctvPhone)
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0.Add(time.Hour))
	e.wantReview("cùng nhà", o.ID, affiliate.ReviewOK, "")
	e.wantMoney("cùng nhà", f.ID, affiliate.Balances{Estimated: orderCommission}, 0)
}

// 50 đơn 879.000đ, mỗi đơn một SĐT, cùng một địa chỉ: ba đơn đầu (2.637.000đ) tính, từ đơn thứ tư giữ.
func TestJudge_FiftyOrders(t *testing.T) {
	t.Parallel()
	const orders, counted, commission = 50, 3, 87_900
	e, f := oneCTV(t)
	e.tenPercent(f)
	v := e.variant(879_000)
	deliveredAt := t0.Add(2 * time.Hour)
	for i := range orders {
		o := e.buy(f, v, fmt.Sprintf("09011110%02d", i), "12 Lê Lợi", t0.Add(time.Duration(i)*time.Minute))
		if i < counted {
			e.wantReview(fmt.Sprintf("đơn %d", i+1), o.ID, affiliate.ReviewOK, "")
		} else {
			e.wantReview(fmt.Sprintf("đơn %d", i+1), o.ID, affiliate.ReviewHeld, "buyer_total")
		}
		e.deliver(o, deliveredAt)
	}
	e.wantMoney("giao hết", f.ID, affiliate.Balances{Pending: orders * commission}, 2*orders)
	e.app(func(tx pgx.Tx) error {
		h, err := affiliate.GetHeld(t.Context(), tx, f.ID)
		if want := (affiliate.Held{Pending: (orders - counted) * commission}); err == nil && h != want {
			t.Fatalf("đang giữ %+v, muốn %+v", h, want)
		}
		return err //nolint:wrapcheck // test
	})
	e.wantApprove("đến hạn", deliveredAt.AddDate(0, 0, 14), counted, orders-counted)
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Pending: (orders - counted) * commission, Approved: 263_700}, 2*orders+2*counted)
	e.reconcileOK("cuối")
}

func TestJudge_Threshold(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		price          int64
		review, reason string
	}{
		{2_999_999, affiliate.ReviewOK, ""},
		{3_000_000, affiliate.ReviewHeld, "buyer_total"},
	} {
		t.Run(fmt.Sprint(c.price), func(t *testing.T) {
			t.Parallel()
			e, f := oneCTV(t)
			o := e.buy(f, e.variant(c.price), otherPhone, "12 Lê Lợi", t0)
			e.wantReview("một đơn", o.ID, c.review, c.reason)
			e.wantMoney("một đơn", f.ID, affiliate.Balances{Estimated: 120_000}, 0) // 4%, làm tròn nửa lên
		})
	}
}

// Đơn trước đúng 30 ngày còn cộng, 31 ngày thì không.
func TestJudge_WindowEdge(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		days           int
		review, reason string
	}{
		{30, affiliate.ReviewHeld, "buyer_total"},
		{31, affiliate.ReviewOK, ""},
	} {
		t.Run(fmt.Sprintf("cách %d ngày", c.days), func(t *testing.T) {
			t.Parallel()
			e, f := oneCTV(t)
			v := e.variant(million2)
			e.buy(f, v, otherPhone, "12 Lê Lợi", t0)
			o := e.buy(f, v, otherPhone, "12 Lê Lợi", t0.AddDate(0, 0, c.days))
			e.wantReview("đơn sau", o.ID, c.review, c.reason)
			e.wantMoney("đơn sau", f.ID, affiliate.Balances{Estimated: 2 * million2Commission}, 0)
		})
	}
}

func TestJudge_AddressSpelling(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(million2)
	e.buy(f, v, "0901111221", "Số 12, Ngõ 5 Lê Lợi", t0)
	same := e.buy(f, v, "0901111222", "so 12 ngo5  LE LOI.", t0.Add(time.Hour))
	e.wantReview("cùng nhà, viết khác", same.ID, affiliate.ReviewHeld, "buyer_total")
	next := e.buy(f, v, "0901111223", "Số 14, Ngõ 5 Lê Lợi", t0.Add(2*time.Hour))
	e.wantReview("nhà bên", next.ID, affiliate.ReviewOK, "")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 3 * million2Commission}, 0)
}

// Thiếu xã thì không so địa chỉ; cùng SĐT vẫn cộng.
func TestJudge_MissingWard(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(million2)
	at := t0.Add(2 * time.Hour)
	e.buy(f, v, "0901111221", "12 Lê Lợi", t0)
	o := e.buy(f, v, "0901111222", "12 Lê Lợi", t0.Add(time.Hour))
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET ship_address = ship_address - 'wardCode'`)
	e.sync(o.ID, at)
	e.wantReview("hai SĐT, thiếu xã", o.ID, affiliate.ReviewOK, "")
	e.rewrite(o.ID, "0901111221")
	e.sync(o.ID, at)
	e.wantReview("cùng SĐT, thiếu xã", o.ID, affiliate.ReviewHeld, "buyer_total")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 2 * million2Commission}, 0)
}

// Đơn đã trả hết, đã hủy không cộng; hàng trả một phần thì trừ phần đã trả.
func TestJudge_ReturnedNotCounted(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(million2)
	at := t0.Add(time.Hour)
	returned := e.buy(f, v, otherPhone, "12 Lê Lợi", t0)
	e.deliver(returned, at)
	e.ret(returned, 0, 1, at)
	cancelled := e.buy(f, v, otherPhone, "12 Lê Lợi", at)
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().Cancel(t.Context(), tx, e.shop.Seller, cancelled.ID, cancelled.Version, "", order.CancelCustomerChangedMind, "", e.oa, at)
		return err //nolint:wrapcheck // test
	})
	e.sync(cancelled.ID, at)
	o := e.buy(f, v, otherPhone, "12 Lê Lợi", at.Add(time.Hour))
	e.wantReview("trước đó trả hết, hủy", o.ID, affiliate.ReviewOK, "")
	next := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, at.Add(2*time.Hour)) // 2.660.000
	e.wantReview("chưa tới mốc", next.ID, affiliate.ReviewOK, "")
	last := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, at.Add(3*time.Hour)) // 3.320.000
	e.wantReview("quá mốc", last.ID, affiliate.ReviewHeld, "buyer_total")
	e.deliver(next, at.Add(4*time.Hour))
	e.ret(next, 0, 2, at.Add(5*time.Hour)) // trả hai chiếc, 480.000 sau giảm: còn 2.840.000
	e.sync(last.ID, at.Add(5*time.Hour))
	e.wantReview("đơn trước trả một phần", last.ID, affiliate.ReviewOK, "")
	// Sổ: đơn trả hết 4 dòng; next 4 dòng ghi nhận, 2 dòng đảo dòng đầu (18.400), còn 7.200.
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: million2Commission + orderCommission, Pending: 7_200}, 10)
	e.reconcileOK("cuối")
}

// Một khách mua qua hai CTV: mỗi CTV một tổng riêng.
func TestJudge_TwoAffiliatesSeparate(t *testing.T) {
	t.Parallel()
	e, a, b := newTwoCTV(t)
	v := e.variant(million2)
	for _, f := range []affiliate.Affiliate{a, b} {
		o := e.buy(f, v, otherPhone, "12 Lê Lợi", t0)
		e.wantReview("CTV "+f.Code.String, o.ID, affiliate.ReviewOK, "")
		e.wantMoney("CTV "+f.Code.String, f.ID, affiliate.Balances{Estimated: million2Commission}, 0)
	}
}

// Đổi mốc hay số ngày: áp ở lần xét sau, cả nới lẫn siết.
func TestJudge_SettingsChange(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(million2)
	first := e.buy(f, v, otherPhone, "12 Lê Lợi", t0)
	o := e.buy(f, v, otherPhone, "12 Lê Lợi", t0.AddDate(0, 0, 10))
	at := t0.AddDate(0, 0, 11)
	for _, c := range []struct {
		name           string
		amount         int64
		days           int
		review, reason string
	}{
		{"mặc định", 3_000_000, 30, affiliate.ReviewHeld, "buyer_total"},
		{"nới mốc", 5_000_000, 30, affiliate.ReviewOK, ""},
		{"siết lại", 4_000_000, 30, affiliate.ReviewHeld, "buyer_total"},
		{"rút ngày", 4_000_000, 9, affiliate.ReviewOK, ""},
	} {
		e.changeSettings(at, func(s *affiliate.Settings) { s.BuyerHoldAmount, s.BuyerHoldDays = c.amount, c.days })
		e.sync(o.ID, at)
		e.wantReview(c.name, o.ID, c.review, c.reason)
	}
	e.changeSettings(at, func(s *affiliate.Settings) { s.BuyerHoldAmount = 1_000_000 })
	e.sync(first.ID, at)
	e.wantReview("mốc dưới một đơn", first.ID, affiliate.ReviewHeld, "buyer_total")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 2 * million2Commission}, 0)
}

func TestSettings_BuyerHoldRange(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	for _, c := range []struct {
		field  string
		amount int64
		days   int
	}{
		{"buyerHoldAmount", 99_999, 30},
		{"buyerHoldAmount", 1_000_000_001, 30},
		{"buyerHoldDays", 3_000_000, 0},
		{"buyerHoldDays", 3_000_000, 91},
		{"", 100_000, 1},
		{"", 1_000_000_000, 90},
	} {
		s, v := e.settings()
		s.BuyerHoldAmount, s.BuyerHoldDays = c.amount, c.days
		save := func(tx pgx.Tx) error {
			_, _, err := e.w.SaveSettings(t.Context(), tx, s, v, e.sa, t0)
			return err //nolint:wrapcheck // test
		}
		if c.field == "" {
			e.app(save)
			continue
		}
		e.refusedField(fmt.Sprintf("%d đồng, %d ngày", c.amount, c.days), c.field, save)
	}
	s, _ := e.settings()
	if f := s.AuditFields(); f["buyerHoldAmount"] != int64(1_000_000_000) || f["buyerHoldDays"] != 90 {
		t.Fatalf("audit thiếu trường mới: %v", f)
	}
}

// Nhân viên sửa SĐT nhận thành SĐT của CTV sau khi giao: hoa hồng đã vào sổ bị đảo hết.
func TestRejudge_PhoneEdited(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0)
	e.wantMoney("vừa đặt", f.ID, affiliate.Balances{Estimated: orderCommission}, 0)
	e.editAddress(o.ID, ctvPhone, "12 Lê Lợi", t0.Add(time.Hour))
	e.wantReview("sửa SĐT", o.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantStatuses("sửa SĐT", o.ID, f.ID, 2, "cancelled", "attribution_rejected")
	e.wantMoney("sửa SĐT", f.ID, affiliate.Balances{}, 0)
	e.deliver(o, t0.Add(2*time.Hour))
	e.wantMoney("giao xong", f.ID, affiliate.Balances{}, 0)
}

func TestRejudge_AddressEdited(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(million2)
	e.buy(f, v, "0901111221", "12 Lê Lợi", t0)
	o := e.buy(f, v, "0901111222", "99 Trần Phú", t0.Add(time.Hour))
	e.wantReview("hai nhà", o.ID, affiliate.ReviewOK, "")
	e.editAddress(o.ID, "0901111222", "12 Lê Lợi", t0.Add(2*time.Hour))
	e.wantReview("về một nhà", o.ID, affiliate.ReviewHeld, "buyer_total")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 2 * million2Commission}, 0)
}

// Đơn vừa đổi SĐT mà sự kiện chưa chạy: lượt duyệt tự xét lại, không duyệt nhầm.
func TestRejudge_BeforeApprove(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, _, due := e.deliveredOrder()
	e.rewrite(o.ID, ctvPhone)
	e.wantApprove("sự kiện chưa chạy", due, 0, 0)
	e.wantReview("sự kiện chưa chạy", o.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantStatuses("sự kiện chưa chạy", o.ID, f.ID, 2, "cancelled", "attribution_rejected")
	e.wantMoney("sự kiện chưa chạy", f.ID, affiliate.Balances{}, 8)
	e.reconcileOK("cuối")
}

// releasedOrder dựng heldOrder rồi nhân viên bấm Cho tính đơn đang giữ lúc at.
func releasedOrder(t *testing.T) (e *flowEnv, f affiliate.Affiliate, held order.Order, at time.Time) {
	t.Helper()
	e, at = newFlowEnv(t), t0.Add(2*time.Hour)
	f, _, held = e.heldOrder()
	e.app(e.review(e.attribution(held.ID), true, "", at))
	return e, f, held, at
}

// Người đã Cho tính: sự kiện lặp, đơn sau của cùng khách và lượt duyệt không giữ lại.
func TestRejudge_ReleasedStays(t *testing.T) {
	t.Parallel()
	e, f, held, at := releasedOrder(t)
	after := e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, at)
	e.wantReview("đơn sau", after.ID, affiliate.ReviewHeld, "buyer_total")
	e.deliver(held, at)
	e.sync(held.ID, at.Add(time.Hour))
	a := e.attribution(held.ID)
	if a.ReviewStatus != affiliate.ReviewOK || a.ReviewedBy == nil || *a.ReviewedBy != e.sb.StaffID {
		t.Fatalf("máy đổi quyết định của người: %+v", a)
	}
	e.wantApprove("đến hạn", at.AddDate(0, 0, 14), 2, 0)
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Estimated: 2 * orderCommission, Approved: orderCommission}, 8)
}

// Cho tính xong mà đổi người nhận hay tăng tiền: xét lại từ đầu.
func TestRejudge_ReleasedThenEdited(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]func(e *flowEnv, o order.Order, at time.Time){
		"đổi SĐT": func(e *flowEnv, o order.Order, at time.Time) { e.editAddress(o.ID, "0901111999", "12 Lê Lợi", at) },
		"thêm hàng": func(e *flowEnv, o order.Order, at time.Time) {
			e.edit(o.ID, at, func(in *order.EditInput, o order.Order) {
				in.Lines = &[]order.EditLine{
					{ItemID: &o.Items[0].ID, VariantID: o.Items[0].VariantID, Quantity: 3},
					{ItemID: &o.Items[1].ID, VariantID: o.Items[1].VariantID, Quantity: 1},
				}
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e, f, held, at := releasedOrder(t)
			e.wantReview("người cho tính", held.ID, affiliate.ReviewOK, "")
			change(e, held, at.Add(time.Hour))
			e.wantReview("sau khi sửa", held.ID, affiliate.ReviewHeld, "buyer_total")
			if a := e.attribution(held.ID); a.ReviewedBy != nil {
				t.Fatalf("lần này là máy quyết: %+v", a)
			}
			e.deliver(held, at.Add(2*time.Hour))
			before := e.balances(f.ID)
			e.wantApprove("đang giữ lại", at.Add(2*time.Hour).AddDate(0, 0, 14), 0, 2)
			e.wantMoney("đang giữ lại", f.ID, before, 4)
		})
	}
}

// Đơn trước bị trả hết, tổng xuống dưới mốc: đơn đang giữ tự được tính và duyệt ngay trong lượt.
func TestRejudge_AutoClears(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, first, held := e.heldOrder()
	at := t0.Add(3 * time.Hour)
	for _, o := range []order.Order{first, held} {
		e.deliver(o, at)
	}
	e.ret(first, 0, 2, at)
	e.ret(first, 1, 1, at)
	e.wantReview("chưa xét lại", held.ID, affiliate.ReviewHeld, "buyer_total")
	e.wantApprove("đến hạn", at.AddDate(0, 0, 14), 2, 0)
	e.wantReview("tự về tính", held.ID, affiliate.ReviewOK, "")
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Approved: orderCommission}, 16)
	e.reconcileOK("cuối")
}

// Người đã Cho tính, sau đó mới biết khách của đơn là chính CTV: vẫn loại dù người nhận không đổi.
func TestRejudge_ReleasedThenOwnPurchase(t *testing.T) {
	t.Parallel()
	e, f, held, at := releasedOrder(t)
	e.deliver(held, at)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, source)
		SELECT tenant_id, customer_id, 'phone', $2, 'staff' FROM ord.orders WHERE id = $1`, held.ID, f.Phone)
	e.wantApprove("đến hạn", at.AddDate(0, 0, 14), 0, 0)
	e.wantReview("khách là CTV", held.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantMoney("khách là CTV", f.ID, affiliate.Balances{Estimated: orderCommission}, 8)
}

// Đơn khác của cùng người nhận về giữa lúc xem và lúc bấm Cho tính: lần bấm bị từ chối, tải lại thấy tổng mới rồi mới
// bấm được. Đơn về muộn đặt trước đơn đang giữ nên cộng vào tổng của nó.
func TestReview_ReleaseStaleTotal(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, _, held := e.heldOrder()
	seen := e.attribution(held.ID)
	if seen.JudgedAmount.Int64 != 1_320_000 {
		t.Fatalf("tổng của lần xét đầu: %+v", seen.JudgedAmount)
	}
	e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0.Add(30*time.Minute))
	at := t0.Add(2 * time.Hour)
	for range 2 { // chưa lưu số mới thì bấm lại vẫn bị từ chối
		e.refused("bấm trên số cũ", affiliate.ErrVersionConflict, e.review(seen, true, "", at))
	}
	for range 2 { // lặp lại không đổi gì thêm
		e.app(func(tx pgx.Tx) error { return e.w.RefreshReview(t.Context(), tx, e.tenant, seen.ID, at) })
	}
	now := e.attribution(held.ID)
	if now.JudgedAmount.Int64 != 1_980_000 || now.Version != seen.Version+1 || now.ReviewStatus != affiliate.ReviewHeld {
		t.Fatalf("sau khi tải lại: %+v", now)
	}
	e.refused("version cũ", affiliate.ErrVersionConflict, e.review(seen, true, "", at))
	e.app(e.review(now, true, "", at))
	e.wantReview("bấm trên số mới", held.ID, affiliate.ReviewOK, "")
	e.wantMoney("bấm trên số mới", f.ID, affiliate.Balances{Estimated: 3 * orderCommission}, 0)
}

// Bị loại vì tự mua rồi nhờ đổi SĐT: chỉ chuyển sang chờ người xem, không tự được tính.
func TestRejudge_PhoneChangeCannotClear(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, ctvPhone, t0)
	// Khách của đơn cũng là CTV (hồ sơ tạo từ SĐT đó): chuyển đơn sang hồ sơ khác như khi nhân viên sửa khách.
	other := e.webOrder(nil, otherPhone, t0)
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET customer_id = $2 WHERE id = $1`, o.ID, other.CustomerID)
	e.rewrite(o.ID, otherPhone)
	at := t0.Add(time.Hour)
	for range 2 {
		e.sync(o.ID, at)
		e.wantReview("đã đổi SĐT", o.ID, affiliate.ReviewHeld, "self_purchase")
	}
	e.deliver(o, at)
	due := at.AddDate(0, 0, 14)
	e.wantApprove("chờ người xem", due, 0, 2)
	e.wantMoney("chờ người xem", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.app(e.review(e.attribution(o.ID), true, "", due))
	e.wantApprove("người cho tính", due, 2, 0)
	e.wantMoney("người cho tính", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
}

// Hoa hồng đã duyệt hay đã trả: máy không đụng dù đơn nay dính luật.
func TestRejudge_PaidUntouched(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, _, ps := e.approvedPair()
	e.pay(ps[fs[0].ID], inFeb)
	for i, want := range []struct {
		status  string
		money   affiliate.Balances
		entries int
	}{
		{"paid", affiliate.Balances{Paid: orderCommission}, 10},
		{"approved", affiliate.Balances{Approved: orderCommission}, 8},
	} {
		var orderID uuid.UUID
		e.app(func(tx pgx.Tx) error {
			rows, err := affiliate.ListCommissions(t.Context(), tx, affiliate.CommissionFilter{AffiliateID: &fs[i].ID, Limit: 1})
			if err == nil {
				orderID = rows[0].AffiliateCommission.OrderID
			}
			return err //nolint:wrapcheck // test
		})
		e.rewrite(orderID, "0"+fs[i].Phone[3:]) // SĐT nhận nay là của chính CTV
		e.sync(orderID, inFeb)
		e.wantReview(want.status, orderID, affiliate.ReviewOK, "")
		e.wantStatuses(want.status, orderID, fs[i].ID, 2, want.status, "")
		e.wantMoney(want.status, fs[i].ID, want.money, want.entries)
	}
	e.reconcileOK("cuối")
}

// Đơn đổi của đơn đang giữ: giữ theo, chỉ xử lý được ở đơn gốc; đơn gốc được tính thì đơn đổi tự theo.
func TestExchange_HeldFollows(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, _, held := e.heldOrder()
	at := t0.Add(2 * time.Hour)
	e.deliver(held, at)
	x, _ := e.exchange(held, e.v2, "0901111999", "99 Trần Phú", at)
	// Gắn riêng đơn đổi cho chính CTV đó cũng không qua được đơn gốc đang giữ (CTV-8).
	e.refused("gắn lại đơn đổi", affiliate.ErrInvalidTransition, e.assign(x.ID, &f.ID, e.attribution(x.ID).Version, true))
	e.wantReview("đơn đổi", x.ID, affiliate.ReviewHeld, "buyer_total")
	money := affiliate.Balances{Estimated: orderCommission + 7_200, Pending: orderCommission}
	e.wantMoney("đơn đổi", f.ID, money, 4)
	a := e.attribution(x.ID)
	e.refused("cho tính ở đơn đổi", affiliate.ErrInvalidTransition, e.review(a, true, "", at))
	e.refused("không tính ở đơn đổi", affiliate.ErrInvalidTransition, e.review(a, false, "đơn ảo", at))
	e.app(e.review(e.attribution(held.ID), true, "", at))
	e.wantReview("đơn gốc được tính", x.ID, affiliate.ReviewOK, "")
	e.wantMoney("đơn gốc được tính", f.ID, money, 4)
}

// exchangedTwice dựng O → X → Y: O đã giao, còn phiếu trả mở; X đã duyệt hoa hồng lúc due; Y vừa đặt lúc due.
func exchangedTwice(t *testing.T) (e *flowEnv, f affiliate.Affiliate, o, x, y order.Order, due time.Time) {
	t.Helper()
	e, f = oneCTV(t)
	o = e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0)
	at := t0.Add(time.Hour)
	e.deliver(o, at)
	x, _ = e.exchange(o, e.v2, otherPhone, "12 Lê Lợi", at)
	e.deliver(x, at)
	due = at.AddDate(0, 0, 14)
	e.wantApprove("đơn gốc còn phiếu trả mở", due, 1, 2)
	y, _ = e.exchange(x, e.v2, otherPhone, "12 Lê Lợi", due)
	e.wantReview("đổi lần hai", y.ID, affiliate.ReviewOK, "")
	return e, f, o, x, y, due
}

// Người bỏ CTV ở đơn gốc: mọi đơn đổi nối sau, kể cả đơn đã duyệt hoa hồng, đều bị thu lại.
func TestExchange_RejectCascades(t *testing.T) {
	t.Parallel()
	e, f, o, x, y, due := exchangedTwice(t)
	e.wantMoney("trước khi bỏ", f.ID, affiliate.Balances{Estimated: 7_200, Pending: orderCommission, Approved: 7_200}, 8)

	e.app(e.assign(o.ID, nil, e.attribution(o.ID).Version, true))
	for label, id := range map[string]uuid.UUID{"đơn gốc": o.ID, "đổi lần một": x.ID, "đổi lần hai": y.ID} {
		e.wantReview(label, id, affiliate.ReviewRejected, "manual")
	}
	e.wantMoney("sau khi bỏ", f.ID, affiliate.Balances{}, 14)
	e.sync(x.ID, due)
	e.sync(y.ID, due)
	e.wantMoney("sự kiện lặp", f.ID, affiliate.Balances{}, 14)
	e.reconcileOK("cuối")
}

// O → X → Y, X và Y đã duyệt; X tự dính luật 1 rồi người bỏ CTV ở O. X giữ lý do của nó, Y vẫn phải thu lại.
func TestExchange_RejectCascadesPastOwnRejection(t *testing.T) {
	t.Parallel()
	e, f, o, x, y, due := exchangedTwice(t)
	e.deliver(y, due)
	due = due.AddDate(0, 0, 14)
	e.wantApprove("đổi lần hai", due, 1, 2)
	e.wantMoney("trước khi bỏ", f.ID, affiliate.Balances{Pending: orderCommission, Approved: 2 * 7_200}, 12)

	e.rewrite(x.ID, ctvPhone)
	e.app(e.assign(o.ID, nil, e.attribution(o.ID).Version, true))
	e.wantReview("đơn gốc", o.ID, affiliate.ReviewRejected, "manual")
	e.wantReview("đổi lần một", x.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantReview("đổi lần hai", y.ID, affiliate.ReviewRejected, "self_purchase")
	for range 2 {
		e.wantMoney("sau khi bỏ", f.ID, affiliate.Balances{}, 20)
		e.sync(y.ID, due)
	}
	e.reconcileOK("cuối")
}

// Đổi món nhỏ lấy món lớn không lách được mốc.
func TestExchange_BiggerItem(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.buy(f, e.variant(100_000), otherPhone, "12 Lê Lợi", t0)
	at := t0.Add(time.Hour)
	e.deliver(o, at)
	x, r := e.exchange(o, e.variant(5_000_000), otherPhone, "12 Lê Lợi", at)
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().ReceiveReturnQty(t.Context(), tx, e.shop.Seller, r.ID, r.Version,
			[]order.ReceiveQtyLine{{OrderItemID: o.Items[0].ID, Sellable: 1}}, e.oa, at)
		return err //nolint:wrapcheck // test
	})
	e.sync(o.ID, at)
	e.sync(x.ID, at)
	e.wantReview("đơn gốc", o.ID, affiliate.ReviewOK, "")
	e.wantReview("đơn đổi", x.ID, affiliate.ReviewHeld, "buyer_total")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 200_000}, 4)
	e.app(e.review(e.attribution(x.ID), true, "", at)) // giữ vì chính nó: xử lý được ở đơn đổi
	e.wantReview("cho tính ở đơn đổi", x.ID, affiliate.ReviewOK, "")
}

// Nhiều hơn trần đơn đang giữ, và nhiều hơn trần đơn không duyệt được, đều đến hạn trước: đơn sạch vẫn tới lượt.
func TestApproveDue_HeldDoNotStarve(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, _, due := e.deliveredOrder()
	// Ghi nhận trỏ tới đơn không có thật: chỉ để chiếm chỗ, không bao giờ duyệt được.
	// Hoa hồng của chúng chép từ đơn from.
	stuck := func(from uuid.UUID, status string, n int) {
		e.staff.ExecSQL(t, e.tenant, `
			WITH a AS (
				INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type, model,
					window_days, review_status, attributed_at, rule_at, updated_at)
				SELECT tenant_id, seller_id, ('00000000-0000-0000-' || $2::text || '-' || lpad(i::text, 12, '0'))::uuid, affiliate_id,
					source_type, model, window_days, CASE $2::text WHEN '0001' THEN 'held' ELSE 'ok' END, attributed_at, rule_at, updated_at
				FROM affiliate.affiliate_attributions, generate_series(1, $3::int) AS i WHERE order_id = $1 RETURNING id, order_id
			)
			INSERT INTO affiliate.commissions (tenant_id, seller_id, order_id, order_item_id, affiliate_id, attribution_id, rule_id,
				quantity, eligible_amount, rate_bp, amount, accrual_seq, status, delivered_at, approve_after, created_at, updated_at)
			SELECT c.tenant_id, c.seller_id, a.order_id, gen_random_uuid(), c.affiliate_id, a.id, c.rule_id, c.quantity,
				c.eligible_amount, c.rate_bp, c.amount, c.accrual_seq, c.status, c.delivered_at, c.approve_after, c.created_at, c.updated_at
			FROM a, (SELECT * FROM affiliate.commissions WHERE order_id = $1 LIMIT 1) AS c`, from, status, n)
	}
	stuck(o.ID, "0001", 150)
	e.wantApprove("150 đơn đang giữ", due, 2, 100)

	good := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111333", t0)
	e.deliver(good, t0.Add(time.Hour))
	e.staff.ExecSQL(t, e.tenant, `UPDATE affiliate.affiliate_attributions SET judged_at = $2 WHERE order_id = $1`, good.ID, due)
	stuck(good.ID, "0002", 350)
	e.wantApprove("350 đơn chưa đạt, lượt đầu", due.Add(time.Hour), 0, 400)
	e.wantApprove("350 đơn chưa đạt, lượt sau", due.Add(2*time.Hour), 2, 399)
	e.wantStatuses("đơn sạch", good.ID, f.ID, 2, "approved", "")
	e.app(func(tx pgx.Tx) error {
		b, err := affiliate.GetBalances(t.Context(), tx, f.ID)
		if err == nil && b.Approved != 2*orderCommission {
			t.Fatalf("đã duyệt: %+v", b)
		}
		return err //nolint:wrapcheck // test
	})
}

// Một đơn nhiều hơn một trang hoa hồng: duyệt trọn trong một lượt, đơn đứng sau mới để lượt kế.
func TestApproveDue_WholeOrder(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, _, due := e.deliveredOrder()
	e.moreCommissions(o.ID, 300)
	next := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111333", t0)
	e.deliver(next, t0.Add(time.Hour))
	e.wantApprove("đơn 602 dòng", due, 602, 0)
	e.wantStatuses("đơn đứng sau", next.ID, f.ID, 2, "pending", "")
	e.wantApprove("lượt kế", due.Add(time.Hour), 2, 0)
}

// Lượt duyệt chờ sự kiện đang giữ khóa đơn, rồi thấy đúng dữ kiện mới; chạy chồng nhiều lần không kẹt khóa.
func TestApproveDue_ConcurrentOrderEvent(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, _, due := e.deliveredOrder()
	release := e.staff.HoldLock(t, e.tenant, `SELECT pg_advisory_xact_lock(hashtextextended('affiliate.order:' || $1::text, 0))`, o.ID.String())
	done := make(chan error, 1)
	go func() {
		done <- e.try(func(tx pgx.Tx) error {
			_, err := e.w.ApproveDue(t.Context(), tx, e.tenant, due)
			return err //nolint:wrapcheck // test
		})
	}()
	const waiting = `SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
		AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`
	for deadline := time.Now().Add(20 * time.Second); e.staff.Count(t, waiting) == 0; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("lượt duyệt không chờ khóa đơn")
		}
	}
	e.rewrite(o.ID, ctvPhone)
	release()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	e.wantReview("đơn đổi SĐT lúc duyệt đang chờ", o.ID, affiliate.ReviewRejected, "self_purchase")
	e.wantMoney("đơn đổi SĐT lúc duyệt đang chờ", f.ID, affiliate.Balances{}, 8)

	// Bốn đơn của CTV, sự kiện của từng đơn chạy chồng với lượt duyệt.
	orders := make([]order.Order, 0, 4)
	for i := range 4 {
		x := e.webOrder(map[string]string{"typedCode": f.Code.String}, fmt.Sprintf("090111133%d", i), t0)
		e.deliver(x, t0.Add(time.Hour))
		orders = append(orders, x)
	}
	for range 10 {
		errs := make(chan error, len(orders)+1)
		for _, x := range orders {
			go func() {
				errs <- e.try(func(tx pgx.Tx) error { return e.w.OnOrderEvent(t.Context(), tx, e.tenant, x.ID, due) })
			}()
		}
		go func() {
			errs <- e.try(func(tx pgx.Tx) error {
				_, err := e.w.ApproveDue(t.Context(), tx, e.tenant, due)
				return err //nolint:wrapcheck // test
			})
		}()
		for range len(orders) + 1 {
			if err := <-errs; err != nil {
				t.Fatalf("chạy chồng: %v", err)
			}
		}
	}
	e.wantMoney("bốn đơn đã duyệt đúng một lần", f.ID, affiliate.Balances{Approved: 4 * orderCommission}, 8+4*8)
	e.reconcileOK("cuối")
}
