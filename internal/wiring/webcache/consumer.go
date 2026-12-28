package webcache

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/content"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/websites"
)

const (
	topicFlashOpened    = promotion.TopicFlashSaleOpened
	topicFlashClosed    = promotion.TopicFlashSaleClosed
	topicFlashChanged   = promotion.TopicFlashSaleChanged
	topicOrderCancelled = "order." + order.StatusCancelled
	consumerName        = "webcache"

	// Báo hiệu cho màn quản lý đợt flash sale (người có quyền đọc đợt) tự tải lại khi đợt mở, đóng, đổi (Task 200).
	flashStaffTopic = "flash_sale.changed"
	flashStaffPerm  = "promotion.flash.read" // identity.Permission; wiring không cần nhập identity cho một chuỗi
)

// errBadPayload: payload của sự kiện thiếu mã cần cho bộ đệm (ghi log, không báo hiệu).
var errBadPayload = errors.New("webcache: payload thiếu mã")

// Consumer đổi sự kiện thành báo hiệu hệ thống TopicInvalidate (events.Consumer, chạy ở worker). Không gọi Valkey.
type Consumer struct {
	bus realtime.Bus
	log *slog.Logger
}

// NewConsumer dựng Consumer phát báo hiệu qua bus; log nil thì slog.Default.
func NewConsumer(bus realtime.Bus, log *slog.Logger) *Consumer {
	if log == nil {
		log = slog.Default()
	}
	return &Consumer{bus: bus, log: log}
}

// Name là tên cố định của consumer.
func (c *Consumer) Name() string { return consumerName }

// Topics là các chủ đề consumer nghe.
func (c *Consumer) Topics() []string {
	return []string{
		catalog.TopicProductUpdated, catalog.TopicPriceChanged, catalog.TopicCategoryTreeChanged, inventory.TopicStockChanged,
		topicFlashOpened, topicFlashClosed, topicFlashChanged, string(topicOrderCancelled), fulfillment.TopicWebCarrierSettingsChanged,
		promotion.TopicWebCampaignChanged, order.TopicWebIntakeChanged, content.TopicBannersChanged,
		content.TopicLooksChanged, websites.TopicSettingsChanged,
	}
}

// Handle phát một báo hiệu hệ thống cho mỗi đối tượng của sự kiện (sự kiện đợt flash sale: thêm một báo hiệu
// flash_sale.changed cho nhân viên có promotion.flash.read), trong tx (chỉ tới api khi tx commit). Payload thiếu
// mã: ghi log, không báo hiệu, trả nil (chạy lại không sửa được payload; bộ đệm tự lành theo hạn sống, QĐ-185-4).
func (c *Consumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	var ents []realtime.Entity
	var err error
	if e.Topic == topicOrderCancelled {
		ents, err = flashItemOfCancelled(ctx, e, tx)
	} else {
		ents, err = entitiesOf(e)
	}
	if errors.Is(err, errBadPayload) {
		c.log.LogAttrs(ctx, slog.LevelError, "webcache: bỏ qua sự kiện có payload sai",
			slog.String("topic", e.Topic), slog.String("event_id", e.ID.String()), logging.Err(err))
		return nil
	}
	if err != nil {
		return err
	}
	for _, ent := range ents {
		if err := c.bus.Publish(ctx, tx, realtime.Signal{
			TenantID: e.TenantID, Topic: TopicInvalidate, System: true, Entity: ent,
		}); err != nil {
			return fmt.Errorf("webcache: báo hiệu %s %s: %w", ent.Type, ent.ID, err)
		}
	}
	switch e.Topic {
	case topicFlashOpened, topicFlashClosed, topicFlashChanged:
		if err := c.bus.Publish(ctx, tx, realtime.Signal{
			TenantID: e.TenantID, Topic: flashStaffTopic, Requires: flashStaffPerm,
			Entity: realtime.Entity{Type: EntityFlashSale, ID: e.AggregateID},
		}); err != nil {
			return fmt.Errorf("webcache: báo hiệu màn đợt flash sale %s: %w", e.AggregateID, err)
		}
	}
	return nil
}

// entitiesOf đọc các đối tượng cần làm mới từ sự kiện (payload của M1 bản 2, A4).
func entitiesOf(e events.StoredEvent) ([]realtime.Entity, error) {
	switch e.Topic {
	case catalog.TopicProductUpdated:
		var p catalog.ProductUpdated
		if err := decode(e.Payload, &p); err != nil {
			return nil, err
		}
		if p.ProductID == uuid.Nil {
			return nil, fmt.Errorf("%w: productId", errBadPayload)
		}
		return []realtime.Entity{{Type: EntityProduct, ID: p.ProductID.String()}}, nil
	case catalog.TopicPriceChanged:
		var p catalog.PriceChanged
		if err := decode(e.Payload, &p); err != nil {
			return nil, err
		}
		if p.ProductID == uuid.Nil {
			return nil, fmt.Errorf("%w: productId", errBadPayload)
		}
		vs, err := variants(p.VariantIDs)
		if err != nil {
			return nil, err
		}
		return append([]realtime.Entity{{Type: EntityProduct, ID: p.ProductID.String()}}, vs...), nil
	case catalog.TopicCategoryTreeChanged:
		return []realtime.Entity{{Type: EntityCategoryTree, ID: e.AggregateID}}, nil
	case inventory.TopicStockChanged:
		var p inventory.StockChanged
		if err := decode(e.Payload, &p); err != nil {
			return nil, err
		}
		return variants(p.VariantIDs)
	case topicFlashOpened, topicFlashClosed, topicFlashChanged:
		return []realtime.Entity{{Type: EntityFlashSale, ID: e.AggregateID}}, nil
	case fulfillment.TopicWebCarrierSettingsChanged:
		return []realtime.Entity{{Type: EntityCarrierSettings, ID: e.AggregateID}}, nil
	case promotion.TopicWebCampaignChanged:
		// Danh sách, trang chiến dịch của website (SpaceCampaigns, làm mới cả vùng). Mẫu không mang giá chiến dịch
		// (website tự tính từ danh sách) nên không xóa khóa sản phẩm.
		return []realtime.Entity{{Type: EntityWebCampaign, ID: e.AggregateID}}, nil
	case order.TopicWebIntakeChanged:
		// Trạng thái nhận đơn (SpaceWebIntake, một khóa mỗi website: làm mới cả vùng của shop).
		return []realtime.Entity{{Type: EntityWebIntake, ID: e.AggregateID}}, nil
	case content.TopicBannersChanged:
		// Banner trang chủ (SpaceBanners, một khóa mỗi website: làm mới cả vùng của shop; Task 453).
		return []realtime.Entity{{Type: EntityHomeBanners, ID: e.AggregateID}}, nil
	case content.TopicLooksChanged:
		// Bộ phối (SpaceLooks, vài khóa mỗi website: làm mới cả vùng của shop; Task 454).
		return []realtime.Entity{{Type: EntityHomeLooks, ID: e.AggregateID}}, nil
	case websites.TopicSettingsChanged:
		return []realtime.Entity{{Type: EntityWebsiteSettings, ID: e.AggregateID}}, nil
	}
	// Chủ đề khác (order.cancelled đi flashItemOfCancelled): không nghe.
	return nil, nil
}

// flashItemOfCancelled: order.cancelled của đơn có dòng flash sale → một báo hiệu flash_item (món của dòng, tra bằng
// order.FlashItemOf trong tx của sự kiện; M5 Task 202: suất vừa trả làm cờ "hết suất" và số còn cần dựng lại). Đơn không
// có dòng flash → không báo hiệu. Payload thiếu orderId → errBadPayload.
func flashItemOfCancelled(ctx context.Context, e events.StoredEvent, tx pgx.Tx) ([]realtime.Entity, error) {
	var p order.Changed
	if err := decode(e.Payload, &p); err != nil {
		return nil, err
	}
	if p.OrderID == uuid.Nil {
		return nil, fmt.Errorf("%w: orderId", errBadPayload)
	}
	item, ok, err := order.FlashItemOf(ctx, tx, p.OrderID)
	if err != nil || !ok {
		return nil, err //nolint:wrapcheck // order đã bọc
	}
	return []realtime.Entity{{Type: EntityFlashItem, ID: item.String()}}, nil
}

// variants trả một đối tượng cho mỗi biến thể (bỏ trùng); mảng rỗng hay thiếu là payload sai.
func variants(ids []uuid.UUID) ([]realtime.Entity, error) {
	if len(ids) == 0 {
		return nil, fmt.Errorf("%w: variantIds", errBadPayload)
	}
	out := make([]realtime.Entity, 0, len(ids))
	seen := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		if id == uuid.Nil {
			return nil, fmt.Errorf("%w: variantIds có mã rỗng", errBadPayload)
		}
		if !seen[id] {
			seen[id] = true
			out = append(out, realtime.Entity{Type: EntityVariant, ID: id.String()})
		}
	}
	return out, nil
}

func decode(raw json.RawMessage, v any) error {
	if err := json.Unmarshal(raw, v); err != nil {
		return fmt.Errorf("%w: %w", errBadPayload, err)
	}
	return nil
}
