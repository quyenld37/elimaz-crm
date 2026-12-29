// Package care là phần của module conversation cho Chăm sóc khách (docs/plan/cham-soc-khach.md, đợt 1, 2): việc cần làm mỗi
// ngày, ghi kết quả từng lần liên hệ, kịch bản để máy tự sinh việc, lịch sử, danh sách phản hồi, khách chờ hàng, báo cáo. Không gửi tin nào. Việc
// không giao cho ai: ai có quyền cũng làm được, xong thì ghi tên người làm. Ghi chú là dữ liệu cá nhân: không vào log,
// audit (chỉ tên trường), báo hiệu.
package care

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// Topic là chủ đề báo hiệu: việc, kết quả, cài đặt chăm sóc vừa đổi; thực thể là mã khách gốc (rỗng khi đổi cài đặt).
const Topic = "customer.care"

const permRead identity.Permission = "customer.care.read"

// Loại việc (CHECK của conversation.care_tasks.kind).
const (
	KindAsk      = "ask"
	KindReturned = "returned"
	KindUnhappy  = "unhappy"
	KindSecond   = "second"
	KindWinback  = "winback"
	KindVIP      = "vip"
	KindSell     = "sell"
	KindOther    = "other"
)

// Kết quả liên hệ và hình thức (CHECK của conversation.care_results).
const (
	Reached     = "reached"
	NoAnswer    = "no_answer"
	Callback    = "callback"
	WrongNumber = "wrong_number"
	Declined    = "declined"

	ByCall    = "call"
	ByMessage = "message"
	ByVisit   = "visit"
)

const (
	statusOpen   = "open"
	statusDone   = "done"
	statusClosed = "closed"
)

const (
	// maxRetry: không nghe máy thì hẹn lại hôm sau tối đa chừng này lần, rồi tự đóng.
	maxRetry = 2
	// maxNoteRunes khớp CHECK (length(note) <= 1000).
	maxNoteRunes = 1000
	// maxAhead: hẹn lại, hạn của việc xa nhất.
	maxAhead = 366 * 24 * time.Hour
	// weekDays: danh sách hiện việc tới hết ngày thứ bảy kể từ mai.
	weekDays = 8
)

var (
	// ErrInvalidInput là lỗi dữ liệu gửi lên sai.
	ErrInvalidInput = errors.New("conversation: dữ liệu chăm sóc không hợp lệ")
	// ErrNotFound là lỗi khi không có việc, kết quả, kịch bản, phản hồi đó.
	ErrNotFound = errors.New("conversation: không có việc chăm sóc")
	// ErrTaskDone là lỗi khi việc đã được người khác làm xong hay máy đã đóng.
	ErrTaskDone = errors.New("conversation: việc chăm sóc đã xong")
	// ErrTaskExists là lỗi khi khách đang có việc cùng loại chưa làm.
	ErrTaskExists = errors.New("conversation: khách đang có việc chăm sóc cùng loại")
	// ErrDoNotContact là lỗi khi thêm việc cho khách đang bật Không liên hệ.
	ErrDoNotContact = errors.New("conversation: khách không muốn liên hệ")
	// ErrNoAds là lỗi khi thêm việc mời mua cho khách đang bật Không nhận quảng cáo.
	ErrNoAds = errors.New("conversation: khách không nhận quảng cáo")
	// ErrResultLocked là lỗi khi sửa kết quả của người khác, của hôm trước, hay không còn là lần gần nhất của khách.
	ErrResultLocked = errors.New("conversation: kết quả chăm sóc không còn sửa được")
	// ErrReasonExists là lỗi khi tên phản hồi trùng.
	ErrReasonExists = errors.New("conversation: phản hồi trùng tên")
	// ErrWaitExists là lỗi khi khách đang chờ đúng món đó, hay hàng đã về mà chưa báo khách.
	ErrWaitExists = errors.New("conversation: khách đang chờ món này")
)

func vnZone() *time.Location { return time.FixedZone("ICT", 7*3600) }

// dayStart là 00:00 giờ Việt Nam của ngày cách ngày của now days ngày.
func dayStart(now time.Time, days int) time.Time {
	l := now.In(vnZone())
	return time.Date(l.Year(), l.Month(), l.Day()+days, 0, 0, 0, 0, vnZone())
}

// dayEnd là 23:59 giờ Việt Nam của ngày đó: hạn của việc cả ngày.
func dayEnd(now time.Time, days int) time.Time { return dayStart(now, days+1).Add(-time.Minute) }

// weekStart là 00:00 thứ Hai (giờ Việt Nam) của tuần chứa now.
func weekStart(now time.Time) time.Time {
	return dayStart(now, -(int(now.In(vnZone()).Weekday())+6)%7)
}

// Counts là số việc của ba nhóm trong danh sách.
type Counts struct{ Overdue, Today, Week int }

// groupOf chia nhóm: 0 quá hạn, 1 hôm nay, 2 bảy ngày tới, 3 xa hơn (không hiện).
func groupOf(due, now time.Time) int {
	switch {
	case due.Before(now):
		return 0
	case due.Before(dayStart(now, 1)):
		return 1
	case due.Before(dayStart(now, weekDays)):
		return 2
	}
	return 3
}

// sortKey là vị trí của một việc trong danh sách: nhóm, rồi khách không hài lòng, đơn hoàn, rồi hạn gần nhất.
type sortKey struct {
	Group int       `json:"g"`
	Rank  int       `json:"r"`
	Due   time.Time `json:"d"`
	ID    uuid.UUID `json:"i"`
}

func keyOf(id uuid.UUID, kind string, due, now time.Time) sortKey {
	rank := 2
	switch kind {
	case KindUnhappy:
		rank = 0
	case KindReturned:
		rank = 1
	}
	return sortKey{Group: groupOf(due, now), Rank: rank, Due: due.UTC(), ID: id}
}

func compareKeys(a, b sortKey) int {
	return cmp.Or(cmp.Compare(a.Group, b.Group), cmp.Compare(a.Rank, b.Rank), a.Due.Compare(b.Due),
		slices.Compare(a.ID[:], b.ID[:]))
}

// signal báo khách rootID vừa đổi việc hay kết quả (uuid.Nil: đổi cài đặt); chỉ mã.
func signal(ctx context.Context, tx pgx.Tx, bus realtime.Bus, tenantID, rootID uuid.UUID) error {
	if bus == nil {
		return nil
	}
	if err := bus.Publish(ctx, tx, realtime.Signal{
		TenantID: tenantID, Topic: Topic, Requires: permRead,
		Entity: realtime.Entity{Type: "customer_care", ID: rootID.String()},
	}); err != nil {
		return fmt.Errorf("báo hiệu %s: %w", Topic, err)
	}
	return nil
}

func audit(ctx context.Context, tx pgx.Tx, u identity.AuthUser, action, entity, id, requestID string, after map[string]any,
	now time.Time,
) error {
	if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
		TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: action, EntityType: entity,
		EntityID: id, After: after, RequestID: requestID, At: now,
	}); err != nil {
		return fmt.Errorf("ghi audit %s: %w", action, err)
	}
	return nil
}

func text(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func timeOf(v *time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: *cmp.Or(v, &time.Time{}), Valid: v != nil}
}

func ptr[T any](v T, ok bool) *T {
	switch {
	case ok:
		return &v
	default:
		return nil
	}
}
