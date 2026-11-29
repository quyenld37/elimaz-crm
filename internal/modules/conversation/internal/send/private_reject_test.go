package send_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/testkit/fakegraph"
)

// failOf đọc mã lý do, chi tiết Meta của tin và lỗi cuối của lệnh gửi nó (bất kể loại lệnh).
func (e *env) failOf(id uuid.UUID) (status, reason, detail, lastError string) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT coalesce(send_status, ''), coalesce(fail_reason, ''),
			coalesce(fail_detail, '') FROM conversation.messages WHERE id = $1`, id).Scan(&status, &reason, &detail)
	})
	if err := e.staff.Owner.Pool.QueryRow(e.t.Context(), `SELECT coalesce(last_error, '') FROM platform.jobs
		WHERE payload->>'messageId' = $1`, id.String()).Scan(&lastError); err != nil {
		e.t.Fatalf("đọc lệnh gửi: %v", err)
	}
	return status, reason, detail, lastError
}

// rejected nhắn riêng một comment mới, Meta từ chối bằng spec; before (nếu có) chạy sau khi tin vào hàng đợi, trước lệnh gửi.
func (e *env) rejected(ext string, spec fakegraph.GraphErrorSpec, before func(send.Message)) send.Message {
	e.t.Helper()
	th := e.commentThread(postExt+ext, commenterID, time.Now().Add(-time.Hour))
	spec.Type = "OAuthException"
	e.fg.FailNext(fbPageExt+"/messages", spec)
	m, err := e.private(th, textPrivate)
	if err != nil {
		e.t.Fatal(err)
	}
	if before != nil {
		before(m)
	}
	e.drain()
	return m
}

// Khách chưa nhắn tin nào (hội thoại hộp thư mới dựng từ nhắn riêng), Meta từ chối kiểu cửa sổ 24 giờ (10/2018278) →
// lý do no_customer_message (không phải "quá 24 giờ"), chi tiết 10/2018278 ở tin và ở lỗi cuối của lệnh.
func TestPrivateReply_NoCustomerMessage(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	m := e.rejected("_p7", fakegraph.GraphErrorSpec{Code: 10, Subcode: 2018278, Message: "outside window"}, nil)
	status, reason, detail, lastErr := e.failOf(m.ID)
	if status != "failed" || reason != "no_customer_message" || detail != "10/2018278" || !strings.Contains(lastErr, "10/2018278") {
		t.Fatalf("tin = %s %q %q, last_error %q", status, reason, detail, lastErr)
	}
	if got := send.FailReasonText(reason); got != "Chưa có tin của khách — chỉ trả lời được khi khách nhắn" {
		t.Fatalf("câu lý do = %q", got)
	}
}

// Khách đã từng nhắn (hộp thư có tin khách) mà Meta vẫn từ chối kiểu cửa sổ → giữ lý do window_closed.
func TestPrivateReply_WindowClosedWhenCustomerMessaged(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	m := e.rejected("_p8", fakegraph.GraphErrorSpec{Code: 10, Subcode: 2018278, Message: "outside window"}, func(m send.Message) {
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE conversation.conversations SET last_customer_message_at = $2 WHERE id = $1`,
				m.ConversationID, time.Now().Add(-48*time.Hour))
			return err //nolint:wrapcheck // test
		})
	})
	if _, reason, detail, _ := e.failOf(m.ID); reason != "window_closed" || detail != "10/2018278" {
		t.Fatalf("lý do = %q, chi tiết = %q", reason, detail)
	}
}

// Lỗi vĩnh viễn khác của Meta (vd nhắn riêng tới comment của chính Page): fail_reason vẫn là rejected (tra câu), nhưng
// mã và subcode lưu ở tin và ở lỗi cuối của lệnh; không có message gốc của Meta (chứa tên, SĐT giả).
func TestPrivateReply_PermanentKeepsMetaCode(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	m := e.rejected("_p9", fakegraph.GraphErrorSpec{Code: 100, Subcode: 2018108, Message: "Tran Van A 0912345678 cannot be reached"}, nil)
	status, reason, detail, lastErr := e.failOf(m.ID)
	if status != "failed" || reason != "rejected" || detail != "100/2018108" || !strings.Contains(lastErr, "100/2018108") ||
		strings.Contains(lastErr+detail, "0912345678") {
		t.Fatalf("tin = %s %q %q, last_error %q", status, reason, detail, lastErr)
	}
}
