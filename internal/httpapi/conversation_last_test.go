package httpapi

import (
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
)

// [Task 651] customerConversationOut đổi hướng tin cuối và cờ gửi lỗi sang hợp đồng: có hướng → cả hai trường;
// chưa có tin (hướng rỗng) hay danh sách theo khách (không điền) → không trường nào (màn không vẽ tiền tố).
func TestCustomerConversationOut_LastMessage(t *testing.T) {
	t.Parallel()
	base := conversation.CustomerConversation{ID: uuid.New(), PageID: uuid.New(), CustomerID: uuid.New()}
	for _, c := range []struct {
		name     string
		dir      string
		failed   bool
		wantDir  gen.MessageDirection
		wantSet  bool
		wantFail bool
	}{
		{"shop gửi xong", "out", false, gen.MessageDirectionOut, true, false},
		{"shop gửi lỗi", "out", true, gen.MessageDirectionOut, true, true},
		{"khách nhắn cuối", "in", false, gen.MessageDirectionIn, true, false},
		{"chưa có tin", "", false, "", false, false},
	} {
		in := base
		in.LastDirection, in.LastSendFailed = c.dir, c.failed
		out := customerConversationOut(in, nil)
		dir, ok := out.LastDirection.Get()
		failed, okFail := out.LastSendFailed.Get()
		if ok != c.wantSet || dir != c.wantDir || okFail != c.wantSet || failed != c.wantFail {
			t.Errorf("%s: hướng %q (%v), lỗi %v (%v); muốn %q (%v), %v", c.name, dir, ok, failed, okFail,
				c.wantDir, c.wantSet, c.wantFail)
		}
	}
}
