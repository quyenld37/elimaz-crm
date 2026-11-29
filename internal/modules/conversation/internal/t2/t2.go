// Package t2 là phần của module conversation: đối chiếu tin nhắn mỗi giờ với Meta khi Page chạy chỉ xem và báo cáo T2
// bảy ngày (kế hoạch M7, Task 266 / M7-21; MO03). Lịch conversation.delivery_audit ghi mỗi Page active một khung một
// giờ; lệnh command.conversation.delivery_audit đọc tin trong khung từ Meta (chỉ đọc), so với conversation.messages;
// thiếu tin thì hỏi bù (command.fb.backfill của channel) và cảnh báo qua việc conversation.t2_alert.
package t2

import (
	"errors"
	"time"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Tên lịch, lệnh, việc cảnh báo và chỉ số.
const (
	// AuditSchedule là lịch (3.600 s, theo tenant) ghi khung đối chiếu của mỗi Page active.
	AuditSchedule = "conversation.delivery_audit"
	// AuditKind là lệnh chỉ đọc đối chiếu một khung.
	AuditKind = "command.conversation.delivery_audit"
	// AlertKind là lệnh cảnh báo (gọi Alerter ngoài transaction): thiếu tin hay khung quá 20.000 tin.
	AlertKind = "conversation.t2_alert"
	// MetricBlockedSends là counter gửi tin bị chặn vì Page chỉ xem (nhãn: mã tài khoản kênh).
	MetricBlockedSends = "send_blocked_read_only"
	// MetricWebhookToSignal là histogram từ lúc CRM nhận tin tới lúc phát báo hiệu (inbound ghi).
	MetricWebhookToSignal = "webhook_to_signal_ms"

	// MaxChecked là số mã tối đa gom cho một khung; nhiều hơn thì truncated.
	MaxChecked = 20000

	auditEvery   = time.Hour
	auditExpiry  = 6 * time.Hour
	auditTimeout = 30 * time.Second
	// sinceSlack: đọc lùi 1 giây vì adapter lấy tin SAU mốc (tin đúng giờ tròn vẫn được lấy).
	sinceSlack = time.Second
)

// Lỗi của báo cáo.
var (
	// ErrBadRange: from sau to.
	ErrBadRange = errors.New("conversation: khoảng ngày báo cáo T2 sai")
	// ErrRangeTooLong: khoảng quá 31 ngày.
	ErrRangeTooLong = errors.New("conversation: khoảng ngày báo cáo T2 quá 31 ngày")
)

// Parts là phần chạy nền của t2: lịch, việc của lịch, lệnh đối chiếu và lệnh cảnh báo.
func Parts(d deps.Deps) deps.Parts {
	j := scheduleJob{d: d}
	return deps.Parts{
		Jobs:      []queue.Handler{j},
		Commands:  commandsOf(d),
		Schedules: []schedules.Schedule{{Name: AuditSchedule, Every: auditEvery, PerTenant: true, Kind: j.Kind()}},
	}
}

// Window trả khung đối chiếu của lúc now: [giờ tròn − 2h, giờ tròn − 1h).
func Window(now time.Time) (start, end time.Time) {
	end = now.UTC().Truncate(time.Hour).Add(-time.Hour)
	return end.Add(-time.Hour), end
}
