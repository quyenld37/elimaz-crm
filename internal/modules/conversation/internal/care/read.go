package care

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
)

const (
	defaultLimit = 50
	maxLimit     = 100
	recentLimit  = 3
	// chatWindow: khung chat còn nhắn được sau tin cuối của khách.
	chatWindow = 24 * time.Hour
	// staffDays: ô lọc người làm gồm người có ghi chăm sóc trong chừng này ngày.
	staffDays = 90
)

// Customer là khách (hồ sơ gốc) của một việc, một kết quả. Name, Phone là dữ liệu cá nhân.
type Customer struct {
	ID                            uuid.UUID
	Code, Name, Phone             string
	WrongPhone, Deleted           bool
	DoNotContact, NoAds           bool
	DeliveredCount, ReturnedCount int
}

// Order là đơn đã sinh ra việc. At: lúc giao, hay lúc hoàn khi Returned.
type Order struct {
	ID         uuid.UUID
	Code, Item string
	MoreItems  int
	At         time.Time
	Returned   bool
}

// Chat là hội thoại để nhắn khách. OpenUntil nil: đã hết khung nhắn.
type Chat struct {
	ID        uuid.UUID
	OpenUntil *time.Time
}

// Result là một lần chăm sóc đã ghi, hay một cuộc gọi ghi ở Hộp chat. Kind rỗng: không thuộc việc nào.
type Result struct {
	ID                   uuid.UUID
	Customer             Customer
	TaskID               *uuid.UUID
	Missed               int
	Kind, OrderCode      string
	Contact, Method      string
	ReasonID, ReasonName string
	Happy                *bool
	CallbackAt           *time.Time
	Note                 string
	ByID                 uuid.UUID
	ByName               string
	At                   time.Time
	Editable             bool
}

// Task là một việc trong danh sách. Last: kết quả gần nhất của việc, hay kết quả đã sinh ra nó.
type Task struct {
	ID       uuid.UUID
	Kind     string
	Customer Customer
	Order    *Order
	Note     string
	DueAt    time.Time
	AllDay   bool
	Missed   int
	Chat     *Chat
	Last     *Result
	Open     bool
}

// TaskFilter lọc danh sách việc. Kind, By, Q rỗng: không lọc. Cursor rỗng: trang đầu.
type TaskFilter struct {
	Kind, Q, Cursor string
	By              *uuid.UUID
	Limit           int
}

// TaskPage là một trang việc; Counts đếm trên cả danh sách đã lọc.
type TaskPage struct {
	Items      []Task
	Counts     Counts
	NextCursor string
}

// cursor giữ giờ của trang đầu, để việc không đổi nhóm giữa hai trang.
type cursor struct {
	Now  time.Time `json:"n"`
	Last sortKey   `json:"l"`
}

func (c cursor) encode() (string, error) {
	b, err := json.Marshal(c)
	if err != nil {
		return "", fmt.Errorf("mã hóa con trỏ việc: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func parseCursor(s string) (cursor, error) {
	var c cursor
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || json.Unmarshal(b, &c) != nil || c.Now.IsZero() {
		return cursor{}, ErrInvalidInput
	}
	return c, nil
}

func clamp(limit int) int { return min(cmp.Or(max(limit, 0), defaultLimit), maxLimit) }

// ListTasks trả một trang việc đang mở: quá hạn, hôm nay, bảy ngày tới; trong nhóm thì khách không hài lòng trước, rồi
// đơn hoàn, rồi hạn gần nhất.
func ListTasks(ctx context.Context, tx pgx.Tx, u identity.AuthUser, f TaskFilter, now time.Time) (TaskPage, error) {
	c := cursor{Now: now}
	if f.Cursor != "" {
		var err error
		if c, err = parseCursor(f.Cursor); err != nil {
			return TaskPage{}, err
		}
	}
	p := store.ListOpenCareTasksParams{
		Until: dayStart(c.Now, weekDays), Kind: text(f.Kind), WorkedBy: db.NullUUID(f.By), Roots: []uuid.UUID{}, Names: []string{},
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		s, err := customer.ResolveSearch(ctx, tx, q)
		if err != nil {
			return TaskPage{}, fmt.Errorf("tìm khách của việc: %w", err)
		}
		p.Searching, p.Roots, p.Names = true, orEmpty(s.Roots), orEmpty(s.NamePatterns)
	}
	rows, err := store.New(tx).ListOpenCareTasks(ctx, p)
	if err != nil {
		return TaskPage{}, fmt.Errorf("đọc việc chăm sóc: %w", err)
	}
	ids, counts, last := pickPage(rows, c, f.Cursor != "", clamp(f.Limit))
	out := TaskPage{Counts: counts}
	if last != nil {
		if out.NextCursor, err = (cursor{Now: c.Now, Last: *last}).encode(); err != nil {
			return TaskPage{}, err
		}
	}
	out.Items, err = cards(ctx, tx, u, ids, now)
	return out, err
}

func orEmpty[T any](v []T) []T { return append([]T{}, v...) }

// pickPage đếm ba nhóm trên mọi dòng và trả mã của trang sau c.Last (after); last khác nil khi còn trang nữa.
func pickPage(rows []store.ListOpenCareTasksRow, c cursor, after bool, limit int) ([]uuid.UUID, Counts, *sortKey) {
	keys := make([]sortKey, 0, len(rows))
	var n Counts
	for _, r := range rows {
		k := keyOf(r.ID, r.Kind, r.DueAt, c.Now)
		switch k.Group {
		case 0:
			n.Overdue++
		case 1:
			n.Today++
		case 2:
			n.Week++
		default:
			continue
		}
		if !after || compareKeys(k, c.Last) > 0 {
			keys = append(keys, k)
		}
	}
	slices.SortFunc(keys, compareKeys)
	var last *sortKey
	if len(keys) > limit {
		keys = keys[:limit]
		last = &keys[limit-1]
	}
	ids := make([]uuid.UUID, len(keys))
	for i, k := range keys {
		ids[i] = k.ID
	}
	return ids, n, last
}

// CountTasks đếm việc đang mở theo ba nhóm (số trên menu).
func CountTasks(ctx context.Context, tx pgx.Tx, now time.Time) (Counts, error) {
	rows, err := store.New(tx).ListOpenCareTasks(ctx, store.ListOpenCareTasksParams{
		Until: dayStart(now, 1), Roots: []uuid.UUID{}, Names: []string{},
	})
	if err != nil {
		return Counts{}, fmt.Errorf("đếm việc chăm sóc: %w", err)
	}
	_, n, _ := pickPage(rows, cursor{Now: now}, false, 1)
	return n, nil
}

// cards nạp việc ids, giữ thứ tự ids: khách, đơn (chỉ đơn được xem), hội thoại (chỉ Page được xem), kết quả gần nhất.
func cards(ctx context.Context, tx pgx.Tx, u identity.AuthUser, ids []uuid.UUID, now time.Time) ([]Task, error) {
	out := make([]Task, 0, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	q := store.New(tx)
	rows, err := q.CareTasksByID(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc việc chăm sóc: %w", err)
	}
	var roots, orderIDs, resultIDs []uuid.UUID
	byID := make(map[uuid.UUID]store.CareTasksByIDRow, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
		roots = append(roots, r.RootID)
		if r.OrderID.Valid {
			orderIDs = append(orderIDs, r.OrderID.Bytes)
		}
		if r.LastResultID.Valid {
			resultIDs = append(resultIDs, r.LastResultID.Bytes)
		}
	}
	people, err := customersOf(ctx, q, roots)
	if err != nil {
		return nil, err
	}
	orders, err := ordersOf(ctx, q, orderIDs)
	if err != nil {
		return nil, err
	}
	chats, err := chatsOf(ctx, q, u, roots, now)
	if err != nil {
		return nil, err
	}
	last, err := resultsByID(ctx, tx, resultIDs)
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		r, ok := byID[id]
		if !ok {
			continue
		}
		out = append(out, Task{
			ID: r.ID, Kind: r.Kind, Customer: people[r.RootID], Order: orders[r.OrderID.Bytes], Note: r.Note.String,
			DueAt: r.DueAt, AllDay: r.AllDay, Missed: int(r.Missed), Chat: chats[r.RootID], Last: last[r.LastResultID.Bytes],
			Open: r.Status == statusOpen,
		})
	}
	return out, nil
}

func customersOf(ctx context.Context, q *store.Queries, ids []uuid.UUID) (map[uuid.UUID]Customer, error) {
	out := make(map[uuid.UUID]Customer, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := q.CareCustomers(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc khách của việc chăm sóc: %w", err)
	}
	for _, r := range rows {
		out[r.ID] = Customer{
			ID: r.ID, Code: r.Code, Name: r.FullName, Phone: r.Phone, WrongPhone: r.WrongPhone && r.Phone != "", Deleted: r.Deleted,
			DoNotContact: r.DoNotContact, NoAds: r.NoAds, DeliveredCount: int(r.DeliveredCount), ReturnedCount: int(r.ReturnedCount),
		}
	}
	return out, nil
}

func ordersOf(ctx context.Context, q *store.Queries, ids []uuid.UUID) (map[uuid.UUID]*Order, error) {
	out := make(map[uuid.UUID]*Order, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := q.CareOrders(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của việc chăm sóc: %w", err)
	}
	for _, r := range rows {
		out[r.ID] = &Order{ID: r.ID, Code: r.Code, Item: r.Item, MoreItems: int(r.MoreItems), At: r.At, Returned: r.Returned}
	}
	return out, nil
}

// Chats trả hội thoại để nhắn của các khách gốc roots, theo mã khách gốc: hội thoại hộp thư khách nhắn gần nhất trên các
// Page u được đọc. Khách không có hội thoại nào như vậy thì không có trong kết quả.
func Chats(ctx context.Context, tx pgx.Tx, u identity.AuthUser, roots []uuid.UUID, now time.Time) (map[uuid.UUID]*Chat, error) {
	return chatsOf(ctx, store.New(tx), u, roots, now)
}

func chatsOf(ctx context.Context, q *store.Queries, u identity.AuthUser, roots []uuid.UUID, now time.Time,
) (map[uuid.UUID]*Chat, error) {
	all, pages := access.VisiblePages(u)
	rows, err := q.CareChats(ctx, store.CareChatsParams{Roots: roots, AllPages: all, Pages: orEmpty(pages)})
	if err != nil {
		return nil, fmt.Errorf("đọc hội thoại của việc chăm sóc: %w", err)
	}
	out := make(map[uuid.UUID]*Chat, len(rows))
	for _, r := range rows {
		until := r.LastCustomerMessageAt.Time.Add(chatWindow)
		out[r.RootID] = &Chat{
			ID: r.ID, OpenUntil: ptr(until, r.LastCustomerMessageAt.Valid && !r.BlockedByUser && until.After(now)),
		}
	}
	return out, nil
}

// resultsByID nạp các kết quả theo mã (không tính Editable: chỉ lịch sử cần).
func resultsByID(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]*Result, error) {
	out := make(map[uuid.UUID]*Result, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CareResultsByID(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc kết quả chăm sóc: %w", err)
	}
	same := make([]store.ListCareHistoryRow, len(rows))
	for i, r := range rows {
		same[i] = store.ListCareHistoryRow(r)
	}
	list, err := results(ctx, tx, same)
	if err != nil {
		return nil, err
	}
	for i := range list {
		out[list[i].ID] = &list[i]
	}
	return out, nil
}

// results đổi các dòng sang Result, nạp khách, tên người làm, tên phản hồi.
func results(ctx context.Context, tx pgx.Tx, rows []store.ListCareHistoryRow) ([]Result, error) {
	out := make([]Result, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	q := store.New(tx)
	var roots, staff []uuid.UUID
	for _, r := range rows {
		roots, staff = append(roots, r.RootID), append(staff, r.CreatedBy)
	}
	people, err := customersOf(ctx, q, roots)
	if err != nil {
		return nil, err
	}
	names, err := q.CareNames(ctx, staff)
	if err != nil {
		return nil, fmt.Errorf("đọc tên người chăm sóc: %w", err)
	}
	nameOf := make(map[uuid.UUID]string, len(names))
	for _, n := range names {
		nameOf[n.ID] = n.DisplayName
	}
	reasons, err := ListReasons(ctx, tx)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		res := Result{
			ID: r.ID, Customer: people[r.RootID], TaskID: ptr(uuid.UUID(r.TaskID.Bytes), r.TaskID.Valid), Missed: int(r.Missed),
			Kind: r.Kind.String, OrderCode: r.OrderCode.String, Contact: r.Contact, Method: r.Method, ReasonID: r.ReasonID.String,
			Happy: ptr(r.Happy.Bool, r.Happy.Valid), CallbackAt: ptr(r.CallbackAt.Time, r.CallbackAt.Valid), Note: r.Note.String,
			ByID: r.CreatedBy, ByName: nameOf[r.CreatedBy], At: r.CreatedAt, Editable: r.Editable,
		}
		if reason := reasonByID(reasons, res.ReasonID); reason != nil {
			res.ReasonName = reason.Name
		}
		out = append(out, res)
	}
	return out, nil
}

// HistoryFilter lọc lịch sử chăm sóc; trường rỗng: không lọc. Q: SĐT, đuôi SĐT hay tên khách.
type HistoryFilter struct {
	CustomerID                         *uuid.UUID
	Code, Q, Contact, Method, ReasonID string
	From, To                           *time.Time
	After                              *customer.ListCursor
	Limit                              int
}

// ListHistory trả một trang lần chăm sóc và cuộc gọi ở Hộp chat, mới nhất trước; con trỏ nil khi hết.
func ListHistory(ctx context.Context, tx pgx.Tx, u identity.AuthUser, f HistoryFilter, now time.Time,
) ([]Result, *customer.ListCursor, error) {
	limit := clamp(f.Limit)
	p := store.ListCareHistoryParams{
		ViewerID: u.UserID, Today: dayStart(now, 0), BeforeAt: time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC), BeforeID: uuid.Max,
		Code: text(strings.ToUpper(strings.TrimSpace(f.Code))), Roots: []uuid.UUID{}, Names: []string{}, Contact: text(f.Contact),
		Method: text(f.Method), ReasonID: text(f.ReasonID), CreatedFrom: timeOf(f.From), CreatedTo: timeOf(f.To),
		Lim: int32(limit + 1), //nolint:gosec // clamp giữ trong 1–100
	}
	if f.After != nil {
		p.BeforeAt, p.BeforeID = f.After.CreatedAt, f.After.ID
	}
	p.AllPages, p.Pages = access.VisiblePages(u)
	p.Pages = orEmpty(p.Pages)
	if f.CustomerID != nil {
		root, err := customer.RootOf(ctx, tx, *f.CustomerID)
		if err != nil {
			return nil, nil, fmt.Errorf("đọc khách của lịch sử chăm sóc: %w", err)
		}
		p.RootID = pgtype.UUID{Bytes: root, Valid: true}
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		s, err := customer.ResolveSearch(ctx, tx, q)
		if err != nil {
			return nil, nil, fmt.Errorf("tìm khách của lịch sử chăm sóc: %w", err)
		}
		p.Searching, p.Roots, p.Names = true, orEmpty(s.Roots), orEmpty(s.NamePatterns)
	}
	rows, err := store.New(tx).ListCareHistory(ctx, p)
	if err != nil {
		return nil, nil, fmt.Errorf("đọc lịch sử chăm sóc: %w", err)
	}
	out, err := results(ctx, tx, rows[:min(limit, len(rows))])
	if err != nil || len(rows) <= limit {
		return out, nil, err
	}
	last := rows[limit-1]
	return out, &customer.ListCursor{CreatedAt: last.CreatedAt, ID: last.ID}, nil
}

// TaskDetail là một việc trong popup làm việc.
type TaskDetail struct {
	Task
	Hint      string
	Recent    []Result
	Viewers   []string
	OtherOpen int
}

// GetTask trả một việc kèm gợi ý, ba lần chăm sóc gần nhất và người khác đang mở. Không có, hay khách đã xóa →
// ErrNotFound. Việc máy đã đóng không kèm Last: lần liên hệ cũ không phải lý do việc xong.
func GetTask(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, now time.Time) (TaskDetail, error) {
	list, err := cards(ctx, tx, u, []uuid.UUID{id}, now)
	if err != nil {
		return TaskDetail{}, err
	}
	if len(list) == 0 || list[0].Customer.Deleted {
		return TaskDetail{}, ErrNotFound
	}
	out := TaskDetail{Task: list[0]}
	q := store.New(tx)
	row, err := q.CareTasksByID(ctx, []uuid.UUID{id})
	if err != nil {
		return TaskDetail{}, fmt.Errorf("đọc việc chăm sóc: %w", err)
	}
	if len(row) == 1 && row[0].Status == statusClosed {
		out.Last = nil
	}
	c, _, err := loadConfig(ctx, tx)
	if err != nil {
		return TaskDetail{}, err
	}
	out.Hint = c.hint(out.Kind)
	if out.Recent, _, err = ListHistory(ctx, tx, u, HistoryFilter{CustomerID: &out.Customer.ID, Limit: recentLimit}, now); err != nil {
		return TaskDetail{}, err
	}
	if out.Viewers, err = q.ListCareViewers(ctx, store.ListCareViewersParams{TaskID: id, ViewerID: u.UserID, Now: now}); err != nil {
		return TaskDetail{}, fmt.Errorf("đọc người đang mở việc: %w", err)
	}
	open, err := q.OpenCareTasksOf(ctx, out.Customer.ID)
	if err != nil {
		return TaskDetail{}, fmt.Errorf("đọc việc khác của khách: %w", err)
	}
	for _, o := range open {
		if o != id {
			out.OtherOpen++
		}
	}
	return out, nil
}

// viewerTTL: hạn của một nhịp "đang mở việc"; màn gửi lại mỗi 30 giây.
const viewerTTL = 75 * time.Second

// TouchTask ghi u đang mở việc id.
func TouchTask(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, now time.Time) error {
	q := store.New(tx)
	rows, err := q.CareTasksByID(ctx, []uuid.UUID{id})
	if err != nil {
		return fmt.Errorf("đọc việc chăm sóc: %w", err)
	}
	if len(rows) == 0 {
		return ErrNotFound
	}
	if err := q.TouchCareViewer(ctx, store.TouchCareViewerParams{TaskID: id, UserID: u.UserID, ExpiresAt: now.Add(viewerTTL)}); err != nil {
		return fmt.Errorf("ghi người đang mở việc: %w", err)
	}
	return nil
}

// Staff là một người có ghi chăm sóc.
type Staff struct {
	ID   uuid.UUID
	Name string
}

// ListStaff trả người có ghi chăm sóc trong 90 ngày qua.
func ListStaff(ctx context.Context, tx pgx.Tx, now time.Time) ([]Staff, error) {
	rows, err := store.New(tx).CareStaff(ctx, now.AddDate(0, 0, -staffDays))
	if err != nil {
		return nil, fmt.Errorf("đọc người chăm sóc: %w", err)
	}
	out := make([]Staff, len(rows))
	for i, r := range rows {
		out[i] = Staff{ID: r.ID, Name: r.DisplayName}
	}
	return out, nil
}

// Profile là phần chăm sóc trong hồ sơ khách.
type Profile struct {
	Customer  Customer
	OpenTasks []Task
}

// GetProfile trả cờ, SĐT sai và các việc đang mở của khách; không có khách → customer.ErrNotFound.
func GetProfile(ctx context.Context, tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID, now time.Time) (Profile, error) {
	root, err := customer.RootOf(ctx, tx, customerID)
	if err != nil {
		return Profile{}, fmt.Errorf("đọc khách: %w", err)
	}
	q := store.New(tx)
	people, err := customersOf(ctx, q, []uuid.UUID{root})
	if err != nil {
		return Profile{}, err
	}
	ids, err := q.OpenCareTasksOf(ctx, root)
	if err != nil {
		return Profile{}, fmt.Errorf("đọc việc đang mở của khách: %w", err)
	}
	tasks, err := cards(ctx, tx, u, ids, now)
	if err != nil {
		return Profile{}, err
	}
	return Profile{Customer: people[root], OpenTasks: tasks}, nil
}
