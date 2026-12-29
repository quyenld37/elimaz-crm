package conversation_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// careEnv: chatEnv có thêm người bán, kho để tạo đơn; now là 26/11/2026 (thứ Năm) 10:00 giờ Việt Nam.
type careEnv struct {
	*chatEnv
	w      conversation.CareWriter
	now    time.Time
	orders int
	// stock là số còn bán được của từng món, cho Khách chờ hàng.
	stock map[uuid.UUID]int64
}

func (e *careEnv) stockOf(context.Context, pgx.Tx, []uuid.UUID) (map[uuid.UUID]int64, error) {
	return e.stock, nil
}

func newCareEnv(t *testing.T) *careEnv {
	t.Helper()
	e := &careEnv{chatEnv: newChatEnv(t), now: at(10, 0, 0), stock: map[uuid.UUID]int64{}}
	e.w.Customers = customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	// Người bán đã có sẵn: newChatEnv tạo khi nối Page.
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name)
		SELECT tenant_id, id, 'MAIN', 'Kho' FROM catalog.sellers`)
	return e
}

// order tạo đơn của khách cust, sang trạng thái status lúc when.
func (e *careEnv) order(cust uuid.UUID, status string, when time.Time) uuid.UUID {
	e.t.Helper()
	e.orders++
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if err := tx.QueryRow(e.t.Context(), `INSERT INTO ord.orders (tenant_id, seller_id, code, customer_id, channel,
				idempotency_key, status, pending_reason, packing_status, ship_address, subtotal, cod_amount, grand_total,
				warehouse_id, ship_phone, ship_phone_reversed, created_at)
			SELECT s.tenant_id, s.id, 'DH' || lpad($1::int::text, 7, '0'), $2, 'manual', gen_random_uuid(), $3, '', 'none', '{}',
			       0, 0, 0, w.id, '+84900000000', '00000000948', $4
			FROM catalog.sellers AS s JOIN inventory.warehouses AS w ON w.operated_by_seller_id = s.id
			RETURNING id`, e.orders, cust, status, when).Scan(&id); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(e.t.Context(), `INSERT INTO ord.order_status_history (tenant_id, order_id, from_status, to_status,
			actor_type, occurred_at) VALUES (current_setting('app.tenant_id')::uuid, $1, 'confirmed', $2, 'carrier', $3)`, id, status, when)
		return err //nolint:wrapcheck // test
	})
	return id
}

func (e *careEnv) run() conversation.CareChanges {
	e.t.Helper()
	var n conversation.CareChanges
	e.mustTx(func(tx pgx.Tx) error {
		var err error
		n, err = conversation.RunCare(e.t.Context(), tx, nil, e.tenant, e.stockOf, e.now)
		return err //nolint:wrapcheck // test
	})
	return n
}

func (e *careEnv) list() conversation.CareTaskPage {
	e.t.Helper()
	var p conversation.CareTaskPage
	e.mustTx(func(tx pgx.Tx) error {
		var err error
		p, err = conversation.ListCareTasks(e.t.Context(), tx, e.sale, conversation.CareTaskFilter{}, e.now)
		return err //nolint:wrapcheck // test
	})
	return p
}

// kinds là loại các việc đang hiện, theo thứ tự danh sách.
func (e *careEnv) kinds() []string {
	e.t.Helper()
	out := []string{}
	for _, t := range e.list().Items {
		out = append(out, t.Kind)
	}
	return out
}

func (e *careEnv) add(kind string) conversation.CareTask {
	e.t.Helper()
	var out conversation.CareTask
	e.mustTx(func(tx pgx.Tx) error {
		var err error
		out, err = e.w.CreateTask(e.t.Context(), tx, e.sale, conversation.CareTaskInput{
			CustomerID: e.kb, Kind: kind, DueDay: e.now, Note: "ghi-chu-mat",
		}, e.now)
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *careEnv) record(u identity.AuthUser, task *uuid.UUID, in conversation.CareResultInput) (conversation.CareSaved, error) {
	in.TaskID, in.CustomerID, in.Method = task, e.kb, "call"
	var out conversation.CareSaved
	err := e.tx(func(tx pgx.Tx) error {
		var err error
		out, err = e.w.Record(e.t.Context(), tx, u, in, e.now)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *careEnv) mustRecord(task *uuid.UUID, in conversation.CareResultInput) conversation.CareSaved {
	e.t.Helper()
	out, err := e.record(e.sale, task, in)
	if err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *careEnv) edit(u identity.AuthUser, id uuid.UUID, in conversation.CareResultInput) error {
	in.CustomerID, in.Method = e.ka, "call"
	return e.tx(func(tx pgx.Tx) error {
		_, err := e.w.Edit(e.t.Context(), tx, u, id, in, e.now)
		return err //nolint:wrapcheck // test
	})
}

func (e *careEnv) wantKinds(step string, want ...string) {
	e.t.Helper()
	if got := e.kinds(); !slices.Equal(got, want) {
		e.t.Errorf("%s: việc đang mở %v, muốn %v", step, got, want)
	}
}

// Kịch bản theo đơn: lượt đầu chỉ ghi lúc bật; đơn giao trước đó không sinh việc; đơn giao sau sinh một việc hỏi thăm hạn
// cuối ngày thứ ba; đơn thứ hai cùng tuần (cả của hồ sơ đã gộp) không sinh thêm; đơn hoàn hạn 24 giờ; chạy lại không đổi;
// khách xin đổi trả thì việc hỏi thăm tự đóng.
func TestCareRun_Orders(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	e.order(e.ka, "delivered", e.now.Add(-time.Hour))
	if n := e.run(); n != (conversation.CareChanges{}) {
		t.Errorf("lượt đầu: %+v", n)
	}
	e.now = e.now.Add(time.Hour)
	if n := e.run(); n.Added != 0 {
		t.Errorf("đơn giao trước lúc bật vẫn sinh việc: %+v", n)
	}
	first := e.order(e.ka, "delivered", e.now.Add(-time.Minute))
	e.order(e.kb, "delivered", e.now)
	e.order(e.kb, "returned", e.now)
	if n := e.run(); n.Added != 2 {
		t.Errorf("sinh %d việc, muốn 2", n.Added)
	}
	if n := e.run(); n != (conversation.CareChanges{}) {
		t.Errorf("chạy lại: %+v", n)
	}
	p := e.list()
	if len(p.Items) != 2 || p.Counts != (conversation.CareCounts{Week: 2}) {
		t.Fatalf("danh sách: %+v", p)
	}
	back, ask := p.Items[0], p.Items[1]
	if back.Kind != "returned" || !back.DueAt.Equal(e.now.Add(24*time.Hour)) || back.AllDay || !back.Order.Returned {
		t.Errorf("việc đơn hoàn: %+v", back)
	}
	if ask.Kind != "ask" || !ask.DueAt.Equal(time.Date(2026, 11, 29, 16, 59, 0, 0, time.UTC)) || !ask.AllDay ||
		ask.Order == nil || ask.Order.ID != first || ask.Customer.ID != e.ka {
		t.Errorf("việc hỏi thăm: %+v", ask)
	}
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO ord.order_requests (tenant_id, order_id, ref, kind, reason_code, source)
		VALUES (current_setting('app.tenant_id')::uuid, $1, 'YC-0000CARE', 'exchange', 'OTHER', 'web')`, first)
	if n := e.run(); n.Closed != 1 {
		t.Errorf("đóng %d việc, muốn 1", n.Closed)
	}
	e.wantKinds("sau yêu cầu đổi", "returned")
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE close_reason = 'return_requested'`); n != 1 {
		t.Errorf("lý do đóng: %d", n)
	}
}

// Mời mua lần hai: mặc định tắt; bật thì chỉ khách nhận hàng sau lúc bật và đủ ngày; đang có việc không hài lòng thì không
// hiện; đủ số lần liên hệ trong tuần thì lùi sang thứ Hai sau; không nhận quảng cáo thì đóng.
func TestCareRun_Sales(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	bought := func(when time.Time) {
		e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET delivered_count = 1, first_purchase_at = $2,
			last_purchase_at = $2 WHERE id = $1`, e.ka, when)
	}
	bought(e.now.Add(time.Hour))
	e.run()
	e.mustTx(func(tx pgx.Tx) error {
		_, err := conversation.UpdateCareRule(t.Context(), tx, nil, e.sale, "second", conversation.CareRuleInput{Enabled: true, Days: 30}, e.now)
		return err //nolint:wrapcheck // test
	})
	e.now = e.now.AddDate(0, 0, 29)
	if n := e.run(); n.Added != 0 {
		t.Errorf("chưa đủ ngày mà sinh %d việc", n.Added)
	}
	e.now = e.now.AddDate(0, 0, 2) // Chủ nhật 27/12
	if n := e.run(); n.Added != 1 {
		t.Errorf("đủ ngày sinh %d việc, muốn 1", n.Added)
	}
	e.wantKinds("đủ ngày", "second")
	e.add("unhappy")
	e.wantKinds("đang không hài lòng", "unhappy")
	for range 2 {
		e.now = e.now.Add(time.Minute)
		e.mustRecord(nil, conversation.CareResultInput{Contact: "no_answer"})
	}
	if n := e.run(); n.Deferred != 1 {
		t.Errorf("lùi %d việc, muốn 1", n.Deferred)
	}
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE kind = 'second' AND due_at = '2026-12-28 16:59Z'`); n != 1 {
		t.Error("việc mời mua phải lùi sang cuối ngày thứ Hai 28/12")
	}
	reader := e.sale
	reader.Grants = append(slices.Clone(reader.Grants), identity.Grant{Permission: "customer.care.read", Scope: identity.Scope{Type: identity.ScopeAll}})
	for want, u := range []identity.AuthUser{e.sale, reader} { // người chỉ sửa được khách không thấy việc
		e.mustTx(func(tx pgx.Tx) error {
			p, err := e.w.SetFlags(t.Context(), tx, u, e.kb, false, true, "", e.now)
			if err == nil && (!p.Customer.NoAds || p.Customer.DoNotContact || len(p.OpenTasks) != want) {
				t.Errorf("hồ sơ, muốn %d việc: %+v", want, p)
			}
			return err //nolint:wrapcheck // test
		})
	}
	err := e.tx(func(tx pgx.Tx) error {
		_, err := e.w.CreateTask(t.Context(), tx, e.sale, conversation.CareTaskInput{CustomerID: e.ka, Kind: "sell", DueDay: e.now}, e.now)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, conversation.ErrCareNoAds) {
		t.Errorf("mời mua khách không nhận quảng cáo: %v", err)
	}
}

// Ghi kết quả: không nghe thì hẹn hôm sau, gọi lại hai lần rồi thôi; việc đã xong thì người sau nhận ErrCareTaskDone; không
// ưng thì có việc xử lý; ghi chú không vào audit; cuộc gọi khi chăm sóc đếm ở call_logs_v.
func TestCareRecord(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	task := e.add("ask")
	for i := range 3 {
		e.now = e.now.AddDate(0, 0, 1)
		s := e.mustRecord(&task.ID, conversation.CareResultInput{Contact: "no_answer", Note: "ghi-chu-mat"})
		if s.Result.Missed != i || s.Result.Customer.ID != e.ka {
			t.Errorf("lần %d: %+v", i, s.Result)
		}
	}
	e.wantKinds("đã gọi lại đủ hai lần")
	if _, err := e.record(e.lead, &task.ID, conversation.CareResultInput{Contact: "no_answer"}); !errors.Is(err, conversation.ErrCareTaskDone) {
		t.Errorf("ghi vào việc đã xong: %v", err)
	}
	e.mustRecord(nil, conversation.CareResultInput{Contact: "reached", ReasonID: "hang-loi"})
	e.wantKinds("không ưng", "unhappy")
	if n := e.count(`SELECT count(*) FROM conversation.call_logs_v WHERE customer_id = $1`, e.ka); n != 4 {
		t.Errorf("call_logs_v có %d cuộc gọi, muốn 4", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE after::text LIKE '%ghi-chu%'`); n != 0 {
		t.Errorf("audit có ghi chú: %d", n)
	}
	if err := e.tx(func(tx pgx.Tx) error {
		_, err := e.w.CreateTask(t.Context(), tx, e.sale, conversation.CareTaskInput{CustomerID: e.ka, Kind: "unhappy", DueDay: e.now}, e.now)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, conversation.ErrCareTaskExists) {
		t.Errorf("thêm việc trùng loại: %v", err)
	}
	// Bật Không liên hệ: đóng việc đang mở, ghi tiếp cũng không sinh việc.
	e.mustTx(func(tx pgx.Tx) error {
		_, err := e.w.SetFlags(t.Context(), tx, e.sale, e.ka, true, false, "", e.now)
		return err //nolint:wrapcheck // test
	})
	later := e.now.Add(time.Hour)
	e.mustRecord(nil, conversation.CareResultInput{Contact: "reached", ReasonID: "hang-loi"})
	e.mustRecord(nil, conversation.CareResultInput{Contact: "callback", CallbackAt: &later})
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE status = 'open'`); n != 0 {
		t.Errorf("khách không liên hệ vẫn có %d việc mở", n)
	}
}

// Sửa kết quả trong ngày: từ không muốn liên hệ về gặp được thì hai cờ và việc khác trở lại như trước; người khác, hôm sau,
// hay đã có lần mới hơn thì không sửa được.
func TestCareEdit(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	ask := e.add("ask")
	e.add("sell")
	flags := func() int {
		return e.count(`SELECT count(*) FROM customer.customers WHERE id = $1 AND do_not_contact AND no_ads`, e.ka)
	}
	s := e.mustRecord(&ask.ID, conversation.CareResultInput{Contact: "declined"})
	if e.wantKinds("không muốn liên hệ"); flags() != 1 {
		t.Error("chưa bật hai cờ")
	}
	if err := e.edit(e.lead, s.Result.ID, conversation.CareResultInput{Contact: "no_answer"}); !errors.Is(err, conversation.ErrCareResultLocked) {
		t.Errorf("người khác sửa: %v", err)
	}
	if err := e.edit(e.sale, s.Result.ID, conversation.CareResultInput{Contact: "reached", ReasonID: "chat-rong"}); err != nil {
		t.Fatal(err)
	}
	if e.wantKinds("sửa thành không ưng, việc mời mua tạm ẩn", "unhappy"); flags() != 0 {
		t.Error("sửa lại mà cờ còn bật")
	}
	if err := e.edit(e.sale, s.Result.ID, conversation.CareResultInput{Contact: "reached", ReasonID: "hai-long"}); err != nil {
		t.Fatal(err)
	}
	e.wantKinds("sửa thành hài lòng", "sell")
	if n := e.count(`SELECT count(*) FROM conversation.care_results`); n != 1 {
		t.Errorf("%d kết quả, muốn 1", n)
	}
	e.now = e.now.AddDate(0, 0, 1)
	if err := e.edit(e.sale, s.Result.ID, conversation.CareResultInput{Contact: "no_answer"}); !errors.Is(err, conversation.ErrCareResultLocked) {
		t.Errorf("sửa của hôm trước: %v", err)
	}
	old := e.mustRecord(nil, conversation.CareResultInput{Contact: "no_answer"})
	e.now = e.now.Add(time.Minute)
	e.mustRecord(nil, conversation.CareResultInput{Contact: "no_answer"})
	if err := e.edit(e.sale, old.Result.ID, conversation.CareResultInput{Contact: "declined"}); !errors.Is(err, conversation.ErrCareResultLocked) {
		t.Errorf("sửa khi đã có lần mới hơn: %v", err)
	}
}

func (e *careEnv) history(u identity.AuthUser, f conversation.CareHistoryFilter) ([]conversation.CareResult, *conversation.PageCursor) {
	e.t.Helper()
	var items []conversation.CareResult
	var next *conversation.PageCursor
	e.mustTx(func(tx pgx.Tx) error {
		var err error
		items, next, err = conversation.ListCareHistory(e.t.Context(), tx, u, f, e.now)
		return err //nolint:wrapcheck // test
	})
	return items, next
}

// historyIDs đi hết các trang lịch sử của khách, mỗi trang limit dòng; chỉ dòng mới nhất sửa được.
func (e *careEnv) historyIDs(limit int) []uuid.UUID {
	e.t.Helper()
	var ids []uuid.UUID
	f := conversation.CareHistoryFilter{CustomerID: &e.kb, Limit: limit}
	for {
		items, next := e.history(e.sale, f)
		for _, r := range items {
			ids = append(ids, r.ID)
			if r.Editable != (len(ids) == 1) {
				e.t.Errorf("dòng %d: sửa được %v", len(ids), r.Editable)
			}
		}
		if next == nil {
			return ids
		}
		f.After = next
	}
}

// Lịch sử gộp cuộc gọi ở Hộp chat (chỉ Page được xem) và phân trang không mất, không lặp; popup việc có ba lần gần nhất và
// người khác đang mở; lọc theo người làm gần nhất.
func TestCareHistoryAndDetail(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	task := e.add("other")
	for range 3 {
		e.now = e.now.Add(time.Minute)
		e.mustRecord(nil, conversation.CareResultInput{Contact: "no_answer"})
	}
	for _, c := range []*uuid.UUID{&e.convA, &e.convB, nil} {
		e.staff.ExecSQL(t, e.tenant, `INSERT INTO conversation.call_logs (tenant_id, customer_id, conversation_id, outcome, created_by, created_at)
			VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'closed', $3, $4)`, e.ka, c, e.lead.UserID, e.now.Add(-time.Hour))
	}
	seen := e.historyIDs(3)
	slices.SortFunc(seen, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	if n := len(slices.Compact(seen)); n != 5 {
		t.Errorf("lịch sử có %d dòng, muốn 5 (ba lần chăm sóc, cuộc gọi trên Page được xem, cuộc gọi không gắn hội thoại)", n)
	}
	// Không xem được Hộp chat thì không thấy cuộc gọi nào ghi ở đó, kể cả cuộc gọi không gắn hội thoại.
	own, _ := e.history(identity.AuthUser{UserID: e.lead.UserID, TenantID: e.tenant}, conversation.CareHistoryFilter{CustomerID: &e.kb})
	if len(own) != 3 {
		t.Errorf("người không xem Hộp chat thấy %d dòng, muốn 3", len(own))
	}
	var d conversation.CareTaskDetail
	e.mustTx(func(tx pgx.Tx) error {
		if err := conversation.TouchCareTask(t.Context(), tx, e.lead, task.ID, e.now); err != nil {
			return err //nolint:wrapcheck // test
		}
		var err error
		d, err = conversation.GetCareTask(t.Context(), tx, e.sale, task.ID, e.now)
		return err //nolint:wrapcheck // test
	})
	if !d.Open || len(d.Recent) != 3 || len(d.Viewers) != 1 || d.Chat == nil || d.Chat.ID != e.convA {
		t.Errorf("popup việc: %+v", d)
	}
	e.mustTx(func(tx pgx.Tx) error {
		p, err := conversation.ListCareTasks(t.Context(), tx, e.sale, conversation.CareTaskFilter{By: &e.sale.UserID}, e.now)
		if err == nil && len(p.Items) != 0 {
			t.Errorf("việc chưa ai làm mà lọc theo người làm ra %d", len(p.Items))
		}
		return err //nolint:wrapcheck // test
	})
}

// Đổi số ngày hỏi thăm thì việc máy sinh chưa ai làm dời hạn; tắt kịch bản và chọn đóng thì việc đóng; việc nhân viên tự
// thêm không dời. Xử lý không hài lòng không tắt được.
func TestCareRules(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	e.run()
	e.order(e.ka, "delivered", e.now.Add(time.Minute))
	e.now = e.now.Add(time.Hour)
	e.run()
	set := func(key string, in conversation.CareRuleInput) conversation.CareRules {
		var out conversation.CareRules
		e.mustTx(func(tx pgx.Tx) error {
			var err error
			out, err = conversation.UpdateCareRule(t.Context(), tx, nil, e.sale, key, in, e.now)
			return err //nolint:wrapcheck // test
		})
		return out
	}
	set("ask", conversation.CareRuleInput{Enabled: true, Days: 5})
	if p := e.list(); len(p.Items) != 1 || !p.Items[0].DueAt.Equal(time.Date(2026, 12, 1, 16, 59, 0, 0, time.UTC)) {
		t.Errorf("sau khi đổi 5 ngày: %+v", p.Items)
	}
	if r := set("ask", conversation.CareRuleInput{Days: 5, CloseOpen: true}); r.Items[0].Enabled || r.Items[0].OpenCount != 0 {
		t.Errorf("tắt hỏi thăm: %+v", r.Items[0])
	}
	if r := set("unhappy", conversation.CareRuleInput{Days: 1}); !r.Items[2].Enabled {
		t.Error("tắt được xử lý không hài lòng")
	}
	e.mustTx(func(tx pgx.Tx) error {
		for _, key := range []string{"ask", "returned", "unhappy", "second", "winback"} {
			if n, err := conversation.PreviewCareRule(t.Context(), tx, key, 30, e.now); err != nil || (key == "ask") != (n == 1) {
				t.Errorf("ước %s: %d việc mỗi tuần, %v", key, n, err)
			}
		}
		return nil
	})
}
