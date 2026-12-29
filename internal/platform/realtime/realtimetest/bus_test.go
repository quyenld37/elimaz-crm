package realtimetest_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// Bản giả từ chối đúng báo hiệu bản thật từ chối: quyền theo đích mà thiếu phạm vi (lỗi tạo nhãn hội thoại 28/12/2026).
func TestRecordingBus_RejectsInvalid(t *testing.T) {
	t.Parallel()
	bus := &realtimetest.RecordingBus{}
	s := realtime.Signal{TenantID: uuid.New(), Topic: "conversation.changed", Requires: "conversation.read"}
	if err := bus.Publish(t.Context(), nil, s); !errors.Is(err, realtime.ErrInvalidSignal) {
		t.Fatalf("thiếu phạm vi: %v", err)
	}
	s.Scope = &identity.Scope{Type: identity.ScopeAll}
	if err := bus.Publish(t.Context(), nil, s); err != nil {
		t.Fatal(err)
	}
	if n := len(bus.Signals()); n != 1 {
		t.Fatalf("số báo hiệu = %d", n)
	}
}
