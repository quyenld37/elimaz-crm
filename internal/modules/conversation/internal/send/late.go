package send

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Kết quả tới muộn của tin có tệp (ADR-54): Pancake chuyển video sang Facebook có lúc quá hạn của lệnh gửi. Lệnh đã ghi
// "không rõ", lời gọi vẫn chạy ở nền; khi có kết quả thì tin tự đổi sang đã gửi hay lỗi. Không gọi kênh thêm lần nào.

const (
	// lateGrace cộng vào mốc chờ của tin có tệp: revealAfter + lateGrace dài hơn phần còn lại của lời gọi nền (adapter
	// Pancake: 150 − 28 giây), để nhân viên không gửi lại khi kênh còn đang gửi.
	lateGrace = 75 * time.Second
	// lateMax: chờ kết quả muộn lâu nhất chừng này, dài hơn hạn lời gọi nền của mọi adapter.
	lateMax = 3 * time.Minute
	// Ghi kết quả muộn: số lần thử, cách nhau, hạn mỗi lần (lệnh có thể còn đang ghi in_doubt, database lỗi tạm).
	lateTries   = 5
	lateWait    = 2 * time.Second
	lateTimeout = 10 * time.Second
	abandonLate = "late_failed"
)

// awaitLate chờ kết quả muộn của lệnh j rồi ghi vào tin msgID. shortcut: tiến trình tắt giữa chừng hay ghi lỗi đủ
// lateTries lần thì tin thành "không rõ đã gửi", nhân viên quyết.
func (c sendCommand) awaitLate(ctx context.Context, j queue.Job, msgID uuid.UUID, late <-chan channel.SendOutcome) {
	var out channel.SendOutcome
	select {
	case out = <-late:
	case <-time.After(lateMax):
		return
	}
	if out.Status == channel.OutcomeUnknown {
		return
	}
	for range lateTries {
		if c.settleLate(ctx, j, msgID, out) == nil {
			return
		}
		time.Sleep(lateWait)
	}
}

// settleLate ghi kết quả muộn out trong một transaction: sent → như OnDone (gộp echo, đặt tin sent, kể cả tin đã bỏ);
// rejected, not_sent → tin failed kèm lý do và bỏ lệnh in_doubt. Lệnh chưa ghi xong → lỗi, thử lại.
func (c sendCommand) settleLate(ctx context.Context, j queue.Job, msgID uuid.UUID, out channel.SendOutcome) error {
	ctx, cancel := context.WithTimeout(ctx, lateTimeout)
	defer cancel()
	raw, err := json.Marshal(result{ExternalID: out.ExternalID})
	if err != nil {
		return fmt.Errorf("mã hóa kết quả gửi muộn: %w", err)
	}
	//nolint:wrapcheck // các hàm dưới đã bọc việc đang làm
	return tenancy.WithTenant(ctx, c.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		if out.Status == channel.OutcomeSent {
			return c.OnDone(ctx, j, raw, tx)
		}
		return c.failLate(ctx, tx, j, msgID, out)
	})
}

func (c sendCommand) failLate(ctx context.Context, tx pgx.Tx, j queue.Job, msgID uuid.UUID, out channel.SendOutcome) error {
	reason := string(out.Reason)
	switch {
	case out.Status == channel.OutcomeNotSent:
		reason = notSentReason(out)
	case reason == "":
		reason = reasonRejected
	}
	m, ok, err := target(ctx, tx, j)
	if err != nil || !ok {
		return err
	}
	if _, err := lock(ctx, tx, m); err != nil {
		return err
	}
	n, err := store.New(tx).FailLateMessage(ctx, store.FailLateMessageParams{
		FailReason: pgtype.Text{String: reason, Valid: true}, ID: msgID,
	})
	if err != nil {
		return fmt.Errorf("đặt tin gửi lỗi muộn: %w", err)
	}
	if n == 0 {
		return nil
	}
	if err := publish(ctx, tx, c.d.Bus, *j.TenantID, m.ChannelAccountID, m.ConversationID); err != nil {
		return err
	}
	if err := commands.Abandon(ctx, tx, j.ID, abandonLate); err != nil && !errors.Is(err, commands.ErrCommandNotFound) {
		return err //nolint:wrapcheck // commands đã bọc việc đang làm
	}
	return nil
}
