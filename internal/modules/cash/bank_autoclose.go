package cash

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Dòng chuyển thiếu tự đóng khi đơn đã đủ tiền (chủ shop 31/12/2026: "Sửa, tự đóng"): khách chuyển thiếu rồi chuyển nốt, chuyển
// thừa, hay nhân viên thu tay phần còn lại thì dòng chuyển thiếu cũ không còn gì để xử lý. Nó rời Cần xử lý với
// ResolutionPaidLater, không có người đóng (màn hình hiện "Hệ thống"), vẫn nằm ở Tất cả thanh toán và Đã thanh toán.
//
// Ba chỗ gọi, cùng transaction với việc làm đơn đủ tiền: applyTotals (mọi lần cash ghi tiền vào đơn), ReopenOrder (mở lại
// đơn), SyncAttempt (sửa đơn rẻ đi tới số khách đã trả). Lưới cuối: consumer cash_refunds gọi closeUnderpaidIfPaid sau mỗi
// order.updated, payment.received của đơn, nên đường nào đổi tổng hay tiền của đơn mà sót thì dòng vẫn đóng sau vài giây.
//
// Dòng chuyển thiếu cũng tự đóng khi đơn gửi hãng (chủ shop 31/12/2026, CloseUnderpaidShipped): thu hộ của vận đơn đã là
// tổng đơn trừ tiền đã nhận và không sửa được nữa, nên dòng không còn gì để chọn. Cách đóng là ResolutionToCOD, không có
// người đóng; màn hình hiện "Hệ thống" và "Phần còn lại thu hộ".

// AuditBankTxnAutoClose là hành động audit của một lần tự đóng; auditEntityBankTxn là loại thực thể, trùng với loại lớp HTTP
// ghi cho các lệnh xử lý tay.
const (
	AuditBankTxnAutoClose = "cash.bank_transaction.auto_close"
	auditEntityBankTxn    = "cash.bank_transaction"
)

// AuditRecord là một dòng audit cash dựng cho việc hệ thống tự làm (cash không nhập identity; cmd/crm truyền
// httpapi.RecordCashAudit). After chỉ có mã và tình trạng, không nội dung chuyển khoản, số tài khoản, tên người chuyển.
type AuditRecord struct {
	TenantID, EntityID uuid.UUID
	Action, EntityType string
	After              map[string]any
}

// AuditFunc ghi r trong tx của bên gọi (cùng transaction với thay đổi).
type AuditFunc func(ctx context.Context, tx pgx.Tx, r AuditRecord) error

// orderPaid báo đơn snap (đang khóa; nil: không có đơn) chưa hủy và đã nhận đủ tiền: dòng chuyển thiếu của nó không còn gì để
// chờ, chuyển sang thu hộ hay hoàn.
func orderPaid(snap *order.Snapshot) bool {
	return snap != nil && snap.Status != order.StatusCancelled && snap.PrepaidTotal >= snap.GrandTotal
}

// closeUnderpaidIfPaid khóa đơn orderID (ADR-46 nhóm 7; đã khóa trong tx thì chỉ đọc lại) rồi, khi đơn chưa hủy đã đủ tiền,
// đóng dòng chuyển thiếu còn mở của nó (closeUnderpaid). Consumer cash_refunds gọi hàm này (refunds.Consumer.Paid) sau mỗi
// order.updated, payment.received, khi tiền về lúc đơn ở hãng nay vào đơn, và khi cấn trừ món trả. Lỗi: ErrOrderNotFound.
func (s *Service) closeUnderpaidIfPaid(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return err
	}
	if !orderPaid(&snap) {
		return nil
	}
	return s.closeUnderpaid(ctx, tx, tenantID, orderID, ResolutionPaidLater, s.d.Now().UTC())
}

// CloseUnderpaidShipped đóng dòng chuyển thiếu còn ở Cần xử lý của đơn orderID vừa gửi hãng với ResolutionToCOD: phần còn lại
// đã là thu hộ của vận đơn (tổng đơn trừ tiền đã nhận), lệnh xử lý tay không còn đổi được gì (ErrCODLockedByShipment). Đơn đã
// đủ tiền mà dòng còn treo thì đóng với ResolutionPaidLater. Chạy trong tx gửi hãng (fulfillment.Deps.OnShipped), khóa đơn
// (đã khóa thì chỉ đọc lại); không đổi tiền, thu hộ hay đơn. Vận đơn hủy sau đó: dòng vẫn đóng, thu hộ của đơn vẫn là tổng
// trừ tiền đã nhận. Lỗi: ErrOrderNotFound.
func (s *Service) CloseUnderpaidShipped(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return err
	}
	resolution := ResolutionToCOD
	if orderPaid(&snap) {
		resolution = ResolutionPaidLater
	}
	return s.closeUnderpaid(ctx, tx, tenantID, orderID, resolution, s.d.Now().UTC())
}

// closeUnderpaid đóng mọi dòng chuyển thiếu còn ở Cần xử lý của đơn orderID với cách đóng resolution (ResolutionPaidLater: đơn
// vừa đủ tiền; ResolutionToCOD: đơn vừa gửi hãng), không có người đóng, trong tx đang giữ khóa đơn (ADR-46
// nhóm 7; khóa dòng giao dịch sau khóa đơn như mọi lệnh xử lý tay, xem mục khóa tư vấn của cash trong ADR-46). Dòng mà tiền
// của nó đã hoàn hết cho khách trước khi đơn mở lại (refundedTxns) đóng với ResolutionRefunded: tiền đó không nằm trong đơn. Mỗi dòng: báo
// màn hình và một dòng audit AuditBankTxnAutoClose. Không có dòng nào → không làm gì. Chạy lại được trong RetryTx.
func (s *Service) closeUnderpaid(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, resolution string, now time.Time) error {
	q := store.New(tx)
	refunded, err := refundedTxns(ctx, q, orderID)
	if err != nil {
		return err
	}
	rows, err := q.CloseUnderpaidOfOrder(ctx, store.CloseUnderpaidOfOrderParams{
		Refunded: refunded, Resolution: resolution, Now: now, OrderID: orderID,
	})
	if err != nil {
		return fmt.Errorf("tự đóng dòng chuyển thiếu của đơn: %w", err)
	}
	for _, r := range rows {
		if err := s.signalTxn(ctx, tx, tenantID, r.ID); err != nil {
			return err
		}
		if s.d.Audit == nil {
			continue
		}
		if err := s.d.Audit(ctx, tx, AuditRecord{
			TenantID: tenantID, EntityID: r.ID, Action: AuditBankTxnAutoClose, EntityType: auditEntityBankTxn,
			After: map[string]any{"state": TxnResolved, "resolution": r.Resolution, "orderId": orderID.String()},
		}); err != nil {
			return fmt.Errorf("ghi audit tự đóng dòng chuyển thiếu: %w", err)
		}
	}
	return nil
}
