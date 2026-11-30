package fulfillment_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// Lịch sử cuộc gọi của khung "Cần gọi lại" (Task 604, QĐ-604-a): mọi nhật ký gọi của các việc cùng đơn, mới nhất trước,
// của đúng người bán.

type callsFixture struct {
	task1, task2 uuid.UUID // hai lần giao thất bại của cùng một đơn
	other        uuid.UUID // việc của một đơn khác cùng người bán
	logs         []uuid.UUID
}

// callsOf dựng cho người bán của e: đơn A có việc lần 1 và lần 2, đơn B có một việc; nhật ký của đơn A xen kẽ hai lần
// (mỗi dòng cách nhau một phút, cũ nhất trước trong logs), một dòng nhật ký của đơn B.
func (e *shipEnv) callsOf(base time.Time) callsFixture {
	e.t.Helper()
	oa, _ := e.order(1)
	sa := e.mustCreateShipment(oa.ID)
	ob, _ := e.order(1)
	sb := e.mustCreateShipment(ob.ID)
	var f callsFixture
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		f.task1 = shiptest.ChildrenOf(e.t, tx, e.tenant, sa.ID, oa.ID, e.actor.UserID).Callback
		f.other = shiptest.ChildrenOf(e.t, tx, e.tenant, sb.ID, ob.ID, e.actor.UserID).Callback
		if err := tx.QueryRow(e.t.Context(), `INSERT INTO fulfillment.callback_tasks
			(tenant_id, shipment_id, order_id, attempt_no, failed_at, due_at) VALUES ($1, $2, $3, 2, now(), now())
			RETURNING id`, e.tenant, sa.ID, oa.ID).Scan(&f.task2); err != nil {
			e.t.Fatalf("việc lần 2: %v", err)
		}
		add := func(task uuid.UUID, outcome, note string, at time.Time) uuid.UUID {
			var id uuid.UUID
			if err := tx.QueryRow(e.t.Context(), `INSERT INTO fulfillment.callback_task_logs
				(tenant_id, task_id, outcome, note, actor_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
				e.tenant, task, outcome, note, e.actor.UserID, at).Scan(&id); err != nil {
				e.t.Fatalf("nhật ký gọi: %v", err)
			}
			return id
		}
		f.logs = []uuid.UUID{
			add(f.task1, "no_answer", "lần 1 không nghe", base),
			add(f.task1, "reschedule", "hẹn chiều", base.Add(time.Minute)),
			add(f.task2, "no_answer", "lần 2 không nghe", base.Add(2*time.Minute)),
			add(f.task2, "redeliver", "giao lại", base.Add(3*time.Minute)),
		}
		add(f.other, "no_answer", "đơn khác", base.Add(4*time.Minute))
		return nil
	})
	return f
}

func (e *shipEnv) calls(seller, task uuid.UUID, cursor string, limit int) (fulfillment.CallbackCallsPage, error) {
	var p fulfillment.CallbackCallsPage
	err := e.app(func(tx pgx.Tx) (err error) {
		p, err = e.svc.ListCallbackCalls(e.t.Context(), tx, fulfillment.CallbackCallsFilter{
			SellerID: seller, TaskID: task, Cursor: cursor, Limit: limit,
		})
		return err //nolint:wrapcheck // test
	})
	return p, err
}

func callIDs(p fulfillment.CallbackCallsPage) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(p.Items))
	for _, c := range p.Items {
		ids = append(ids, c.ID)
	}
	return ids
}

// Mọi lần gọi của cả hai việc cùng đơn, mới nhất trước, từ việc nào cũng thấy đủ; đơn khác không lẫn vào; trường đủ.
func TestListCallbackCalls_Order(t *testing.T) {
	t.Parallel()
	eachSeller(t, func(t *testing.T, e *shipEnv) {
		base := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
		f := e.callsOf(base)
		want := []uuid.UUID{f.logs[3], f.logs[2], f.logs[1], f.logs[0]}
		for _, from := range []uuid.UUID{f.task1, f.task2} {
			p, err := e.calls(e.seller, from, "", 0)
			if err != nil || p.Next != "" {
				t.Fatalf("ListCallbackCalls từ %s: %v, con trỏ %q", from, err, p.Next)
			}
			if got := callIDs(p); !slices.Equal(got, want) {
				t.Fatalf("từ %s: %v, muốn %v", from, got, want)
			}
		}
		p, _ := e.calls(e.seller, f.task1, "", 0)
		top, last := p.Items[0], p.Items[3]
		if top.TaskID != f.task2 || top.AttemptNo != 2 || top.Outcome != "redeliver" || top.Note != "giao lại" ||
			top.ActorID != e.actor.UserID || !top.CreatedAt.Equal(base.Add(3*time.Minute)) {
			t.Fatalf("dòng đầu = %+v", top)
		}
		if last.TaskID != f.task1 || last.AttemptNo != 1 || last.NextCallAt != nil {
			t.Fatalf("dòng cuối = %+v", last)
		}
		if p, err := e.calls(e.seller, f.other, "", 0); err != nil || len(p.Items) != 1 || p.Items[0].Note != "đơn khác" {
			t.Fatalf("đơn khác = %+v, %v; muốn đúng một dòng của nó", p, err)
		}
	})
}

// Trang theo con trỏ: không trùng, không sót dòng; một dòng mới chen vào đầu giữa hai lần đọc không làm lệch trang sau.
func TestListCallbackCalls_Paging(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	base := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	f := e.callsOf(base)
	p1, err := e.calls(e.seller, f.task1, "", 3)
	if err != nil || len(p1.Items) != 3 || p1.Next == "" {
		t.Fatalf("trang 1 = %d dòng, con trỏ %q, %v; muốn 3 dòng và còn trang", len(p1.Items), p1.Next, err)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error { // dòng mới nhất chen vào sau khi đã đọc trang 1
		_, err := tx.Exec(t.Context(), `INSERT INTO fulfillment.callback_task_logs (tenant_id, task_id, outcome, actor_id)
			VALUES ($1, $2, 'no_answer', $3)`, e.tenant, f.task2, e.actor.UserID)
		return err //nolint:wrapcheck // test
	})
	p2, err := e.calls(e.seller, f.task1, p1.Next, 3)
	if err != nil || len(p2.Items) != 1 || p2.Next != "" || p2.Items[0].ID != f.logs[0] {
		t.Fatalf("trang 2 = %+v, %v; muốn đúng dòng cũ nhất", p2, err)
	}
	if _, err := e.calls(e.seller, f.task1, "không-phải-con-trỏ", 3); !errors.Is(err, fulfillment.ErrInvalidPage) {
		t.Fatalf("con trỏ hỏng: %v, muốn ErrInvalidPage", err)
	}
}

// Cách ly người bán (ADR-29): người bán kia hỏi việc của mình ra 404 sentinel, không thấy nhật ký; mã lạ cũng vậy;
// việc chưa có cuộc gọi nào → trang rỗng (không phải lỗi).
func TestListCallbackCalls_SellerIsolation(t *testing.T) {
	t.Parallel()
	a := newShipEnv(t)
	b := *a
	b.seller, b.account = a.shop.Partner, a.shop.PartnerAccount
	base := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	fa, fb := a.callsOf(base), b.callsOf(base)
	if _, err := a.calls(a.shop.Partner, fa.task1, "", 0); !errors.Is(err, fulfillment.ErrCallbackNotFound) {
		t.Fatalf("người bán B đọc việc của A: %v, muốn ErrCallbackNotFound", err)
	}
	if _, err := a.calls(a.shop.Seller, fb.task1, "", 0); !errors.Is(err, fulfillment.ErrCallbackNotFound) {
		t.Fatalf("người bán A đọc việc của B: %v, muốn ErrCallbackNotFound", err)
	}
	if _, err := a.calls(a.shop.Seller, uuid.New(), "", 0); !errors.Is(err, fulfillment.ErrCallbackNotFound) {
		t.Fatalf("mã lạ: %v, muốn ErrCallbackNotFound", err)
	}
	pa, _ := a.calls(a.shop.Seller, fa.task1, "", 0)
	pb, _ := a.calls(a.shop.Partner, fb.task1, "", 0)
	if len(pa.Items) != 4 || len(pb.Items) != 4 {
		t.Fatalf("mỗi người bán thấy %d và %d dòng, muốn 4 và 4", len(pa.Items), len(pb.Items))
	}
	for _, c := range pb.Items {
		for _, id := range fa.logs {
			if c.ID == id {
				t.Fatalf("người bán B thấy nhật ký %s của A", id)
			}
		}
	}
	e := newShipEnv(t)
	o, _ := e.order(1)
	s := e.mustCreateShipment(o.ID)
	var task uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		task = shiptest.ChildrenOf(t, tx, e.tenant, s.ID, o.ID, e.actor.UserID).Callback
		return nil
	})
	if p, err := e.calls(e.seller, task, "", 0); err != nil || p.Items == nil || len(p.Items) != 0 || p.Next != "" {
		t.Fatalf("việc chưa có cuộc gọi: %+v, %v; muốn trang rỗng", p, err)
	}
}
