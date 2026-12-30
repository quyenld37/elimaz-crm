package orderview_test

import (
	"slices"
	"testing"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Loại hủy theo Nhanh (Task 635, 10-thuat-ngu chốt 29/11; kiểu hủy lưu từ migration 0801): hủy qua hãng → HVC hủy dù
// kiểu, lý do là gì; nháp quá hạn, đơn bị xóa, đơn trùng do hệ thống gộp (không kiểu) → Hệ thống hủy; có kiểu nhân viên
// chọn → theo kiểu (Hết hàng + "Lý do khác" vẫn là Hết hàng, Khách hủy + "Trùng đơn" vẫn là Khách hủy); đơn cũ không
// kiểu suy từ lý do: out_of_stock → Hết hàng, còn lại (cả lý do rỗng) → Khách hủy.
func TestCancelKindOf_Table(t *testing.T) {
	t.Parallel()
	cases := []struct {
		kind, reason string
		via          bool
		want         orderview.CancelKind
	}{
		{"", "customer_changed_mind", false, orderview.CancelByCustomer},
		{"", "unreachable", false, orderview.CancelByCustomer},
		{"", "wrong_info", false, orderview.CancelByCustomer},
		{"", "other", false, orderview.CancelByCustomer},
		{"", "wrong_product", false, orderview.CancelByCustomer},
		{"", "", false, orderview.CancelByCustomer},
		{"", "out_of_stock", false, orderview.CancelOutOfStock},
		{"", "draft_expired", false, orderview.CancelBySystem},
		{"", "duplicate", false, orderview.CancelBySystem},
		{"", "deleted", false, orderview.CancelBySystem},
		{"customer", "wrong_product", false, orderview.CancelByCustomer},
		{"customer", "duplicate", false, orderview.CancelByCustomer},
		{"customer", "other", false, orderview.CancelByCustomer},
		{"out_of_stock", "out_of_stock", false, orderview.CancelOutOfStock},
		{"out_of_stock", "other", false, orderview.CancelOutOfStock},
		{"customer", "deleted", false, orderview.CancelBySystem},
		{"", "customer_changed_mind", true, orderview.CancelByCarrier},
		{"", "out_of_stock", true, orderview.CancelByCarrier},
		{"", "duplicate", true, orderview.CancelByCarrier},
		{"", "", true, orderview.CancelByCarrier},
		{"customer", "other", true, orderview.CancelByCarrier},
		{"out_of_stock", "other", true, orderview.CancelByCarrier},
	}
	for _, c := range cases {
		if got := orderview.CancelKindOf(c.kind, c.reason, c.via); got != c.want {
			t.Errorf("CancelKindOf(%q, %q, %v) = %q, muốn %q", c.kind, c.reason, c.via, got, c.want)
		}
	}
	if got, want := orderview.CancelKinds(), []orderview.CancelKind{
		orderview.CancelByCustomer, orderview.CancelOutOfStock, orderview.CancelBySystem, orderview.CancelByCarrier,
	}; !slices.Equal(got, want) {
		t.Errorf("CancelKinds() = %v, muốn %v", got, want)
	}
}

// Hủy vì quá hạn chuyển khoản (TT-2) do hệ thống đặt: luôn là Hệ thống hủy, trừ khi hãng hủy.
func TestCancelKindOf_PaymentTimeout(t *testing.T) {
	t.Parallel()
	for _, kind := range []string{"", "customer", "out_of_stock"} {
		if got := orderview.CancelKindOf(kind, "payment_timeout", false); got != orderview.CancelBySystem {
			t.Errorf("kiểu %q: %q, muốn system", kind, got)
		}
	}
	if got := orderview.CancelKindOf("", "payment_timeout", true); got != orderview.CancelByCarrier {
		t.Errorf("qua hãng: %q, muốn carrier", got)
	}
}

// Mọi bộ (kiểu bất kỳ, lý do bất kỳ, cờ hãng) ra đúng một loại thuộc CancelKinds() — tổng các loại luôn bằng số đơn hủy.
func TestCancelKindOf_AlwaysKnown(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		kind := rapid.OneOf(rapid.SampledFrom([]string{"", "customer", "out_of_stock"}), rapid.String()).Draw(t, "kind")
		reason := rapid.OneOf(
			rapid.SampledFrom([]string{
				"customer_changed_mind", "out_of_stock", "unreachable", "wrong_info", "other",
				"draft_expired", "duplicate", "deleted", "wrong_product", "payment_timeout", "",
			}),
			rapid.String(),
		).Draw(t, "reason")
		via := rapid.Bool().Draw(t, "via")
		if k := orderview.CancelKindOf(kind, reason, via); !slices.Contains(orderview.CancelKinds(), k) {
			t.Fatalf("CancelKindOf(%q, %q, %v) = %q không thuộc CancelKinds()", kind, reason, via, k)
		}
	})
}

// 6 nhóm của Nhanh (HV5; Task 693: Chờ thu gom thuộc Đóng gói, đơn rời Đóng gói khi hãng lấy hàng như Shopee), doi-chieu-nhanh mục 3) phủ đủ 18 nhãn, mỗi nhãn đúng một nhóm, nhãn trong nhóm theo thứ tự
// thanh nhãn; nhóm của từng nhãn đúng bảng.
func TestGroups_CoverLabels(t *testing.T) {
	t.Parallel()
	want := map[orderview.GroupKey][]orderview.LabelKey{
		orderview.GroupConfirm: {
			orderview.LabelDraft, orderview.LabelNew, orderview.LabelAwaitingPayment, orderview.LabelAwaitingDiscountApproval,
			orderview.LabelAwaitingCustomer, orderview.LabelOutOfStock,
		},
		orderview.GroupPack: {
			orderview.LabelConfirmed, orderview.LabelPacking, orderview.LabelPacked, orderview.LabelSending,
			orderview.LabelAwaitingPickup,
		},
		orderview.GroupShip:    {orderview.LabelShipping, orderview.LabelDeliveryFailed},
		orderview.GroupDone:    {orderview.LabelDelivered},
		orderview.GroupReturns: {orderview.LabelReturning, orderview.LabelReturned},
		orderview.GroupCancel:  {orderview.LabelCancelRequested, orderview.LabelCancelled},
	}
	groups := orderview.Groups()
	if !slices.Equal(groups, []orderview.GroupKey{
		orderview.GroupConfirm, orderview.GroupPack, orderview.GroupShip,
		orderview.GroupDone, orderview.GroupReturns, orderview.GroupCancel,
	}) {
		t.Fatalf("Groups() = %v", groups)
	}
	seen := map[orderview.LabelKey]int{}
	for _, g := range groups {
		ls := orderview.GroupLabels(g)
		if !slices.Equal(ls, want[g]) {
			t.Errorf("GroupLabels(%s) = %v, muốn %v", g, ls, want[g])
		}
		for _, l := range ls {
			seen[l]++
			if got := orderview.GroupOf(l); got != g {
				t.Errorf("GroupOf(%s) = %s, muốn %s", l, got, g)
			}
		}
	}
	for _, l := range orderview.Labels() {
		if seen[l] != 1 {
			t.Errorf("nhãn %s nằm trong %d nhóm, muốn 1", l, seen[l])
		}
	}
	if orderview.GroupOf("la") != "" || orderview.GroupLabels("la") != nil {
		t.Error("nhãn, nhóm lạ phải rỗng")
	}
}

// Nhãn cần người xử lý (tô đỏ trong nhóm, doi-chieu-nhanh mục 3): chờ duyệt giảm, chờ hàng, thất bại, đang yêu cầu hủy.
func TestNeedsAttention(t *testing.T) {
	t.Parallel()
	want := []orderview.LabelKey{
		orderview.LabelAwaitingDiscountApproval, orderview.LabelOutOfStock,
		orderview.LabelDeliveryFailed, orderview.LabelCancelRequested,
	}
	for _, l := range orderview.Labels() {
		if got := orderview.NeedsAttention(l); got != slices.Contains(want, l) {
			t.Errorf("NeedsAttention(%s) = %v", l, got)
		}
	}
}

// Ba ô con của nhóm Đóng gói (Task 693, ca 1, 2, 3, 5): chưa có vận đơn còn sống → Chưa gửi hãng (cả đã gói trước, đang
// gửi, vận đơn đã hủy); chờ thu gom chưa gói → Chờ đóng gói; chờ thu gom đã gói → Chờ hãng lấy; ngoài nhóm → "".
func TestPackStepOf(t *testing.T) {
	t.Parallel()
	cases := []struct {
		a    orderview.Axes
		want orderview.PackStep
	}{
		{orderview.Axes{Status: "confirmed", PackingStatus: "none"}, orderview.PackToSend},
		{orderview.Axes{Status: "confirmed", PackingStatus: "picking"}, orderview.PackToSend},
		{orderview.Axes{Status: "confirmed", PackingStatus: "packed"}, orderview.PackToSend},
		{orderview.Axes{Status: "confirmed", PackingStatus: "none", ShipmentStatus: "creating"}, orderview.PackToSend},
		{orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "cancelled"}, orderview.PackToSend},
		{orderview.Axes{Status: "confirmed", PackingStatus: "none", ShipmentStatus: "awaiting_pickup"}, orderview.PackToPack},
		{orderview.Axes{Status: "confirmed", PackingStatus: "picking", ShipmentStatus: "awaiting_pickup"}, orderview.PackToPack},
		{orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "awaiting_pickup"}, orderview.PackToPickup},
		{orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "shipping"}, ""},
		{orderview.Axes{Status: "new"}, ""},
		{orderview.Axes{Status: "cancelled", ShipmentStatus: "awaiting_pickup"}, ""},
	}
	for _, c := range cases {
		if got := orderview.PackStepOf(c.a); got != c.want {
			t.Errorf("PackStepOf(%+v) = %q, muốn %q", c.a, got, c.want)
		}
	}
	if got, want := orderview.PackSteps(), []orderview.PackStep{
		orderview.PackToSend, orderview.PackToPack, orderview.PackToPickup,
	}; !slices.Equal(got, want) {
		t.Errorf("PackSteps() = %v, muốn %v", got, want)
	}
}

// Mọi đơn thuộc nhóm Đóng gói có đúng một ô con; đơn ngoài nhóm không có ô nào (duyệt hết các tổ hợp trục).
func TestPackStepOf_MatchesGroup(t *testing.T) {
	t.Parallel()
	shipmentStatuses := []string{
		"", "creating", "awaiting_pickup", "shipping", "delivery_failed", "returning", "returned", "cancel_requested",
		"cancelled",
	}
	for _, st := range []string{"draft", "new", "confirmed", "cancel_requested", "cancelled", "delivered", "returned"} {
		for _, pk := range []string{"none", "picking", "packed"} {
			for _, sh := range shipmentStatuses {
				a := orderview.Axes{Status: st, PackingStatus: pk, ShipmentStatus: sh}
				inPack := orderview.GroupOf(orderview.Label(a)) == orderview.GroupPack
				if step := orderview.PackStepOf(a); (step != "") != inPack {
					t.Errorf("PackStepOf(%+v) = %q, nhóm Đóng gói = %v", a, step, inPack)
				}
			}
		}
	}
}

// axesConfirmed, axesRequested: đơn đã xác nhận, đơn đang yêu cầu hủy.
func axesConfirmed(packing, shipment string) orderview.Axes {
	return orderview.Axes{Status: "confirmed", PackingStatus: packing, ShipmentStatus: shipment}
}

func axesRequested(packing, shipment string) orderview.Axes {
	return orderview.Axes{Status: "cancel_requested", PackingStatus: packing, ShipmentStatus: shipment}
}

// Nhóm trạng thái của khối Đơn hàng ở Tổng quan (plan TQ-2): đủ 18 nhãn và 4 loại hủy (loại Hết hàng không thuộc nhóm
// nào).
func TestStatusGroupOf_Table(t *testing.T) {
	t.Parallel()
	byLabel := map[orderview.LabelKey]struct {
		a    orderview.Axes
		want orderview.StatusGroup
	}{
		orderview.LabelDraft:                    {orderview.Axes{Status: "draft"}, ""},
		orderview.LabelNew:                      {orderview.Axes{Status: "new"}, orderview.StatusGroupNew},
		orderview.LabelAwaitingPayment:          {orderview.Axes{Status: "new", PendingReason: "awaiting_payment"}, orderview.StatusGroupNew},
		orderview.LabelAwaitingDiscountApproval: {orderview.Axes{Status: "new", PendingReason: "discount_approval"}, orderview.StatusGroupNew},
		orderview.LabelAwaitingCustomer:         {orderview.Axes{Status: "new", PendingReason: "awaiting_customer"}, ""},
		orderview.LabelOutOfStock:               {orderview.Axes{Status: "new", PendingReason: "out_of_stock"}, ""},
		orderview.LabelConfirmed:                {axesConfirmed("none", ""), orderview.StatusGroupPacking},
		orderview.LabelPacking:                  {axesConfirmed("picking", ""), orderview.StatusGroupPacking},
		orderview.LabelPacked:                   {axesConfirmed("packed", ""), orderview.StatusGroupPacking},
		orderview.LabelSending:                  {axesConfirmed("none", "creating"), orderview.StatusGroupPacking},
		orderview.LabelAwaitingPickup:           {axesConfirmed("packed", "awaiting_pickup"), orderview.StatusGroupShipping},
		orderview.LabelShipping:                 {axesConfirmed("packed", "shipping"), orderview.StatusGroupShipping},
		orderview.LabelDeliveryFailed:           {axesConfirmed("packed", "delivery_failed"), ""},
		orderview.LabelReturning:                {axesConfirmed("packed", "returning"), orderview.StatusGroupCancelledReturned},
		orderview.LabelCancelRequested:          {axesRequested("packed", "shipping"), orderview.StatusGroupShipping},
		orderview.LabelCancelled:                {orderview.Axes{Status: "cancelled"}, orderview.StatusGroupCancelledReturned},
		orderview.LabelDelivered:                {orderview.Axes{Status: "delivered"}, ""},
		orderview.LabelReturned:                 {orderview.Axes{Status: "returned"}, orderview.StatusGroupCancelledReturned},
	}
	for _, l := range orderview.Labels() {
		c, ok := byLabel[l]
		if !ok || orderview.Label(c.a) != l {
			t.Fatalf("thiếu hay sai ca của nhãn %s: %+v", l, c.a)
		}
		kind := ""
		if l == orderview.LabelCancelled {
			kind = string(orderview.CancelByCustomer)
		}
		if got := orderview.StatusGroupOf(c.a, kind); got != c.want {
			t.Errorf("nhãn %s: nhóm %q, muốn %q", l, got, c.want)
		}
	}
	for _, k := range orderview.CancelKinds() {
		want := orderview.StatusGroupCancelledReturned
		if k == orderview.CancelOutOfStock {
			want = ""
		}
		if got := orderview.StatusGroupOf(orderview.Axes{Status: "cancelled"}, string(k)); got != want {
			t.Errorf("loại hủy %s: nhóm %q, muốn %q", k, got, want)
		}
	}
	want := []orderview.StatusGroup{
		orderview.StatusGroupNew, orderview.StatusGroupPacking, orderview.StatusGroupShipping, orderview.StatusGroupCancelledReturned,
	}
	if got := orderview.StatusGroups(); !slices.Equal(got, want) {
		t.Errorf("StatusGroups() = %v", got)
	}
}

// Đơn đang yêu cầu hủy tính theo nhãn trước đó (LabelBefore), từ cả hai chỗ: vận đơn còn nguyên trạng thái và vận đơn
// đã sang cancel_requested.
func TestStatusGroupOf_CancelRequested(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		a    orderview.Axes
		want orderview.StatusGroup
	}{
		{"yêu cầu hủy, chưa có vận đơn", axesRequested("none", ""), orderview.StatusGroupPacking},
		{"yêu cầu hủy, đang gói", axesRequested("picking", ""), orderview.StatusGroupPacking},
		{"yêu cầu hủy, đang gửi hãng", axesRequested("none", "creating"), orderview.StatusGroupPacking},
		{"yêu cầu hủy, chờ thu gom", axesRequested("packed", "awaiting_pickup"), orderview.StatusGroupShipping},
		{"yêu cầu hủy, đã báo hãng hủy", axesRequested("packed", "cancel_requested"), orderview.StatusGroupShipping},
		{"yêu cầu hủy, thất bại", axesRequested("packed", "delivery_failed"), ""},
		{"yêu cầu hủy, đang hoàn", axesRequested("packed", "returning"), orderview.StatusGroupCancelledReturned},
		{"trạng thái lạ", orderview.Axes{Status: "la"}, ""},
	} {
		if got := orderview.StatusGroupOf(c.a, ""); got != c.want {
			t.Errorf("%s: nhóm %q, muốn %q", c.name, got, c.want)
		}
	}
}
