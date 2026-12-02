package reporting

import (
	"testing"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Chữ nhãn trạng thái của báo cáo theo cách gọi Nhanh đã chốt 29/11 (10-thuat-ngu; Task 635): đơn Mới chờ hàng là
// "Chờ hàng" ("Hết hàng" chỉ cho đơn hủy), hoàn một tên "Đang hoàn"; đủ chữ cho cả 17 nhãn.
func TestRowLabel_StatusNhanh(t *testing.T) {
	t.Parallel()
	want := map[orderview.LabelKey]string{
		orderview.LabelOutOfStock: "Chờ hàng", orderview.LabelReturning: "Đang hoàn", orderview.LabelReturned: "Đã hoàn",
	}
	for l, w := range want {
		if got := rowLabel(DimStatus, string(l), ""); got != w {
			t.Errorf("nhãn %s: %q, muốn %q", l, got, w)
		}
	}
	for _, l := range orderview.Labels() {
		if got := rowLabel(DimStatus, string(l), ""); got == string(l) || got == "" {
			t.Errorf("nhãn %s chưa có chữ tiếng Việt (%q)", l, got)
		}
	}
}
