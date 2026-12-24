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

// Mọi bộ (kiểu bất kỳ, lý do bất kỳ, cờ hãng) ra đúng một loại thuộc CancelKinds() — tổng các loại luôn bằng số đơn hủy.
func TestCancelKindOf_AlwaysKnown(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		kind := rapid.OneOf(rapid.SampledFrom([]string{"", "customer", "out_of_stock"}), rapid.String()).Draw(t, "kind")
		reason := rapid.OneOf(
			rapid.SampledFrom([]string{
				"customer_changed_mind", "out_of_stock", "unreachable", "wrong_info", "other",
				"draft_expired", "duplicate", "deleted", "wrong_product", "",
			}),
			rapid.String(),
		).Draw(t, "reason")
		via := rapid.Bool().Draw(t, "via")
		if k := orderview.CancelKindOf(kind, reason, via); !slices.Contains(orderview.CancelKinds(), k) {
			t.Fatalf("CancelKindOf(%q, %q, %v) = %q không thuộc CancelKinds()", kind, reason, via, k)
		}
	})
}

// 6 nhóm của Nhanh (HV5; Task 693: Chờ thu gom thuộc Đóng gói, đơn rời Đóng gói khi hãng lấy hàng như Shopee), doi-chieu-nhanh mục 3) phủ đủ 17 nhãn, mỗi nhãn đúng một nhóm, nhãn trong nhóm theo thứ tự
// thanh nhãn; nhóm của từng nhãn đúng bảng.
func TestGroups_CoverLabels(t *testing.T) {
	t.Parallel()
	want := map[orderview.GroupKey][]orderview.LabelKey{
		orderview.GroupConfirm: {
			orderview.LabelDraft, orderview.LabelNew, orderview.LabelAwaitingDiscountApproval,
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
