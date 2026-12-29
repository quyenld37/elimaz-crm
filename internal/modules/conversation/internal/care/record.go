package care

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// Lý do máy đóng việc khi ghi kết quả (cột close_reason); lịch nền có các lý do khác ở CloseStaleCareTasks.
const (
	closeDoNotContact = "do_not_contact"
	closeUndone       = "undone"
	closeMerged       = "merged"
)

// Writer ghi việc, kết quả chăm sóc. Bus nil: không báo hiệu.
type Writer struct {
	Customers customer.Writer
	Bus       realtime.Bus
}

// ResultInput là yêu cầu ghi một lần liên hệ. TaskID nil: ghi từ hồ sơ khách.
type ResultInput struct {
	TaskID          *uuid.UUID
	CustomerID      uuid.UUID
	Contact, Method string
	ReasonID        string
	CallbackAt      *time.Time
	Note, RequestID string
}

// Saved là kết quả vừa ghi. AskReturn: khách muốn đổi trả, màn hỏi có tạo yêu cầu không.
type Saved struct {
	Result    Result
	AskReturn bool
}

// taskState là phần đổi được của một việc; bản chụp trước mỗi lần ghi nằm ở care_results.before.
type taskState struct {
	ID          uuid.UUID  `json:"id"`
	Kind        string     `json:"-"`
	DueAt       time.Time  `json:"dueAt"`
	AllDay      bool       `json:"allDay"`
	Missed      int32      `json:"missed"`
	Status      string     `json:"status"`
	CloseReason string     `json:"closeReason,omitempty"`
	ClosedAt    *time.Time `json:"closedAt,omitempty"`
	LastResult  *uuid.UUID `json:"lastResult,omitempty"`
}

func (t *taskState) finish(status, reason string, now time.Time) {
	t.Status, t.CloseReason, t.ClosedAt = status, reason, &now
}

func (t *taskState) reopen(due time.Time, allDay bool) {
	t.Status, t.CloseReason, t.ClosedAt, t.DueAt, t.AllDay = statusOpen, "", nil, due, allDay
}

// before là những gì một lần ghi đã đổi, để sửa kết quả trong ngày: hoàn lại rồi ghi lại.
type before struct {
	Tasks []taskState `json:"tasks,omitempty"`
	Added []uuid.UUID `json:"added,omitempty"`
	// Flags: lần ghi đã bật hai cờ của khách; giá trị trước đó.
	Flags *flags `json:"flags,omitempty"`
}

type flags struct {
	DoNotContact bool `json:"doNotContact"`
	NoAds        bool `json:"noAds"`
}

type newTask struct {
	Kind   string
	DueAt  time.Time
	AllDay bool
}

// effect là hệ quả của một lần liên hệ lên các việc của khách.
type effect struct {
	Add     *newTask
	Decline bool
}

// apply đổi tasks (việc mở của khách, theo mã) theo một lần liên hệ của việc id (uuid.Nil: không thuộc việc nào):
// gặp được thì xong, chưa hài lòng thì có việc xử lý trong ngày (việc xử lý thì còn mở, hạn hôm sau); không nghe máy hẹn
// lại hôm sau tối đa maxRetry lần; hẹn lại thì tới giờ đó; không muốn liên hệ thì đóng mọi việc.
func apply(tasks map[uuid.UUID]*taskState, id, result uuid.UUID, contact string, callback *time.Time, happy *bool, now time.Time,
) effect {
	t := tasks[id]
	if t != nil {
		t.LastResult = &result
		t.finish(statusDone, "", now)
	}
	switch contact {
	case Callback:
		if t == nil {
			return effect{Add: &newTask{Kind: KindOther, DueAt: *callback}}
		}
		t.reopen(*callback, false)
	case NoAnswer:
		if t != nil && t.Missed < maxRetry {
			t.Missed++
			t.reopen(dayEnd(now, 1), true)
		}
	case Reached:
		if happy == nil || *happy {
			break
		}
		if t != nil && t.Kind == KindUnhappy {
			t.reopen(dayEnd(now, 1), true)
			break
		}
		if hasUnhappy(tasks) {
			break
		}
		return effect{Add: &newTask{Kind: KindUnhappy, DueAt: dayEnd(now, 0), AllDay: true}}
	case Declined:
		for _, o := range tasks {
			if o.Status == statusOpen {
				o.finish(statusClosed, closeDoNotContact, now)
			}
		}
		return effect{Decline: true}
	}
	return effect{}
}

func hasUnhappy(tasks map[uuid.UUID]*taskState) bool {
	for _, o := range tasks {
		if o.Kind == KindUnhappy && o.Status == statusOpen {
			return true
		}
	}
	return false
}

// undo trả tasks về như trước lần ghi b; việc lần ghi đó đã thêm thì đóng.
func undo(tasks map[uuid.UUID]*taskState, b before, now time.Time) {
	for _, id := range b.Added {
		if t := tasks[id]; t != nil {
			t.finish(statusClosed, closeUndone, now)
		}
	}
	for _, old := range b.Tasks {
		if t := tasks[old.ID]; t != nil {
			old.Kind = t.Kind
			*t = old
		}
	}
}

// dedupe giữ một việc mở mỗi kịch bản khi sửa kết quả làm việc cũ mở lại mà khách đã có việc mới cùng loại: giữ việc keep,
// không thì việc cũ nhất; việc còn lại đóng.
func dedupe(tasks map[uuid.UUID]*taskState, keep uuid.UUID, now time.Time) {
	ids := slices.SortedFunc(maps.Keys(tasks), func(a, b uuid.UUID) int {
		if (a == keep) != (b == keep) {
			if a == keep {
				return -1
			}
			return 1
		}
		return slices.Compare(a[:], b[:])
	})
	seen := map[string]bool{}
	for _, id := range ids {
		t := tasks[id]
		if t.Status != statusOpen || t.Kind == KindSell || t.Kind == KindOther {
			continue
		}
		if seen[t.Kind] {
			t.finish(statusClosed, closeMerged, now)
		}
		seen[t.Kind] = true
	}
}

func (in ResultInput) check(now time.Time) error {
	known := slices.Contains([]string{Reached, NoAnswer, Callback, WrongNumber, Declined}, in.Contact) &&
		slices.Contains([]string{ByCall, ByMessage, ByVisit}, in.Method)
	if !known || (in.Contact == Reached) != (in.ReasonID != "") || (in.Contact == Callback) != (in.CallbackAt != nil) ||
		utf8.RuneCountInString(in.Note) > maxNoteRunes {
		return ErrInvalidInput
	}
	if in.CallbackAt != nil && (!in.CallbackAt.After(now) || in.CallbackAt.After(now.Add(maxAhead))) {
		return ErrInvalidInput
	}
	return nil
}

// group là khách đã khóa cùng các việc của khách đó.
type group struct {
	root    Customer
	members []uuid.UUID
	tasks   map[uuid.UUID]*taskState
	orders  map[uuid.UUID]pgtype.UUID
	stored  map[uuid.UUID]taskState
}

// lock khóa khách rồi các việc đang mở (và các việc ids) của khách, theo ADR-46. Khách đã xóa → customer.ErrNotFound.
func lock(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, ids []uuid.UUID) (group, error) {
	root, err := customer.LockRoot(ctx, tx, customerID)
	if err != nil {
		return group{}, fmt.Errorf("khóa khách: %w", err)
	}
	q := store.New(tx)
	people, err := customersOf(ctx, q, []uuid.UUID{root})
	if err != nil {
		return group{}, err
	}
	g := group{
		root: people[root], tasks: map[uuid.UUID]*taskState{}, orders: map[uuid.UUID]pgtype.UUID{}, stored: map[uuid.UUID]taskState{},
	}
	if g.root.ID == uuid.Nil || g.root.Deleted {
		return group{}, customer.ErrNotFound
	}
	if g.members, err = customer.GroupMembers(ctx, tx, root); err != nil {
		return group{}, fmt.Errorf("đọc nhóm khách: %w", err)
	}
	rows, err := q.LockCareTasks(ctx, store.LockCareTasksParams{Members: g.members, Ids: orEmpty(ids)})
	if err != nil {
		return group{}, fmt.Errorf("khóa việc của khách: %w", err)
	}
	for _, r := range rows {
		s := taskState{
			ID: r.ID, Kind: r.Kind, DueAt: r.DueAt, AllDay: r.AllDay, Missed: r.Missed, Status: r.Status,
			CloseReason: r.CloseReason.String, ClosedAt: ptr(r.ClosedAt.Time, r.ClosedAt.Valid),
			LastResult: ptr(uuid.UUID(r.LastResultID.Bytes), r.LastResultID.Valid),
		}
		g.tasks[r.ID], g.orders[r.ID], g.stored[r.ID] = &s, r.OrderID, s
	}
	return g, nil
}

// save ghi các việc đã đổi: việc đóng trước, việc mở sau, để không chạm luật một việc mở mỗi kịch bản.
func (g group) save(ctx context.Context, tx pgx.Tx) error {
	var changed []taskState
	for id, t := range g.tasks {
		if !same(g.stored[id], *t) {
			changed = append(changed, *t)
		}
	}
	slices.SortFunc(changed, func(a, b taskState) int {
		if (a.Status == statusOpen) != (b.Status == statusOpen) {
			if b.Status == statusOpen {
				return -1
			}
			return 1
		}
		return slices.Compare(a.ID[:], b.ID[:])
	})
	q := store.New(tx)
	for _, t := range changed {
		if err := q.SetCareTask(ctx, store.SetCareTaskParams{
			ID: t.ID, DueAt: t.DueAt, AllDay: t.AllDay, Missed: t.Missed, Status: t.Status, CloseReason: text(t.CloseReason),
			ClosedAt: timeOf(t.ClosedAt), LastResultID: db.NullUUID(t.LastResult),
		}); err != nil {
			return fmt.Errorf("ghi việc chăm sóc: %w", err)
		}
	}
	return nil
}

func same(a, b taskState) bool {
	eqTime := func(x, y *time.Time) bool { return (x == nil) == (y == nil) && (x == nil || x.Equal(*y)) }
	eqID := func(x, y *uuid.UUID) bool { return (x == nil) == (y == nil) && (x == nil || *x == *y) }
	return a.DueAt.Equal(b.DueAt) && a.AllDay == b.AllDay && a.Missed == b.Missed && a.Status == b.Status &&
		a.CloseReason == b.CloseReason && eqTime(a.ClosedAt, b.ClosedAt) && eqID(a.LastResult, b.LastResult)
}

// diff là bản chụp trước lần ghi của các việc mà lần ghi đã đổi, so với was.
func (g group) diff(was map[uuid.UUID]taskState) []taskState {
	var out []taskState
	for id, t := range g.tasks {
		if old, ok := was[id]; ok && !same(old, *t) {
			out = append(out, old)
		}
	}
	slices.SortFunc(out, func(a, b taskState) int { return slices.Compare(a.ID[:], b.ID[:]) })
	return out
}

// Record ghi một lần liên hệ: một dòng kết quả, đổi việc theo apply, bật hai cờ khi khách không muốn liên hệ. Việc đã xong
// → ErrTaskDone, không ghi gì.
func (w Writer) Record(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in ResultInput, now time.Time) (Saved, error) {
	happy, err := happyOf(ctx, tx, in, now)
	if err != nil {
		return Saved{}, err
	}
	var ids []uuid.UUID
	if in.TaskID != nil {
		ids = append(ids, *in.TaskID)
	}
	g, err := lock(ctx, tx, in.CustomerID, ids)
	if err != nil {
		return Saved{}, err
	}
	p := store.InsertCareResultParams{
		CustomerID: g.root.ID, Contact: in.Contact, Method: in.Method, ReasonID: text(in.ReasonID), Happy: boolOf(happy),
		CallbackAt: timeOf(in.CallbackAt), Note: text(in.Note), CreatedBy: u.UserID, CreatedAt: now,
	}
	task := uuid.Nil
	if in.TaskID != nil {
		t := g.tasks[*in.TaskID]
		switch {
		case t == nil:
			return Saved{}, ErrNotFound
		case t.Status != statusOpen:
			return Saved{}, ErrTaskDone
		}
		task = t.ID
		p.TaskID, p.Kind, p.Missed, p.OrderID = db.NullUUID(&t.ID), text(t.Kind), t.Missed, g.orders[t.ID]
	}
	id, err := store.New(tx).InsertCareResult(ctx, p)
	if err != nil {
		return Saved{}, fmt.Errorf("ghi kết quả chăm sóc: %w", err)
	}
	return w.settle(ctx, tx, u, g, id, task, in, happy, "care_result.create", now)
}

// Edit sửa kết quả id: hoàn lại những gì lần ghi đó đã đổi rồi làm lại như vừa liên hệ, giữ giờ và việc cũ. Chỉ của chính
// u, trong ngày, và là lần gần nhất của khách; ngược lại → ErrResultLocked.
func (w Writer) Edit(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, in ResultInput, now time.Time) (Saved, error) {
	happy, err := happyOf(ctx, tx, in, now)
	if err != nil {
		return Saved{}, err
	}
	q := store.New(tx)
	old, err := q.GetCareResult(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Saved{}, ErrNotFound
	}
	if err != nil {
		return Saved{}, fmt.Errorf("đọc kết quả chăm sóc: %w", err)
	}
	if old.CreatedBy != u.UserID || old.CreatedAt.Before(dayStart(now, 0)) {
		return Saved{}, ErrResultLocked
	}
	root, err := customer.LockRoot(ctx, tx, old.CustomerID)
	if err != nil {
		return Saved{}, fmt.Errorf("khóa khách: %w", err)
	}
	// Đọc lại dưới khóa: hai lần sửa cùng lúc thì lần sau hoàn đúng bản của lần trước.
	if old, err = q.GetCareResult(ctx, id); err != nil {
		return Saved{}, fmt.Errorf("đọc lại kết quả chăm sóc: %w", err)
	}
	var b before
	if err := json.Unmarshal(old.Before, &b); err != nil {
		return Saved{}, fmt.Errorf("giải bản chụp của kết quả: %w", err)
	}
	ids := slices.Clone(b.Added)
	for _, t := range b.Tasks {
		ids = append(ids, t.ID)
	}
	g, err := lock(ctx, tx, root, ids)
	if err != nil {
		return Saved{}, err
	}
	latest, err := q.LatestCareResult(ctx, g.members)
	if err != nil {
		return Saved{}, fmt.Errorf("đọc kết quả gần nhất của khách: %w", err)
	}
	if latest != id {
		return Saved{}, ErrResultLocked
	}
	undo(g.tasks, b, now)
	if b.Flags != nil && in.Contact != Declined {
		if err := w.setFlags(ctx, tx, u, root, *b.Flags, in.RequestID, now); err != nil {
			return Saved{}, err
		}
	}
	if b.Flags != nil {
		g.root.DoNotContact, g.root.NoAds = b.Flags.DoNotContact, b.Flags.NoAds
	}
	if err := q.UpdateCareResult(ctx, store.UpdateCareResultParams{
		ID: id, Contact: in.Contact, Method: in.Method, ReasonID: text(in.ReasonID), Happy: boolOf(happy),
		CallbackAt: timeOf(in.CallbackAt), Note: text(in.Note),
	}); err != nil {
		return Saved{}, fmt.Errorf("sửa kết quả chăm sóc: %w", err)
	}
	return w.settle(ctx, tx, u, g, id, uuid.UUID(old.TaskID.Bytes), in, happy, "care_result.update", now)
}

// settle áp kết quả id lên các việc của khách đã khóa, giữ bản chụp để sửa được, bật cờ, ghi audit (không nội dung) và
// báo hiệu.
func (w Writer) settle(ctx context.Context, tx pgx.Tx, u identity.AuthUser, g group, id, task uuid.UUID, in ResultInput,
	happy *bool, action string, now time.Time,
) (Saved, error) {
	was := make(map[uuid.UUID]taskState, len(g.tasks))
	for k, t := range g.tasks {
		was[k] = *t
	}
	e := apply(g.tasks, task, id, in.Contact, in.CallbackAt, happy, now)
	dedupe(g.tasks, task, now)
	if err := g.save(ctx, tx); err != nil {
		return Saved{}, err
	}
	q := store.New(tx)
	b := before{Tasks: g.diff(was)}
	if e.Add != nil && !g.root.DoNotContact { // khách không muốn liên hệ: chỉ ghi lịch sử
		added, err := q.InsertCareTask(ctx, store.InsertCareTaskParams{
			CustomerID: g.root.ID, Kind: e.Add.Kind, OrderID: g.orders[task], Note: text(in.Note), DueAt: e.Add.DueAt,
			AllDay: e.Add.AllDay, LastResultID: db.NullUUID(&id), CreatedBy: db.NullUUID(&u.UserID), Now: now,
		})
		if err != nil {
			return Saved{}, fmt.Errorf("thêm việc sau kết quả: %w", err)
		}
		b.Added = append(b.Added, added)
	}
	if e.Decline {
		b.Flags = &flags{DoNotContact: g.root.DoNotContact, NoAds: g.root.NoAds}
		if err := w.setFlags(ctx, tx, u, g.root.ID, flags{DoNotContact: true, NoAds: true}, in.RequestID, now); err != nil {
			return Saved{}, err
		}
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return Saved{}, fmt.Errorf("mã hóa bản chụp của kết quả: %w", err)
	}
	if err := q.SetCareResultBefore(ctx, store.SetCareResultBeforeParams{Before: raw, ID: id}); err != nil {
		return Saved{}, fmt.Errorf("ghi bản chụp của kết quả: %w", err)
	}
	after := map[string]any{"customer_id": g.root.ID.String(), "contact": in.Contact, "method": in.Method}
	if task != uuid.Nil {
		after["task_id"] = task.String()
	}
	if in.ReasonID != "" {
		after["reason_id"] = in.ReasonID
	}
	if in.Note != "" {
		after["note"] = true
	}
	if err := audit(ctx, tx, u, action, "care_result", id.String(), in.RequestID, after, now); err != nil {
		return Saved{}, err
	}
	if err := signal(ctx, tx, w.Bus, u.TenantID, g.root.ID); err != nil {
		return Saved{}, err
	}
	return saved(ctx, tx, id, g.orders[task])
}

func saved(ctx context.Context, tx pgx.Tx, id uuid.UUID, orderID pgtype.UUID) (Saved, error) {
	list, err := resultsByID(ctx, tx, []uuid.UUID{id})
	if err != nil {
		return Saved{}, err
	}
	r := list[id]
	if r == nil {
		return Saved{}, ErrNotFound
	}
	r.Editable = true
	out := Saved{Result: *r}
	if orderID.Valid && slices.Contains([]string{reasonTooTight, reasonDefective, reasonReturn}, r.ReasonID) {
		orders, err := ordersOf(ctx, store.New(tx), []uuid.UUID{orderID.Bytes})
		if err != nil {
			return Saved{}, err
		}
		o := orders[orderID.Bytes]
		out.AskReturn = o != nil && !o.Returned
	}
	return out, nil
}

// happyOf kiểm kết quả vừa nhập và trả khách có hài lòng không; nil khi không gặp được khách.
func happyOf(ctx context.Context, tx pgx.Tx, in ResultInput, now time.Time) (*bool, error) {
	if err := in.check(now); err != nil {
		return nil, err
	}
	if in.ReasonID == "" {
		return nil, nil //nolint:nilnil // không gặp được khách thì không có phản hồi
	}
	reasons, err := ListReasons(ctx, tx)
	if err != nil {
		return nil, err
	}
	r := reasonByID(reasons, in.ReasonID)
	if r == nil {
		return nil, ErrInvalidInput
	}
	return &r.Happy, nil
}

func boolOf(v *bool) pgtype.Bool { return pgtype.Bool{Bool: v != nil && *v, Valid: v != nil} }

func (w Writer) setFlags(ctx context.Context, tx pgx.Tx, u identity.AuthUser, root uuid.UUID, f flags, requestID string,
	now time.Time,
) error {
	a := customer.Actor{Type: customer.ActorStaff, ID: u.UserID, RequestID: requestID}
	if err := w.Customers.SetDoNotContact(ctx, tx, root, f.DoNotContact, a, now); err != nil {
		return fmt.Errorf("đặt cờ không liên hệ: %w", err)
	}
	if err := w.Customers.SetNoAds(ctx, tx, root, f.NoAds, a, now); err != nil {
		return fmt.Errorf("đặt cờ không nhận quảng cáo: %w", err)
	}
	return nil
}

// SetFlags đặt hai cờ của khách từ hồ sơ; bật Không liên hệ thì đóng mọi việc, bật Không nhận quảng cáo thì đóng việc
// mời mua. Người chỉ có customer.write không nhận danh sách việc.
func (w Writer) SetFlags(ctx context.Context, tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID, doNotContact, noAds bool,
	requestID string, now time.Time,
) (Profile, error) {
	g, err := lock(ctx, tx, customerID, nil)
	if err != nil {
		return Profile{}, err
	}
	for _, t := range g.tasks {
		switch {
		case doNotContact:
			t.finish(statusClosed, closeDoNotContact, now)
		case noAds && isSales(t.Kind):
			t.finish(statusClosed, "no_ads", now)
		}
	}
	if err := g.save(ctx, tx); err != nil {
		return Profile{}, err
	}
	if err := w.setFlags(ctx, tx, u, g.root.ID, flags{DoNotContact: doNotContact, NoAds: noAds}, requestID, now); err != nil {
		return Profile{}, err
	}
	if err := signal(ctx, tx, w.Bus, u.TenantID, g.root.ID); err != nil {
		return Profile{}, err
	}
	p, err := GetProfile(ctx, tx, u, g.root.ID, now)
	if err != nil {
		return Profile{}, err
	}
	if !identity.Can(u, permRead, nil) {
		p.OpenTasks = nil
	}
	return p, nil
}

func isSales(kind string) bool {
	return slices.Contains([]string{KindSecond, KindWinback, KindVIP, KindSell}, kind)
}

// TaskInput là yêu cầu thêm một việc; hạn là hết ngày DueDay (giờ Việt Nam).
type TaskInput struct {
	CustomerID      uuid.UUID
	Kind            string
	DueDay          time.Time
	Note, RequestID string
}

// CreateTask thêm một việc cho khách. Khách đang có việc cùng kịch bản → ErrTaskExists; đang bật Không liên hệ →
// ErrDoNotContact; việc mời mua mà khách không nhận quảng cáo → ErrNoAds.
func (w Writer) CreateTask(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in TaskInput, now time.Time) (Task, error) {
	due := time.Date(in.DueDay.Year(), in.DueDay.Month(), in.DueDay.Day(), 23, 59, 0, 0, vnZone())
	if !slices.Contains([]string{KindAsk, KindUnhappy, KindSell, KindOther}, in.Kind) || due.Before(dayStart(now, 0)) ||
		due.After(now.Add(maxAhead)) || utf8.RuneCountInString(in.Note) > maxNoteRunes || (in.Kind == KindOther && in.Note == "") {
		return Task{}, ErrInvalidInput
	}
	g, err := lock(ctx, tx, in.CustomerID, nil)
	if err != nil {
		return Task{}, err
	}
	switch {
	case g.root.DoNotContact:
		return Task{}, ErrDoNotContact
	case g.root.NoAds && isSales(in.Kind):
		return Task{}, ErrNoAds
	}
	for _, t := range g.tasks {
		if t.Kind == in.Kind && !slices.Contains([]string{KindSell, KindOther}, in.Kind) {
			return Task{}, ErrTaskExists
		}
	}
	id, err := store.New(tx).InsertCareTask(ctx, store.InsertCareTaskParams{
		CustomerID: g.root.ID, Kind: in.Kind, Note: text(in.Note), DueAt: due, AllDay: true, CreatedBy: db.NullUUID(&u.UserID), Now: now,
	})
	if errors.Is(err, pgx.ErrNoRows) { // lịch vừa sinh việc cùng loại
		return Task{}, ErrTaskExists
	}
	if err != nil {
		return Task{}, fmt.Errorf("thêm việc chăm sóc: %w", err)
	}
	if err := audit(ctx, tx, u, "care_task.create", "care_task", id.String(), in.RequestID, map[string]any{
		"customer_id": g.root.ID.String(), "kind": in.Kind, "due_at": due.UTC().Format(time.RFC3339), "note": in.Note != "",
	}, now); err != nil {
		return Task{}, err
	}
	if err := signal(ctx, tx, w.Bus, u.TenantID, g.root.ID); err != nil {
		return Task{}, err
	}
	list, err := cards(ctx, tx, u, []uuid.UUID{id}, now)
	if err != nil || len(list) == 0 {
		return Task{}, errors.Join(err, ErrNotFound)
	}
	return list[0], nil
}
