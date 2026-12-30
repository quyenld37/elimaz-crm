package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// ConsumerName là tên consumer lập hóa đơn nháp khi đơn giao thành công.
const ConsumerName = "invoice_draft"

// draftConsumer nghe order.delivered và lập hóa đơn của đơn (plan hoa-don-dien-tu-may-chu, PR HD-3). Chạy trong tx của
// sổ consumer, không gọi mạng, không khóa dòng đơn. Sự kiện phát lại, hay đơn giao một phần rồi giao nốt, vẫn ra đúng
// một hóa đơn (ref là mã đơn).
type draftConsumer struct{ queue queue.JobQueue }

// Name trả tên consumer.
func (draftConsumer) Name() string { return ConsumerName }

// Topics trả các topic consumer nghe.
func (draftConsumer) Topics() []string { return []string{order.TopicOrderDelivered} }

// Handle lập hóa đơn cho đơn của sự kiện e; cài đặt "Tự động phát hành hóa đơn" thì hóa đơn vừa lập mà là nháp (không vi
// phạm luật chặn nào) được xếp lệnh phát hành ngay trong cùng transaction. Bỏ qua (không lỗi) khi dòng Đơn hàng tắt, kiểu tự tạo là manual, đơn không
// còn, đơn không được lập hóa đơn (invoiceable), shop chưa có pháp nhân dùng được.
func (c draftConsumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	var p order.Changed
	if err := json.Unmarshal(e.Payload, &p); err != nil {
		return fmt.Errorf("sự kiện %s: payload sai: %w", e.ID, queue.ErrPermanent)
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
	ent, err := GetEntity(ctx, tx)
	if errors.Is(err, ErrEntityMissing) || (err == nil && !ent.usable()) {
		return nil
	}
	if err != nil {
		return err
	}
	id, created, err := draftOrder(ctx, tx, e.TenantID, ent.ID, o, s, nil)
	if err != nil || !created || s.Apply != ApplyIssue {
		return err
	}
	_, err = startIssue(ctx, tx, c.queue, e.TenantID, id, nil)
	return err
}
