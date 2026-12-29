package care

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Trạng thái của một lần chờ hàng, suy ra từ việc báo khách.
const (
	WaitArrived = "arrived"
	WaitWaiting = "waiting"
	WaitTold    = "told"
	WaitBought  = "bought"
)

// waitStates là các trạng thái theo thứ tự hiện (rank của câu ListCareWaits).
func waitStates() []string { return []string{WaitArrived, WaitWaiting, WaitTold, WaitBought} }

// Wait là một khách đang chờ một món. Item, SKU chụp lúc ghi.
type Wait struct {
	ID        uuid.UUID
	Customer  Customer
	VariantID uuid.UUID
	Item, SKU string
	AskedAt   time.Time
	Status    string
}

// WaitFilter lọc danh sách. Status, Q rỗng: không lọc. Cursor rỗng: trang đầu.
type WaitFilter struct {
	Status, Q, Cursor string
	Limit             int
}

// WaitInput là yêu cầu ghi khách chờ một món.
type WaitInput struct {
	CustomerID, VariantID uuid.UUID
	Item, SKU, RequestID  string
}

type waitCursor struct {
	Rank int32     `json:"r"`
	At   time.Time `json:"a"`
	ID   uuid.UUID `json:"i"`
}

// itemPatterns đổi q thành mẫu LIKE trên item_search: món phải có đủ các từ.
func itemPatterns(q string) []string {
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	out := []string{}
	for _, w := range strings.Fields(textnorm.Fold(q)) {
		out = append(out, "%"+escape.Replace(w)+"%")
	}
	return out
}

// ListWaits trả một trang khách chờ hàng, và con trỏ trang sau (rỗng khi hết).
func ListWaits(ctx context.Context, tx pgx.Tx, f WaitFilter) ([]Wait, string, error) {
	limit := clamp(f.Limit)
	p := store.ListCareWaitsParams{
		AfterRank: -1, Lim: int32(limit) + 1, //nolint:gosec // clamp giữ dưới 100
		Roots: []uuid.UUID{}, Names: []string{}, Items: []string{},
	}
	if f.Status != "" {
		i := slices.Index(waitStates(), f.Status)
		if i < 0 {
			return nil, "", ErrInvalidInput
		}
		p.Rank = pgtype.Int4{Int32: int32(i), Valid: true} //nolint:gosec // bốn trạng thái
	}
	if f.Cursor != "" {
		var c waitCursor
		b, err := base64.RawURLEncoding.DecodeString(f.Cursor)
		if err != nil || json.Unmarshal(b, &c) != nil {
			return nil, "", ErrInvalidInput
		}
		p.AfterRank, p.AfterAt, p.AfterID = c.Rank, c.At, c.ID
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		s, err := customer.ResolveSearch(ctx, tx, q)
		if err != nil {
			return nil, "", fmt.Errorf("tìm khách chờ hàng: %w", err)
		}
		p.Searching, p.Roots, p.Names, p.Items = true, orEmpty(s.Roots), orEmpty(s.NamePatterns), itemPatterns(q)
	}
	rows, err := store.New(tx).ListCareWaits(ctx, p)
	if err != nil {
		return nil, "", fmt.Errorf("đọc khách chờ hàng: %w", err)
	}
	next := ""
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[limit-1]
		b, err := json.Marshal(waitCursor{Rank: last.Rank, At: last.CreatedAt, ID: last.ID})
		if err != nil {
			return nil, "", fmt.Errorf("mã hóa con trỏ chờ hàng: %w", err)
		}
		next = base64.RawURLEncoding.EncodeToString(b)
	}
	out, err := waitsOf(ctx, tx, rows)
	return out, next, err
}

func waitsOf(ctx context.Context, tx pgx.Tx, rows []store.ListCareWaitsRow) ([]Wait, error) {
	roots := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		roots[i] = r.RootID
	}
	people, err := customersOf(ctx, store.New(tx), roots)
	if err != nil {
		return nil, err
	}
	out := make([]Wait, len(rows))
	for i, r := range rows {
		out[i] = Wait{
			ID: r.ID, Customer: people[r.RootID], VariantID: r.VariantID, Item: r.Item, SKU: r.Sku, AskedAt: r.CreatedAt,
			Status: waitStates()[r.Rank],
		}
	}
	return out, nil
}

// CreateWait ghi khách chờ một món. Khách đang chờ đúng món đó → ErrWaitExists; không muốn liên hệ → ErrDoNotContact.
func (w Writer) CreateWait(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in WaitInput, now time.Time) (Wait, error) {
	if in.VariantID == uuid.Nil || in.Item == "" {
		return Wait{}, ErrInvalidInput
	}
	root, err := customer.LockRoot(ctx, tx, in.CustomerID)
	if err != nil {
		return Wait{}, fmt.Errorf("khóa khách: %w", err)
	}
	q := store.New(tx)
	people, err := customersOf(ctx, q, []uuid.UUID{root})
	if err != nil {
		return Wait{}, err
	}
	c, ok := people[root]
	switch {
	case !ok || c.Deleted:
		return Wait{}, customer.ErrNotFound
	case c.DoNotContact:
		return Wait{}, ErrDoNotContact
	}
	members, err := customer.GroupMembers(ctx, tx, root)
	if err != nil {
		return Wait{}, fmt.Errorf("đọc nhóm khách: %w", err)
	}
	twice, err := q.HasOpenCareWait(ctx, store.HasOpenCareWaitParams{Members: members, VariantID: in.VariantID})
	if err != nil {
		return Wait{}, fmt.Errorf("kiểm khách đang chờ món: %w", err)
	}
	if twice {
		return Wait{}, ErrWaitExists
	}
	id, err := q.InsertCareWait(ctx, store.InsertCareWaitParams{
		CustomerID: root, VariantID: in.VariantID, Item: in.Item, Sku: in.SKU, ItemSearch: textnorm.Fold(in.Item + " " + in.SKU),
		CreatedBy: u.UserID, Now: now,
	})
	if err != nil {
		return Wait{}, fmt.Errorf("ghi khách chờ hàng: %w", err)
	}
	if err := audit(ctx, tx, u, "care_wait.create", "care_wait", id.String(), in.RequestID, map[string]any{
		"customer_id": root.String(), "variant_id": in.VariantID.String(),
	}, now); err != nil {
		return Wait{}, err
	}
	return Wait{
		ID: id, Customer: c, VariantID: in.VariantID, Item: in.Item, SKU: in.SKU, AskedAt: now, Status: WaitWaiting,
	}, signal(ctx, tx, w.Bus, u.TenantID, root)
}

// CancelWait bỏ một lần chờ, đóng luôn việc báo khách chưa làm. Khách đã mua → ErrTaskDone.
func (w Writer) CancelWait(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, requestID string, now time.Time) error {
	q := store.New(tx)
	r, err := q.LockCareWait(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("khóa lần chờ hàng: %w", err)
	}
	if r.Bought {
		return ErrTaskDone
	}
	if r.TaskID.Valid {
		if err := q.CloseCareWaitTask(ctx, store.CloseCareWaitTaskParams{ID: r.TaskID.Bytes, Now: now}); err != nil {
			return fmt.Errorf("đóng việc báo hàng về: %w", err)
		}
	}
	if err := q.DeleteCareWait(ctx, id); err != nil {
		return fmt.Errorf("bỏ lần chờ hàng: %w", err)
	}
	if err := audit(ctx, tx, u, "care_wait.cancel", "care_wait", id.String(), requestID,
		map[string]any{"customer_id": r.RootID.String()}, now); err != nil {
		return err
	}
	return signal(ctx, tx, w.Bus, u.TenantID, r.RootID)
}

// restock là tồn vừa đọc của các món đang có khách chờ.
type restock struct {
	ids       []uuid.UUID
	available []int64
}

// notifyWaits ghi khách đã mua, rồi thêm việc báo khách cho món đã về; trả số việc đã thêm và tồn đã đọc.
func notifyWaits(ctx context.Context, tx pgx.Tx, stock Stock, now time.Time) (int64, restock, error) {
	out := restock{ids: []uuid.UUID{}, available: []int64{}}
	if stock == nil {
		return 0, out, nil
	}
	q := store.New(tx)
	if _, err := q.MarkBoughtCareWaits(ctx, now); err != nil {
		return 0, out, fmt.Errorf("ghi khách chờ đã mua: %w", err)
	}
	if _, err := q.ReleaseCareWaits(ctx); err != nil {
		return 0, out, fmt.Errorf("trả khách về hàng chờ: %w", err)
	}
	ids, err := q.PendingCareWaitVariants(ctx)
	if err != nil {
		return 0, out, fmt.Errorf("đọc món có khách chờ: %w", err)
	}
	if len(ids) == 0 {
		return 0, out, nil
	}
	have, err := stock(ctx, tx, ids)
	if err != nil {
		return 0, out, fmt.Errorf("đọc tồn của món có khách chờ: %w", err)
	}
	for _, id := range ids {
		out.ids, out.available = append(out.ids, id), append(out.available, have[id])
	}
	n, err := q.NotifyCareWaits(ctx, store.NotifyCareWaitsParams{
		Variants: out.ids, Available: out.available, DueAt: dayEnd(now, 0), Now: now,
	})
	if err != nil {
		return 0, out, fmt.Errorf("thêm việc báo hàng về: %w", err)
	}
	return n, out, nil
}
