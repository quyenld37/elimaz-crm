package invoice

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Danh sách, số trên tab và chi tiết hóa đơn (plan hoa-don-dien-tu-may-chu, PR HD-3). Mọi câu đọc lọc theo phạm vi xem
// đơn của người gọi (ord.order_visible, PQ-5): hóa đơn của đơn không được xem coi như không có.

// Invoice là một hóa đơn. Buyer là dữ liệu cá nhân. Number, TaxAuthCode, IssuedAt có từ khi phát hành (HD-4);
// OriginRef, OriginNumber là hóa đơn gốc của hóa đơn điều chỉnh (HD-5). Events chỉ GetInvoice điền.
type Invoice struct {
	ID, OrderID                   uuid.UUID
	Ref, OrderCode, Channel, Kind string
	Status, Action, Reason        string
	ErrorText, PayMethod          string
	Buyer                         Buyer
	Total, Version                int64
	SoldAt, CreatedAt, UpdatedAt  time.Time
	Number, TaxAuthCode           string
	IssuedAt                      *time.Time
	OriginRef, OriginNumber       string
	Lines                         []Line
	Events                        []Event
}

// Event là một dòng lịch sử của hóa đơn. By nil: máy tự làm; ByName rỗng khi không có tên.
type Event struct {
	At     time.Time
	Kind   string
	By     *uuid.UUID
	ByName string
}

// AuditFields là phần trước/sau của dòng audit: không tên, SĐT, địa chỉ, mã số thuế người mua.
func (i Invoice) AuditFields() map[string]any {
	return map[string]any{"ref": i.Ref, "status": i.Status, "reason": i.Reason, "total": i.Total, "version": i.Version}
}

// Filter lọc danh sách hóa đơn; ô rỗng hay nil: không lọc. Status là tab. Ref, Number khớp theo tiền tố. Ba
// khoảng ngày là [From, To). Cursor: mã hóa đơn cuối của trang trước. Limit 0 → 50, còn lại kẹp vào 1..MaxPage.
type Filter struct {
	Status, Ref, Number, Action string
	Reasons                     []string
	SoldFrom, SoldTo            *time.Time
	CreatedFrom, CreatedTo      *time.Time
	IssuedFrom, IssuedTo        *time.Time
	Cursor                      *uuid.UUID
	Limit                       int
	orderID                     *uuid.UUID
	ids                         []uuid.UUID
}

// ListInvoices trả một trang hóa đơn kèm dòng hàng, mới trước; next khác nil khi còn trang sau.
func ListInvoices(ctx context.Context, tx pgx.Tx, f Filter) (items []Invoice, next *uuid.UUID, err error) {
	limit := pageLimit(f.Limit)
	q := store.New(tx)
	reasons := f.Reasons
	if len(reasons) == 0 {
		reasons = nil
	}
	rows, err := q.ListInvoices(ctx, store.ListInvoicesParams{
		Ids: f.ids, OrderID: f.orderID, Status: f.Status, Ref: likePattern(f.Ref), Number: likePattern(f.Number),
		Action: f.Action, Reasons: reasons, SoldFrom: f.SoldFrom, SoldTo: f.SoldTo, CreatedFrom: f.CreatedFrom,
		CreatedTo: f.CreatedTo, IssuedFrom: f.IssuedFrom, IssuedTo: f.IssuedTo, Cursor: f.Cursor,
		Lim: int32(limit + 1), //nolint:gosec // G115: limit ≤ MaxPage
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc hóa đơn: %w", err)
	}
	if len(rows) > limit {
		rows = rows[:limit]
		next = &rows[limit-1].ID
	}
	items = make([]Invoice, 0, len(rows))
	ids := make([]uuid.UUID, 0, len(rows))
	at := make(map[uuid.UUID]int, len(rows))
	for i, r := range rows {
		items = append(items, invoiceOf(r))
		ids = append(ids, r.ID)
		at[r.ID] = i
	}
	lines, err := q.ListInvoiceLines(ctx, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("đọc dòng hóa đơn: %w", err)
	}
	for _, l := range lines {
		inv := &items[at[l.InvoiceID]]
		inv.Lines = append(inv.Lines, lineOf(l))
	}
	return items, next, nil
}

// Counts là số hóa đơn theo trạng thái, cho số trên tab.
type Counts struct {
	Todo, Draft, Issuing, Issued, Skipped int64
}

// CountInvoices trả số hóa đơn theo trạng thái.
func CountInvoices(ctx context.Context, tx pgx.Tx) (Counts, error) {
	r, err := store.New(tx).CountInvoices(ctx)
	if err != nil {
		return Counts{}, fmt.Errorf("đếm hóa đơn: %w", err)
	}
	return Counts{Todo: r.Todo, Draft: r.Draft, Issuing: r.Issuing, Issued: r.Issued, Skipped: r.Skipped}, nil
}

// GetInvoice trả hóa đơn id kèm dòng hàng và lịch sử. Lỗi: ErrInvoiceNotFound.
func GetInvoice(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Invoice, error) {
	items, _, err := ListInvoices(ctx, tx, Filter{ids: []uuid.UUID{id}, Limit: 1})
	if err != nil {
		return Invoice{}, err
	}
	if len(items) == 0 {
		return Invoice{}, ErrInvoiceNotFound
	}
	inv := items[0]
	evs, err := store.New(tx).ListInvoiceEvents(ctx, id)
	if err != nil {
		return Invoice{}, fmt.Errorf("đọc lịch sử hóa đơn: %w", err)
	}
	inv.Events = make([]Event, 0, len(evs))
	for _, e := range evs {
		inv.Events = append(inv.Events, Event{At: e.At, Kind: e.Kind, By: e.By, ByName: e.ByName})
	}
	return inv, nil
}

// OrderInvoices trả các hóa đơn của đơn orderID (hóa đơn bán và các hóa đơn điều chỉnh), mới trước.
func OrderInvoices(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) ([]Invoice, error) {
	items, _, err := ListInvoices(ctx, tx, Filter{orderID: &orderID, Limit: MaxPage})
	return items, err
}

// ScopeOrders trả đơn của các hóa đơn ids, không lọc phạm vi xem: cổng giới hạn xem đơn của lớp HTTP dùng để xét.
func ScopeOrders(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]uuid.UUID, error) {
	out, err := store.New(tx).InvoiceOrders(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của hóa đơn: %w", err)
	}
	return out, nil
}

func invoiceOf(r store.ListInvoicesRow) Invoice {
	return Invoice{
		ID: r.ID, OrderID: r.OrderID, Ref: r.Ref, OrderCode: r.OrderCode, Channel: r.Channel, Kind: r.Kind,
		Status: r.Status, Action: r.Action, Reason: r.Reason, ErrorText: r.ErrorText, PayMethod: r.PayMethod,
		Buyer: Buyer{
			Name: r.BuyerName, Phone: logging.Phone(r.BuyerPhone), Address: logging.Address(r.BuyerAddress),
			TaxCode: r.BuyerTaxCode,
		},
		Total: r.Total, Version: r.Version, SoldAt: r.SoldAt, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		Number: r.Number.String, TaxAuthCode: r.TaxAuthCode.String, IssuedAt: r.IssuedAt,
		OriginRef: r.OriginRef, OriginNumber: r.OriginNumber, Lines: []Line{},
	}
}

func lineOf(l store.ListInvoiceLinesRow) Line {
	return Line{
		LineNo: l.LineNo, Kind: l.Kind, VariantID: l.VariantID, OrderItemID: l.OrderItemID, Code: l.Code, Name: l.Name,
		Unit: l.Unit, Qty: l.Qty, UnitPrice: l.UnitPrice, Amount: l.Amount,
	}
}
