package orderview_test

import (
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Cột báo cáo của từng nhãn và từng loại hủy (plan BC-4); đơn đang gửi hãng, đang yêu cầu hủy về nhãn trước đó, kể cả yêu
// cầu hủy lúc còn đang gửi hãng.
func TestReportColumnOf_Table(t *testing.T) {
	t.Parallel()
	pending := func(reason string) orderview.Axes { return orderview.Axes{Status: "new", PendingReason: reason} }
	cancelled := orderview.Axes{Status: "cancelled"}
	for _, c := range []struct {
		name string
		a    orderview.Axes
		kind orderview.CancelKind
		want orderview.ReportColumn
	}{
		{"nháp", orderview.Axes{Status: "draft"}, "", orderview.ReportNew},
		{"mới", pending(""), "", orderview.ReportNew},
		{"chờ duyệt giảm giá", pending("discount_approval"), "", orderview.ReportNew},
		{"chờ khách", pending("awaiting_customer"), "", orderview.ReportAwaiting},
		{"chờ hàng", pending("out_of_stock"), "", orderview.ReportOutOfStock},
		{"đã xác nhận", axesConfirmed("none", ""), "", orderview.ReportConfirmed},
		{"đang gói", axesConfirmed("picking", ""), "", orderview.ReportPacking},
		{"đã gói", axesConfirmed("packed", ""), "", orderview.ReportPacked},
		{"đang gửi, chưa gói", axesConfirmed("none", "creating"), "", orderview.ReportConfirmed},
		{"đang gửi, đang gói", axesConfirmed("picking", "creating"), "", orderview.ReportPacking},
		{"đang gửi, đã gói", axesConfirmed("packed", "creating"), "", orderview.ReportPacked},
		{"chờ thu gom", axesConfirmed("packed", "awaiting_pickup"), "", orderview.ReportAwaitingPickup},
		{"đang chuyển", axesConfirmed("packed", "shipping"), "", orderview.ReportShipping},
		{"thất bại", axesConfirmed("packed", "delivery_failed"), "", orderview.ReportFailed},
		{"đang hoàn", axesConfirmed("packed", "returning"), "", orderview.ReportReturning},
		{"yêu cầu hủy, chưa gửi", axesRequested("none", ""), "", orderview.ReportConfirmed},
		{"yêu cầu hủy, đang gửi, đã gói", axesRequested("packed", "creating"), "", orderview.ReportPacked},
		{"yêu cầu hủy, đã báo hãng", axesRequested("packed", "cancel_requested"), "", orderview.ReportAwaitingPickup},
		{"yêu cầu hủy, đang chuyển", axesRequested("packed", "shipping"), "", orderview.ReportShipping},
		{"giao xong", orderview.Axes{Status: "delivered", ShipmentStatus: "delivered"}, "", orderview.ReportDelivered},
		{"đã hoàn", orderview.Axes{Status: "returned", ShipmentStatus: "returned"}, "", orderview.ReportReturned},
		{"khách hủy", cancelled, orderview.CancelByCustomer, orderview.ReportCancelCustomer},
		{"hủy vì hết hàng", cancelled, orderview.CancelOutOfStock, orderview.ReportOutOfStock},
		{"hệ thống hủy", cancelled, orderview.CancelBySystem, orderview.ReportCancelSystem},
		{"HVC hủy", cancelled, orderview.CancelByCarrier, orderview.ReportCancelCarrier},
		{"trạng thái lạ", orderview.Axes{Status: "la"}, "", ""},
	} {
		if got := orderview.ReportColumnOf(c.a, c.kind); got != c.want {
			t.Errorf("%s: cột %q, mong %q", c.name, got, c.want)
		}
	}
}

// Mọi tổ hợp trục và loại hủy thuộc đúng một cột; Đổi kho hàng, Xác nhận hoàn không bao giờ có đơn.
func TestReportColumnOf_AlwaysKnown(t *testing.T) {
	t.Parallel()
	columns := orderview.ReportColumns()
	if len(columns) != 17 || len(slices.Compact(slices.Sorted(slices.Values(columns)))) != 17 {
		t.Fatalf("ReportColumns() = %v, mong 17 cột khác nhau", columns)
	}
	axes := everyAxes()
	if len(axes) != 7*5*3*10 {
		t.Fatalf("có %d tổ hợp trục, mong %d", len(axes), 7*5*3*10)
	}
	for _, a := range axes {
		for _, kind := range orderview.CancelKinds() {
			c := orderview.ReportColumnOf(a, kind)
			if !slices.Contains(columns, c) || c == orderview.ReportTransfer || c == orderview.ReportReturnConfirm {
				t.Fatalf("ReportColumnOf(%+v, %s) = %q", a, kind, c)
			}
		}
	}
}

// everyAxes trả mọi tổ hợp trạng thái đơn, lý do chờ, đóng gói, vận đơn.
func everyAxes() []orderview.Axes {
	var out []orderview.Axes
	for _, status := range []string{"draft", "new", "confirmed", "cancel_requested", "cancelled", "delivered", "returned"} {
		for _, pending := range []string{"", "awaiting_customer", "out_of_stock", "discount_approval", "awaiting_payment"} {
			for _, packing := range []string{"none", "picking", "packed"} {
				for _, ship := range []string{
					"", "creating", "awaiting_pickup", "shipping", "delivery_failed", "returning", "returned", "delivered",
					"cancel_requested", "cancelled",
				} {
					out = append(out, orderview.Axes{Status: status, PendingReason: pending, PackingStatus: packing, ShipmentStatus: ship})
				}
			}
		}
	}
	return out
}

// Hoàn hủy là cả nhóm Hủy (gồm Hết hàng) và cả nhóm Chuyển hoàn, trùng LOST_COLS của màn hình.
func TestReportLost(t *testing.T) {
	t.Parallel()
	var lost []orderview.ReportColumn
	for _, c := range orderview.ReportColumns() {
		if orderview.ReportLost(c) {
			lost = append(lost, c)
		}
	}
	want := []orderview.ReportColumn{
		orderview.ReportOutOfStock, orderview.ReportCancelCustomer, orderview.ReportCancelSystem, orderview.ReportCancelCarrier,
		orderview.ReportReturning, orderview.ReportReturnConfirm, orderview.ReportReturned,
	}
	if !slices.Equal(lost, want) {
		t.Errorf("cột hoàn hủy %v, mong %v", lost, want)
	}
}
