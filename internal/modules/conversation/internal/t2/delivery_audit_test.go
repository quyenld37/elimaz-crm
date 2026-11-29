package t2_test

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/t2"
	"elimaz.com.vn/crm/internal/platform/webhooks"
	"elimaz.com.vn/crm/internal/testkit/fakegraph"
)

// winStart(), winEnd() là khung đối chiếu của các test (10:00–11:00 ngày 20/11/2026, UTC).
func winStart() time.Time { return time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC) }
func winEnd() time.Time   { return winStart().Add(time.Hour) }

// seedWindow đặt 10 tin trên Meta trong khung 10:00–11:00 (tin đầu đúng 10:00:00), kèm tin 09:59:59 và 11:00:00 nằm
// ngoài khung; CRM nhận trước các tin mid-1..mid-have.
func seedWindow(e *env, have int) {
	e.t.Helper()
	w := e.worker() // chưa có khung nào nên lệnh t2 chưa chạy
	for i := 1; i <= 10; i++ {
		at := winStart().Add(time.Duration(i-1) * 5 * time.Minute)
		e.metaHas(fmt.Sprintf("mid-%d", i), at)
		if i <= have {
			e.crmReceive(w, fmt.Sprintf("mid-%d", i), at)
		}
	}
	e.metaHas("mid-before", winStart().Add(-time.Second))
	e.metaHas("mid-after", winEnd())
}

// Khung 10:00–11:00: Meta 10 tin, CRM 8. Chạy tay Execute rồi OnDone (không worker): audit done, checked 10, missing 2;
// đúng 1 lệnh hỏi bù từ 09:59:59 và đúng 1 việc cảnh báo; OnDone không gọi Alerter. Tin 09:59:59 và 11:00:00 không tính.
// Lịch chạy hai lần trong cùng giờ: 1 dòng audit, 1 lệnh.
func TestAuditOnDoneQueuesWorkNotAlert(t *testing.T) {
	e := newT2Env(t)
	seedWindow(e, 8)
	e.runSchedule()
	e.runSchedule()
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM conversation.delivery_audits`); n != 1 {
		t.Fatalf("dòng audit = %d, muốn 1", n)
	}
	if n := e.jobs(t2.AuditKind, ""); n != 1 {
		t.Fatalf("lệnh đối chiếu = %d, muốn 1", n)
	}
	if a := e.audit(); a.Status != "pending" || !a.Start.Equal(winStart()) || !a.End.Equal(winEnd()) {
		t.Fatalf("audit mới = %+v, muốn pending %v–%v", a, winStart(), winEnd())
	}
	h, job, out := e.executeByHand()
	e.onDone(h, job, out)
	if a := e.audit(); a.Status != "done" || a.Checked != 10 || a.Missing != 2 || a.Truncated {
		t.Fatalf("audit = %+v, muốn done checked 10 missing 2", a)
	}
	var bf string
	if err := e.staff.Owner.Pool.QueryRow(t.Context(), `SELECT payload::text FROM platform.jobs WHERE kind = $1`, channel.BackfillKind).
		Scan(&bf); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(bf, e.page.String()) || !strings.Contains(bf, "2026-11-20T09:59:59Z") {
		t.Errorf("payload hỏi bù = %s, muốn có mã Page và since 09:59:59 (lùi 1 giây để lấy tin đúng 10:00:00)", bf)
	}
	if e.jobs(channel.BackfillKind, "pending") != 1 || e.jobs(t2.AlertKind, "pending") != 1 {
		t.Errorf("hỏi bù pending = %d, cảnh báo pending = %d; muốn 1, 1", e.jobs(channel.BackfillKind, "pending"), e.jobs(t2.AlertKind, "pending"))
	}
	if n := len(e.alerter.all()); n != 0 {
		t.Fatalf("OnDone đã gọi Alerter %d lần (C21: chỉ được ghi việc)", n)
	}
	// Chạy lại OnDone (RetryTx): khung không còn pending → không thêm việc.
	e.onDone(h, job, out)
	if e.jobs(channel.BackfillKind, "") != 1 || e.jobs(t2.AlertKind, "") != 1 {
		t.Error("OnDone chạy lại đã thêm việc")
	}
}

// Đủ đường: worker chạy cả lệnh đối chiếu, hỏi bù, cảnh báo → đúng 1 cảnh báo t2-missing (không lộ nội dung tin, PSID,
// tên khách), CRM đủ 10 tin.
func TestAuditEndToEndMissing(t *testing.T) {
	e := newT2Env(t)
	seedWindow(e, 8)
	e.runSchedule()
	e.drain(e.worker())
	if a := e.audit(); a.Status != "done" || a.Checked != 10 || a.Missing != 2 {
		t.Fatalf("audit = %+v", a)
	}
	calls := e.alerter.all()
	wantKey := "t2-missing:" + e.page.String() + ":2026-11-20T10:00:00Z"
	if len(calls) != 1 || calls[0].Key != wantKey || calls[0].Severity != "normal" {
		t.Fatalf("cảnh báo = %+v, muốn đúng 1 cảnh báo normal %q", calls, wantKey)
	}
	if !strings.Contains(calls[0].Text, "2 tin") || containsAny(calls[0].Text, secretText, psid, "Khách", pageToken) {
		t.Errorf("văn bản cảnh báo sai hay lộ dữ liệu: %q", calls[0].Text)
	}
	if got := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM conversation.messages WHERE external_id IN ('mid-9', 'mid-10')`); got != 2 {
		t.Errorf("sau hỏi bù CRM có %d trong 2 tin bị thiếu, muốn 2", got)
	}
}

// Không thiếu tin → done, không hỏi bù, không cảnh báo.
func TestAuditNothingMissing(t *testing.T) {
	e := newT2Env(t)
	seedWindow(e, 10)
	e.runSchedule()
	e.drain(e.worker())
	a := e.audit()
	if a.Status != "done" || a.Checked != 10 || a.Missing != 0 {
		t.Fatalf("audit = %+v", a)
	}
	if e.jobs(channel.BackfillKind, "") != 0 || e.jobs(t2.AlertKind, "") != 0 || len(e.alerter.all()) != 0 {
		t.Error("không thiếu tin mà có hỏi bù hay cảnh báo")
	}
}

// Meta trả 500 → lệnh pending, run_at tương lai, audit còn pending; quá 6 giờ (expires_at đã qua) → expired, audit failed,
// không cảnh báo thiếu tin.
func TestAuditMetaDownThenExpired(t *testing.T) {
	e := newT2Env(t)
	seedWindow(e, 8)
	e.runSchedule()
	e.fg.FailNext(pageExt+"/conversations", fakegraph.GraphErrorSpec{
		HTTPStatus: 500, Code: 2, Type: "OAuthException",
		Message: "Service temporarily unavailable",
	})
	e.drain(e.worker())
	if a := e.audit(); a.Status != "pending" {
		t.Fatalf("Meta lỗi: audit = %+v, muốn pending", a)
	}
	var future bool
	if err := e.staff.Owner.Pool.QueryRow(t.Context(), `SELECT status = 'pending' AND run_at > now() FROM platform.jobs WHERE kind = $1`,
		t2.AuditKind).Scan(&future); err != nil || !future {
		t.Fatalf("lệnh phải pending với run_at tương lai (%v, %v)", future, err)
	}
	if _, err := e.staff.Owner.Pool.Exec(t.Context(), `UPDATE platform.jobs SET expires_at = now() - interval '1 second', run_at = now()
		WHERE kind = $1`, t2.AuditKind); err != nil {
		t.Fatal(err)
	}
	e.drain(e.worker())
	if st := e.jobs(t2.AuditKind, "expired"); st != 1 {
		t.Fatalf("lệnh expired = %d, muốn 1", st)
	}
	if a := e.audit(); a.Status != "failed" {
		t.Errorf("audit = %+v, muốn failed", a)
	}
	if len(e.alerter.all()) != 0 || e.jobs(t2.AlertKind, "") != 0 {
		t.Error("khung hỏng không được báo thiếu tin")
	}
}

// 25.000 tin trong khung (adapter giả trả thẳng, adapter Facebook thật bị giới hạn cỡ trả lời) → truncated, checked =
// 20.000, done, việc cảnh báo thường t2-truncated.
func TestAuditTruncated(t *testing.T) {
	e := newT2Env(t)
	ad := channeltest.NewConnectorAdapter("facebook")
	reg, err := channel.NewRegistry(ad)
	if err != nil {
		t.Fatal(err)
	}
	e.d.Registry = reg
	evs := make([]webhooks.InboundEvent, 0, 25000)
	for i := range 25000 {
		at := winStart().Add(time.Duration(i%3000)*time.Second + time.Second)
		body, err := json.Marshal(channel.MessagePayload{PageID: pageExt, UserID: psid, MID: fmt.Sprintf("big-%d", i), SentAt: at})
		if err != nil {
			t.Fatal(err)
		}
		evs = append(evs, webhooks.InboundEvent{Type: channel.EventMessageReceived, OccurredAt: at, Payload: body})
	}
	ad.SetBackfill(pageExt, evs...)
	e.runSchedule()
	h, job, out := e.executeByHand()
	e.onDone(h, job, out)
	a := e.audit()
	if a.Status != "done" || !a.Truncated || a.Checked != t2.MaxChecked {
		t.Fatalf("audit = %+v, muốn done truncated checked %d", a, t2.MaxChecked)
	}
	if e.jobs(t2.AlertKind, "pending") != 2 { // thiếu tin (CRM chưa có tin nào) và truncated
		t.Errorf("việc cảnh báo = %d, muốn 2 (thiếu tin, truncated)", e.jobs(t2.AlertKind, ""))
	}
	var n int
	if err := e.staff.Owner.Pool.QueryRow(t.Context(), `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND payload->>'type' = 'truncated'`,
		t2.AlertKind).Scan(&n); err != nil || n != 1 {
		t.Errorf("việc cảnh báo truncated = %d (%v), muốn 1", n, err)
	}
}

// Token bị Meta từ chối (190) → lệnh bị từ chối ngay (không thử lại), khung failed, không cảnh báo thiếu tin.
func TestAuditAuthFailureFailsWindow(t *testing.T) {
	e := newT2Env(t)
	seedWindow(e, 8)
	e.runSchedule()
	e.fg.FailNext(pageExt+"/conversations", fakegraph.GraphErrorSpec{
		HTTPStatus: 401, Code: 190, Type: "OAuthException",
		Message: "Invalid OAuth access token",
	})
	e.drain(e.worker())
	if a := e.audit(); a.Status != "failed" {
		t.Fatalf("audit = %+v, muốn failed", a)
	}
	if e.jobs(t2.AuditKind, "dead") != 1 || e.jobs(t2.AlertKind, "") != 0 || len(e.alerter.all()) != 0 {
		t.Error("lệnh phải dead, không có cảnh báo thiếu tin")
	}
}

// Page không active (ngắt kết nối) hay kênh không có adapter → không ghi khung.
func TestAuditSkipsInactivePage(t *testing.T) {
	e := newT2Env(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE channel.channel_accounts SET status = 'disconnected' WHERE id = $1`, e.page)
		return err //nolint:wrapcheck // test
	})
	e.runSchedule()
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM conversation.delivery_audits`); n != 0 {
		t.Errorf("Page ngắt kết nối có %d khung, muốn 0", n)
	}
}

// Khung theo giờ tròn: [giờ − 2h, giờ − 1h).
func TestWindow(t *testing.T) {
	for _, now := range []time.Time{time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC), time.Date(2026, 11, 20, 12, 59, 59, 0, time.UTC)} {
		s, en := t2.Window(now)
		if !s.Equal(winStart()) || !en.Equal(winEnd()) {
			t.Errorf("Window(%v) = %v–%v", now, s, en)
		}
	}
}
