package query

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/assign"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

const (
	// permCustomerRead: người có quyền này mới thấy SĐT, chỉ số và gợi ý gộp trên thẻ khách.
	permCustomerRead identity.Permission = "customer.read"
	// permOrderRead: người có quyền này mới thấy các khối đơn trên thẻ khách.
	permOrderRead identity.Permission = "order.read"
)

const (
	recentOrders = 5
	// maxOpenOrders: số đơn tối đa của khối chưa xác nhận và khối đơn nháp.
	maxOpenOrders = 20
)

// CardOrder là một đơn trên thẻ khách (số tiền đọc nguyên từ ord.orders_v, int64 đồng).
type CardOrder struct {
	ID             uuid.UUID
	Code, Status   string
	GrandTotal     int64
	CreatedAt      time.Time
	DraftExpiresAt *time.Time
	Version        int64
	// Label: nhãn gộp, chỉ có ở UnconfirmedOrders.
	Label orderview.LabelKey
}

// Card là thẻ khách cạnh khung chat: hồ sơ gốc và chỉ số nguyên của customer.Get (không tính lại, C3), nguồn tên, cờ
// không liên hệ, SĐT của nhóm và gợi ý gộp, đơn chưa xác nhận, đơn gần đây (không lặp đơn chưa xác nhận) và đơn nháp
// của mọi hồ sơ cùng gốc. Người xem thiếu customer.read: không SĐT, không gợi ý, chỉ số bằng 0; thiếu order.read: ba
// khối đơn rỗng.
type Card struct {
	Customer          customer.Customer
	NameSource        string
	DoNotContact      bool
	Phones            []logging.Phone
	UnconfirmedOrders []CardOrder
	RecentOrders      []CardOrder
	OpenDrafts        []CardOrder
	MergeSuggestion   *uuid.UUID
}

// ConversationRef trả Page, khách, loại, bài viết của hội thoại id khi u có conversation.read trên Page; không có → ErrNotFound.
func ConversationRef(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID,
) (store.GetOrderContextRowRow, error) {
	r, err := store.New(tx).GetOrderContextRow(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, access.ErrNotFound
	}
	if err != nil {
		return r, fmt.Errorf("đọc hội thoại: %w", err)
	}
	if err := access.Require(u, assign.PermRead, r.ChannelAccountID); err != nil {
		return r, err //nolint:wrapcheck // sentinel của module (404)
	}
	return r, nil
}

// CustomerCard trả thẻ khách của hội thoại id (cần conversation.read trên Page của hội thoại).
func CustomerCard(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID) (Card, error) {
	conv, err := ConversationRef(ctx, tx, u, id)
	if err != nil {
		return Card{}, err
	}
	prof, err := customer.Get(ctx, tx, conv.CustomerID)
	if err != nil {
		return Card{}, fmt.Errorf("đọc hồ sơ khách: %w", err)
	}
	dnc, err := customer.IsDoNotContact(ctx, tx, conv.CustomerID)
	if err != nil {
		return Card{}, fmt.Errorf("đọc cờ không liên hệ: %w", err)
	}
	q := store.New(tx)
	source, err := q.CustomerNameSource(ctx, prof.ID)
	if err != nil {
		return Card{}, fmt.Errorf("đọc nguồn tên khách: %w", err)
	}
	c := Card{Customer: prof.Customer, NameSource: source, DoNotContact: dnc}
	if identity.Can(u, permOrderRead, nil) {
		if err := c.readOrders(ctx, q, prof.MemberIDs); err != nil {
			return Card{}, err
		}
	}
	if !identity.Can(u, permCustomerRead, nil) {
		c.Customer.Stats = customer.Stats{}
		return c, nil
	}
	c.Phones = []logging.Phone{}
	for _, idn := range prof.Identities {
		if idn.Kind == customer.IdentityPhone {
			c.Phones = append(c.Phones, logging.Phone(idn.Value))
		}
	}
	cands, err := customer.MergeCandidates(ctx, tx, prof.ID)
	if err != nil {
		return Card{}, fmt.Errorf("đọc gợi ý gộp khách: %w", err)
	}
	if len(cands) > 0 {
		c.MergeSuggestion = &cands[0].RootID
	}
	return c, nil
}

// readOrders điền ba khối đơn của thẻ cho các hồ sơ members.
func (c *Card) readOrders(ctx context.Context, q *store.Queries, members []uuid.UUID) error {
	open, err := q.GroupUnconfirmedOrders(ctx, store.GroupUnconfirmedOrdersParams{Members: members, Lim: maxOpenOrders})
	if err != nil {
		return fmt.Errorf("đọc đơn chưa xác nhận của khách: %w", err)
	}
	c.UnconfirmedOrders = make([]CardOrder, 0, len(open))
	// Khác nil kể cả khi rỗng: <> ALL(NULL) sẽ loại mọi đơn.
	skip := make([]uuid.UUID, 0, len(open))
	for _, r := range open {
		c.UnconfirmedOrders = append(c.UnconfirmedOrders, CardOrder{
			ID: r.ID, Code: r.Code, Status: r.Status, GrandTotal: r.GrandTotal, CreatedAt: r.CreatedAt, Version: r.Version,
			Label: orderview.Label(orderview.Axes{Status: r.Status, PendingReason: r.PendingReason}),
		})
		skip = append(skip, r.ID)
	}
	recent, err := q.RecentGroupOrders(ctx, store.RecentGroupOrdersParams{Members: members, Skip: skip, Lim: recentOrders})
	if err != nil {
		return fmt.Errorf("đọc đơn gần đây của khách: %w", err)
	}
	c.RecentOrders = cardOrders(recent)
	drafts, err := q.GroupDraftOrders(ctx, store.GroupDraftOrdersParams{Members: members, Lim: maxOpenOrders})
	if err != nil {
		return fmt.Errorf("đọc đơn nháp của khách: %w", err)
	}
	rows := make([]store.RecentGroupOrdersRow, 0, len(drafts))
	for _, r := range drafts {
		rows = append(rows, store.RecentGroupOrdersRow(r))
	}
	c.OpenDrafts = cardOrders(rows)
	return nil
}

func cardOrders(rows []store.RecentGroupOrdersRow) []CardOrder {
	out := make([]CardOrder, 0, len(rows))
	for _, r := range rows {
		out = append(out, CardOrder{
			ID: r.ID, Code: r.Code, Status: r.Status, GrandTotal: r.GrandTotal, CreatedAt: r.CreatedAt,
			DraftExpiresAt: assign.OptTime(r.DraftExpiresAt), Version: r.Version,
		})
	}
	return out
}
