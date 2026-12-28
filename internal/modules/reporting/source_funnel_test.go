package reporting

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// funnelText viết các dòng thành "kênh/nguồn nhãn tạo-mất-còn-giao" (số đơn), nguồn rỗng là dòng cả kênh.
func funnelText(rows []FunnelRow) string {
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		key := r.Channel
		if r.SourceID != nil {
			key += "/nguồn"
		}
		if r.NoSource {
			key += "/" + NoneKey
		}
		out = append(out, fmt.Sprintf("%s %s %d-%d-%d-%d", key, r.Label, r.Created.Orders, r.Lost.Orders, r.Net.Orders, r.Delivered.Orders))
	}
	return strings.Join(out, "; ")
}

// returnsText viết tiền khách trả của các dòng thành "kênh/nguồn đơn tạo/đơn thành công".
func returnsText(rows []FunnelRow) string {
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		key := orDefault(r.Channel, r.Label)
		if r.SourceID != nil {
			key += "/nguồn"
		}
		if r.NoSource {
			key += "/" + NoneKey
		}
		out = append(out, fmt.Sprintf("%s %d/%d", key, r.CreatedReturns, r.DeliveredReturns))
	}
	return strings.Join(out, "; ")
}

// Gom thành dòng kênh rồi các nguồn của kênh, không cần database: kênh theo thứ tự cố định; nguồn theo tên, không rõ
// nguồn đứng cuối; Mất là cả nhóm Hủy (gồm Hết hàng) và Chuyển hoàn; Còn = Tạo − Mất; Tổng = cộng các dòng kênh.
func TestSourceFunnel_Fold(t *testing.T) {
	t.Parallel()
	a, b := uuid.New(), uuid.New()
	rows, total, err := foldFunnel([]funnelCell{
		{Channel: "manual", Column: "returned", Cell: StatusCell{1, 10}},
		{Channel: "facebook", Column: "new", Cell: StatusCell{2, 20}},
		{Channel: "facebook", SourceID: &b, Name: "Quảng cáo", Column: "out_of_stock", Cell: StatusCell{1, 5}},
		{Channel: "facebook", SourceID: &a, Name: "Bài viết", Column: "delivered", Cell: StatusCell{4, 400}},
		{Channel: "facebook", SourceID: &a, Name: "Bài viết", Column: "cancel_customer", Cell: StatusCell{1, 100}},
		{Channel: "facebook", SourceID: &a, Name: "Bài viết", Returned: true, Column: "delivered", Cell: StatusCell{0, 30}},
		{Channel: "facebook", SourceID: &a, Name: "Bài viết", Returned: true, Cell: StatusCell{0, 7}},
	})
	if err != nil {
		t.Fatal(err)
	}
	want := "facebook Facebook 8-2-6-4; facebook/nguồn Bài viết 5-1-4-4; facebook/nguồn Quảng cáo 1-1-0-0; " +
		"facebook/none Không rõ nguồn 2-0-2-0; manual Nhập tay 1-1-0-0; manual/none Không rõ nguồn 1-1-0-0"
	if got := funnelText(rows); got != want {
		t.Errorf("dòng %s\nmong %s", got, want)
	}
	if got := funnelText([]FunnelRow{total}); got != " Tổng 9-3-6-4" {
		t.Errorf("Tổng %q", got)
	}
	if total.Created.Amount != 535 || total.Lost.Amount != 115 || total.Net.Amount != 420 || total.Delivered.Amount != 400 {
		t.Errorf("tiền của Tổng %+v", total)
	}
	if got := returnsText([]FunnelRow{rows[0], rows[1], total}); got != "facebook 37/30; facebook/nguồn 37/30; Tổng 37/30" {
		t.Errorf("tiền khách trả %q", got)
	}
	if _, _, err := foldFunnel([]funnelCell{{Channel: "web", Column: "la"}}); err == nil {
		t.Error("cột lạ không báo lỗi")
	}
}
