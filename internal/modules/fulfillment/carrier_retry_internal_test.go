package fulfillment

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Quyết định chung của ba lệnh ghi không tự gửi lại (sửa địa chỉ, giao lại, hoàn — Task 628), gồm cả lệnh giao lại
// (hãng giả trong bộ nhớ không có 1.12 giao lại nên phần này kiểm ở mức hàm): "thất bại chung" ở lần chạy < 4 → tự
// gửi lại; ở lần 4 → không; lỗi khác không bao giờ; lần gửi lại (lần ≥ 2) mà hãng "không" (lỗi từ chối, khóa sai, kết
// quả UpdateRejected) → không rõ; lần đầu "không" → như cũ; lần gửi lại mà hãng nhận, hay chưa gửi → như cũ.
func TestCarrierRetryDecisions(t *testing.T) {
	t.Parallel()
	generic := &CarrierError{Class: ClassNotSentRetry, Code: "spx_13403", Err: ErrNotSent, SafeRetry: true}
	plainNotSent := &CarrierError{Class: ClassNotSentRetry, Code: "http_503", Err: ErrNotSent}
	auth := &CarrierError{Class: ClassAuth, Code: "spx_12052", Err: ErrRejected}
	for _, c := range []struct {
		name     string
		attempts int
		err      error
		res      UpdateResult
		retry    bool
		refused  bool
	}{
		{"mã chung lần 1", 1, generic, "", true, false},
		{"mã chung lần 3", 3, generic, "", true, false},
		{"mã chung lần 4 (hết lượt)", 4, generic, "", false, false},
		{"chưa gửi thường", 1, plainNotSent, "", false, false},
		{"từ chối lần đầu", 1, ErrRejected, "", false, false},
		{"từ chối ở lần gửi lại", 2, ErrRejected, "", false, true},
		{"khóa sai ở lần gửi lại", 2, auth, "", false, true},
		{"kết quả không ở lần đầu", 1, nil, UpdateRejected, false, false},
		{"kết quả không ở lần gửi lại", 2, nil, UpdateRejected, false, true},
		{"nhận ở lần gửi lại", 2, nil, UpdateDone, false, false},
		{"chưa gửi ở lần gửi lại", 2, plainNotSent, "", false, false},
	} {
		j := queue.Job{Attempts: c.attempts}
		out, retry := retryGeneric(j, c.err)
		if retry != c.retry || (retry && (out.Status != commands.StatusNotSent || !out.Retry || out.Reason != "spx_13403")) {
			t.Errorf("%s: retryGeneric = %+v %v, muốn %v", c.name, out, retry, c.retry)
		}
		if got := refusedAfterRetry(j, c.err, c.res); got != c.refused {
			t.Errorf("%s: refusedAfterRetry = %v, muốn %v", c.name, got, c.refused)
		}
	}
}
