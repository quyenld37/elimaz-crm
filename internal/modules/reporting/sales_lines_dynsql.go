package reporting

import (
	"fmt"

	"github.com/google/uuid"
)

// salesLinesName là tên CTE mà salesLinesSQL dựng; câu dùng nó đọc qua hằng này.
const salesLinesName = "sales_lines"

// checkSalesLines kiểm đầu vào của salesLinesSQL: thiếu người bán hay thiếu kỳ → ErrBadParams. Gọi trước salesLinesSQL.
func checkSalesLines(s DataScope, p Period) error {
	if s.SellerID == uuid.Nil {
		return fmt.Errorf("dòng bán thiếu người bán: %w", ErrBadParams)
	}
	if p.IsZero() || !p.Start.Before(p.End) {
		return fmt.Errorf("dòng bán thiếu kỳ: %w", ErrBadParams)
	}
	return nil
}

// salesLinesSQL dựng CTE "sales_lines AS (…)": hàng đã bán của kỳ [p.Start, p.End) trong phạm vi Page của s và các kho đã
// lọc (rỗng: mọi kho). Doanh thu (BC-2) và Bán chạy (BC-3) cùng đọc CTE này nên luôn khớp nhau. Gọi checkSalesLines trước.
//
// Hợp đồng cột, đúng thứ tự:
//
//	day            text    ngày giờ Việt Nam YYYY-MM-DD: ngày giao cuối của đơn (dòng bán), ngày kho nhận (dòng trả)
//	order_id       uuid    đơn gốc, kể cả ở dòng trả
//	order_item_id  uuid    dòng của đơn gốc; một dòng đơn có tối đa một dòng bán, và một dòng trả cho mỗi phiếu
//	variant_id     uuid
//	warehouse_id   uuid    kho của đơn
//	qty            bigint  dương: số khách đã nhận; ÂM: số khách trả kho đã nhận. Không bao giờ 0
//	gross          bigint  tiền hàng trước mọi giảm giá (đơn giá lúc mua), cùng dấu với qty
//	discount       bigint  phần giảm giá của gross, gồm cả tiêu điểm (pointsSQL tách), cùng dấu với qty; gross − discount là doanh thu
//	cost           bigint  Giá vốn đã lưu lúc giao, cùng dấu với qty; NULL khi thiếu, hoặc khi s.CostRead sai
//	missing_cost   bigint  1 khi thiếu Giá vốn (không phải 0 đồng), 0 khi có; luôn 0 khi s.CostRead sai
//	return_id      uuid    phiếu trả của dòng trả; NULL ở dòng bán
//
// Dòng bán: đơn giao hàng (ship) và đơn thay thế khi đổi hàng (exchange) chưa xóa, có lần giao cuối trong kỳ (anchorDelivered, xét toàn bộ lịch sử). Đơn đang Thành công: số mua
// trừ phần khách không nhận (phiếu partial_delivery). Đơn đã bị hãng đảo (đang hoàn, đã hoàn): chỉ phần giao một phần còn
// trong inventory.order_item_costs_v, không có thì không phải dòng bán. Tiền phần không nhận là floor(net × u / quantity),
// đúng cách chia của order.priceReturnLines, nên trả hết thì cộng lại đúng 0.
//
// Dòng trả: phiếu khách trả và phiếu đổi hàng kho nhận trong kỳ, bỏ món thiếu, tiền là số đã hoàn của dòng phiếu; chỉ khi
// dòng đơn gốc là dòng bán. Đổi hàng tính cả hai vế như Nhanh (chủ shop 25/12/2026): trừ món cũ ở ngày kho nhận, cộng món
// mới ở ngày giao, nên khách đổi món đắt hơn thì doanh thu tăng đúng phần chênh lệch.
//
// Giá vốn: một dòng đơn có thể có hai dòng trong view (giao một phần rồi giao nốt) nên cộng lại trong LATERAL, không nối
// thẳng. Hàng trả lấy hiệu hai mức cộng dồn của tổng đó, nên trả hết trừ đúng tổng đã ghi.
//
// Mỗi bước là một LATERAL có LIMIT hay OFFSET 0, hoặc gộp một dòng, để planner đi từ mốc trong kỳ rồi tra từng đơn, từng
// dòng bằng chỉ mục, không đổi thành phép nối quét cả bảng.
func salesLinesSQL(s DataScope, p Period, warehouses []uuid.UUID, b *sqlBuilder) string {
	delivered := anchorSQL[anchorDelivered]
	start, end := b.Arg(p.Start), b.Arg(p.End)
	within := func(at string) string { return at + " >= " + start + " AND " + at + " < " + end }

	order := salesOrderSQL(s, warehouses, b)
	sold := `CROSS JOIN LATERAL (SELECT (CASE WHEN o.status = 'delivered' THEN i.quantity - coalesce((
			SELECT sum(ui.quantity) FROM ord.returns_v u JOIN ord.return_items_v ui ON ui.return_id = u.id AND ui.order_item_id = i.id
			WHERE u.order_id = o.id AND u.kind = 'partial_delivery' AND u.status <> 'cancelled'), 0)
		ELSE coalesce((SELECT sum(ic.quantity) FROM inventory.order_item_costs_v ic WHERE ic.order_item_id = i.id), 0) END)::bigint AS qty OFFSET 0) n`

	c := salesCosts(s.CostRead)

	return salesLinesName + ` AS (
SELECT to_char((x.at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD') AS day, x.order_id, x.order_item_id, x.variant_id,
	x.warehouse_id, x.qty, x.gross, x.gross - x.amount AS discount, x.cost, ` + c.missing + `::bigint AS missing_cost, x.return_id
FROM (
	SELECT ev.at, o.id AS order_id, i.id AS order_item_id, i.variant_id, o.warehouse_id, n.qty, n.qty * i.unit_price AS gross,
		i.net_amount - div(i.net_amount::numeric * (i.quantity - n.qty), i.quantity)::bigint AS amount, ` + c.sale + ` AS cost, NULL::uuid AS return_id
	FROM (SELECT ev.order_id, max(` + delivered.at + `) AS at FROM ` + delivered.from + `
		WHERE ` + delivered.cond + ` AND ` + within(delivered.at) + ` GROUP BY ev.order_id) ev
	` + order + `
	CROSS JOIN LATERAL (
		SELECT oi.id, oi.variant_id, oi.quantity, oi.unit_price, oi.net_amount FROM ord.order_items_v oi
		WHERE oi.order_id = o.id AND oi.seller_id = o.seller_id OFFSET 0) i
	` + sold + c.join + `
	WHERE n.qty > 0
	UNION ALL
	SELECT ev.received_at, o.id, i.id, i.variant_id, o.warehouse_id, (ri.missing_qty - ri.quantity)::bigint,
		(ri.missing_qty - ri.quantity)::bigint * i.unit_price, -ri.refund_amount, ` + c.returned + `, ev.id
	FROM ord.returns_v ev
	` + order + `
	CROSS JOIN LATERAL (
		SELECT r.order_item_id, r.quantity, r.missing_qty, r.refund_amount FROM ord.return_items_v r
		WHERE r.return_id = ev.id AND r.quantity > r.missing_qty OFFSET 0) ri
	CROSS JOIN LATERAL (
		SELECT oi.id, oi.variant_id, oi.quantity, oi.unit_price, oi.net_amount FROM ord.order_items_v oi
		WHERE oi.id = ri.order_item_id AND oi.order_id = o.id AND oi.seller_id = o.seller_id LIMIT 1) i
	` + sold + c.join + c.joinBefore + `
	WHERE ev.kind IN ('customer_return', 'exchange') AND ev.status <> 'cancelled' AND ` + within("ev.received_at") + ` AND n.qty > 0
) x
)`
}

// salesOrderSQL là phép nối đơn o của sự kiện ev (lần giao, phiếu trả): đơn giao hàng hay đơn thay thế, chưa xóa, trong phạm vi
// Page của s và các kho đã lọc. Đủ cột cho queries.ReportColumnExpr, kèm số hiệu và phí ship khách trả cho sổ doanh thu.
func salesOrderSQL(s DataScope, warehouses []uuid.UUID, b *sqlBuilder) string {
	return `CROSS JOIN LATERAL (
		SELECT o.id, o.seller_id, o.code, o.status, o.warehouse_id, o.order_type, o.channel, o.channel_account_id, o.traffic_source_id,
			o.shipping_fee_charged,
			o.pending_reason, o.packing_status, o.cancel_kind, o.cancel_reason, o.cancelled_via_carrier, o.current_shipment_id
		FROM ord.orders_v o
		WHERE o.id = ev.order_id AND o.seller_id = ` + b.Arg(s.SellerID) + ` AND o.order_type IN ('ship', 'exchange') AND o.deleted_at IS NULL` +
		pageWarehouseConds(s, warehouses, b) + `
		LIMIT 1) o`
}

// returnGoodsSQL là FROM … WHERE của các phiếu trả ev chưa hủy có mốc at (cột của ev) trong kỳ, kể cả phiếu kho chưa nhận: o là đơn gốc
// (salesOrderSQL), s là vận đơn hiện hành của nó, g.goods là tiền hàng trả sau giảm giá. Đơn đặt và Kênh bán trừ số này theo ngày tạo
// phiếu như Nhanh; Doanh thu, Bán chạy đi theo dòng trả của salesLinesSQL. Bên gọi thêm loại phiếu, và điều kiện cột báo cáo của đơn
// gốc: đơn báo cáo không còn tính (hãng đảo sang hoàn, đã hủy) thì phiếu của nó cũng không trừ, kẻo một đơn bị trừ hai lần.
func returnGoodsSQL(s DataScope, p Period, at string, warehouses []uuid.UUID, b *sqlBuilder) string {
	return `FROM ord.returns_v ev
	` + salesOrderSQL(s, warehouses, b) + `
	` + currentShipmentSQL + `
	CROSS JOIN LATERAL (
		SELECT coalesce(sum(ri.refund_amount), 0)::bigint AS goods FROM ord.return_items_v ri WHERE ri.return_id = ev.id) g
	WHERE ev.status <> 'cancelled' AND ` + at + ` >= ` + b.Arg(p.Start) + ` AND ` + at + ` < ` + b.Arg(p.End)
}

// pointsSQL là biểu thức tiền giảm do tiêu điểm (points_discount của đơn) của l, một lần giao hay một phiếu trả đã gộp từ
// sales_lines: cột order_id, return_id, gross, discount; dấu theo gross, đơn không tiêu điểm là 0. Chia theo tiền hàng sau giảm giá
// (net) của phần giao hay trả trên của cả đơn; đơn được giảm hết tiền hàng thì không có net để chia, dùng giá bán. Phiếu trả lấy
// hiệu hai mức cộng dồn (before là phần các phiếu nhận trước đã trả), nên trả hết thì trừ đúng số đã cộng.
func pointsSQL(s DataScope, b *sqlBuilder) string {
	return `coalesce((
		SELECT (CASE WHEN l.return_id IS NULL THEN div(o.points_discount * w.part, w.whole)
			ELSE div(o.points_discount * r.before, w.whole) - div(o.points_discount * (r.before - w.part), w.whole) END)::bigint
		FROM ord.orders_v o
		CROSS JOIN LATERAL (SELECT o.subtotal > o.discount_total AS paid) f
		CROSS JOIN LATERAL (
			SELECT (CASE WHEN f.paid THEN l.gross - l.discount ELSE l.gross END)::numeric AS part,
				(CASE WHEN f.paid THEN o.subtotal - o.discount_total ELSE o.subtotal END)::numeric AS whole) w
		CROSS JOIN LATERAL (
			SELECT coalesce(sum(CASE WHEN f.paid THEN bi.refund_amount ELSE (bi.quantity - bi.missing_qty) * oi.unit_price END), 0)::numeric AS before
			FROM ord.returns_v ev
			JOIN ord.returns_v be ON be.order_id = ev.order_id AND be.kind IN ('customer_return', 'exchange') AND be.status <> 'cancelled'
				AND (be.received_at, be.id) < (ev.received_at, ev.id)
			JOIN ord.return_items_v bi ON bi.return_id = be.id AND bi.quantity > bi.missing_qty
			JOIN ord.order_items_v oi ON oi.id = bi.order_item_id AND oi.seller_id = o.seller_id
			WHERE ev.id = l.return_id) r
		WHERE o.id = l.order_id AND o.seller_id = ` + b.Arg(s.SellerID) + ` AND o.points_discount > 0), 0)`
}

// returnFeesSQL dựng câu (day, fee): phí trả hàng của các phiếu khách trả kho nhận trong kỳ, mỗi phiếu một dòng, cùng phạm vi đơn
// với salesLinesSQL; đơn đã bị hãng đảo thì hàng trả không phải dòng bán nên phí cũng không tính. Kho nhận thiếu món thì phí
// tính theo tiền hàng đã về trên tiền hàng trả, làm tròn lên: số trả khách làm tròn xuống (ADR-52), nên hai số cộng lại đúng bằng
// tiền hàng đã về. Gọi checkSalesLines trước.
func returnFeesSQL(s DataScope, p Period, warehouses []uuid.UUID, b *sqlBuilder) string {
	return `SELECT to_char((ev.received_at AT TIME ZONE 'UTC') + interval '7 hours', 'YYYY-MM-DD') AS day,
		ceil(round(ev.return_fee * g.back / g.total, 6))::bigint AS fee
	FROM ord.returns_v ev
	` + salesOrderSQL(s, warehouses, b) + `
	CROSS JOIN LATERAL (
		SELECT sum(oi.net_amount::numeric * (ri.quantity - ri.missing_qty) / oi.quantity) AS back,
			sum(oi.net_amount::numeric * ri.quantity / oi.quantity) AS total
		FROM ord.return_items_v ri JOIN ord.order_items_v oi ON oi.id = ri.order_item_id AND oi.order_id = o.id AND oi.seller_id = o.seller_id
		WHERE ri.return_id = ev.id) g
	WHERE ev.kind = 'customer_return' AND ev.status <> 'cancelled' AND ev.return_fee > 0 AND o.status = 'delivered' AND g.back > 0
		AND ev.received_at >= ` + b.Arg(p.Start) + ` AND ev.received_at < ` + b.Arg(p.End)
}

// salesCostSQL là các phần của salesLinesSQL về Giá vốn: biểu thức cost của dòng bán và dòng trả, biểu thức missing_cost,
// phép nối giá vốn của dòng đơn (c), và số đã trả trước phiếu đang xét (pr, chỉ dòng trả).
type salesCostSQL struct{ sale, returned, missing, join, joinBefore string }

// salesCosts trả các phần Giá vốn; seeCost sai thì không nhắc unit_cost: cost NULL, missing_cost 0. Dòng đơn thiếu giá khi có
// phần chưa có Giá vốn, hoặc số đã xuất ít hơn số đã bán.
func salesCosts(seeCost bool) salesCostSQL {
	if !seeCost {
		return salesCostSQL{sale: "NULL::bigint", returned: "NULL::bigint", missing: "0"}
	}
	return salesCostSQL{
		sale: "(CASE WHEN c.issued >= n.qty THEN div(c.total * n.qty, c.issued) END)::bigint",
		returned: `(CASE WHEN c.issued >= n.qty
			THEN div(c.total * pr.qty, c.issued) - div(c.total * (pr.qty + ri.quantity - ri.missing_qty), c.issued) END)::bigint`,
		missing: "(CASE WHEN x.cost IS NULL THEN 1 ELSE 0 END)",
		join: `
	CROSS JOIN LATERAL (
		SELECT sum(ic.quantity)::numeric AS issued,
			(CASE WHEN count(*) = count(ic.unit_cost) THEN sum(ic.quantity::numeric * ic.unit_cost) END) AS total
		FROM inventory.order_item_costs_v ic WHERE ic.order_item_id = i.id) c`,
		joinBefore: `
	CROSS JOIN LATERAL (
		SELECT coalesce(sum(bi.quantity - bi.missing_qty), 0)::numeric AS qty
		FROM ord.returns_v be JOIN ord.return_items_v bi ON bi.return_id = be.id AND bi.order_item_id = i.id
		WHERE be.order_id = o.id AND be.kind IN ('customer_return', 'exchange') AND be.status <> 'cancelled'
			AND (be.received_at, be.id) < (ev.received_at, ev.id)) pr`,
	}
}
