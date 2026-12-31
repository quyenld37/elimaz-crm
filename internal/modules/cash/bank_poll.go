package cash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Hỏi lại nhà cung cấp (plan thanh-toan-truc-tuyen-may-chu, TT-6): lịch tự hỏi mỗi phút khi còn lượt chờ, hỏi trước khi hủy đơn
// quá hạn, nhân viên bấm hỏi lại cho một đơn, bấm lấy giao dịch theo khoảng ngày. Cả bốn đường gọi mạng ngoài transaction rồi
// đưa từng giao dịch qua Ingest, mỗi giao dịch một transaction (ADR-46 nhóm 9); giao dịch webhook đã ghi thì Ingest bỏ qua.

const (
	// PollBankSchedule là tên lịch và tên loại lệnh tự hỏi lại nhà cung cấp.
	PollBankSchedule = "cash.poll_bank"
	// MaxPullDays là số ngày tối đa của một lần bấm lấy giao dịch.
	MaxPullDays = 31
	// MetricExpireUnchecked đếm lượt quá hạn bị đóng khi chưa hỏi được nhà cung cấp (nhãn provider_down).
	MetricExpireUnchecked = "bank_expire_unchecked"

	pollBankEvery = time.Minute
	// pollBankTimeout: hạn một kỳ hỏi (spec 04 mục 5.1: lệnh tối đa 30 giây). Hết hạn giữa chừng thì kỳ sau hỏi lại cùng khoảng.
	pollBankTimeout = 25 * time.Second
	// expireAskTimeout: hạn hỏi nhà cung cấp trước khi đóng lượt quá hạn, để lệnh cash.expire_attempts (25 giây) còn giờ đóng
	// lượt; nhà cung cấp treo cũng chỉ là "hỏi lỗi".
	expireAskTimeout = 10 * time.Second
	// pollLead: hỏi rộng ra hai đầu chừng này, phòng đồng hồ hai bên lệch và ngân hàng ghi giờ sớm hơn lúc tạo lượt.
	pollLead = 5 * time.Minute
	// pollExpiredFor: lượt hết hạn còn được hỏi thêm chừng này (tiền về muộn vẫn kịp ghi trước khi người xem thấy đơn hủy).
	pollExpiredFor = time.Hour
	// expireGrace: hỏi nhà cung cấp lỗi thì lượt quá hạn còn được giữ chừng này rồi mới đóng.
	expireGrace      = 15 * time.Minute
	reasonPollFailed = "poll_bank_failed"
)

// ErrPullRange là lỗi khoảng ngày bấm lấy giao dịch sai (ngược, quá MaxPullDays).
var ErrPullRange = fmt.Errorf("%w: khoảng ngày lấy giao dịch", ErrPaymentConfigInvalid)

// SyncResult là kết quả một lần hỏi nhà cung cấp: Added giao dịch mới ghi (kể cả dòng bị giữ vì nghi trùng nay được ghi tiền),
// Skipped đã có từ trước (hay không đọc được).
type SyncResult struct{ Added, Skipped int }

// syncBank hỏi nhà cung cấp giao dịch tiền vào trong [from, to] của mọi tài khoản có khóa API của tenantID rồi ghi từng dòng
// qua Ingest. Tự mở transaction; gọi mạng ngoài transaction. Chạy lại an toàn. Lỗi: ErrPaymentAccountNotReady (không có tài
// khoản nào có khóa API), ErrProviderUnavailable, ErrProviderRejected, ErrKeysMissing.
func (s *Service) syncBank(ctx context.Context, tenantID uuid.UUID, from, to time.Time, source string) (SyncResult, error) {
	var (
		res    SyncResult
		failed error
	)
	srcs, err := s.bankSources(ctx, tenantID)
	if err != nil {
		return res, err
	}
	if len(srcs) == 0 {
		return res, ErrPaymentAccountNotReady
	}
	for _, src := range srcs {
		p, ok := s.d.Providers[src.provider]
		if !ok {
			return res, fmt.Errorf("%w: chưa nối %s", ErrProviderUnavailable, src.provider)
		}
		list, err := p.ListIncoming(ctx, src.cred, from.UTC(), to.UTC())
		if err != nil {
			return res, fmt.Errorf("hỏi giao dịch ở nhà cung cấp: %w", err)
		}
		for _, in := range list {
			added, err := s.ingestOne(ctx, tenantID, src.id, in, source)
			switch {
			case err != nil && ctx.Err() != nil:
				return res, errors.Join(failed, err)
			case err != nil: // một dòng lỗi không chặn các dòng sau; lỗi vẫn trả về để lần sau hỏi lại cùng khoảng
				failed = errors.Join(failed, err)
			case added:
				res.Added++
			default:
				res.Skipped++
			}
		}
	}
	return res, failed
}

// ingestOne ghi một giao dịch trong transaction riêng; added: dòng mới, hay dòng bị giữ vừa được ghi tiền. Giao dịch sai dạng
// (ErrInvalidInput) bị bỏ qua.
func (s *Service) ingestOne(ctx context.Context, tenantID, accountID uuid.UUID, in Incoming, source string) (bool, error) {
	added := false
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		added = false // có thể chạy lại
		v, err := s.Ingest(ctx, tx, tenantID, accountID, in, source)
		if errors.Is(err, ErrInvalidInput) {
			return nil
		}
		added = err == nil && (!v.Duplicate || v.Recorded)
		return err
	})
	if err != nil {
		return false, fmt.Errorf("ghi giao dịch hỏi được ở nhà cung cấp: %w", err)
	}
	return added, nil
}

// PollBank là một kỳ tự hỏi lại của tenantID: còn lượt đang chờ (hay vừa hết hạn trong pollExpiredFor) thì hỏi nhà cung cấp từ
// lúc tạo lượt cũ nhất trừ pollLead. Không có lượt nào, chưa nối lớp nối, chưa có khóa API → không gọi mạng.
func (s *Service) PollBank(ctx context.Context, tenantID uuid.UUID) (SyncResult, error) {
	if len(s.d.Providers) == 0 {
		return SyncResult{}, nil
	}
	now := s.d.Now().UTC()
	var oldest store.OldestOpenAttemptRow
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		if oldest, err = store.New(tx).OldestOpenAttempt(ctx, now.Add(-pollExpiredFor)); err != nil {
			return fmt.Errorf("tìm lượt thanh toán còn phải hỏi: %w", err)
		}
		return nil
	})
	if err != nil {
		return SyncResult{}, err //nolint:wrapcheck // đã bọc ở trên; tenancy giữ nguyên lỗi của fn
	}
	if !oldest.Found {
		return SyncResult{}, nil
	}
	res, err := s.syncBank(ctx, tenantID, oldest.CreatedAt.Add(-pollLead), now.Add(pollLead), TxnPoll)
	if errors.Is(err, ErrPaymentAccountNotReady) {
		return SyncResult{}, nil
	}
	return res, err
}

// RecheckOrder hỏi ngay nhà cung cấp cho lượt mới nhất của đơn orderID (nhân viên bấm Kiểm tra lại), trong khoảng từ lúc tạo
// lượt tới giờ. Tự mở transaction. Lỗi: ErrOrderNotFound (đơn không có lượt nào), ErrPaymentAccountNotReady,
// ErrProviderUnavailable, ErrProviderRejected.
func (s *Service) RecheckOrder(ctx context.Context, tenantID, orderID uuid.UUID) (SyncResult, error) {
	var w store.AttemptWindowRow
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		if w, err = store.New(tx).AttemptWindow(ctx, orderID); err != nil {
			return fmt.Errorf("đọc lượt thanh toán của đơn: %w", err)
		}
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return SyncResult{}, fmt.Errorf("%w: đơn chưa có lượt thanh toán", ErrOrderNotFound)
	}
	if err != nil {
		return SyncResult{}, err //nolint:wrapcheck // đã bọc ở trên; tenancy giữ nguyên lỗi của fn
	}
	return s.syncBank(ctx, tenantID, w.CreatedAt.Add(-pollLead), s.d.Now().UTC().Add(pollLead), TxnPull)
}

// PullBank lấy giao dịch tiền vào trong [from, to] (nhân viên bấm Tải giao dịch). Lỗi: ErrPullRange, cùng các lỗi của
// RecheckOrder trừ ErrOrderNotFound.
func (s *Service) PullBank(ctx context.Context, tenantID uuid.UUID, from, to time.Time) (SyncResult, error) {
	if from.IsZero() || to.Before(from) || to.Sub(from) > MaxPullDays*24*time.Hour {
		return SyncResult{}, ErrPullRange
	}
	return s.syncBank(ctx, tenantID, from, to, TxnPull)
}

// beforeExpire hỏi nhà cung cấp một lần cho khoảng thời gian của các lượt due, ngoài mọi transaction, rồi trả các lượt được
// đóng. Hỏi được: tiền vừa về đã ghi qua Ingest, lượt đã trả tự rơi khỏi bước khóa lại (LockDueAttempts), nên trả nguyên due.
// Hỏi lỗi: chỉ trả lượt đã quá hạn hơn expireGrace (đóng có đếm, có cảnh báo; tiền về sau vẫn vào Cần xử lý), số còn lại để
// kỳ sau. Chưa nối lớp nối, shop chưa có khóa API: không có gì để hỏi, đóng luôn.
func (s *Service) beforeExpire(ctx context.Context, tenantID uuid.UUID, due []DueAttempt, now time.Time) []DueAttempt {
	if len(due) == 0 || len(s.d.Providers) == 0 {
		return due
	}
	from := due[0].CreatedAt
	for _, d := range due {
		if d.CreatedAt.Before(from) {
			from = d.CreatedAt
		}
	}
	ask, cancel := context.WithTimeout(ctx, expireAskTimeout)
	_, err := s.syncBank(ask, tenantID, from.Add(-pollLead), now.Add(pollLead), TxnPoll)
	cancel()
	if err == nil || errors.Is(err, ErrPaymentAccountNotReady) {
		return due
	}
	late := slices.DeleteFunc(slices.Clone(due), func(d DueAttempt) bool { return now.Sub(d.ExpiresAt) < expireGrace })
	if len(late) == 0 {
		return nil
	}
	if s.d.Metrics != nil {
		s.d.Metrics.Inc(MetricExpireUnchecked, "provider_down", int64(len(late)))
	}
	if s.d.Alerter != nil {
		// Lỗi gửi cảnh báo không chặn việc đóng lượt: chỉ số trên vẫn đếm.
		_ = s.d.Alerter.Notify(ctx, "payment-provider-down:"+tenantID.String(), alertSeverityUsual,
			fmt.Sprintf("Chưa hỏi được nhà cung cấp thanh toán quá %d phút: %d lượt chuyển khoản quá hạn bị đóng khi chưa kiểm tiền về",
				int(expireGrace/time.Minute), len(late)))
	}
	return late
}

func pollBankKind() queue.Kind {
	return commands.CommandKind(PollBankSchedule, pollBankEvery, pollBankTimeout)
}

func pollBankSchedule() schedules.Schedule {
	return schedules.Schedule{Name: PollBankSchedule, Every: pollBankEvery, PerTenant: true, Kind: pollBankKind()}
}

// pollBankCommand là lệnh của lịch PollBankSchedule; chạy lại lúc nào cũng an toàn (Ingest chống ghi trùng).
type pollBankCommand struct{ s *Service }

func (pollBankCommand) Kind() queue.Kind       { return pollBankKind() }
func (pollBankCommand) AutoRetryNotSent() bool { return true }

// Lookup: lệnh dở dang luôn chạy lại được.
func (pollBankCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute chạy PollBank cho tenant của lệnh; kết quả {"added", "skipped"}. Lỗi → not_sent (chạy lại trong kỳ; kỳ sau hỏi lại
// cùng khoảng nên không mất giao dịch).
func (c pollBankCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	if j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	res, err := c.s.PollBank(ctx, *j.TenantID)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonPollFailed}, nil //nolint:nilerr // chạy lại trong kỳ
	}
	b, err := json.Marshal(map[string]int{"added": res.Added, "skipped": res.Skipped})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả hỏi lại nhà cung cấp: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}
