package cash

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/refunds"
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
// đóng dòng chuyển thiếu còn mở của nó (closeUnderpaid). Consumer cash_refunds gọi hàm này (qua closeSettled) sau mỗi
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
		if err := s.autoClosed(ctx, tx, tenantID, orderID, r.ID, r.Resolution); err != nil {
			return err
		}
	}
	return nil
}

// autoClosed báo màn hình và ghi audit cho dòng id của đơn orderID vừa được hệ thống đóng với resolution.
func (s *Service) autoClosed(ctx context.Context, tx pgx.Tx, tenantID, orderID, id uuid.UUID, resolution string) error {
	if err := s.signalTxn(ctx, tx, tenantID, id); err != nil || s.d.Audit == nil {
		return err
	}
	if err := s.d.Audit(ctx, tx, AuditRecord{
		TenantID: tenantID, EntityID: id, Action: AuditBankTxnAutoClose, EntityType: auditEntityBankTxn,
		After: map[string]any{"state": TxnResolved, "resolution": resolution, "orderId": orderID.String()},
	}); err != nil {
		return fmt.Errorf("ghi audit tự đóng giao dịch: %w", err)
	}
	return nil
}

// closeSettled đóng các dòng của đơn orderID không còn gì để xử lý: chuyển thiếu khi đơn đã đủ tiền, và mọi dòng chỉ còn chờ hoàn
// khách khi đã hoàn xong (closeRefunded). Consumer cash_refunds gọi (refunds.Consumer.Paid) sau mỗi lần tính lại khoản hoàn hay
// đẩy tiền vào đơn.
func (s *Service) closeSettled(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	if err := s.closeUnderpaidIfPaid(ctx, tx, tenantID, orderID); err != nil {
		return err
	}
	return s.closeRefunded(ctx, tx, tenantID, orderID)
}

// closeRefunded đóng các dòng còn ở Cần xử lý của đơn orderID mà việc còn lại chỉ là hoàn khách, khi shop không còn phải hoàn đồng
// nào (chủ shop 01/01/2027 cho chuyển thừa, 02/01/2027 cho đơn đã gửi hãng, đơn đã hủy và chuyển thiếu của đơn đã hủy). Không có
// người đóng, trong tx của bên gọi đang giữ khóa đơn. Gọi ngay trong lần trả hay miễn khoản hoàn (payRefund, WaiveRefund) và sau
// mỗi lần consumer tính lại đơn chưa hủy. Còn phải hoàn một phần, hay tiền vừa về chưa được tính vào khoản hoàn (refunds.ExcessOf) → ở lại.
// Cách đóng: refundedAs.
func (s *Service) closeRefunded(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	q := store.New(tx)
	rows, err := q.OpenRefundTxnsOfOrder(ctx, orderID)
	if err != nil {
		return fmt.Errorf("đọc dòng chờ hoàn của đơn: %w", err)
	}
	if len(rows) == 0 {
		return nil
	}
	ex, err := refunds.ExcessOf(ctx, tx, orderID)
	if err != nil || !ex.Settled {
		return err //nolint:wrapcheck // refunds đã bọc
	}
	shipped, err := q.ShippedMoneyOfOrder(ctx, orderID)
	if err != nil {
		return fmt.Errorf("đọc tiền về lúc đơn ở hãng: %w", err)
	}
	now := s.d.Now().UTC()
	for _, r := range rows {
		resolution := refundedAs(ex, r.ReviewReason, shipped)
		if resolution == "" {
			continue
		}
		if err := q.AutoCloseBankTransaction(ctx, store.AutoCloseBankTransactionParams{Resolution: resolution, Now: now, ID: r.ID}); err != nil {
			return fmt.Errorf("tự đóng dòng đã hoàn khách: %w", err)
		}
		if err := s.autoClosed(ctx, tx, tenantID, orderID, r.ID, resolution); err != nil {
			return err
		}
	}
	return nil
}

// refundedAs là cách đóng dòng lý do reason của đơn không còn phải hoàn ex; shipped là tổng tiền về lúc đơn ở hãng. Rỗng: dòng ở
// lại (chuyển thiếu, "đơn đã hủy" của đơn không còn hủy: tiền nằm trong đơn, việc còn lại không phải là hoàn; đơn đã gửi hãng còn
// khoản hoàn khác đang mở: hãng giao một phần thì phần phải hoàn nằm ở khoản partial_delivery).
//   - ResolutionRefunded: đơn hủy đã trả khách hết tiền đơn, hay tiền về lúc đơn ở hãng đã trả đủ: đơn không giữ tiền của dòng.
//   - ResolutionExcessRefunded: phần thừa đã trả đủ, đơn giữ phần còn lại.
//   - ResolutionExcessNotDue: được miễn, hay không còn phải hoàn (tiền đã vào đơn).
func refundedAs(ex refunds.Excess, reason string, shipped int64) string {
	repaid := ex.Repaid
	switch reason {
	case ReviewUnderpaid, ReviewOrderCancelled:
		if !ex.Cancelled {
			return ""
		}
		repaid = false
	case ReviewOrderShipped:
		if ex.OtherOpen {
			return ""
		}
		repaid = ex.Repaid || ex.PartialPaid > 0
		if repaid && ex.Paid+ex.PartialPaid >= shipped {
			return ResolutionRefunded
		}
	}
	switch {
	case ex.OrderRepaid:
		return ResolutionRefunded
	case repaid:
		return ResolutionExcessRefunded
	}
	return ResolutionExcessNotDue
}
