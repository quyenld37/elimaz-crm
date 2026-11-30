package queue

import (
	"errors"
	"fmt"
	"time"
)

// Chế độ của một loại việc (cột mode).
const (
	// ModeTransactional: handler chỉ đụng database, chạy trong một transaction; done ghi cùng transaction đó.
	ModeTransactional = "transactional"
	// ModeCommand: lệnh ra ngoài; Worker giao cho WorkerOptions.Commands (commands.Runner), không chạy trong transaction.
	ModeCommand = "command"
)

// Việc làm gì khi giữ chỗ hết hạn mà worker chưa xong (cột on_lease_expired).
const (
	// LeaseRetry: về hàng chờ, chạy lại (hết lượt thì dead).
	LeaseRetry = "retry"
	// LeaseInDoubt: thành in_doubt, không tự chạy lại (lệnh có thể đã ra ngoài).
	LeaseInDoubt = "in_doubt"
)

// Luật thứ tự của các việc cùng (tenant, OrderKey) (cột order_mode; spec 04 mục 5.1).
const (
	// OrderStrict (mặc định; sự kiện nội bộ theo đối tượng): việc chạy lần lượt theo (OrderSeq, ID); mọi việc đứng
	// trước chưa done hay expired chặn việc sau, kể cả việc đang chờ thử lại và việc dead (báo động, không bỏ qua).
	OrderStrict = "strict"
	// OrderBestEffort (sự kiện vào inbound.*): một việc lỗi không chặn việc sau. Chỉ việc cùng khóa đang running chặn
	// (không hai worker cùng xử lý một hội thoại); trong các việc đã tới hạn, việc đứng trước chạy trước.
	OrderBestEffort = "best_effort"
)

// Trạng thái kết thúc truyền cho TerminalHook.OnTerminal.
const (
	StatusDead    = "dead"
	StatusInDoubt = "in_doubt"
	StatusExpired = "expired"
)

// ErrInvalidJob báo Kind hoặc NewJob không hợp lệ (lỗi của bên gọi, không ghi gì).
var ErrInvalidJob = errors.New("queue: việc không hợp lệ")

// Policy là chính sách của một loại việc. Trường bằng giá trị rỗng lấy giá trị của DefaultPolicy (ExpiresAfter rỗng
// nghĩa là không hết hạn).
type Policy struct {
	// Mode: ModeTransactional hoặc ModeCommand.
	Mode string
	// MaxAttempts: số lần chạy tối đa; lỗi ở lần thứ MaxAttempts thì dead.
	MaxAttempts int
	// OrderMode: OrderStrict (mặc định) hoặc OrderBestEffort; chỉ có tác dụng với việc có OrderKey.
	OrderMode string
	// OnLeaseExpired: LeaseRetry hoặc LeaseInDoubt.
	OnLeaseExpired string
	// ExpiresAfter > 0: việc còn pending quá thời gian này kể từ lúc ghi thì expired.
	ExpiresAfter time.Duration
	// Timeout: hạn của một lần Handle (spec 04 mục 5.1: tối đa 30 s, nhỏ hơn giữ chỗ 90 s).
	Timeout time.Duration
}

// DefaultPolicy là chính sách mặc định: việc transactional, 8 lần, hết giữ chỗ thì chạy lại, thứ tự nghiêm, mỗi lần
// tối đa 30 s (spec 04 mục 5.1).
//
//nolint:gochecknoglobals // Interfaces của kế hoạch M0 Task 11 khai là var; chỉ đọc, không mã nào gán lại.
var DefaultPolicy = Policy{
	Mode: ModeTransactional, MaxAttempts: 8, OnLeaseExpired: LeaseRetry, OrderMode: OrderStrict, Timeout: 30 * time.Second,
}

// Kind là một loại việc: tên (quyết định handler) và chính sách.
type Kind struct {
	Name   string
	Policy Policy
}

// WorstCaseToFinalAttempt là thời gian dài nhất từ lúc việc được ghi tới lúc lần chạy cuối (lần thứ MaxAttempts) phải
// được nhận, khi mọi lần trước đều lỗi: mỗi lần chạy dùng hết Timeout, mỗi lần chờ thử lại lấy hệ số jitter cao nhất.
// Việc còn pending quá ExpiresAfter thì expired (không có cảnh báo dead:), nên Kind có ExpiresAfter không lớn hơn giá
// trị này không bao giờ báo được lỗi kéo dài. Việc chỉ chạy một lần: 0.
func (k Kind) WorstCaseToFinalAttempt() (time.Duration, error) {
	p, err := k.Policy.normalized()
	if err != nil {
		return 0, err
	}
	total := time.Duration(p.MaxAttempts-1) * p.Timeout
	for attempt := 1; attempt < p.MaxAttempts; attempt++ {
		total += NextDelay(attempt, func() float64 { return 1 })
	}
	return total, nil
}

// normalized trả bản sao của p với trường rỗng lấy từ DefaultPolicy, hoặc ErrInvalidJob khi giá trị lạ.
func (p Policy) normalized() (Policy, error) {
	if p.Mode == "" {
		p.Mode = DefaultPolicy.Mode
	}
	if p.MaxAttempts == 0 {
		p.MaxAttempts = DefaultPolicy.MaxAttempts
	}
	if p.OnLeaseExpired == "" {
		p.OnLeaseExpired = DefaultPolicy.OnLeaseExpired
	}
	if p.Timeout == 0 {
		p.Timeout = DefaultPolicy.Timeout
	}
	if p.OrderMode == "" {
		p.OrderMode = DefaultPolicy.OrderMode
	}
	switch {
	case p.Mode != ModeTransactional && p.Mode != ModeCommand:
		return p, fmt.Errorf("%w: mode %q", ErrInvalidJob, p.Mode)
	case p.OnLeaseExpired != LeaseRetry && p.OnLeaseExpired != LeaseInDoubt:
		return p, fmt.Errorf("%w: on_lease_expired %q", ErrInvalidJob, p.OnLeaseExpired)
	case p.OrderMode != OrderStrict && p.OrderMode != OrderBestEffort:
		return p, fmt.Errorf("%w: order_mode %q", ErrInvalidJob, p.OrderMode)
	case p.MaxAttempts < 1, p.Timeout < 0, p.ExpiresAfter < 0:
		return p, fmt.Errorf("%w: MaxAttempts, Timeout, ExpiresAfter phải dương", ErrInvalidJob)
	}
	return p, nil
}
