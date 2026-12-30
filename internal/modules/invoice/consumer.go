package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// ConsumerName là tên consumer lập hóa đơn nháp khi đơn giao thành công.
const ConsumerName = "invoice_draft"

// draftConsumer nghe order.delivered và lập hóa đơn của đơn (plan hoa-don-dien-tu-may-chu, PR HD-3); nghe
// order.delivery_reversed, order.returned, order.partially_returned để xóa, dựng lại nháp hoặc lập hóa đơn điều chỉnh
// (PR HD-5, adjust.go). Chạy trong tx của sổ consumer, không gọi mạng, không khóa dòng đơn. Sự kiện phát lại, hay đơn
// giao một phần rồi giao nốt, vẫn ra đúng một hóa đơn bán (ref là mã đơn) và mỗi phiếu trả một hóa đơn điều chỉnh.
type draftConsumer struct{ queue queue.JobQueue }

// Name trả tên consumer.
func (draftConsumer) Name() string { return ConsumerName }

// Topics trả các topic consumer nghe.
func (draftConsumer) Topics() []string {
	return []string{
		order.TopicOrderDelivered, order.TopicOrderDeliveryReversed, order.TopicOrderReturned,
		order.TopicOrderPartiallyReturned,
	}
}

// Handle chia sự kiện e theo topic: đơn giao thành công (onDelivered), đơn lùi Thành công (onReversed), kho nhận phiếu
// trả, phiếu hoàn (onReturned). Payload hỏng → queue.ErrPermanent.
func (c draftConsumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	if e.Topic == order.TopicOrderReturned || e.Topic == order.TopicOrderPartiallyReturned {
		var p order.ReturnReceived
		if err := json.Unmarshal(e.Payload, &p); err != nil {
			return badPayload(e.ID)
		}
		return c.onReturned(ctx, tx, e.TenantID, p)
	}
	var p order.Changed
	if err := json.Unmarshal(e.Payload, &p); err != nil {
		return badPayload(e.ID)
	}
	if e.Topic == order.TopicOrderDeliveryReversed {
		return c.onReversed(ctx, tx, e.TenantID, p)
	}
	return c.onDelivered(ctx, tx, e.TenantID, p)
}

// onDelivered lập hóa đơn cho đơn vừa giao; cài đặt "Tự động phát hành hóa đơn" thì hóa đơn vừa lập mà là nháp (không vi
// phạm luật chặn nào) được xếp lệnh phát hành ngay trong cùng transaction. Đơn đã có hóa đơn bán (sự kiện phát lại, đơn
// lùi Thành công rồi giao lại): không lập nữa, chỉ xóa hóa đơn điều chỉnh chờ lập lúc lùi. Bỏ qua (không lỗi) khi dòng
// Đơn hàng tắt, kiểu tự tạo là manual, đơn không còn, đơn không được lập hóa đơn (invoiceable), shop chưa có pháp nhân
// dùng được.
func (c draftConsumer) onDelivered(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, p order.Changed) error {
	if had, err := onRedelivered(ctx, tx, p.OrderID); had || err != nil {
		return err
	}
	s, _, err := GetSettings(ctx, tx)
	if err != nil {
		return err
	}
	if !s.Orders || s.Apply == ApplyManual {
		return nil
	}
	o, err := order.Get(ctx, tx, p.SellerID, p.OrderID)
	if errors.Is(err, order.ErrNotFound) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc đơn vừa giao: %w", err)
	}
	if invoiceable(o, s) != nil {
		return nil
	}
	ent, err := deliveredEntity(ctx, tx, o.ID, s.Apply == ApplyIssue)
	if errors.Is(err, ErrEntityMissing) || (err == nil && !ent.usable()) {
		return nil
	}
	if err != nil {
		return err
	}
	id, created, err := draftOrder(ctx, tx, tenantID, ent.ID, o, s, nil)
	if err != nil || !created || s.Apply != ApplyIssue {
		return err
	}
	_, err = startIssue(ctx, tx, c.queue, tenantID, id, nil)
	return err
}

// deliveredEntity đọc pháp nhân cho đơn vừa giao. Shop bật tự phát hành (issue) thì giữ luôn dòng pháp nhân như
// Service.Issue; khóa theo đơn lấy trước (draftOrder lấy lại, cùng transaction nên qua ngay) để giữ thứ tự ADR-46: khóa
// theo đơn → pháp nhân → hóa đơn.
func deliveredEntity(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, issue bool) (Entity, error) {
	if !issue {
		return GetEntity(ctx, tx)
	}
	if err := store.New(tx).LockOrderInvoice(ctx, orderID); err != nil {
		return Entity{}, fmt.Errorf("khóa đơn để lập hóa đơn: %w", err)
	}
	return shareEntity(ctx, tx)
}
