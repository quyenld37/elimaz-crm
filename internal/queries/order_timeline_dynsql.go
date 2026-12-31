package queries

import (
	"context"
	"fmt"
	"maps"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Loại mục và nguồn của dòng thời gian đơn mà gói này dựng (cùng chuỗi với order.Timeline*, order.Actor*; openapi.yaml
// TimelineItem.kind, actorType).
const (
	TimelineShipment = "shipment"
	TimelinePayment  = "payment"

	actorStaff   = "staff"
	actorSystem  = "system"
	actorCarrier = "carrier"
)

// shipmentStepCreated là Summary["step"] của mục gửi hãng (vận đơn vừa tạo).
const shipmentStepCreated = "created"

// OrderTimelineEntry là một mục vận đơn hay thu tiền của dòng thời gian đơn. Kind: TimelineShipment (RefID: sự kiện
// vận đơn; mục gửi hãng, step = created: vận đơn) hoặc TimelinePayment (RefID: phiếu thu/chi). ActorType: staff (ActorID là nhân viên), system, carrier.
// Summary chỉ mang mã, trạng thái, loại, số tiền (không dữ liệu cá nhân, không payload của hãng).
type OrderTimelineEntry struct {
	At        time.Time
	Kind      string
	RefID     uuid.UUID
	ActorID   *uuid.UUID
	ActorType string
	Summary   map[string]string
}

// orderShipmentEventsSQL: sự kiện của mọi vận đơn của đơn (cùng người bán, ADR-29), trừ sự kiện bỏ qua vì trùng trạng
// thái (duplicate_state); sự kiện đã áp, sự kiện M1 (applied NULL) và sự kiện bỏ qua vì lý do khác đều hiện.
const orderShipmentEventsSQL = `SELECT e.id, e.occurred_at, COALESCE(e.source, ''), e.status, COALESCE(e.canonical, ''),
       COALESCE(e.ignored_reason, ''), e.actor_id, s.code
FROM fulfillment.shipments_v AS s
JOIN fulfillment.shipment_events_v AS e ON e.shipment_id = s.id
WHERE s.order_id = $1 AND s.seller_id = $2 AND e.ignored_reason IS DISTINCT FROM 'duplicate_state'
ORDER BY e.occurred_at, e.id`

// orderShipmentsSQL: mỗi vận đơn của đơn một mục gửi hãng (lúc tạo, người bấm gửi). Lúc hãng nhận đơn không có sự kiện nào trong
// shipment_events, nên mục này đọc từ chính vận đơn. Cột cuối: hãng đã nhận (hay vận đơn ghi tay).
const orderShipmentsSQL = `SELECT s.id, s.created_at, s.code, s.carrier_key, s.created_by, s.create_state IN ('created', 'manual')
FROM fulfillment.shipments_v AS s
WHERE s.order_id = $1 AND s.seller_id = $2
ORDER BY s.created_at, s.id`

// orderPaymentsSQL: phiếu thu/chi ngoài COD của đơn (cash.payments_v; người ghi là nhân viên, hay hệ thống thì
// actor_id NULL). total là tổng cộng dồn của phương thức tới phiếu đó theo thứ tự ghi; NULL khi phương thức không phải cọc, chuyển khoản, hay trước đó đã chi hoàn
// (tổng cộng dồn không còn là tiền của đơn).
const orderPaymentsSQL = `SELECT p.id, p.received_at, p.method, p.amount, p.actor_type, p.actor_id,
       CASE WHEN p.method IN ('deposit', 'bank_transfer')
                 AND count(*) FILTER (WHERE p.method = 'refund') OVER (ORDER BY p.id) = 0
            THEN sum(p.amount) OVER (PARTITION BY p.method ORDER BY p.id)::bigint END AS total
FROM cash.payments_v AS p
WHERE p.order_id = $1
ORDER BY p.received_at, p.id`

// OrderShippingTimeline trả mục gửi hãng, sự kiện vận đơn và thu tiền của đơn orderID (người bán sellerID); mỗi loại theo thời
// gian tăng dần. Mục gửi hãng: step = created, carrierKey, status chờ thu gom khi hãng đã nhận (chưa nhận thì không có status).
// Bên gọi đã kiểm đơn thuộc người bán (order.Timeline). Nguồn của sự kiện vận đơn (I09): carrier_api, carrier_webhook →
// carrier; staff → staff (có người làm); system và sự kiện M1 chưa ghi nguồn → system. Chạy trong tenancy.WithTenant.
func OrderShippingTimeline(ctx context.Context, tx pgx.Tx, sellerID, orderID uuid.UUID) ([]OrderTimelineEntry, error) {
	rows, err := tx.Query(ctx, orderShipmentsSQL, orderID, sellerID)
	if err != nil {
		return nil, fmt.Errorf("đọc vận đơn của đơn: %w", err)
	}
	out, err := pgx.CollectRows(rows, scanShipmentCreated)
	if err != nil {
		return nil, fmt.Errorf("đọc vận đơn của đơn: %w", err)
	}
	rows, err = tx.Query(ctx, orderShipmentEventsSQL, orderID, sellerID)
	if err != nil {
		return nil, fmt.Errorf("đọc sự kiện vận đơn của đơn: %w", err)
	}
	evs, err := pgx.CollectRows(rows, scanShipmentEntry)
	if err != nil {
		return nil, fmt.Errorf("đọc sự kiện vận đơn của đơn: %w", err)
	}
	out = append(out, evs...)
	err = scanEach(ctx, tx, orderPaymentsSQL, orderID, func(rows pgx.Rows) error {
		var (
			e      OrderTimelineEntry
			method string
			amount int64
			total  *int64
		)
		if err := rows.Scan(&e.RefID, &e.At, &method, &amount, &e.ActorType, &e.ActorID, &total); err != nil {
			return err //nolint:wrapcheck // scanEach bọc
		}
		e.Kind = TimelinePayment
		e.Summary = map[string]string{"method": method, "amount": strconv.FormatInt(amount, 10)}
		if total != nil {
			e.Summary["from"], e.Summary["to"] = strconv.FormatInt(*total-amount, 10), strconv.FormatInt(*total, 10)
		}
		out = append(out, e)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("đọc phiếu thu của đơn: %w", err)
	}
	return out, nil
}

// scanShipmentCreated đọc một dòng của orderShipmentsSQL thành mục gửi hãng; không có người tạo → system.
func scanShipmentCreated(r pgx.CollectableRow) (OrderTimelineEntry, error) {
	var (
		e             OrderTimelineEntry
		code, carrier string
		accepted      bool
	)
	if err := r.Scan(&e.RefID, &e.At, &code, &carrier, &e.ActorID, &accepted); err != nil {
		return OrderTimelineEntry{}, err //nolint:wrapcheck // bên gọi bọc
	}
	e.Kind, e.ActorType = TimelineShipment, actorStaff
	if e.ActorID == nil {
		e.ActorType = actorSystem
	}
	e.Summary = map[string]string{"shipmentCode": code, "carrierKey": carrier, "step": shipmentStepCreated}
	if accepted {
		e.Summary["status"] = "awaiting_pickup"
	}
	return e, nil
}

// scanShipmentEntry đọc một dòng của orderShipmentEventsSQL thành mục shipment.
func scanShipmentEntry(r pgx.CollectableRow) (OrderTimelineEntry, error) {
	var (
		e                                        OrderTimelineEntry
		source, status, canonical, ignored, code string
	)
	if err := r.Scan(&e.RefID, &e.At, &source, &status, &canonical, &ignored, &e.ActorID, &code); err != nil {
		return OrderTimelineEntry{}, err //nolint:wrapcheck // bên gọi bọc
	}
	e.Kind, e.ActorType = TimelineShipment, shipmentActorType(source)
	if e.ActorType != actorStaff {
		e.ActorID = nil
	}
	e.Summary = map[string]string{
		"shipmentCode": code, "status": status, "canonical": canonical, "ignoredReason": ignored,
	}
	maps.DeleteFunc(e.Summary, func(_, v string) bool { return v == "" })
	return e, nil
}

// shipmentActorType đổi nguồn của sự kiện vận đơn sang nguồn của mục dòng thời gian.
func shipmentActorType(source string) string {
	switch source {
	case "carrier_api", "carrier_webhook":
		return actorCarrier
	case "staff":
		return actorStaff
	}
	return actorSystem
}
