package deploy_test

import (
	"slices"
	"testing"
)

// Đọc ẩn danh ảnh công khai (Task 669; spec 04 mục 16): danh tính anonymous của kho chính chỉ có đúng một việc
// Read:crm-public — không List (không liệt kê được khóa), không bucket nào khác, không ghi. Kho ngoài giả không có
// danh tính anonymous. Phần chạy thật ở internal/platform/files TestPublicBucket_AnonymousReadOnly.
func TestSeaweedIdentities_AnonymousOnlyReadsPublic(t *testing.T) {
	main := seaweedActions(t, "s3.json")
	if got := main["anonymous"]; !slices.Equal(got, []string{"Read:crm-public"}) {
		t.Errorf("s3.json: anonymous có %v, muốn đúng [Read:crm-public]", got)
	}
	if _, ok := seaweedActions(t, "s3-offsite.json")["anonymous"]; ok {
		t.Error("s3-offsite.json: không được có danh tính anonymous")
	}
}
