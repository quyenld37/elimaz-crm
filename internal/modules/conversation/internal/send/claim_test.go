package send_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/convtest"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/assign"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Trả lời hội thoại chưa ai phụ trách thì tự nhận (HC-6, chủ shop 27/12/2026).

const (
	claimAn   = "an-tra-loi@elimaz.test"
	claimBinh = "binh-tra-loi@elimaz.test"
)

// staffUser chèn nhân viên active email có perms toàn shop và nạp grant từ database.
func (e *env) staffUser(email string, perms ...string) identity.AuthUser {
	e.t.Helper()
	convtest.Staff(e.t, e.staff, e.tenant, uuid.Nil, email, perms...)
	return convtest.Load(e.t, e.staff, email)
}

// claimer là nhân viên đủ điều kiện phụ trách (đọc và trả lời).
func (e *env) claimer(email string) identity.AuthUser {
	e.t.Helper()
	return e.staffUser(email, "conversation.read", "conversation.reply")
}

// sendAs gửi text vào hội thoại conv bằng nhân viên u.
func (e *env) sendAs(u identity.AuthUser, conv uuid.UUID, text string) (send.Message, error) {
	e.t.Helper()
	return inTx(e, func(tx pgx.Tx) (send.Message, error) {
		return send.Send(e.t.Context(), tx, e.env(), u, conv, send.Input{Text: text}, e.clock.Now())
	})
}

// actAs chạy fn trên comment của th bằng nhân viên u.
func (e *env) actAs(u identity.AuthUser, fn commentAction, th thread) (send.Message, error) {
	e.t.Helper()
	return inTx(e, func(tx pgx.Tx) (send.Message, error) {
		return fn(e.t.Context(), tx, e.env(), u, th.conv, send.CommentInput{CommentMessageID: th.comment, Text: "Dạ còn ạ"}, e.clock.Now())
	})
}

// assignee trả người phụ trách của conv (uuid.Nil: chưa ai).
func (e *env) assignee(conv uuid.UUID) uuid.UUID {
	e.t.Helper()
	var id *uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT assignee_id FROM conversation.conversations WHERE id = $1`, conv).Scan(&id)
	})
	if id == nil {
		return uuid.Nil
	}
	return *id
}

// wantClaims đòi conv do who phụ trách sau đúng n lần tự nhận: n dòng lịch sử lý do self, n audit, n sự kiện.
func (e *env) wantClaims(what string, conv, who uuid.UUID, n int) {
	e.t.Helper()
	if got := e.assignee(conv); got != who {
		e.t.Errorf("%s: người phụ trách = %s, muốn %s", what, got, who)
	}
	for name, q := range map[string]string{
		"lịch sử": `SELECT count(*) FROM conversation.conversation_assignments WHERE conversation_id::text = $1 AND reason = 'self' AND actor_id = to_user_id`,
		"audit":   `SELECT count(*) FROM identity.audit_logs WHERE action = 'conversation.assigned' AND entity_id = $1`,
		"sự kiện": `SELECT count(*) FROM platform.domain_events WHERE topic = 'conversation.assigned' AND aggregate_id = $1`,
	} {
		if got := e.staff.CountIn(e.t, e.tenant, q, conv.String()); got != n {
			e.t.Errorf("%s: %s = %d, muốn %d", what, name, got, n)
		}
	}
}

// Tin đầu của An → An phụ trách, tin vẫn tới kênh (version tăng không ảnh hưởng lệnh gửi); An gửi tiếp, Bình trả lời
// hộ → vẫn An, không thêm lịch sử.
func TestReplyClaims_Message(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, binh := e.claimer(claimAn), e.claimer(claimBinh)
	first, err := e.sendAs(an, e.fbConv, textHello)
	if err != nil {
		t.Fatal(err)
	}
	e.wantClaims("tin đầu", e.fbConv, an.UserID, 1)
	for _, u := range []identity.AuthUser{an, binh} {
		if _, err := e.sendAs(u, e.fbConv, textHello); err != nil {
			t.Fatal(err)
		}
	}
	e.wantClaims("tin sau", e.fbConv, an.UserID, 1)
	e.drain()
	if m := e.message(first.ID); m.Status != "sent" {
		t.Fatalf("tin đầu = %+v", m)
	}
}

// Trả lời công khai → nhận hội thoại comment. Nhắn riêng → nhận hội thoại comment và hộp thư nhận tin (hộp thư vừa
// tạo); hội thoại comment đã có Bình thì giữ Bình, An chỉ nhận hộp thư.
func TestReplyClaims_Comment(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, binh := e.claimer(claimAn), e.claimer(claimBinh)
	at := time.Now().Add(-time.Hour)

	public := e.commentThread(postExt+"_n1", "6100000000000051", at)
	if _, err := e.actAs(an, send.ReplyToComment, public); err != nil {
		t.Fatal(err)
	}
	e.wantClaims("trả lời công khai", public.conv, an.UserID, 1)

	private := e.commentThread(postExt+"_n2", "6100000000000052", at)
	m, err := e.actAs(an, send.PrivateReply, private)
	if err != nil {
		t.Fatal(err)
	}
	e.wantClaims("nhắn riêng, comment", private.conv, an.UserID, 1)
	e.wantClaims("nhắn riêng, hộp thư", m.ConversationID, an.UserID, 1)

	held := e.commentThread(postExt+"_n3", "6100000000000053", at)
	if _, err := e.actAs(binh, send.ReplyToComment, held); err != nil {
		t.Fatal(err)
	}
	if m, err = e.actAs(an, send.PrivateReply, held); err != nil {
		t.Fatal(err)
	}
	e.wantClaims("comment của Bình", held.conv, binh.UserID, 1)
	e.wantClaims("hộp thư của comment Bình giữ", m.ConversationID, an.UserID, 1)
}

// Người gửi chỉ có conversation.reply (không đủ điều kiện phụ trách) → tin vẫn vào hàng gửi, hội thoại vẫn chưa ai nhận.
func TestReplyClaims_NotEligible(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	u := e.staffUser("chi-tra-loi@elimaz.test", "conversation.reply")
	m, err := e.sendAs(u, e.fbConv, textHello)
	if err != nil || m.SendStatus != "queued" {
		t.Fatalf("tin = %+v, lỗi %v", m, err)
	}
	e.wantClaims("không đủ điều kiện", e.fbConv, uuid.Nil, 0)
}

// Lần gửi bị từ chối (Page chỉ xem) không nhận hội thoại.
func TestReplyClaims_Refused(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an := e.claimer(claimAn)
	e.exec(`UPDATE channel.channel_accounts SET send_mode = 'read_only'`)
	if _, err := e.sendAs(an, e.fbConv, textHello); !errors.Is(err, send.ErrReadOnly) {
		t.Fatalf("lỗi = %v, muốn ErrReadOnly", err)
	}
	e.wantClaims("bị từ chối", e.fbConv, uuid.Nil, 0)
}

// Không phải nhân viên trả lời khách thì không nhận: tin tự động, trả lời comment tự động, ghi chú nội bộ, tin xin địa
// chỉ của phiên live (dù nhân viên bấm chốt).
func TestReplyClaims_NotForSystem(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, ctx := e.claimer(claimAn), t.Context()
	auto := e.commentThread(postExt+"_n4", "6100000000000054", time.Now().Add(-time.Hour))
	live := e.commentThread(postExt+"_n5", "6100000000000055", time.Now().Add(-time.Hour))
	var asked send.AskResult
	for name, fn := range map[string]func(pgx.Tx) error{
		"tin tự động": func(tx pgx.Tx) error {
			_, err := send.Automated(ctx, tx, e.d, e.fbConv, send.AutoInput{Text: textHello}, e.clock.Now())
			return err //nolint:wrapcheck // test
		},
		"trả lời comment tự động": func(tx pgx.Tx) error {
			_, err := send.QueueAutoCommentReply(ctx, tx, e.env(), auto.comment, textReply, e.clock.Now())
			return err //nolint:wrapcheck // test
		},
		"ghi chú": func(tx pgx.Tx) error {
			_, err := send.AddNote(ctx, tx, e.bus, an, e.fakeConv, "khách quen", e.clock.Now())
			return err //nolint:wrapcheck // test
		},
		"xin địa chỉ": func(tx pgx.Tx) (err error) {
			asked, err = send.AskAddress(ctx, tx, e.env(), an, live.comment, uuid.Nil, textPrivate, e.clock.Now())
			return err //nolint:wrapcheck // test
		},
	} {
		if _, err := inTx(e, func(tx pgx.Tx) (struct{}, error) { return struct{}{}, fn(tx) }); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if asked.Status != send.AskQueued || asked.Message == nil {
		t.Fatalf("xin địa chỉ = %+v", asked)
	}
	for name, conv := range map[string]uuid.UUID{
		"tin tự động": e.fbConv, "trả lời comment tự động": auto.conv, "ghi chú": e.fakeConv,
		"xin địa chỉ, comment": live.conv, "xin địa chỉ, hộp thư": asked.Message.ConversationID,
	} {
		e.wantClaims(name, conv, uuid.Nil, 0)
	}
}

// Nhiều lần gửi của An và Bình cùng lúc vào một hội thoại → tin nào cũng ghi, đúng một người nhận, một dòng lịch sử.
func TestReplyClaims_Concurrent(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, binh := e.claimer(claimAn), e.claimer(claimBinh)
	errs := make([]error, 10)
	var wg sync.WaitGroup
	for i := range errs {
		u := an
		if i%2 == 1 {
			u = binh
		}
		wg.Go(func() { _, errs[i] = e.sendAs(u, e.fbConv, textHello) })
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatal(err)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.messages WHERE conversation_id = $1`, e.fbConv); n != len(errs) {
		t.Fatalf("%d tin, muốn %d", n, len(errs))
	}
	who := e.assignee(e.fbConv)
	if who != an.UserID && who != binh.UserID {
		t.Fatalf("người phụ trách = %s", who)
	}
	e.wantClaims("cùng lúc", e.fbConv, who, 1)
}

// Nhắn riêng (khóa comment và hộp thư), gửi tin vào chính hộp thư đó, bấm Nhận cả hai hội thoại chạy song song nhiều
// vòng → không deadlock (ADR-46 nhóm 6), mỗi hội thoại đúng một người nhận.
func TestReplyClaims_NoDeadlock(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, binh := e.claimer(claimAn), e.claimer(claimBinh)
	for range 5 {
		commenter := uuid.NewString()
		th := e.commentThread(postExt+"_"+commenter, commenter, time.Now().Add(-time.Hour))
		inbox := e.conversation(e.fbPage, commenter, time.Now().Add(-time.Hour))
		claim := func(conv uuid.UUID) error {
			_, err := inTx(e, func(tx pgx.Tx) (struct{}, error) {
				return struct{}{}, assign.Writer{}.Claim(t.Context(), tx, binh, conv)
			})
			if errors.Is(err, assign.ErrAlreadyAssigned) {
				return nil
			}
			return err
		}
		errs := make([]error, 4)
		var wg sync.WaitGroup
		wg.Go(func() { _, errs[0] = e.actAs(an, send.PrivateReply, th) })
		wg.Go(func() { _, errs[1] = e.sendAs(binh, inbox, textHello) })
		wg.Go(func() { errs[2] = claim(th.conv) })
		wg.Go(func() { errs[3] = claim(inbox) })
		wg.Wait()
		if err := errors.Join(errs...); err != nil {
			t.Fatal(err)
		}
		for _, conv := range []uuid.UUID{th.conv, inbox} {
			who := e.assignee(conv)
			if who != an.UserID && who != binh.UserID {
				t.Fatalf("người phụ trách = %s", who)
			}
			e.wantClaims("song song", conv, who, 1)
		}
	}
}

// Gửi lại: tin của nhân viên ở hội thoại vừa bị bỏ giao → người gửi lại nhận, tin mới tới kênh; tin tự động gửi lại vẫn
// là tin tự động, không nhận.
func TestReplyClaims_Resend(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	an, binh := e.claimer(claimAn), e.claimer(claimBinh)
	old, err := e.sendAs(an, e.fbConv, textHello)
	if err != nil {
		t.Fatal(err)
	}
	e.expireJob(old.ID)
	e.exec(`UPDATE conversation.conversations SET assignee_id = NULL WHERE id = $1`, e.fbConv)
	res, err := e.resendAs(binh, old.ID)
	if err != nil {
		t.Fatal(err)
	}
	e.wantClaims("gửi lại", e.fbConv, binh.UserID, 2)
	e.drain()
	if m := e.message(res.Message.ID); m.Status != "sent" {
		t.Fatalf("tin gửi lại = %+v", m)
	}

	if _, err := inTx(e, func(tx pgx.Tx) (uuid.UUID, error) {
		return send.Automated(t.Context(), tx, e.d, e.fakeConv, send.AutoInput{Text: textHello}, e.clock.Now())
	}); err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE conversation.messages SET send_status = 'expired' WHERE conversation_id = $1`, e.fakeConv)
	var auto uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id FROM conversation.messages WHERE conversation_id = $1`, e.fakeConv).Scan(&auto)
	})
	if _, err := e.resendAs(an, auto); err != nil {
		t.Fatal(err)
	}
	e.wantClaims("gửi lại tin tự động", e.fakeConv, uuid.Nil, 0)
}
