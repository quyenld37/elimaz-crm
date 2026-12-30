package orderview_test

import (
	"slices"
	"testing"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Bảng nhãn của kế hoạch M2, Task M2-08: 16 hàng, đúng thứ tự thanh nhãn (M3 thêm sending, label_m3_test.go).
func TestLabel_Table(t *testing.T) {
	t.Parallel()
	cases := []labelCase{
		{"draft", orderview.Axes{Status: "draft", PackingStatus: "none"}, "draft"},
		{"new không lý do", orderview.Axes{Status: "new", PackingStatus: "none"}, "new"},
		{"new chờ duyệt giảm", orderview.Axes{Status: "new", PendingReason: "discount_approval", PackingStatus: "none"}, "awaiting_discount_approval"},
		{"new chờ khách", orderview.Axes{Status: "new", PendingReason: "awaiting_customer", PackingStatus: "none"}, "awaiting_customer"},
		{"new hết hàng", orderview.Axes{Status: "new", PendingReason: "out_of_stock", PackingStatus: "none"}, "out_of_stock"},
		{"confirmed chưa vận đơn", orderview.Axes{Status: "confirmed", PackingStatus: "none"}, "confirmed"},
		{"confirmed đang lấy hàng", orderview.Axes{Status: "confirmed", PackingStatus: "picking"}, "packing"},
		{"confirmed đã đóng gói", orderview.Axes{Status: "confirmed", PackingStatus: "packed"}, "packed"},
		{"chờ thu gom", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "awaiting_pickup"}, "awaiting_pickup"},
		{"đang chuyển", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "shipping"}, "shipping"},
		{"giao hụt", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "delivery_failed"}, "delivery_failed"},
		{"đang hoàn", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "returning"}, "returning"},
		{"vận đơn đã hoàn, đơn chưa", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "returned"}, "returning"},
		{"yêu cầu hủy", orderview.Axes{Status: "cancel_requested", PackingStatus: "packed", ShipmentStatus: "awaiting_pickup"}, "cancel_requested"},
		{"đã hủy", orderview.Axes{Status: "cancelled", PackingStatus: "none"}, "cancelled"},
		{"thành công", orderview.Axes{Status: "delivered", PackingStatus: "packed", ShipmentStatus: "delivered"}, "delivered"},
		{"đã hoàn", orderview.Axes{Status: "returned", PackingStatus: "packed", ShipmentStatus: "returned"}, "returned"},
		// Tổ hợp ngoài bảng (Q-T65-5).
		{"delivered + picking theo Status", orderview.Axes{Status: "delivered", PackingStatus: "picking"}, "delivered"},
		{"cancelled + vận đơn theo Status", orderview.Axes{Status: "cancelled", ShipmentStatus: "shipping"}, "cancelled"},
		{"new lý do lạ", orderview.Axes{Status: "new", PendingReason: "khac"}, "new"},
		{"draft có lý do", orderview.Axes{Status: "draft", PendingReason: "awaiting_customer"}, "draft"},
		// M3 (Task M3-28): vận đơn creating → sending (trước là theo trục đóng gói); ca đầy đủ ở label_m3_test.go.
		{"vận đơn creating, đang lấy", orderview.Axes{Status: "confirmed", PackingStatus: "picking", ShipmentStatus: "creating"}, "sending"},
		{"vận đơn creating, đã gói", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "creating"}, "sending"},
		{"vận đơn chờ thu gom, đang lấy", orderview.Axes{Status: "confirmed", PackingStatus: "picking", ShipmentStatus: "awaiting_pickup"}, "awaiting_pickup"},
		{"đơn trả đang về", orderview.Axes{Status: "confirmed", PackingStatus: "none", OrderType: "customer_return"}, "shipping"},
		{"đơn trả đã nhận", orderview.Axes{Status: "delivered", PackingStatus: "none", OrderType: "customer_return"}, "delivered"},
		{"đơn đổi như đơn thường", orderview.Axes{Status: "confirmed", PackingStatus: "none", OrderType: "exchange"}, "confirmed"},
		{"packing rỗng", orderview.Axes{Status: "confirmed"}, "confirmed"},
		{"trạng thái lạ", orderview.Axes{Status: "shipping"}, ""},
		{"trạng thái rỗng", orderview.Axes{}, ""},
	}
	checkLabelCases(t, cases)
}

// labelCase là một ca của bảng nhãn: tên, các trục, nhãn mong đợi.
type labelCase struct {
	name string
	a    orderview.Axes
	want orderview.LabelKey
}

// checkLabelCases chạy song song từng ca: orderview.Label(c.a) phải bằng c.want.
func checkLabelCases(t *testing.T, cases []labelCase) {
	t.Helper()
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			if got := orderview.Label(c.a); got != c.want {
				t.Fatalf("Label(%+v) = %q, muốn %q", c.a, got, c.want)
			}
		})
	}
}

// Đơn chờ khách chuyển khoản (TT-2): nhãn riêng ở đơn new, thuộc nhóm Xác nhận, tính là đơn mới ở Tổng quan và báo cáo;
// khách trên website vẫn thấy Mới. Không phải việc cần người xử lý: hệ thống tự gỡ hoặc tự hủy.
func TestOrderLabel_AwaitingPayment(t *testing.T) {
	t.Parallel()
	a := orderview.Axes{Status: "new", PendingReason: "awaiting_payment", PackingStatus: "none"}
	if got := orderview.Label(a); got != orderview.LabelAwaitingPayment {
		t.Errorf("Label = %q, muốn awaiting_payment", got)
	}
	if got := orderview.CustomerLabel(a); got != orderview.LabelNew {
		t.Errorf("CustomerLabel = %q, muốn new", got)
	}
	if got := orderview.GroupOf(orderview.LabelAwaitingPayment); got != orderview.GroupConfirm {
		t.Errorf("GroupOf = %q, muốn confirm", got)
	}
	if got := orderview.StatusGroupOf(a, ""); got != orderview.StatusGroupNew {
		t.Errorf("StatusGroupOf = %q, muốn new", got)
	}
	if got := orderview.ReportColumnOf(a, ""); got != orderview.ReportNew {
		t.Errorf("ReportColumnOf = %q, muốn new", got)
	}
	if orderview.NeedsAttention(orderview.LabelAwaitingPayment) {
		t.Error("đơn chờ chuyển khoản không phải việc cần xử lý")
	}
}

func TestLabels_OrderAndConstants(t *testing.T) {
	t.Parallel()
	want := []orderview.LabelKey{
		orderview.LabelDraft, orderview.LabelNew, orderview.LabelAwaitingPayment, orderview.LabelAwaitingDiscountApproval,
		orderview.LabelAwaitingCustomer, orderview.LabelOutOfStock, orderview.LabelConfirmed, orderview.LabelPacking,
		orderview.LabelPacked, orderview.LabelSending, orderview.LabelAwaitingPickup, orderview.LabelShipping,
		orderview.LabelDeliveryFailed,
		orderview.LabelReturning, orderview.LabelCancelRequested, orderview.LabelCancelled, orderview.LabelDelivered,
		orderview.LabelReturned,
	}
	got := orderview.Labels()
	if !slices.Equal(got, want) {
		t.Fatalf("Labels() = %v, muốn %v", got, want)
	}
	got[0] = "x"
	if orderview.Labels()[0] != orderview.LabelDraft {
		t.Fatal("Labels() trả slice dùng chung: bên gọi sửa được danh sách gốc")
	}
	wantStr := []string{
		"draft", "new", "awaiting_payment", "awaiting_discount_approval", "awaiting_customer", "out_of_stock", "confirmed",
		"packing", "packed", "sending", "awaiting_pickup", "shipping", "delivery_failed", "returning", "cancel_requested",
		"cancelled", "delivered", "returned",
	}
	for i, k := range want {
		if string(k) != wantStr[i] {
			t.Fatalf("hằng thứ %d = %q, muốn %q", i, k, wantStr[i])
		}
	}
}

// Mọi nhãn trong Labels() đều đạt được, và với trạng thái hợp lệ thì trục bất kỳ cũng ra một nhãn trong Labels().
func TestLabel_AlwaysKnownForValidStatus(t *testing.T) {
	t.Parallel()
	statuses := []string{"draft", "new", "confirmed", "cancel_requested", "cancelled", "delivered", "returned"}
	known := orderview.Labels()
	rapid.Check(t, func(t *rapid.T) {
		a := orderview.Axes{
			Status:         rapid.SampledFrom(statuses).Draw(t, "status"),
			PendingReason:  rapid.SampledFrom([]string{"", "awaiting_customer", "out_of_stock", "discount_approval", "awaiting_payment", "x"}).Draw(t, "pending"),
			PackingStatus:  rapid.SampledFrom([]string{"", "none", "picking", "packed", "x"}).Draw(t, "packing"),
			ShipmentStatus: rapid.SampledFrom([]string{"", "creating", "awaiting_pickup", "shipping", "delivery_failed", "returning", "returned", "delivered", "cancel_requested", "cancelled", "x"}).Draw(t, "shipment"),
		}
		if got := orderview.Label(a); !slices.Contains(known, got) {
			t.Fatalf("Label(%+v) = %q, không thuộc Labels()", a, got)
		}
	})
}

// LabelBefore: nhãn trước bước đang chờ hãng. Đang gửi hãng → nhãn bỏ trục vận đơn; Đang yêu cầu hủy → nhãn của đơn đã
// xác nhận với vận đơn hiện hành (vận đơn cancel_requested tính là chờ thu gom); nhãn khác → rỗng.
func TestLabelBefore_Table(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		a    orderview.Axes
		want orderview.LabelKey
	}{
		{"gửi hãng, đã đóng gói", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "creating"}, orderview.LabelPacked},
		{"gửi hãng, đang đóng gói", orderview.Axes{Status: "confirmed", PackingStatus: "picking", ShipmentStatus: "creating"}, orderview.LabelPacking},
		{"gửi hãng, chưa đóng gói", orderview.Axes{Status: "confirmed", PackingStatus: "none", ShipmentStatus: "creating"}, orderview.LabelConfirmed},
		{"yêu cầu hủy, chờ thu gom", orderview.Axes{Status: "cancel_requested", PackingStatus: "packed", ShipmentStatus: "awaiting_pickup"}, orderview.LabelAwaitingPickup},
		{"yêu cầu hủy, đã báo hãng", orderview.Axes{Status: "cancel_requested", PackingStatus: "packed", ShipmentStatus: "cancel_requested"}, orderview.LabelAwaitingPickup},
		{"yêu cầu hủy, đang chuyển", orderview.Axes{Status: "cancel_requested", PackingStatus: "packed", ShipmentStatus: "shipping"}, orderview.LabelShipping},
		{"yêu cầu hủy, vận đơn đang tạo", orderview.Axes{Status: "cancel_requested", PackingStatus: "picking", ShipmentStatus: "creating"}, orderview.LabelSending},
		{"yêu cầu hủy, không vận đơn", orderview.Axes{Status: "cancel_requested", PackingStatus: "packed"}, orderview.LabelPacked},
		{"đã xác nhận", orderview.Axes{Status: "confirmed", PackingStatus: "none"}, ""},
		{"đang chuyển", orderview.Axes{Status: "confirmed", PackingStatus: "packed", ShipmentStatus: "shipping"}, ""},
		{"đã hủy", orderview.Axes{Status: "cancelled"}, ""},
		{"mới", orderview.Axes{Status: "new", PendingReason: "awaiting_customer"}, ""},
	} {
		if got := orderview.LabelBefore(c.a); got != c.want {
			t.Errorf("%s: LabelBefore = %q, mong %q", c.name, got, c.want)
		}
	}
}
