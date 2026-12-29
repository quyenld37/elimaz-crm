// Package affiliate là chương trình cộng tác viên (CTV) một tầng: đăng ký và duyệt CTV, link và lượt bấm, quy tắc hoa hồng
// có phiên bản, ghi nhận đơn web cho đúng một CTV, hoa hồng theo dòng đơn, sổ hai vế (ADR-24), kỳ chi và đối soát (spec
// 03, 05 mục 4; kế hoạch 2026-11-18-crm-p2-affiliate.md; docs/p2a/doi-chieu.md ghi chỗ khác kế hoạch).
//
// Module chỉ nghe sự kiện order.* và đọc đơn, khách, COD qua view công bố; không module nào gọi nó, tắt chương trình thì
// bán hàng không đổi. Tiền chỉ đổi qua sổ (post), không chuyển tiền tự động.
//
// Khi nào không dùng: mã giảm giá cho khách (promotion) — mã giới thiệu không giảm giá; không có hoa hồng tuyến dưới.
package affiliate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/observability/alertjobs"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Lỗi nghiệp vụ; lớp HTTP đổi sang mã ở internal/httpapi/errors_affiliate.go.
var (
	ErrNotFound           = errors.New("affiliate: không có")
	ErrNotAffiliate       = errors.New("affiliate: tài khoản chưa là CTV")
	ErrVersionConflict    = errors.New("affiliate: version đã đổi")
	ErrInvalidTransition  = errors.New("affiliate: trạng thái không cho phép")
	ErrPhoneTaken         = errors.New("affiliate: SĐT đã đăng ký CTV")
	ErrAlreadyApplied     = errors.New("affiliate: tài khoản đã đăng ký CTV")
	ErrCodeTaken          = errors.New("affiliate: mã đã dùng")
	ErrTermsOutdated      = errors.New("affiliate: không phải điều khoản hiện hành")
	ErrTermsExists        = errors.New("affiliate: đã có phiên bản điều khoản này")
	ErrProgramClosed      = errors.New("affiliate: chương trình đang đóng")
	ErrPilotFull          = errors.New("affiliate: đủ số CTV của giai đoạn thử")
	ErrTierClosed         = errors.New("affiliate: nhóm chưa mở")
	ErrRetroactiveRule    = errors.New("affiliate: quy tắc không được hồi tố")
	ErrSelfApproval       = errors.New("affiliate: người lập không tự duyệt")
	ErrPayoutStale        = errors.New("affiliate: kỳ chi đã cũ, cần làm mới")
	ErrPayoutsLocked      = errors.New("affiliate: kỳ chi đang khóa vì sổ lệch")
	ErrTrialRequired      = errors.New("affiliate: cần xong một kỳ đối soát thử")
	ErrTaxUnconfirmed     = errors.New("affiliate: chính sách thuế chưa xác nhận")
	ErrPeriodNotEnded     = errors.New("affiliate: tháng chưa kết thúc")
	ErrRunExists          = errors.New("affiliate: đã có kỳ chi của tháng")
	ErrAttributionLocked  = errors.New("affiliate: ghi nhận của đơn đã khóa")
	ErrBalanceOpen        = errors.New("affiliate: CTV còn số dư hay kỳ chi mở")
	ErrClickTooOld        = errors.New("affiliate: lượt bấm quá cũ")
	ErrHolderMismatch     = errors.New("affiliate: tên chủ tài khoản khác tên CTV")
	ErrKeysMissing        = errors.New("affiliate: chưa cấu hình FIELD_ENC_KEYS")
	ErrDefaultRuleNeeded  = errors.New("affiliate: chương trình đang chạy cần quy tắc mặc định")
	ErrProfileUnverified  = errors.New("affiliate: hồ sơ nhận tiền đã đổi, chưa duyệt lại")
	ErrAffiliateSuspended = errors.New("affiliate: kỳ chi có CTV đang tạm dừng hoặc đã đóng")
	ErrIdentityUnverified = errors.New("affiliate: kỳ chi có CTV chưa xác thực lại danh tính")
	ErrDuplicateIdentity  = errors.New("affiliate: CCCD đã dùng ở hồ sơ CTV khác")
	ErrApprovalRequired   = errors.New("affiliate: cần người thứ hai duyệt, tạo đề nghị")
	ErrAffiliateBuyer     = errors.New("affiliate: người mua là CTV")
	ErrRequestOpen        = errors.New("affiliate: đơn đang có đề nghị đổi CTV")
	ErrNotRequester       = errors.New("affiliate: không phải người đề nghị")
	ErrCommissionPaid     = errors.New("affiliate: đơn đã chi hoa hồng")
	ErrAmountOverflow     = calc.ErrAmountOverflow
)

// PhoneTakenError là chi tiết của ErrPhoneTaken trên đường nhân viên: hồ sơ đang giữ SĐT (chỉ mã, không giá trị).
type PhoneTakenError struct{ AffiliateID uuid.UUID }

func (e *PhoneTakenError) Error() string { return ErrPhoneTaken.Error() }

// Is cho errors.Is(err, ErrPhoneTaken).
func (e *PhoneTakenError) Is(target error) bool { return target == ErrPhoneTaken }

// DuplicateIdentityError là chi tiết của ErrDuplicateIdentity: hồ sơ đang dùng CCCD đó (Code rỗng: chưa được cấp mã), Debt
// là số CTV đã đóng còn nợ shop. Không mang số giấy tờ.
type DuplicateIdentityError struct {
	AffiliateID uuid.UUID
	Code        string
	Debt        int64
}

func (e *DuplicateIdentityError) Error() string { return ErrDuplicateIdentity.Error() }

// Is cho errors.Is(err, ErrDuplicateIdentity).
func (e *DuplicateIdentityError) Is(target error) bool { return target == ErrDuplicateIdentity }

// CommissionPaidError là chi tiết của ErrCommissionPaid: Amount là hoa hồng đã chi của đơn, đã trừ phần thu hồi, cộng hoa
// hồng đã chi của các đơn mà nó thay thế qua đổi hàng, không trừ phần thu hồi.
type CommissionPaidError struct{ Amount int64 }

func (e *CommissionPaidError) Error() string { return ErrCommissionPaid.Error() }

// Is cho errors.Is(err, ErrCommissionPaid).
func (e *CommissionPaidError) Is(target error) bool { return target == ErrCommissionPaid }

// InputError báo trường Field không hợp lệ (không mang giá trị).
type InputError struct{ Field string }

func (e *InputError) Error() string { return "affiliate: trường " + e.Field + " không hợp lệ" }

// MissingError báo chương trình chưa mở được vì còn thiếu điều kiện (default_rule, published_terms, trial_run,
// tax_confirmation).
type MissingError struct{ Missing []string }

func (e *MissingError) Error() string {
	return fmt.Sprintf("affiliate: còn thiếu điều kiện %v để đổi chế độ", e.Missing)
}

func invalid(field string) error { return &InputError{Field: field} }

// Loại tác nhân.
const (
	actorStaff  = "staff"
	actorSystem = "system"
)

// Actor là người làm: StaffID rỗng là hệ thống hoặc website. Owner: đang ở nhóm Chủ shop, việc cộng tiền cho CTV không cần
// người thứ hai; bên gọi chỉ điền ở các việc có luật đó, không điền là người thường.
type Actor struct {
	TenantID uuid.UUID
	StaffID  uuid.UUID
	Owner    bool
}

// Writer ghi dữ liệu CTV. Mọi phương thức chạy trong transaction có ngữ cảnh tenant của bên gọi, chạy lại được.
type Writer struct {
	Queue    queue.JobQueue
	Realtime realtime.Bus // nil: bỏ qua báo hiệu
	Keys     *fieldcrypt.Keyring
}

// signalTopic báo màn CTV tải lại; chỉ người có affiliate.read nhận.
const signalTopic = "affiliate.changed"

func (w Writer) signal(ctx context.Context, tx pgx.Tx, tenant uuid.UUID) error {
	if w.Realtime == nil {
		return nil
	}
	if err := w.Realtime.Publish(ctx, tx, realtime.Signal{
		TenantID: tenant, Topic: signalTopic, Requires: "affiliate.read",
		Entity: realtime.Entity{Type: "affiliate", ID: tenant.String()},
	}); err != nil {
		return fmt.Errorf("báo hiệu CTV: %w", err)
	}
	return nil
}

// Tên consumer, lịch và lệnh cảnh báo.
const (
	ConsumerName        = "affiliate"
	ApproveSchedule     = "affiliate.approve_due"
	ReconcileSchedule   = "affiliate.reconcile"
	ReconcileAlertKind  = "affiliate.reconcile_alert"
	alertTimeout        = 10 * time.Second
	topicOrderCreated   = "order.created"
	approveEvery        = time.Hour
	reconcileEvery      = 24 * time.Hour
	backgroundTxTimeout = 30 * time.Second
)

// Background trả phần chạy nền: consumer order.*, lịch duyệt hoa hồng mỗi giờ, đối soát mỗi ngày.
func Background(d background.Deps) background.Parts {
	w := Writer{Queue: d.Queue, Realtime: d.Bus}
	jobs := []job{
		{kind: jobKind(ApproveSchedule), now: d.Clock(), run: func(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, now time.Time) (any, error) {
			return w.ApproveDue(ctx, tx, tenant, now)
		}},
		{kind: jobKind(ReconcileSchedule), now: d.Clock(), run: func(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, now time.Time) (any, error) {
			r, err := w.Reconcile(ctx, tx, tenant, now)
			return map[string]any{"ok": r.Ok}, err
		}},
	}
	return background.Parts{
		Consumers:   []events.Consumer{consumer{w: w, now: d.Clock()}},
		JobHandlers: []queue.Handler{jobs[0], jobs[1]},
		Schedules: []schedules.Schedule{
			{Name: ApproveSchedule, Every: approveEvery, PerTenant: true, Kind: jobs[0].kind},
			{Name: ReconcileSchedule, Every: reconcileEvery, PerTenant: true, Kind: jobs[1].kind},
		},
	}
}

func jobKind(name string) queue.Kind {
	return queue.Kind{Name: name, Policy: queue.Policy{Timeout: backgroundTxTimeout}}
}

// job là một việc định kỳ theo tenant, chạy trong một transaction.
type job struct {
	kind queue.Kind
	now  func() time.Time
	run  func(ctx context.Context, tx pgx.Tx, tenant uuid.UUID, now time.Time) (any, error)
}

func (j job) Kind() queue.Kind { return j.kind }

func (j job) Handle(ctx context.Context, q queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	if q.TenantID == nil {
		return nil, fmt.Errorf("việc %s thiếu tenant: %w", q.ID, queue.ErrPermanent)
	}
	res, err := j.run(ctx, tx, *q.TenantID, j.now())
	if err != nil {
		return nil, err
	}
	out, err := json.Marshal(res)
	if err != nil {
		return nil, fmt.Errorf("mã hóa kết quả %s: %w", j.kind.Name, err)
	}
	return out, nil
}

// consumer đưa hoa hồng của đơn về đúng trạng thái hiện tại của đơn mỗi khi có sự kiện order.*.
type consumer struct {
	w   Writer
	now func() time.Time
}

func (consumer) Name() string { return ConsumerName }

func (consumer) Topics() []string {
	return []string{
		topicOrderCreated, "order.updated", "order.confirmed", "order.delivered", "order.cancelled", "order.returned",
		"order.partially_returned", "order.delivery_reversed",
	}
}

func (c consumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	id, err := uuid.Parse(e.AggregateID)
	if err != nil {
		return fmt.Errorf("sự kiện %s: mã đơn sai: %w", e.ID, queue.ErrPermanent)
	}
	return c.w.OnOrderEvent(ctx, tx, e.TenantID, id, c.now())
}

type alertPayload struct {
	RunID    uuid.UUID `json:"runId"`
	Findings int       `json:"findings"`
}

func reconcileAlertKind() queue.Kind {
	return commands.CommandKind(ReconcileAlertKind, 0, alertTimeout)
}

type reconcileAlert struct{ n observability.Alerter }

// NewReconcileAlertCommand trả lệnh cảnh báo sổ CTV lệch, gửi qua n (chỉ số đếm, không dữ liệu cá nhân).
func NewReconcileAlertCommand(n observability.Alerter) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return reconcileAlert{n: n}
}

func (a reconcileAlert) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p alertPayload
	if json.Unmarshal(j.Payload, &p) != nil || p.RunID == uuid.Nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: "bad_payload"}, nil
	}
	text := fmt.Sprintf("Sổ hoa hồng CTV lệch %d chỗ. Kỳ chi đã khóa; xem CTV → Cần xem.", p.Findings)
	return alertjobs.Notify(ctx, a.n, nil, "affiliate-reconcile:"+p.RunID.String(), "urgent", text), nil
}

func (reconcileAlert) Kind() queue.Kind       { return reconcileAlertKind() }
func (reconcileAlert) AutoRetryNotSent() bool { return true }

// violates báo err là vi phạm ràng buộc name.
func violates(err error, name string) bool {
	pg, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pg.ConstraintName == name
}

// found đổi pgx.ErrNoRows thành missing.
func found(err, missing error, what string) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, pgx.ErrNoRows):
		return missing
	}
	return fmt.Errorf("%s: %w", what, err)
}

func text(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func staffID(a Actor) *uuid.UUID {
	if a.StaffID == uuid.Nil {
		return nil
	}
	return &a.StaffID
}
