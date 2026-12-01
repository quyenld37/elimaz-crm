package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Hãng báo "thất bại chung" (Task 628; CarrierError.SafeRetry: SPX 13001, 13101, 13401, 13403…): lệnh ghi (tạo, hủy,
// sửa địa chỉ, giao lại, hoàn) — vốn không tự gửi lại (Q-5) — được tự gửi lại theo lịch của hàng đợi (5 s, 30 s,
// 2 phút), tối đa carrierSafeRetries lần chạy; hết lượt thì như lỗi chưa gửi của lệnh đó (hủy: manual_cancel; sửa,
// giao lại: dead; hoàn: failed), riêng tạo thì không rõ (in_doubt, tra lại theo mã: hãng có thể đã giữ đơn).

// carrierSafeRetries là số lần chạy tối đa của một lệnh ghi khi hãng cứ báo "thất bại chung".
const carrierSafeRetries = 4

// carrierErrorWindow: lỗi hãng ghi trước lúc mở việc Cần xem quá chừng này thì không hiện kèm việc đó.
const carrierErrorWindow = 24 * time.Hour

// carrierErrorMax là số ký tự tối đa của lỗi hãng lưu ở vận đơn (CHECK của cột last_carrier_error).
const carrierErrorMax = 300

// genericFailure trả lỗi hãng của err khi đó là "thất bại chung" gửi lại an toàn.
func genericFailure(err error) (*CarrierError, bool) {
	ce, ok := errors.AsType[*CarrierError](err)
	if !ok || !ce.SafeRetry || ce.Class != ClassNotSentRetry {
		return nil, false
	}
	return ce, true
}

// retryGeneric: err của lần chạy j là "thất bại chung" và lệnh chưa chạy đủ carrierSafeRetries lần → kết quả not_sent
// tự gửi lại (Outcome.Retry), ok = true.
func retryGeneric(j queue.Job, err error) (commands.Outcome, bool) {
	ce, ok := genericFailure(err)
	if !ok || j.Attempts >= carrierSafeRetries {
		return commands.Outcome{}, false
	}
	return commands.Outcome{Status: commands.StatusNotSent, Reason: safeCode(ce.Code), Retry: true}, true
}

// refusedAfterRetry: lần chạy j của lệnh ghi không tự gửi lại (sửa địa chỉ, giao lại, hoàn) là lần gửi lại sau "thất
// bại chung" (lần chạy thứ hai trở đi chỉ có qua retryGeneric) mà hãng trả lời "không" (lỗi từ chối — gồm khóa sai —
// hay kết quả UpdateRejected): hãng có thể đã làm ở lần trước dù báo lỗi, nên lời "không" lúc này không chắc là từ
// chối thật → bên gọi trả lỗi (in_doubt), không ghi là hãng từ chối.
func refusedAfterRetry(j queue.Job, err error, res UpdateResult) bool {
	if j.Attempts <= 1 {
		return false
	}
	if err == nil {
		return res == UpdateRejected
	}
	out, _, known := classifyCreateError(err)
	return known && out.Status == commands.StatusRejected
}

// noteCarrierError ghi lỗi hãng gần nhất của vận đơn id (mã, thông điệp đã che, cắt carrierErrorMax ký tự) trong một
// transaction ngắn riêng (hạn 5 s, không theo hạn của lệnh) để nhân viên đọc ở Cần xem. err không phải lỗi hãng → bỏ
// qua; ghi lỗi → bỏ qua (chỉ để hiển thị, không đổi kết quả lệnh).
func (s *Service) noteCarrierError(ctx context.Context, tenant, id uuid.UUID, err error) {
	ce, ok := errors.AsType[*CarrierError](err)
	if !ok || s.d.DB == nil {
		return
	}
	text := carrierErrorText(ce)
	mctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	_ = tenancy.WithTenant(mctx, s.d.DB, tenant, func(tx pgx.Tx) error {
		if err := store.New(tx).NoteCarrierError(mctx, store.NoteCarrierErrorParams{Text: text, ID: id}); err != nil {
			return fmt.Errorf("ghi lỗi hãng của vận đơn: %w", err)
		}
		return nil
	}, db.TxWorker)
}

// carrierErrorText là "<mã>: <thông điệp>" (thông điệp che lại bằng logging.ScrubText cho hãng chưa che), tối đa
// carrierErrorMax ký tự.
func carrierErrorText(ce *CarrierError) string {
	text := safeCode(ce.Code)
	if msg := strings.TrimSpace(logging.ScrubText(ce.Message)); msg != "" {
		text += ": " + msg
	}
	if r := []rune(text); len(r) > carrierErrorMax {
		text = string(r[:carrierErrorMax-1]) + "…"
	}
	return text
}
