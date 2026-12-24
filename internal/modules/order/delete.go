package order

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// MaxDeletedLimit là số dòng tối đa một trang "Lịch sử sửa xóa"; DefaultDeletedLimit dùng khi không gửi limit.
const (
	MaxDeletedLimit     = 100
	DefaultDeletedLimit = 50
)

// DeletedOrder là đơn vừa xóa: Label, CancelKind là nhãn gộp và loại hủy theo Nhanh của đơn ngay trước khi xóa
// (CancelKind rỗng khi đơn chưa hủy lúc xóa), để hiện ở "Lịch sử sửa xóa".
type DeletedOrder struct {
	ID         uuid.UUID
	Code       string
	DeletedAt  time.Time
	DeletedBy  uuid.UUID
	Label      string
	CancelKind string
	// ClosedRequests là số yêu cầu của khách còn mở đã bị đóng cùng lệnh xóa.
	ClosedRequests int
}

// DeletedRequestReason là lý do ghi vào yêu cầu của khách bị đóng vì đơn bị xóa (hiện cho khách như lý do từ chối).
const DeletedRequestReason = "Đơn đã xóa"

// DeletedOrderRow là một dòng "Lịch sử sửa xóa": đơn lúc bị xóa. DeletedBy nil khi không rõ người xóa; CancelReason
// chỉ có ở đơn đã hủy sẵn trước khi xóa. ShipAddress có SĐT, địa chỉ: chỉ đưa vào thân trả về, không vào log hay audit.
type DeletedOrderRow struct {
	ID           uuid.UUID
	Code         string
	DeletedAt    time.Time
	DeletedBy    *uuid.UUID
	CustomerName string
	ShipAddress  ShipAddress
	// ProvinceName, WardName là tên tỉnh, xã của địa chỉ giao theo danh mục (rỗng khi không tra được).
	ProvinceName, WardName string
	Label                  string
	CancelKind             string
	CancelReason           string
}

// Delete xóa mềm đơn id của người bán sellerID ở version, trong tx của bên gọi (không khôi phục được; đơn rời mọi danh
// sách, số đếm, báo cáo và chỉ còn ở ListDeleted):
//
//   - draft, new, confirmed chưa có vận đơn hiện hành: chạy đúng đường hủy (finishCancel) với lý do CancelDeleted để
//     nhả giữ hàng, trả lượt mã, trả suất flash sale, phát order.cancelled; rồi đánh dấu xóa.
//   - cancelled không còn vận đơn hiện hành: chỉ đánh dấu xóa (hàng, mã đã trả lúc hủy).
//   - trạng thái khác, hay còn vận đơn hiện hành → ErrOrderNotDeletable, không đổi gì.
//
// Mọi yêu cầu của khách còn mở trên đơn (received, in_review, needs_info, confirmed, items_received) đóng thành
// rejected với lý do DeletedRequestReason, người đóng là a, trong cùng tx (khóa order_requests ngay sau đơn, trước các
// bảng của đường hủy; ADR-46 nhóm 7).
//
// Không có đơn hay đơn đã xóa → ErrNotFound; version khác → ErrVersionConflict. Lưu nhãn và loại hủy của đơn ngay trước
// bước hủy nội bộ. Thứ tự khóa như Cancel (đơn nhóm 7 trước). Audit do bên gọi ghi.
func (w Writer) Delete(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, a Actor, now time.Time,
) (DeletedOrder, error) {
	if err := w.wired(); err != nil {
		return DeletedOrder{}, err
	}
	now = now.UTC()
	q := store.New(tx)
	r, err := lockLiveOrder(ctx, q, sellerID, id) // đơn đã xóa → ErrNotFound
	if err != nil {
		return DeletedOrder{}, err
	}
	before, err := Get(ctx, tx, sellerID, id)
	if err != nil {
		return DeletedOrder{}, err
	}
	if r.Version != version {
		return DeletedOrder{}, ErrVersionConflict
	}
	out := DeletedOrder{ID: id, Code: before.Code, DeletedAt: now, DeletedBy: a.UserID, Label: string(orderview.Label(
		orderview.Axes{Status: before.Status, PendingReason: before.PendingReason, PackingStatus: before.PackingStatus}))}
	cur := lockedOrder(r)
	a.TenantID = r.TenantID
	switch {
	case before.CurrentShipmentID != nil:
		return DeletedOrder{}, fmt.Errorf("%w: đơn còn vận đơn", ErrOrderNotDeletable)
	case before.Status != StatusCancelled && before.Status != StatusDraft && before.Status != StatusNew &&
		before.Status != StatusConfirmed:
		return DeletedOrder{}, fmt.Errorf("%w: đơn %s", ErrOrderNotDeletable, before.Status)
	}
	if out.ClosedRequests, err = w.closeRequestsOfDeleted(ctx, tx, q, id, a, now); err != nil {
		return DeletedOrder{}, err
	}
	if before.Status == StatusCancelled {
		flags, err := q.OrderCancelFlags(ctx, store.OrderCancelFlagsParams{SellerID: sellerID, ID: id})
		if err != nil {
			return DeletedOrder{}, fmt.Errorf("đọc loại hủy của đơn sắp xóa: %w", err)
		}
		reason := ""
		if before.CancelReason != nil {
			reason = *before.CancelReason
		}
		out.CancelKind = string(orderview.CancelKindOf(flags.CancelKind, reason, flags.CancelledViaCarrier))
	} else if err := w.finishCancel(ctx, tx, &cur, cancelWhy{reason: CancelDeleted}, a, now); err != nil {
		return DeletedOrder{}, err
	}
	n, err := q.SoftDeleteOrder(ctx, store.SoftDeleteOrderParams{
		Now: pgtype.Timestamptz{Time: now, Valid: true}, DeletedBy: a.id(), Label: pgtype.Text{String: out.Label, Valid: true},
		CancelKind: pgtype.Text{String: out.CancelKind, Valid: out.CancelKind != ""},
		SellerID:   sellerID, ID: id, Version: cur.Version,
	})
	switch {
	case err != nil:
		return DeletedOrder{}, fmt.Errorf("đánh dấu xóa đơn: %w", err)
	case n != 1:
		return DeletedOrder{}, ErrVersionConflict // không thể xảy ra: đơn đang khóa, version vừa đọc trong cùng tx
	}
	return out, nil
}

// closeRequestsOfDeleted đóng các yêu cầu của khách còn mở trên đơn orderID (đã khóa) thành rejected với lý do
// DeletedRequestReason, người đóng a; mỗi yêu cầu một dòng lịch sử và một báo hiệu (moveRequest). Trả số yêu cầu đã
// đóng; đơn không có yêu cầu mở → 0, không ghi gì.
func (w Writer) closeRequestsOfDeleted(ctx context.Context, tx pgx.Tx, q *store.Queries, orderID uuid.UUID, a Actor,
	now time.Time,
) (int, error) {
	open, err := q.LockOpenRequestsOfOrder(ctx, orderID)
	if err != nil {
		return 0, fmt.Errorf("khóa yêu cầu còn mở của đơn sắp xóa: %w", err)
	}
	if len(open) == 0 {
		return 0, nil
	}
	outcome, err := json.Marshal(Outcome{Reason: DeletedRequestReason})
	if err != nil {
		return 0, fmt.Errorf("mã hóa lý do đóng yêu cầu: %w", err)
	}
	for _, r := range open {
		cur := Request{ID: r.ID, OrderID: r.OrderID, Ref: r.Ref, Kind: r.Kind, Status: r.Status, Version: int(r.Version)}
		if _, err := w.moveRequest(ctx, q, tx, a.TenantID, cur, RequestRejected, store.UpdateOrderRequestStatusParams{
			Outcome:    outcome,
			ResolvedAt: pgtype.Timestamptz{Time: now, Valid: true},
			ResolvedBy: pgtype.UUID{Bytes: a.UserID, Valid: a.UserID != uuid.Nil},
		}, AuthorStaff, a.UserID.String(), now); err != nil {
			return 0, err
		}
	}
	return len(open), nil
}

// ListDeleted trả một trang "Lịch sử sửa xóa" của người bán sellerID: đơn đã xóa, mới xóa trước, sau vị trí after
// (rỗng: trang đầu; Cursor.CreatedAt ở đây là giờ xóa), tối đa limit dòng (≤ 0 → DefaultDeletedLimit, trần
// MaxDeletedLimit). next rỗng khi hết. Chạy trong tenancy.WithTenant.
func ListDeleted(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, after Cursor, limit int,
) (rows []DeletedOrderRow, next Cursor, err error) {
	switch {
	case limit <= 0:
		limit = DefaultDeletedLimit
	case limit > MaxDeletedLimit:
		limit = MaxDeletedLimit
	}
	rs, err := store.New(tx).ListDeletedOrders(ctx, store.ListDeletedOrdersParams{
		SellerID: sellerID, HasCursor: after != (Cursor{}),
		AfterAt: after.CreatedAt, AfterID: after.ID, RowLimit: int32(limit) + 1,
	})
	if err != nil {
		return nil, Cursor{}, fmt.Errorf("đọc đơn đã xóa: %w", err)
	}
	if len(rs) > limit {
		rs = rs[:limit]
		last := rs[limit-1]
		next = Cursor{CreatedAt: last.DeletedAt.Time, ID: last.ID}
	}
	rows = make([]DeletedOrderRow, 0, len(rs))
	for _, r := range rs {
		row := DeletedOrderRow{
			ID: r.ID, Code: r.Code, DeletedAt: r.DeletedAt.Time, DeletedBy: uuidPtr(r.DeletedBy), CustomerName: r.CustomerName,
			Label: r.DeletedLabel.String, CancelKind: r.DeletedCancelKind.String, CancelReason: r.CancelReason,
			ProvinceName: r.ProvinceName, WardName: r.WardName,
		}
		if err := json.Unmarshal(r.ShipAddress, &row.ShipAddress); err != nil {
			return nil, Cursor{}, fmt.Errorf("đọc địa chỉ giao của đơn đã xóa: %w", err)
		}
		rows = append(rows, row)
	}
	return rows, next, nil
}
