package queries

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Giới hạn của OrderList (khớp tham số limit của listOrders trong openapi.yaml).
const (
	DefaultOrderListLimit = 50
	MaxOrderListLimit     = 100
)

// ErrInvalidOrderFilter là lỗi bộ lọc của OrderList sai (thiếu người bán, nhãn hay trạng thái COD lạ); lớp HTTP đổi sang
// sentinel của order để ra mã lỗi như M2.
var ErrInvalidOrderFilter = errors.New("bộ lọc danh sách đơn không hợp lệ")

// Trạng thái tiền COD của bộ lọc codState (kế hoạch M3, Task M3-28) trên số dư của cash.shipment_cod_v của vận đơn hiện
// hành.
const (
	CODCollecting = "collecting" // còn phải thu: to_collect > 0
	CODHolding    = "holding"    // hãng đang giữ: carrier_holding > 0
	CODReceived   = "received"   // shop đã nhận: shop_received > 0
	CODNone       = "none"       // không có vận đơn hiện hành, hay cả ba ngăn ≤ 0
)

// shipmentLabelStatuses là các trạng thái vận đơn đặt nhãn riêng cho đơn confirmed (khớp orderview.Label).
const shipmentLabelStatuses = "('creating', 'awaiting_pickup', 'shipping', 'delivery_failed', 'returning', 'returned')"

// OrderSearch là phần tìm của danh sách đơn đã giải sẵn (order.ResolveListSearch giải: cần module customer, gói này
// không nhập module). CustomerRoots, NameRoots nil: không lọc theo nhóm khách đó; khác nil (kể cả rỗng): chỉ đơn của
// khách thuộc nhóm gốc trong danh sách. Tối đa một trong Code (mã đơn viết hoa), Phone (SĐT chuẩn hóa), PhoneTail (chữ
// số đảo ngược của đuôi SĐT, từ 4 số) khác rỗng.
type OrderSearch struct {
	CustomerRoots, NameRoots []uuid.UUID
	Code, Phone, PhoneTail   string
}

// OrderFilter là bộ lọc của OrderList. SellerID bắt buộc (ADR-29). Mỗi danh sách rỗng là không lọc; nhiều giá trị
// trong một danh sách là "hoặc", các bộ lọc khác nhau là "và". CreatedFrom ≤ created_at < CreatedTo. CarrierKey,
// ShipmentStatuses: hãng, trạng thái của vận đơn hiện hành; CODState: một trong CODCollecting, CODHolding, CODReceived,
// CODNone; PackingStatus: none, picking, packed ("" không lọc). WarehouseID: kho của đơn (nil không lọc). LabelPrinted:
// vận đơn hiện hành đã (true) hay chưa (false) in nhãn; khác nil thì chỉ đơn có vận đơn hiện hành (nil không lọc).
type OrderFilter struct {
	SellerID               uuid.UUID
	Labels                 []orderview.LabelKey
	Statuses               []string
	PendingReasons         []string
	Channels               []string
	TrafficSourceIDs       []uuid.UUID
	CareBy                 *uuid.UUID
	CreatedFrom, CreatedTo *time.Time
	DuplicateSuspect       *bool
	CarrierKey             string
	ShipmentStatuses       []string
	CODState               string
	PackingStatus          string
	WarehouseID            *uuid.UUID
	LabelPrinted           *bool
	// PackStep: ô con của nhóm Đóng gói (orderview.PackStepOf, Task 693); "" không lọc, ô lạ → ErrInvalidOrderFilter.
	PackStep orderview.PackStep
	// CancelKinds: chỉ đơn cancelled có loại hủy (orderview.CancelKindOf) thuộc danh sách (Task 635); loại lạ →
	// ErrInvalidOrderFilter.
	CancelKinds []orderview.CancelKind
	// TrackingCode: chỉ đơn có vận đơn (hiện hành hay cũ) mang mã vận đơn này, so sau NormalizeTrackingCode (khớp cả
	// chuỗi); chuẩn hóa ra rỗng → không lọc. OrderList, OrderCounts tự tra vận đơn (ShipmentIDsByTrackingCode) trước
	// khi dựng câu.
	TrackingCode string
	// VariantID: chỉ đơn có dòng của biến thể này (index order_items_variant).
	VariantID *uuid.UUID
	// IDs: chỉ các đơn này (khóa chính); nil không lọc, rỗng là không đơn nào.
	IDs    []uuid.UUID
	Search OrderSearch
	// StatusGroup: chỉ đơn thuộc nhóm trạng thái này (orderview.StatusGroupOf); "" không lọc, nhóm lạ →
	// ErrInvalidOrderFilter.
	StatusGroup orderview.StatusGroup
	// OrderType: ship, exchange, customer_return (cột order_type); "" không lọc, loại lạ → ErrInvalidOrderFilter.
	OrderType string
	// Report: danh sách mở từ một ô báo cáo (cột, ngày, phạm vi Page); nil không lọc.
	Report *OrderReport
	// PageID: chỉ đơn của Page này. Unassigned: chỉ đơn chưa gán nhân viên. NoTrafficSource: chỉ đơn không rõ nguồn.
	PageID                      *uuid.UUID
	Unassigned, NoTrafficSource bool
	// View: phạm vi xem của người gọi (PR PQ-5), áp cho cả danh sách lẫn số đếm; rỗng là thấy hết.
	View OrderView
	// trackingShipments: vận đơn khớp TrackingCode, do resolveTracking điền (rỗng: không đơn nào khớp).
	trackingShipments []uuid.UUID
}

// resolveTracking tra các vận đơn khớp f.TrackingCode (một lần, trước khi dựng câu) vào f.trackingShipments. Mã chuẩn
// hóa ra rỗng: bỏ lọc.
func (f *OrderFilter) resolveTracking(ctx context.Context, tx pgx.Tx) error {
	if f.TrackingCode = NormalizeTrackingCode(f.TrackingCode); f.TrackingCode == "" {
		return nil
	}
	ids, err := ShipmentIDsByTrackingCode(ctx, tx, f.SellerID, f.TrackingCode)
	if err != nil {
		return err
	}
	f.trackingShipments = ids
	return nil
}

// OrderShipment là vận đơn hiện hành của một đơn (fulfillment.shipments_v). TrackingCode "" khi hãng chưa cấp. Mode:
// api hay manual (cách nối của tài khoản lúc gửi); LabelPrintedAt nil khi chưa in nhãn của hãng.
type OrderShipment struct {
	ID, CarrierAccountID           uuid.UUID
	Code, CarrierKey, TrackingCode string
	Status, SubStatus, Mode        string
	StuckSince, LabelPrintedAt     *time.Time
	NeedsReview                    bool
}

// OrderCOD là số dư COD ba ngăn của vận đơn hiện hành (cash.shipment_cod_v), đồng.
type OrderCOD struct {
	ToCollect, CarrierHolding, ShopReceived int64
}

// OrderCursor là vị trí sau dòng cuối của một trang (created_at giảm, rồi id giảm). Giá trị rỗng: trang đầu (khi gửi
// vào), hết trang (khi OrderList trả).
type OrderCursor struct {
	CreatedAt time.Time
	ID        uuid.UUID
}

// OrderListRow là một đơn của danh sách. CustomerRootID, CustomerName là của khách gốc (nhóm sau gộp); ItemCount là
// tổng số lượng các dòng; Label là orderview.Label của bốn trục (trục vận đơn từ Shipment). Shipment nil: không có vận
// đơn hiện hành; COD nil: không có vận đơn hiện hành hay vận đơn chưa có bút toán COD. CustomerName, ShipPhone là dữ liệu
// cá nhân: LogValue của dòng chỉ ghi mã.
type OrderListRow struct {
	ID                    uuid.UUID
	Code                  string
	Label                 orderview.LabelKey
	Status, PendingReason string
	PackingStatus         string
	OrderType             string // ship, exchange, customer_return
	CustomerRootID        uuid.UUID
	CustomerName          string
	ShipPhone             logging.Phone
	GrandTotal, CodAmount int64
	ItemCount             int
	Channel               string
	TrafficSource         *uuid.UUID
	CareBy                *uuid.UUID
	CreatedAt             time.Time
	DuplicateSuspect      bool
	Shipment              *OrderShipment
	COD                   *OrderCOD
	// CancelReason là lý do hủy (Q18) của đơn cancelled, cancel_requested; rỗng khi không có.
	CancelReason string
	// CancelledViaCarrier: đơn hủy qua hãng ("HVC hủy", Task 593).
	CancelledViaCarrier bool
	// CancelKind là loại hủy theo Nhanh (orderview.CancelKindOf) của đơn cancelled; rỗng với đơn khác (Task 635).
	CancelKind orderview.CancelKind
	// CustomerDelivered, CustomerReturned: số đơn giao xong, hoàn của khách gốc (số M2 ở customer.customers_v) cho
	// "Nhận d/n" (Task 593).
	CustomerDelivered, CustomerReturned int
	// ResendNeeded: đơn đã xác nhận, không còn vận đơn hiện hành mà từng có vận đơn bị hủy ("Cần gửi lại", Task 693).
	ResendNeeded bool
	// DiscountTotal là tổng giảm của đơn (giảm dòng + giảm cả đơn + mã), đồng.
	DiscountTotal int64
	// LabelBefore là nhãn của đơn trước bước đang chờ hãng (orderview.LabelBefore): có khi Label là sending hay
	// cancel_requested, rỗng với nhãn khác.
	LabelBefore orderview.LabelKey
}

// LogValue chỉ ghi mã đơn (không tên khách, SĐT).
func (r OrderListRow) LogValue() slog.Value {
	return slog.GroupValue(slog.String("id", r.ID.String()), slog.String("code", r.Code))
}

// OrderList trả một trang đơn của người bán f.SellerID theo f, mới nhất trước, keyset (created_at, id) giảm dần sau
// cursor (rỗng: trang đầu), và con trỏ trang sau (rỗng khi hết). limit ≤ 0: DefaultOrderListLimit; tối đa
// MaxOrderListLimit. Đơn tạo sau lần đọc trang trước không chen vào trang sau. Ghép ord.orders_v ⟕
// fulfillment.shipments_v (vận đơn hiện hành, cùng người bán) ⟕ cash.shipment_cod_v. Lỗi: ErrInvalidOrderFilter. Chạy
// trong tenancy.WithTenant.
func OrderList(ctx context.Context, tx pgx.Tx, f OrderFilter, cursor OrderCursor, limit int) ([]OrderListRow, OrderCursor, error) {
	limit = clampOrderLimit(limit)
	if err := f.resolveTracking(ctx, tx); err != nil {
		return nil, OrderCursor{}, err
	}
	sql, args, err := orderListSQL(f, cursor, limit)
	if err != nil {
		return nil, OrderCursor{}, err
	}
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, OrderCursor{}, fmt.Errorf("đọc danh sách đơn: %w", err)
	}
	out, err := pgx.CollectRows(rows, scanOrderListRow)
	if err != nil {
		return nil, OrderCursor{}, fmt.Errorf("đọc danh sách đơn: %w", err)
	}
	var next OrderCursor
	if len(out) > limit {
		out = out[:limit]
		last := out[len(out)-1]
		next = OrderCursor{CreatedAt: last.CreatedAt, ID: last.ID}
	}
	return out, next, nil
}

// scanOrderListRow đọc một dòng của orderListSQL và tính nhãn gộp bằng orderview.Label.
func scanOrderListRow(r pgx.CollectableRow) (OrderListRow, error) {
	var (
		o                                          OrderListRow
		items                                      int64
		shipID, accountID                          pgtype.UUID
		code, carrier, tracking, status, sub, mode pgtype.Text
		stuck, printed                             pgtype.Timestamptz
		review                                     pgtype.Bool
		toCollect, holding, received               pgtype.Int8
		cancelReason, cancelKind                   pgtype.Text
		delivered, returned                        int32
	)
	if err := r.Scan(&o.ID, &o.Code, &o.Status, &o.PendingReason, &o.PackingStatus, &o.CustomerRootID, &o.CustomerName,
		&o.ShipPhone, &o.GrandTotal, &o.CodAmount, &items, &o.Channel, &o.TrafficSource, &o.CareBy, &o.CreatedAt,
		&o.DuplicateSuspect, &shipID, &code, &carrier, &tracking, &status, &sub, &stuck, &review,
		&toCollect, &holding, &received, &accountID, &mode, &printed, &cancelReason, &o.CancelledViaCarrier,
		&delivered, &returned, &o.ResendNeeded, &cancelKind, &o.DiscountTotal, &o.OrderType); err != nil {
		return OrderListRow{}, err //nolint:wrapcheck // bên gọi bọc
	}
	o.ItemCount = int(items)
	o.CancelReason = cancelReason.String
	o.CustomerDelivered, o.CustomerReturned = int(delivered), int(returned)
	axes := orderview.Axes{
		Status: o.Status, PendingReason: o.PendingReason, PackingStatus: o.PackingStatus, OrderType: o.OrderType,
	}
	if shipID.Valid {
		o.Shipment = &OrderShipment{
			ID: shipID.Bytes, CarrierAccountID: accountID.Bytes, Code: code.String, CarrierKey: carrier.String,
			TrackingCode: tracking.String, Status: status.String, SubStatus: sub.String, Mode: mode.String,
			NeedsReview: review.Bool,
		}
		if stuck.Valid {
			t := stuck.Time
			o.Shipment.StuckSince = &t
		}
		if printed.Valid {
			t := printed.Time
			o.Shipment.LabelPrintedAt = &t
		}
		axes.ShipmentStatus = o.Shipment.Status
	}
	if toCollect.Valid {
		o.COD = &OrderCOD{ToCollect: toCollect.Int64, CarrierHolding: holding.Int64, ShopReceived: received.Int64}
	}
	o.Label = orderview.Label(axes)
	o.LabelBefore = orderview.LabelBefore(axes)
	if o.Status == "cancelled" {
		o.CancelKind = orderview.CancelKindOf(cancelKind.String, o.CancelReason, o.CancelledViaCarrier)
	}
	return o, nil
}

func clampOrderLimit(n int) int {
	switch {
	case n <= 0:
		return DefaultOrderListLimit
	case n > MaxOrderListLimit:
		return MaxOrderListLimit
	}
	return n
}

// OrderLabelCond trả điều kiện SQL của nhãn l, khớp từng nhánh của orderview.Label (trục vận đơn: ss là trạng thái vận
// đơn hiện hành, ” khi không có). Đoạn SQL là hằng, gắn với hai bí danh: o là ord.orders_v, s là
// fulfillment.shipments_v của vận đơn hiện hành (LEFT JOIN; NULL khi chưa có); câu của bên gọi phải dựng đúng hai bí
// danh đó. Nhãn lạ → ErrInvalidOrderFilter.
func OrderLabelCond(l orderview.LabelKey) (string, error) {
	const confirmed = "o.status = 'confirmed' AND o.order_type <> 'customer_return' AND "
	if c, ok := confirmedLabelCond(l, confirmed, "COALESCE(s.status, '')"); ok {
		if l == orderview.LabelShipping { // đơn trả hàng đang về (ADR-52)
			c = "(" + c + " OR (o.status = 'confirmed' AND o.order_type = 'customer_return'))"
		}
		return c, nil
	}
	switch l {
	case orderview.LabelDraft, orderview.LabelCancelRequested, orderview.LabelCancelled, orderview.LabelDelivered,
		orderview.LabelReturned:
		return "o.status = '" + string(l) + "'", nil
	case orderview.LabelNew:
		return "(o.status = 'new' AND o.pending_reason NOT IN " +
			"('discount_approval', 'awaiting_customer', 'out_of_stock', 'awaiting_payment'))", nil
	case orderview.LabelAwaitingDiscountApproval:
		return "(o.status = 'new' AND o.pending_reason = 'discount_approval')", nil
	case orderview.LabelAwaitingPayment, orderview.LabelAwaitingCustomer, orderview.LabelOutOfStock:
		return "(o.status = 'new' AND o.pending_reason = '" + string(l) + "')", nil
	default:
		return "", fmt.Errorf("nhãn đơn lạ: %w", ErrInvalidOrderFilter)
	}
}

// confirmedLabelCond trả điều kiện của các nhãn suy từ đơn đã xác nhận (trục vận đơn, đóng gói); false với nhãn khác.
// status là điều kiện trạng thái đơn (kết thúc bằng AND), ss là biểu thức trạng thái vận đơn; cả hai là chuỗi hằng.
func confirmedLabelCond(l orderview.LabelKey, status, ss string) (string, bool) {
	noShipLbl := ss + " NOT IN " + shipmentLabelStatuses
	switch l {
	case orderview.LabelSending:
		return "(" + status + ss + " = 'creating')", true
	case orderview.LabelAwaitingPickup, orderview.LabelShipping, orderview.LabelDeliveryFailed:
		return "(" + status + ss + " = '" + string(l) + "')", true
	case orderview.LabelReturning:
		return "(" + status + ss + " IN ('returning', 'returned'))", true
	case orderview.LabelPacking:
		return "(" + status + noShipLbl + " AND o.packing_status = 'picking')", true
	case orderview.LabelPacked:
		return "(" + status + "o.packing_status = 'packed' AND " + ss + " = '')", true
	case orderview.LabelConfirmed:
		return "(" + status + noShipLbl + " AND o.packing_status <> 'picking' AND NOT (o.packing_status = 'packed' AND " +
			ss + " = ''))", true
	default:
		return "", false
	}
}

// statusGroupCond trả điều kiện SQL (bí danh o, s như OrderLabelCond) của nhóm g, khớp orderview.StatusGroupOf: các
// nhãn của nhóm (đơn hủy trừ loại Hết hàng), cộng đơn đang yêu cầu hủy có nhãn trước đó thuộc nhóm (như
// orderview.LabelBefore: xét như đơn đã xác nhận, vận đơn đã báo hãng hủy tính là chờ thu gom). Nhóm lạ →
// ErrInvalidOrderFilter. Danh sách lọc và số đếm theo nhóm cùng dùng hàm này.
func statusGroupCond(g orderview.StatusGroup) (string, error) {
	const (
		requested = "o.status = 'cancel_requested' AND "
		before    = "CASE COALESCE(s.status, '') WHEN 'cancel_requested' THEN 'awaiting_pickup' ELSE COALESCE(s.status, '') END"
	)
	labels := orderview.StatusGroupLabels(g)
	if labels == nil {
		return "", fmt.Errorf("nhóm trạng thái lạ: %w", ErrInvalidOrderFilter)
	}
	var conds []string
	for _, l := range labels {
		c, err := OrderLabelCond(l)
		if err != nil {
			return "", err
		}
		if l == orderview.LabelCancelled {
			outOf, err := cancelKindCond(orderview.CancelOutOfStock)
			if err != nil {
				return "", err
			}
			c = "(" + c + " AND NOT " + outOf + ")"
		}
		conds = append(conds, c)
		if c, ok := confirmedLabelCond(l, requested, before); ok {
			conds = append(conds, c)
		}
	}
	return "(" + strings.Join(conds, " OR ") + ")", nil
}

// packStepCond trả điều kiện SQL (bí danh o, s như OrderLabelCond) của ô con st, khớp orderview.PackStepOf: Chưa gửi
// hãng là các nhãn khác Chờ thu gom của nhóm Đóng gói; hai ô kia là Chờ thu gom chia theo đã đóng gói. Ô lạ →
// ErrInvalidOrderFilter.
func packStepCond(st orderview.PackStep) (string, error) {
	pickup, err := OrderLabelCond(orderview.LabelAwaitingPickup)
	if err != nil {
		return "", err
	}
	switch st {
	case orderview.PackToPack:
		return "(" + pickup + " AND o.packing_status <> 'packed')", nil
	case orderview.PackToPickup:
		return "(" + pickup + " AND o.packing_status = 'packed')", nil
	case orderview.PackToSend:
		var conds []string
		for _, l := range orderview.GroupLabels(orderview.GroupPack) {
			if l == orderview.LabelAwaitingPickup {
				continue
			}
			c, err := OrderLabelCond(l)
			if err != nil {
				return "", err
			}
			conds = append(conds, c)
		}
		return "(" + strings.Join(conds, " OR ") + ")", nil
	}
	return "", fmt.Errorf("ô con đóng gói lạ: %w", ErrInvalidOrderFilter)
}

// cancelKindCond trả điều kiện SQL (trên bí danh o) của loại hủy k, khớp từng nhánh của orderview.CancelKindOf (kiểu
// hủy đã lưu o.cancel_kind đọc trước, rỗng thì luật cũ theo lý do; deleted vào nhóm hệ thống); chỉ đơn cancelled. Loại
// lạ → ErrInvalidOrderFilter.
func cancelKindCond(k orderview.CancelKind) (string, error) {
	const (
		cancelled = "o.status = 'cancelled' AND "
		notVia    = cancelled + "NOT o.cancelled_via_carrier AND "
		kind      = "COALESCE(o.cancel_kind, '')"
		reason    = "COALESCE(o.cancel_reason, '')"
		system    = "(" + reason + " IN ('draft_expired', 'payment_timeout', 'deleted') OR (" + reason + " = 'duplicate' AND " + kind + " = ''))"
		outOf     = "(" + kind + " = 'out_of_stock' OR (" + kind + " <> 'customer' AND " + reason + " = 'out_of_stock'))"
	)
	switch k {
	case orderview.CancelByCarrier:
		return "(" + cancelled + "o.cancelled_via_carrier)", nil
	case orderview.CancelBySystem:
		return "(" + notVia + system + ")", nil
	case orderview.CancelOutOfStock:
		return "(" + notVia + "NOT " + system + " AND " + outOf + ")", nil
	case orderview.CancelByCustomer:
		return "(" + notVia + "NOT " + system + " AND NOT " + outOf + ")", nil
	}
	return "", fmt.Errorf("loại hủy lạ: %w", ErrInvalidOrderFilter)
}

// codCond trả điều kiện SQL của trạng thái COD st trên số dư cod (LATERAL, NULL khi chưa có bút toán).
func codCond(st string) (string, error) {
	switch st {
	case CODCollecting:
		return "cod.to_collect > 0", nil
	case CODHolding:
		return "cod.carrier_holding > 0", nil
	case CODReceived:
		return "cod.shop_received > 0", nil
	case CODNone:
		return "(cod.shipment_id IS NULL OR (cod.to_collect <= 0 AND cod.carrier_holding <= 0 AND cod.shop_received <= 0))", nil
	}
	return "", fmt.Errorf("trạng thái COD lạ: %w", ErrInvalidOrderFilter)
}

// sqlArgs gom tham số $n của một câu dựng lúc chạy.
type sqlArgs struct{ args []any }

// add thêm v và trả chỗ giữ $n của nó.
func (a *sqlArgs) add(v any) string {
	a.args = append(a.args, v)
	return "$" + strconv.Itoa(len(a.args))
}

// orderListSQL dựng câu danh sách trên view: điều kiện seller_id luôn có (ADR-29), mọi giá trị là tham số ($n), chỉ
// chuỗi hằng của OrderLabelCond, codCond ghép vào câu. Số dư COD đọc theo từng vận đơn (LATERAL: điều kiện shipment_id
// đẩy xuống dưới GROUP BY của view, index cod_ledger_entries_shipment_account). Khách: hồ sơ thuộc nhóm gốc
// (customer.customers_v, index customers_root rồi orders_customer_created). Mở từ báo cáo (f.Report): vận đơn đọc theo
// khóa chính của từng đơn (orderListShipmentByKey). Lấy limit + 1 dòng để biết còn trang sau.
func orderListSQL(f OrderFilter, c OrderCursor, limit int) (string, []any, error) {
	a := &sqlArgs{}
	where, err := orderWhere(f, a)
	if err != nil {
		return "", nil, err
	}
	if c != (OrderCursor{}) {
		where = append(where, "(o.created_at, o.id) < ("+a.add(c.CreatedAt)+"::timestamptz, "+a.add(c.ID)+"::uuid)")
	}
	shipment := orderListShipment
	if f.Report != nil {
		shipment = orderListShipmentByKey
	}
	return orderListSelect + shipment + orderListCOD + strings.Join(where, "\n  AND ") + `
ORDER BY o.created_at DESC, o.id DESC
LIMIT ` + a.add(limit+1), a.args, nil
}

// orderWhere trả mọi điều kiện của bộ lọc f trên hai bí danh o (ord.orders_v), s (vận đơn hiện hành), cod (số dư COD,
// chỉ khi lọc CODState): người bán luôn có (ADR-29; thiếu → ErrInvalidOrderFilter), nhãn, cột của đơn, vận đơn, tìm.
// Danh sách (orderListSQL) và số đếm theo nhãn (orderCountSQL, bỏ nhãn và loại hủy) dùng chung một bộ điều kiện.
func orderWhere(f OrderFilter, a *sqlArgs) ([]string, error) {
	if f.SellerID == uuid.Nil {
		return nil, fmt.Errorf("danh sách đơn thiếu người bán: %w", ErrInvalidOrderFilter)
	}
	// Đơn đã xóa (deleted_at, migration 0803) không thuộc danh sách hay số đếm nào: chỉ còn ở "Lịch sử sửa xóa".
	seller := a.add(f.SellerID)
	where := append([]string{"o.seller_id = " + seller, "o.deleted_at IS NULL"}, orderViewConds(f.View, seller, a)...)
	labels, err := labelConds(f)
	if err != nil {
		return nil, err
	}
	where = append(where, labels...)
	if f.PackStep != "" {
		cond, err := packStepCond(f.PackStep)
		if err != nil {
			return nil, err
		}
		where = append(where, cond)
	}
	groupType, err := groupAndTypeConds(f, a)
	if err != nil {
		return nil, err
	}
	where = append(where, groupType...)
	where = append(where, orderFieldConds(f, a)...)
	ship, err := shipmentConds(f, a)
	if err != nil {
		return nil, err
	}
	return append(append(where, ship...), searchConds(f.Search, a)...), nil
}

// labelConds: điều kiện của nhãn và loại hủy, hợp của cả hai (tab "Hết hàng" gồm đơn đang chờ hàng và đơn đã hủy vì hết
// hàng). Có loại hủy thì nhãn cancelled chỉ còn các loại đó. Không lọc gì → rỗng; giá trị lạ → ErrInvalidOrderFilter.
func labelConds(f OrderFilter) ([]string, error) {
	var conds []string
	for _, l := range f.Labels {
		cond, err := OrderLabelCond(l)
		if err != nil {
			return nil, err
		}
		if l != orderview.LabelCancelled || len(f.CancelKinds) == 0 {
			conds = append(conds, cond)
		}
	}
	for _, k := range f.CancelKinds {
		cond, err := cancelKindCond(k)
		if err != nil {
			return nil, err
		}
		conds = append(conds, cond)
	}
	if len(conds) == 0 {
		return nil, nil
	}
	return []string{"(" + strings.Join(conds, " OR ") + ")"}, nil
}

// groupAndTypeConds: điều kiện của nhóm trạng thái, loại đơn và phần mở từ báo cáo (orderReportConds); giá trị lạ →
// ErrInvalidOrderFilter.
func groupAndTypeConds(f OrderFilter, a *sqlArgs) ([]string, error) {
	var where []string
	if f.StatusGroup != "" {
		cond, err := statusGroupCond(f.StatusGroup)
		if err != nil {
			return nil, err
		}
		where = append(where, cond)
	}
	switch f.OrderType {
	case "":
	case "ship", "exchange", "customer_return":
		where = append(where, "o.order_type = "+a.add(f.OrderType))
	default:
		return nil, fmt.Errorf("loại đơn lạ: %w", ErrInvalidOrderFilter)
	}
	report, err := orderReportConds(f, a)
	if err != nil {
		return nil, err
	}
	return append(where, report...), nil
}

// orderFieldConds: điều kiện trên cột của đơn (trạng thái, lý do chờ, kênh, nguồn, người phụ trách, ngày, nghi trùng,
// đóng gói).
func orderFieldConds(f OrderFilter, a *sqlArgs) []string {
	var where []string
	if len(f.Statuses) > 0 {
		where = append(where, "o.status = ANY("+a.add(f.Statuses)+"::text[])")
	}
	if len(f.PendingReasons) > 0 {
		where = append(where, "o.pending_reason = ANY("+a.add(f.PendingReasons)+"::text[])")
	}
	if len(f.Channels) > 0 {
		where = append(where, "o.channel = ANY("+a.add(f.Channels)+"::text[])")
	}
	if len(f.TrafficSourceIDs) > 0 {
		where = append(where, "o.traffic_source_id = ANY("+a.add(f.TrafficSourceIDs)+"::uuid[])")
	}
	if f.CareBy != nil {
		where = append(where, "o.care_by = "+a.add(*f.CareBy))
	}
	if f.CreatedFrom != nil {
		where = append(where, "o.created_at >= "+a.add(*f.CreatedFrom))
	}
	if f.CreatedTo != nil {
		where = append(where, "o.created_at < "+a.add(*f.CreatedTo))
	}
	if f.DuplicateSuspect != nil {
		where = append(where, "o.duplicate_suspect = "+a.add(*f.DuplicateSuspect))
	}
	if f.PackingStatus != "" {
		where = append(where, "o.packing_status = "+a.add(f.PackingStatus))
	}
	if f.WarehouseID != nil {
		where = append(where, "o.warehouse_id = "+a.add(*f.WarehouseID))
	}
	if f.IDs != nil {
		where = append(where, "o.id = ANY("+a.add(f.IDs)+"::uuid[])")
	}
	if f.VariantID != nil {
		where = append(where, "EXISTS (SELECT 1 FROM ord.order_items_v AS vi WHERE vi.tenant_id = o.tenant_id"+
			" AND vi.seller_id = o.seller_id AND vi.order_id = o.id AND vi.variant_id = "+a.add(*f.VariantID)+")")
	}
	if f.TrackingCode != "" {
		// Đơn của các vận đơn đã tra (khóa chính của vận đơn rồi khóa chính của đơn); mảng rỗng: không đơn nào.
		where = append(where, "o.id IN (SELECT ts.order_id FROM fulfillment.shipments_v AS ts WHERE ts.seller_id = o.seller_id"+
			" AND ts.id = ANY("+a.add(append([]uuid.UUID{}, f.trackingShipments...))+"::uuid[]))")
	}
	return where
}

// shipmentConds: điều kiện trên vận đơn hiện hành (hãng, trạng thái) và số dư COD. Trạng thái COD lạ →
// ErrInvalidOrderFilter.
func shipmentConds(f OrderFilter, a *sqlArgs) ([]string, error) {
	var where []string
	if f.CarrierKey != "" {
		where = append(where, "s.carrier_key = "+a.add(f.CarrierKey))
	}
	if len(f.ShipmentStatuses) > 0 {
		where = append(where, "s.status = ANY("+a.add(f.ShipmentStatuses)+"::text[])")
	}
	switch {
	case f.LabelPrinted == nil:
	case *f.LabelPrinted:
		where = append(where, "s.label_printed_at IS NOT NULL")
	default:
		where = append(where, "s.id IS NOT NULL AND s.label_printed_at IS NULL")
	}
	if f.CODState != "" {
		cond, err := codCond(f.CODState)
		if err != nil {
			return nil, err
		}
		where = append(where, cond)
	}
	return where, nil
}

// searchConds: điều kiện của phần tìm (nhóm khách, mã đơn, SĐT đủ, đuôi SĐT).
func searchConds(s OrderSearch, a *sqlArgs) []string {
	var where []string
	for _, group := range [][]uuid.UUID{s.CustomerRoots, s.NameRoots} {
		if group == nil {
			continue
		}
		where = append(where, "o.customer_id IN (SELECT g.id FROM customer.customers_v AS g WHERE g.root_id = ANY("+
			a.add(group)+"::uuid[]))")
	}
	switch {
	case s.Code != "":
		where = append(where, "o.code = "+a.add(s.Code))
	case s.Phone != "":
		where = append(where, "o.ship_phone = "+a.add(s.Phone))
	case s.PhoneTail != "":
		// Khoảng [lo, hi) theo thứ tự byte (toán tử text_pattern_ops, index orders_ship_phone_reversed).
		lo := s.PhoneTail
		hi := lo[:len(lo)-1] + string(lo[len(lo)-1]+1)
		where = append(where, "o.ship_phone_reversed ~>=~ "+a.add(lo)+"::text AND o.ship_phone_reversed ~<~ "+a.add(hi)+"::text")
	}
	return where
}

// orderListSelect, một trong hai cách nối vận đơn hiện hành, rồi orderListCOD là phần SELECT … WHERE của orderListSQL
// (điều kiện nối sau).
const orderListSelect = `SELECT o.id, o.code, o.status, o.pending_reason, o.packing_status, r.id, r.full_name, o.ship_phone,
       o.grand_total, o.cod_amount,
       COALESCE((SELECT sum(i.quantity) FROM ord.order_items_v AS i
                 WHERE i.tenant_id = o.tenant_id AND i.seller_id = o.seller_id AND i.order_id = o.id), 0)::bigint,
       o.channel, o.traffic_source_id, o.care_by, o.created_at, o.duplicate_suspect,
       s.id, s.code, s.carrier_key, s.tracking_code, s.status, s.sub_status, s.stuck_since, s.needs_review,
       cod.to_collect, cod.carrier_holding, cod.shop_received, s.carrier_account_id, s.mode, s.label_printed_at,
       o.cancel_reason, o.cancelled_via_carrier, r.delivered_count, r.returned_count,
       CASE WHEN o.status = 'confirmed' AND o.current_shipment_id IS NULL THEN COALESCE((
           SELECT true FROM fulfillment.shipments_v AS x
           WHERE x.tenant_id = o.tenant_id AND x.order_id = o.id AND x.seller_id = o.seller_id AND x.status = 'cancelled'
           LIMIT 1), false) ELSE false END,
       o.cancel_kind, o.discount_total, o.order_type
FROM ord.orders_v AS o
JOIN customer.customers_v AS c ON c.id = o.customer_id
JOIN customer.customers_v AS r ON r.id = c.root_id
`

// orderListShipment để planner tự chọn chiều nối: lọc theo trạng thái vận đơn thì đi từ index của vận đơn.
const orderListShipment = `LEFT JOIN fulfillment.shipments_v AS s ON s.id = o.current_shipment_id AND s.seller_id = o.seller_id
`

// orderListShipmentByKey cho cùng kết quả với orderListShipment (id là khóa chính) nhưng LIMIT 1 buộc đọc vận đơn theo
// khóa chính của từng đơn, như orderCountSQL. Kỳ báo cáo cộng điều kiện cột (CASE, planner đoán rất ít đơn khớp) làm
// phép nối thường băm cả bảng vận đơn.
const orderListShipmentByKey = `LEFT JOIN LATERAL (
    SELECT sh.id, sh.code, sh.carrier_key, sh.tracking_code, sh.status, sh.sub_status, sh.stuck_since, sh.needs_review,
           sh.carrier_account_id, sh.mode, sh.label_printed_at, sh.created_at
    FROM fulfillment.shipments_v AS sh
    WHERE sh.id = o.current_shipment_id AND sh.seller_id = o.seller_id
    LIMIT 1
) AS s ON true
`

const orderListCOD = `LEFT JOIN LATERAL (
    SELECT b.shipment_id, b.to_collect, b.carrier_holding, b.shop_received
    FROM cash.shipment_cod_v AS b
    WHERE b.shipment_id = s.id
) AS cod ON true
WHERE `
