package affiliate

import "testing"

// Chữ trong tệp Excel và lý do chặn: đúng chữ màn CTV đang dùng (docs/plan/ctv.md, Bảng trạng thái).
func TestLabels(t *testing.T) {
	t.Parallel()
	for status, want := range map[string]string{
		"estimated": "Dự kiến", "pending": "Chờ duyệt", "approved": "Được duyệt", "paid": "Đã trả", "cancelled": "Đã hủy",
	} {
		if got := commissionStageLabel[status]; got != want {
			t.Errorf("hoa hồng %s: %q, muốn %q", status, got, want)
		}
	}
	for code, want := range map[string]string{BlockSuspended: "CTV đang tạm dừng", BlockClosed: "CTV đã đóng"} {
		if got := BlockedLabel(code); got != want {
			t.Errorf("lý do %s: %q, muốn %q", code, got, want)
		}
	}
}
