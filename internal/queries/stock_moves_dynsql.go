package queries

import (
	"cmp"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Danh sách gộp mọi phiếu kho (plan kho hàng máy chủ, PR KHO-3): mỗi lần tồn thực (on_hand) đổi là một phiếu, dù do
// phiếu kho, đơn hàng, phiếu trả hay kiểm kho. Phiếu không lưu riêng: moveLinesSQL ghép các nguồn thành dòng (phiếu,
// biến thể), mọi câu đọc phiếu gom từ đó. TestStockMoves_MatchLedger giữ tổng của phiếu bằng tổng on_hand trong sổ:
// thêm đường ghi on_hand thì thêm nguồn ở đây.

// ErrMoveNotFound là lỗi không có phiếu với khóa đó, hay phiếu ở kho người gọi không được xem.
var ErrMoveNotFound = errors.New("không có phiếu kho")

// Chiều và kiểu của phiếu (openapi.yaml StockMoveDirection, StockMoveSource).
const (
	MoveIn  = "in"
	MoveOut = "out"

	MoveDelivery  = "delivery"
	MoveSupplier  = "supplier"
	MoveStocktake = "stocktake"
	MoveOther     = "other"
	// Hóa đơn quầy (đơn kênh store): phiếu xuất bán và phiếu nhập trả có kiểu riêng.
	MoveRetail       = "retail"
	MoveRetailReturn = "retail_return"

	moveDefaultLimit = 50
	moveMaxLimit     = 100
)

// Phần đầu của khóa phiếu (Move.Key).
const (
	keyDocument  = "doc"  // doc:<phiếu kho>
	keyOut       = "out"  // out:<đơn>:<micro giây ghi sổ>
	keyBack      = "back" // back:<sự kiện vận đơn>
	keyReturn    = "ret"  // ret:<phiếu trả>
	keyStocktake = "st"   // st:<phiên kiểm>:in|out
	keyAdjust    = "adj"  // adj:doc:<phiếu kho>:in|out, adj:loss:<phiếu trả>:in|out
	adjustLoss   = "loss"
)

// MoveFilter lọc danh sách phiếu: From ≤ At < To (giá trị không: không chặn). Code khớp đúng mã phiếu, mã phiếu trả hay
// mã đơn, và tìm mọi ngày (bỏ From, To). Direction, Source rỗng là mọi giá trị. Limit ≤ 0 là 50, tối đa 100.
type MoveFilter struct {
	Scope                   StockScope
	WarehouseID             *uuid.UUID
	Code, Direction, Source string
	From, To                time.Time
	Cursor                  *MoveCursor
	Limit                   int
}

// Move là một phiếu. Code: mã phiếu kho, mã đơn (giao hàng), mã phiếu trả hay mã phiên kiểm. Total nil: không tính được
// (kiểm kho, thất lạc, có dòng thiếu giá). Version chỉ có ở phiếu sửa được (Editable). Bên gọi tự bỏ Total (phiếu ngoài
// giao hàng) khi thiếu quyền xem giá, CustomerName khi thiếu quyền xem khách, OrderNote khi thiếu quyền xem đơn.
//
// Gross là tiền theo giá bán gốc của phần hàng trong phiếu, chưa trừ giảm giá; chỉ có ở phiếu xuất giao hàng, bán lẻ và phiếu
// hãng đảo Thành công. Người tạo của phiếu xuất giao hàng, bán lẻ là người phụ trách đơn, không có thì người lên đơn, như Nhanh
// (chủ shop 02/01/2027); phiếu khác là người ghi sổ. OrderNote: các ghi chú nội bộ của đơn, mỗi ghi chú một dòng.
type Move struct {
	Key, Code, Direction, Source           string
	At                                     time.Time
	WarehouseID                            uuid.UUID
	WarehouseName                          string
	SKUs, Units                            int
	Total, Gross                           *int64
	Note, OrderNote                        string
	CreatedBy                              *uuid.UUID
	CreatedByName, CustomerName, OrderCode string
	OrderID, DocumentID, StocktakeID       *uuid.UUID
	Version                                *int64
	Editable                               bool
	OrderHidden                            bool // phiếu của đơn ngoài giới hạn xem của người gọi: phần của đơn để trống
}

// MoveLineRow là một biến thể của phiếu. UnitPrice là Total chia Quantity, làm tròn. Ảnh: cùng màu trước, rồi ảnh đầu
// của mẫu. Gross như Move. Cost là Giá vốn lúc giao của phần hàng này, chỉ StockMoveByKey trả và chỉ có ở phiếu xuất theo đơn
// mà mọi phần đã giao của dòng đơn đều có Giá vốn; bên gọi tự bỏ khi thiếu quyền xem giá vốn.
type MoveLineRow struct {
	VariantID, ProductID          uuid.UUID
	SKU, ProductName, Color, Size string
	Quantity                      int
	UnitPrice, Total, Gross, Cost *int64
	ImageID, ImageFileID          *uuid.UUID
}

// MoveCursor là vị trí sau dòng cuối của một trang: At giảm dần rồi Key giảm dần (theo byte), nên các phiếu cùng thời
// điểm không lặp, không mất giữa hai trang.
type MoveCursor struct {
	At  time.Time
	Key string
}

// String mã hóa con trỏ thành chuỗi mờ cho API.
func (c MoveCursor) String() string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(c.At.UnixMicro(), 10) + " " + c.Key))
}

// ParseMoveCursor đọc chuỗi do String tạo; hỏng → false.
func ParseMoveCursor(s string) (MoveCursor, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || !utf8.Valid(raw) {
		return MoveCursor{}, false
	}
	micros, key, _ := strings.Cut(string(raw), " ")
	at, ok := parseMicros(micros)
	if !ok || key == "" || strings.ContainsRune(key, 0) {
		return MoveCursor{}, false
	}
	return MoveCursor{At: at, Key: key}, true
}

// parseMicros đọc micro giây Unix; ngoài khoảng năm 1–9999 (timestamptz lỗi khi vượt) → false.
func parseMicros(s string) (time.Time, bool) {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return time.Time{}, false
	}
	at := time.UnixMicro(n).UTC()
	return at, at.Year() >= 1 && at.Year() <= 9999
}

// moveDocs là chứng từ cần đọc, theo từng nguồn; nguồn không có mã nào thì không đọc.
type moveDocs struct {
	documents, stocktakes, returns, reservations, events []uuid.UUID
}

func (d moveDocs) empty() bool {
	return len(d.documents)+len(d.stocktakes)+len(d.returns)+len(d.reservations)+len(d.events) == 0
}

// moveSelect chọn dòng của moveLinesSQL. docs nil: theo ngày; khác nil: chỉ các chứng từ đó.
type moveSelect struct {
	allWarehouses          bool
	warehouses             []uuid.UUID
	from, to               time.Time
	docs                   *moveDocs
	direction, source, key string
	variants               []uuid.UUID // nil: mọi mã
	perVariant             bool        // phiếu của danh sách là (phiếu, biến thể)
}

// scopeOf đổi phạm vi kho và kho đang chọn thành điều kiện; không còn kho nào → false.
func scopeOf(s StockScope, warehouse *uuid.UUID) (moveSelect, bool) {
	switch {
	case s.Hidden, !s.AllWarehouses && len(s.WarehouseIDs) == 0:
		return moveSelect{}, false
	case warehouse == nil:
		return moveSelect{allWarehouses: s.AllWarehouses, warehouses: s.WarehouseIDs}, true
	case !s.AllWarehouses && !slices.Contains(s.WarehouseIDs, *warehouse):
		return moveSelect{}, false
	}
	return moveSelect{warehouses: []uuid.UUID{*warehouse}}, true
}

// where là phần lọc đặt ngay trong từng nguồn (kho, ngày, chứng từ) để đi theo chỉ mục, trước khi gom và đếm.
func (s moveSelect) where(a *sqlArgs, warehouse, at, doc string, docs []uuid.UUID) string {
	var b strings.Builder
	if !s.allWarehouses {
		b.WriteString(" AND " + warehouse + " = ANY(" + a.add(s.warehouses) + "::uuid[])")
	}
	if !s.from.IsZero() {
		b.WriteString(" AND " + at + " >= " + a.add(s.from) + "::timestamptz")
	}
	if !s.to.IsZero() {
		b.WriteString(" AND " + at + " < " + a.add(s.to) + "::timestamptz")
	}
	if s.docs != nil {
		b.WriteString(" AND " + doc + " = ANY(" + a.add(docs) + "::uuid[])")
	}
	return b.String()
}

// ofVariants lọc mã ngay trong từng nguồn, trước khi gom.
func (s moveSelect) ofVariants(a *sqlArgs, variant string) string {
	if s.variants == nil {
		return ""
	}
	return " AND " + variant + " = ANY(" + a.add(s.variants) + "::uuid[])"
}

// moveSource là một nguồn phiếu: kiểu và chiều nó có thể sinh, chứng từ của nó. ledger nil: đọc phiếu kho; khác nil: đọc
// sổ.
type moveSource struct {
	sources, directions []string
	docs                func(moveDocs) []uuid.UUID
	ledger              *ledgerMoves
}

// ledgerMoves là phần riêng của một nguồn đọc từ dòng sổ l: biểu thức của các cột (rỗng là NULL), câu tra thêm, điều
// kiện chọn dòng sổ.
type ledgerMoves struct {
	key, direction, stocktake, order, ret, amount string
	gross, item                                   string // giá bán gốc của phần hàng; dòng đơn (phiếu xuất)
	joins, cond                                   string
	source                                        string // rỗng: kiểu đầu của nguồn
}

func moveSources() []moveSource {
	in, both := []string{MoveIn}, []string{MoveIn, MoveOut}
	returns := func(d moveDocs) []uuid.UUID { return d.returns }
	// Tiền của phần giao = net_amount trừ floor(net_amount × phần chưa giao / quantity), như lịch sử mua của khách
	// (purchaseLinesSQL).
	const sold = "i.net_amount - div(i.net_amount::numeric * (i.quantity - abs(l.delta)), i.quantity)"
	const gross = "i.unit_price::numeric * abs(l.delta)"
	const bySign = "CASE WHEN l.delta > 0 THEN 'in' ELSE 'out' END"
	return []moveSource{
		{[]string{MoveSupplier, MoveOther}, both, func(d moveDocs) []uuid.UUID { return d.documents }, nil},
		// Đơn sang Thành công, giao đủ hay một phần: các dòng sổ của một lần giao cùng giờ ghi.
		{[]string{MoveDelivery, MoveRetail}, []string{MoveOut}, func(d moveDocs) []uuid.UUID { return d.reservations }, &ledgerMoves{
			key:       "'out:' || i.order_id::text || ':' || (extract(epoch FROM l.created_at) * 1000000)::bigint::text",
			direction: "'out'", order: "i.order_id", amount: sold, gross: gross, item: "r.order_item_id",
			source: storeSource(MoveRetail), joins: soldItemSQL() + storeJoinSQL("ord.orders_v AS n WHERE n.id = i.order_id"),
			cond: "l.doc_type = 'order' AND l.step IN ('consume', 'consume_partial')",
		}},
		// Hãng đảo Thành công: chứng từ là sự kiện vận đơn.
		{[]string{MoveDelivery}, in, func(d moveDocs) []uuid.UUID { return d.events }, &ledgerMoves{
			key: "'back:' || l.doc_id::text", direction: "'in'", order: "o.id", amount: sold, gross: gross, joins: reversedItemSQL(),
			cond: "l.doc_type = 'adjust' AND l.step = 'reverse_consume'",
		}},
		// Phiếu khách trả, đổi đã nhập kho: tiền là tiền hoàn của biến thể.
		{[]string{MoveDelivery, MoveRetailReturn}, in, returns, &ledgerMoves{
			key: "'ret:' || l.doc_id::text", direction: "'in'", ret: "l.doc_id", amount: "x.refund",
			source: storeSource(MoveRetailReturn),
			joins:  refundSQL() + storeJoinSQL("ord.returns_v AS r JOIN ord.orders_v AS n ON n.id = r.order_id WHERE r.id = l.doc_id"),
			cond:   "l.doc_type = 'return' AND l.step = 'return_receive'",
		}},
		// Bù trừ kiểm kho (cả phiên mở sổ): phần thừa và phần thiếu là hai phiếu.
		{[]string{MoveStocktake}, both, func(d moveDocs) []uuid.UUID { return d.stocktakes }, &ledgerMoves{
			key: "'st:' || l.doc_id::text || ':' || " + bySign, direction: bySign, stocktake: "l.doc_id",
			cond: "l.doc_type = 'stocktake'",
		}},
		// Hàng thất lạc khi nhận hàng hoàn: chứng từ là phiếu trả.
		{[]string{MoveOther}, both, returns, &ledgerMoves{
			key: "'adj:loss:' || l.doc_id::text || ':' || " + bySign, direction: bySign, ret: "l.doc_id",
			cond: "l.doc_type = 'adjust' AND l.step = 'loss'",
		}},
	}
}

// storeSource là kiểu của dòng sổ: kind khi đơn của storeJoinSQL là hóa đơn quầy, không thì giao hàng.
func storeSource(kind string) string {
	return "CASE WHEN c.channel = 'store' THEN '" + kind + "' ELSE '" + MoveDelivery + "' END"
}

// storeJoinSQL tra kênh c.channel của đơn n mà dòng sổ thuộc về; from là phần sau FROM.
func storeJoinSQL(from string) string {
	return `
LEFT JOIN LATERAL (SELECT n.channel FROM ` + from + ` LIMIT 1) AS c ON true`
}

// moveLinesSQL ghép các nguồn thành dòng (phiếu, biến thể) thỏa s; qty luôn dương, amount NULL là không có giá.
// Một biến thể có thể có nhiều dòng trong một phiếu. Không nguồn nào hợp với s → "".
func moveLinesSQL(s moveSelect, a *sqlArgs) string {
	var parts []string
	for _, src := range moveSources() {
		var docs []uuid.UUID
		if s.docs != nil {
			docs = src.docs(*s.docs)
		}
		if s.docs != nil && len(docs) == 0 || s.source != "" && !slices.Contains(src.sources, s.source) ||
			s.direction != "" && !slices.Contains(src.directions, s.direction) {
			continue
		}
		if src.ledger == nil {
			where := s.where(a, "d.warehouse_id", "d.posted_at", "d.document_id", docs) + s.ofVariants(a, "i.variant_id")
			parts = append(parts, documentMovesSQL(where))
			continue
		}
		where := s.where(a, "l.warehouse_id", "l.created_at", "l.doc_id", docs) + s.ofVariants(a, "l.variant_id")
		parts = append(parts, src.ledger.sql(src.sources[0], where))
	}
	if len(parts) == 0 {
		return ""
	}
	cond := "true"
	for _, c := range [][2]string{{"direction", s.direction}, {"source", s.source}, {"key", s.key}} {
		if c[1] != "" {
			cond += " AND u." + c[0] + " = " + a.add(c[1])
		}
	}
	return "SELECT u.* FROM (" + strings.Join(parts, "\nUNION ALL\n") + `
) AS u (key, at, warehouse_id, direction, source, document_id, stocktake_id, order_id, return_id, actor_id, variant_id,
        qty, amount, gross, order_item_id)
WHERE ` + cond
}

// documentMovesSQL: phiếu nhập, xuất, xuất hàng lỗi, điều chỉnh đã ghi sổ (chuyển hàng lỗi chỉ đổi ngăn hỏng). Đọc
// phiếu chứ không đọc sổ: phiếu là một dòng mỗi biến thể kèm giá. OFFSET 0 giữ câu con đi theo chỉ mục của từng phiếu.
func documentMovesSQL(where string) string {
	return `SELECT CASE WHEN d.kind <> 'adjust' THEN 'doc:' || d.document_id::text
            WHEN i.quantity > 0 THEN 'adj:doc:' || d.document_id::text || ':in'
            ELSE 'adj:doc:' || d.document_id::text || ':out' END,
       d.posted_at, d.warehouse_id,
       CASE WHEN d.kind = 'import' OR (d.kind = 'adjust' AND i.quantity > 0) THEN 'in' ELSE 'out' END,
       CASE WHEN d.kind IN ('import', 'export') AND d.party = 'supplier' THEN 'supplier' ELSE 'other' END,
       d.document_id, NULL::uuid, NULL::uuid, NULL::uuid, coalesce(d.created_by, d.posted_by),
       i.variant_id, abs(i.quantity)::bigint, i.unit_cost::numeric * abs(i.quantity), NULL::numeric, NULL::uuid
FROM inventory.stock_documents_v AS d
CROSS JOIN LATERAL (
    SELECT n.variant_id, n.quantity, n.unit_cost FROM inventory.stock_document_lines_v AS n
    WHERE n.document_id = d.document_id OFFSET 0
) AS i
WHERE d.status = 'posted' AND d.kind IN ('import', 'export', 'damage_export', 'adjust')` + where
}

// sql dựng câu của một nguồn đọc sổ, cột như documentMovesSQL.
func (m ledgerMoves) sql(source, where string) string {
	col := func(expr, typ string) string { return cmp.Or(expr, "NULL") + "::" + typ }
	return "SELECT " + m.key + ", l.created_at, l.warehouse_id, " + m.direction + ", " + cmp.Or(m.source, "'"+source+"'") + ", NULL::uuid, " +
		col(m.stocktake, "uuid") + ", " + col(m.order, "uuid") + ", " + col(m.ret, "uuid") + `,
       CASE WHEN l.actor_type = 'staff' THEN l.actor_id END, l.variant_id, abs(l.delta)::bigint, (` + cmp.Or(m.amount, "NULL") + `)::numeric,
       ` + col(m.gross, "numeric") + ", " + col(m.item, "uuid") + `
FROM inventory.stock_ledger_v AS l ` + m.joins + `
WHERE l.bucket = 'on_hand' AND ` + m.cond + where
}

// soldItemSQL: dòng đơn i của dòng sổ giao hàng l. LIMIT 1 giữ hai lần tra theo khóa chính.
func soldItemSQL() string {
	return `CROSS JOIN LATERAL (
    SELECT v.order_item_id FROM inventory.stock_reservations_v AS v WHERE v.reservation_id = l.doc_id LIMIT 1
) AS r
CROSS JOIN LATERAL (
    SELECT n.order_id, n.quantity, n.net_amount, n.unit_price FROM ord.order_items_v AS n WHERE n.id = r.order_item_id LIMIT 1
) AS i`
}

// reversedItemSQL: đơn o, dòng đơn i của dòng sổ đảo Thành công l.
func reversedItemSQL() string {
	return `LEFT JOIN LATERAL (
    SELECT n.id, n.seller_id
    FROM fulfillment.shipment_events_v AS e
    JOIN fulfillment.shipments_v AS s ON s.id = e.shipment_id
    JOIN ord.orders_v AS n ON n.id = s.order_id AND n.seller_id = s.seller_id
    WHERE e.id = l.doc_id LIMIT 1
) AS o ON true
LEFT JOIN LATERAL (
    SELECT n.quantity, n.net_amount, n.unit_price FROM ord.order_items_v AS n
    WHERE n.seller_id = o.seller_id AND n.order_id = o.id AND n.variant_id = l.variant_id LIMIT 1
) AS i ON true`
}

// refundSQL: tiền hoàn x.refund của biến thể trong phiếu trả của dòng sổ l.
func refundSQL() string {
	return `LEFT JOIN LATERAL (
    SELECT sum(ri.refund_amount) AS refund
    FROM ord.returns_v AS r
    JOIN ord.orders_v AS o ON o.id = r.order_id
    JOIN ord.order_items_v AS i ON i.seller_id = o.seller_id AND i.order_id = o.id AND i.variant_id = l.variant_id
    JOIN ord.return_items_v AS ri ON ri.return_id = r.id AND ri.order_item_id = i.id
    WHERE r.id = l.doc_id
) AS x ON true`
}

// moveTotalSQL: tổng cột col của nhóm; NULL khi có dòng thiếu giá hay vượt số tiền lớn nhất của API.
func moveTotalSQL(col string) string {
	return "CASE WHEN count(" + col + ") = count(*) AND sum(" + col + ") <= 9007199254740991 THEN sum(" + col + ")::bigint END"
}

// stockMovesSQL gom lines (moveLinesSQL) thành phiếu: tổng số phiếu theo bộ lọc và một trang (limit + 1 dòng) sau con
// trỏ. Luôn trả ít nhất một dòng (trang trống: key NULL) để còn tổng. Thông tin đi kèm chỉ đọc cho các phiếu của trang.
//
// r luôn một dòng và tính sẵn mã đơn: viết "n.id = coalesce(…)" thì PostgreSQL coi COALESCE là có thể lộ dữ liệu, không
// đưa vào chỉ mục của bảng có RLS mà quét cả bảng đơn cho từng phiếu.
//
// Người bị giới hạn xem đơn (PR PQ-5) vẫn thấy đủ phiếu và số lượng; phiếu của đơn ngoài phạm vi (r.visible sai) để trống
// mã đơn, mã phiếu trả, khách, tiền (tính theo giá bán của đơn). Phiếu trả xét theo đơn trả của nó.
func stockMovesSQL(lines string, a *sqlArgs, cursor *MoveCursor, limit int) string {
	after := "true"
	if cursor != nil {
		at, key := a.add(cursor.At)+"::timestamptz", a.add(cursor.Key)+"::text"
		after = "(at < " + at + " OR (at = " + at + ` AND key COLLATE "C" < ` + key + "))"
	}
	// Một chuỗi để tests/arch (sqlusage) nhận ra các bảng tạm; chỗ trống là chữ của mã, giá trị đi qua tham số.
	return fmt.Sprintf(`WITH lines AS (%s
), moves AS (
    SELECT key, min(at) AS at, any_value(warehouse_id) AS warehouse_id, any_value(direction) AS direction,
           any_value(source) AS source, any_value(document_id) AS document_id, any_value(stocktake_id) AS stocktake_id,
           any_value(order_id) AS order_id, any_value(return_id) AS return_id, any_value(actor_id) AS actor_id,
           count(DISTINCT variant_id) AS skus, sum(qty)::bigint AS units, %s AS total,
           %s AS gross
    FROM lines GROUP BY key
), page AS (
    SELECT * FROM moves WHERE %s
    ORDER BY at DESC, key COLLATE "C" DESC LIMIT %s
)
SELECT t.n, p.key, p.at, p.warehouse_id, coalesce(w.name, ''), p.direction, p.source, p.skus, p.units,
       CASE WHEN r.visible THEN p.total END, CASE WHEN r.visible THEN p.gross END,
       p.document_id, p.stocktake_id, o.id, u.id, coalesce(u.display_name, ''),
       coalesce(d.code, st.code, r.code, o.code, ''), coalesce(o.code, ''), coalesce(o.customer_name, ''),
       coalesce(d.note, ''), coalesce(o.note, ''), CASE WHEN d.kind IN ('import', 'export') AND NOT d.legacy THEN d.version END,
       NOT coalesce(r.visible, true)
FROM (SELECT count(*) AS n FROM moves) AS t
LEFT JOIN page AS p ON true
LEFT JOIN inventory.warehouses_v AS w ON w.warehouse_id = p.warehouse_id
LEFT JOIN LATERAL (
    SELECT n.code, n.note, n.kind, n.version,
           EXISTS (SELECT 1 FROM inventory.legacy_returns_v AS g WHERE g.stock_document_id = n.document_id) AS legacy
    FROM inventory.stock_documents_v AS n WHERE n.document_id = p.document_id LIMIT 1
) AS d ON true
LEFT JOIN LATERAL (
    SELECT n.code FROM inventory.stocktakes_v AS n WHERE n.stocktake_id = p.stocktake_id LIMIT 1
) AS st ON true
LEFT JOIN LATERAL (
    SELECT CASE WHEN f.visible THEN g.code END AS code, g.order_id, f.visible
    FROM (SELECT any_value(n.code) AS code, coalesce(p.order_id, any_value(n.order_id)) AS order_id,
                 coalesce(p.order_id, any_value(n.return_order_id), any_value(n.order_id)) AS scope_id
          FROM ord.returns_v AS n WHERE n.id = p.return_id) AS g
    CROSS JOIN LATERAL (SELECT g.scope_id IS NULL OR ord.order_visible(g.scope_id) AS visible) AS f
) AS r ON true
LEFT JOIN LATERAL (
    SELECT n.id, n.code, g.full_name AS customer_name, coalesce(n.care_by, n.created_by) AS staff_id,
           (SELECT string_agg(x.body, E'\n' ORDER BY x.created_at, x.id) FROM ord.order_notes_v AS x WHERE x.order_id = n.id) AS note
    FROM ord.orders_v AS n
    LEFT JOIN customer.customers_v AS c ON c.id = n.customer_id
    LEFT JOIN customer.customers_v AS g ON g.id = c.root_id
    WHERE n.id = r.order_id AND ord.order_visible(n.id) LIMIT 1
) AS o ON true
LEFT JOIN identity.users_v AS u ON u.id = CASE WHEN p.order_id IS NOT NULL AND p.direction = 'out' THEN o.staff_id ELSE p.actor_id END
ORDER BY p.at DESC, p.key COLLATE "C" DESC`, lines, moveTotalSQL("amount"), moveTotalSQL("gross"), after, a.add(limit+1))
}

// moveDetailSQL gom lines của một phiếu theo biến thể (cả mẫu đã xóa), kèm ảnh như danh sách đơn. Giá vốn tính
// như báo cáo Lợi nhuận (reporting.salesCosts): phần của dòng đơn trong phiếu nhân Giá vốn bình quân các lần đã giao.
func moveDetailSQL(lines string) string {
	return fmt.Sprintf(`WITH lines AS (%s
), g AS (
    SELECT l.variant_id, sum(l.qty)::bigint AS units, %s AS total, %s AS gross, %s AS cost
    FROM (SELECT n.*, CASE WHEN c.issued >= n.qty THEN div(c.total * n.qty, c.issued) END AS cost FROM lines AS n
          LEFT JOIN LATERAL (
              SELECT sum(ic.quantity)::numeric AS issued,
                     CASE WHEN count(*) = count(ic.unit_cost) THEN sum(ic.quantity::numeric * ic.unit_cost) END AS total
              FROM inventory.order_item_costs_v AS ic WHERE ic.order_item_id = n.order_item_id
          ) AS c ON true) AS l
    GROUP BY l.variant_id
)
SELECT g.variant_id, v.product_id, v.sku, v.product_name, v.color, v.size, g.units,
       round(g.total::numeric / g.units)::bigint, g.total, g.gross, g.cost, img.image_id, img.file_id
FROM g
JOIN catalog.variants_v AS v ON v.variant_id = g.variant_id
%s
ORDER BY v.sku, g.variant_id`, lines, moveTotalSQL("amount"), moveTotalSQL("gross"), moveTotalSQL("cost"), variantImageJoin)
}

// docsOfCodeSQL tìm chứng từ của mã $1: phiếu kho, phiên kiểm, phiếu trả đúng mã; đơn đúng mã thì mọi giữ hàng, phiếu
// trả và sự kiện vận đơn của nó. Đơn, phiếu trả ngoài giới hạn xem của người gọi thì như không có.
func docsOfCodeSQL() string {
	return `WITH o AS MATERIALIZED (SELECT o.id, o.seller_id FROM ord.orders_v AS o WHERE o.code = $1 AND ord.order_visible(o.id))
SELECT ARRAY(SELECT d.document_id FROM inventory.stock_documents_v AS d WHERE d.code = $1),
       ARRAY(SELECT s.stocktake_id FROM inventory.stocktakes_v AS s WHERE s.code = $1),
       ARRAY(SELECT r.id FROM ord.returns_v AS r WHERE r.code = $1 AND ord.order_visible(coalesce(r.return_order_id, r.order_id))
             UNION SELECT r.id FROM o JOIN ord.returns_v AS r ON r.order_id = o.id
             WHERE ord.order_visible(coalesce(r.return_order_id, r.order_id))),
       ARRAY(SELECT v.reservation_id FROM o
             JOIN ord.order_items_v AS i ON i.seller_id = o.seller_id AND i.order_id = o.id
             JOIN inventory.stock_reservations_v AS v ON v.order_item_id = i.id),
       ARRAY(SELECT e.id FROM o
             JOIN fulfillment.shipments_v AS s ON s.order_id = o.id
             JOIN fulfillment.shipment_events_v AS e ON e.shipment_id = s.id)`
}

// reservationsOfOrderSQL: mọi giữ hàng của đơn $1 (chứng từ của phiếu out:<đơn>:…). Không lọc theo giới hạn xem đơn: mở
// một phiếu của sổ kho luôn được, phần của đơn do stockMovesSQL để trống.
func reservationsOfOrderSQL() string {
	return `SELECT ARRAY(
    SELECT v.reservation_id FROM ord.orders_v AS o
    JOIN ord.order_items_v AS i ON i.seller_id = o.seller_id AND i.order_id = o.id
    JOIN inventory.stock_reservations_v AS v ON v.order_item_id = i.id
    WHERE o.id = $1)`
}

// docsOfCode tìm chứng từ của mã phiếu, mã phiếu trả hay mã đơn code (không phân biệt hoa thường). Mã trong hệ thống
// chỉ có chữ, số và gạch nối: có ký tự khác thì không tìm.
func docsOfCode(ctx context.Context, tx pgx.Tx, code string) (d moveDocs, err error) {
	if strings.ContainsFunc(code, func(r rune) bool {
		return (r < '0' || r > '9') && (r < 'A' || r > 'Z') && r != '-'
	}) {
		return d, nil
	}
	if err := tx.QueryRow(ctx, docsOfCodeSQL(), code).Scan(&d.documents, &d.stocktakes, &d.returns, &d.reservations, &d.events); err != nil {
		return d, fmt.Errorf("tìm phiếu kho theo mã: %w", err)
	}
	return d, nil
}

// docsOfKey tìm chứng từ của khóa phiếu key; khóa sai dạng → rỗng. Phần chiều, giờ của khóa do điều kiện key của
// moveLinesSQL kiểm.
func docsOfKey(ctx context.Context, tx pgx.Tx, key string) (d moveDocs, err error) {
	kind, rest, _ := strings.Cut(key, ":")
	if kind == keyAdjust {
		kind, rest, _ = strings.Cut(rest, ":")
	}
	first, _, _ := strings.Cut(rest, ":")
	id, bad := uuid.Parse(first)
	if bad != nil {
		return d, nil
	}
	ids := []uuid.UUID{id}
	switch kind {
	case keyDocument:
		d.documents = ids
	case keyBack:
		d.events = ids
	case keyReturn, adjustLoss:
		d.returns = ids
	case keyStocktake:
		d.stocktakes = ids
	case keyOut:
		if err := tx.QueryRow(ctx, reservationsOfOrderSQL(), id).Scan(&d.reservations); err != nil {
			return d, fmt.Errorf("tìm giữ hàng của đơn: %w", err)
		}
	}
	return d, nil
}

// StockMoves trả một trang phiếu kho (mới nhất trước), con trỏ trang sau (nil khi hết) và tổng số phiếu theo cùng bộ
// lọc (không tính con trỏ). Phạm vi kho áp trong từng nguồn, trước khi đếm và cắt trang. Chạy trong tenancy.WithTenant.
func StockMoves(ctx context.Context, tx pgx.Tx, f MoveFilter) (rows []Move, next *MoveCursor, total int, err error) {
	return movesPage(ctx, tx, f, nil, false)
}

// movesPage là phần chung của StockMoves và StockMoveLines; variants, perVariant như moveSelect.
func movesPage(ctx context.Context, tx pgx.Tx, f MoveFilter, variants []uuid.UUID, perVariant bool,
) (rows []Move, next *MoveCursor, total int, err error) {
	sel, ok := scopeOf(f.Scope, f.WarehouseID)
	if !ok {
		return nil, nil, 0, nil
	}
	sel.direction, sel.source = f.Direction, f.Source
	sel.variants, sel.perVariant = variants, perVariant
	if code := strings.ToUpper(strings.TrimSpace(f.Code)); code != "" {
		docs, err := docsOfCode(ctx, tx, code)
		if err != nil {
			return nil, nil, 0, err
		}
		sel.docs = &docs
	} else {
		sel.from, sel.to = f.From, f.To
	}
	limit := min(cmp.Or(max(f.Limit, 0), moveDefaultLimit), moveMaxLimit)
	if rows, total, err = readMoves(ctx, tx, sel, f.Cursor, limit); err != nil {
		return nil, nil, 0, err
	}
	if len(rows) > limit {
		rows = rows[:limit]
		next = &MoveCursor{At: rows[limit-1].At, Key: rows[limit-1].Key}
	}
	return rows, next, total, nil
}

// StockMoveByKey trả phiếu có khóa key kèm từng biến thể. Khóa sai dạng, không có, hay phiếu ở kho ngoài scope →
// ErrMoveNotFound. Chạy trong tenancy.WithTenant.
func StockMoveByKey(ctx context.Context, tx pgx.Tx, scope StockScope, key string) (Move, []MoveLineRow, error) {
	sel, ok := scopeOf(scope, nil)
	if !ok || !utf8.ValidString(key) || strings.ContainsRune(key, 0) {
		return Move{}, nil, ErrMoveNotFound
	}
	docs, err := docsOfKey(ctx, tx, key)
	if err != nil {
		return Move{}, nil, err
	}
	sel.docs, sel.key = &docs, key
	rows, _, err := readMoves(ctx, tx, sel, nil, 1)
	if err != nil {
		return Move{}, nil, err
	}
	if len(rows) == 0 {
		return Move{}, nil, ErrMoveNotFound
	}
	a := &sqlArgs{}
	res, err := tx.Query(ctx, moveDetailSQL(moveLinesSQL(sel, a)), a.args...)
	if err != nil {
		return Move{}, nil, fmt.Errorf("đọc dòng phiếu kho: %w", err)
	}
	lines, err := pgx.CollectRows(res, func(row pgx.CollectableRow) (l MoveLineRow, err error) {
		err = row.Scan(&l.VariantID, &l.ProductID, &l.SKU, &l.ProductName, &l.Color, &l.Size, &l.Quantity, &l.UnitPrice,
			&l.Total, &l.Gross, &l.Cost, &l.ImageID, &l.ImageFileID)
		return l, err //nolint:wrapcheck // bọc ở dưới
	})
	if err != nil {
		return Move{}, nil, fmt.Errorf("đọc dòng phiếu kho: %w", err)
	}
	if rows[0].OrderHidden {
		for i := range lines {
			lines[i].UnitPrice, lines[i].Total, lines[i].Gross, lines[i].Cost = nil, nil, nil, nil
		}
	}
	return rows[0], lines, nil
}

// stockMovesQuery dựng câu của readMoves; không nguồn nào hợp với s → false.
func stockMovesQuery(s moveSelect, cursor *MoveCursor, limit int) (builtSQL, bool) {
	if s.docs != nil && s.docs.empty() {
		return builtSQL{}, false
	}
	a := &sqlArgs{}
	lines := moveLinesSQL(s, a)
	if lines == "" {
		return builtSQL{}, false
	}
	if s.perVariant {
		lines = perVariantSQL(lines)
	}
	sql := stockMovesSQL(lines, a, cursor, limit)
	return builtSQL{SQL: sql, Args: a.args}, true
}

// readMoves đọc tối đa limit + 1 phiếu sau con trỏ và tổng số phiếu thỏa s.
func readMoves(ctx context.Context, tx pgx.Tx, s moveSelect, cursor *MoveCursor, limit int) (rows []Move, total int, err error) {
	q, ok := stockMovesQuery(s, cursor, limit)
	if !ok {
		return nil, 0, nil
	}
	res, err := tx.Query(ctx, q.SQL, q.Args...)
	if err != nil {
		return nil, 0, fmt.Errorf("đọc phiếu kho: %w", err)
	}
	// Trang trống vẫn có một dòng mang tổng: các cột của phiếu là NULL.
	var (
		m                      Move
		key, direction, source *string
		at                     *time.Time
		warehouse              *uuid.UUID
		skus, units            *int
	)
	if _, err := pgx.ForEachRow(res, []any{
		&total, &key, &at, &warehouse, &m.WarehouseName, &direction, &source, &skus, &units, &m.Total, &m.Gross, &m.DocumentID,
		&m.StocktakeID, &m.OrderID, &m.CreatedBy, &m.CreatedByName, &m.Code, &m.OrderCode, &m.CustomerName, &m.Note, &m.OrderNote,
		&m.Version, &m.OrderHidden,
	}, func() error {
		if key == nil {
			return nil
		}
		m.Key, m.At, m.WarehouseID, m.Direction, m.Source, m.SKUs, m.Units = *key, *at, *warehouse, *direction, *source, *skus, *units
		m.Editable = m.Version != nil
		row := m
		row.Note = moveNote(m)
		rows = append(rows, row)
		return nil
	}); err != nil {
		return nil, 0, fmt.Errorf("đọc phiếu kho: %w", err)
	}
	return rows, total, nil
}

// moveNote là ghi chú hiện ra: ghi chú của phiếu kho, hay câu dựng từ chứng từ gốc.
func moveNote(m Move) string {
	kind, rest, _ := strings.Cut(m.Key, ":")
	switch {
	case m.OrderHidden:
		return ""
	case kind == keyOut:
		return "Từ đơn hàng " + m.OrderCode
	case kind == keyBack:
		return "Hãng đảo Thành công của đơn " + m.OrderCode
	case kind == keyReturn:
		return "Trả từ đơn: " + m.OrderCode
	case kind == keyAdjust && strings.HasPrefix(rest, adjustLoss+":"):
		return "Thất lạc khi hoàn, đơn " + m.OrderCode
	case kind == keyStocktake && m.Direction == MoveIn:
		return "Phiếu nhập bù kiểm kho số " + m.Code
	case kind == keyStocktake:
		return "Phiếu xuất bù kiểm kho số " + m.Code
	}
	return m.Note
}

// MoveLineFilter là MoveFilter thêm lọc theo biến thể, theo mẫu (cả hai: phải khớp cả hai).
type MoveLineFilter struct {
	MoveFilter
	VariantID, ProductID *uuid.UUID
}

// MoveWithLine là một biến thể trong một phiếu. SKUs, Units, Total, Gross của Move tính riêng cho dòng này.
type MoveWithLine struct {
	Move
	Line MoveLineRow
}

// perVariantSQL đổi khóa của lines (moveLinesSQL) thành <khóa phiếu>:<biến thể>, để stockMovesSQL gom, đếm và cắt trang
// theo từng mã của từng phiếu.
func perVariantSQL(lines string) string {
	return `SELECT l.key || ':' || l.variant_id::text AS key, l.at, l.warehouse_id, l.direction, l.source, l.document_id,
       l.stocktake_id, l.order_id, l.return_id, l.actor_id, l.variant_id, l.qty, l.amount, l.gross
FROM (` + lines + `) AS l`
}

// StockMoveLines trả một trang lần nhập, xuất của từng mã (mới nhất trước), con trỏ trang sau và tổng số dòng. Lọc,
// phạm vi kho và phần bên gọi phải ẩn như StockMoves. Chạy trong tenancy.WithTenant.
func StockMoveLines(ctx context.Context, tx pgx.Tx, f MoveLineFilter) (rows []MoveWithLine, next *MoveCursor, total int, err error) {
	variants, err := lineVariants(ctx, tx, f.VariantID, f.ProductID)
	if err != nil || variants != nil && len(variants) == 0 {
		return nil, nil, 0, err
	}
	moves, next, total, err := movesPage(ctx, tx, f.MoveFilter, variants, true)
	if err != nil || len(moves) == 0 {
		return nil, nil, total, err
	}
	rows = make([]MoveWithLine, len(moves))
	ids := make([]uuid.UUID, len(moves))
	for i, m := range moves {
		cut := strings.LastIndexByte(m.Key, ':')
		if ids[i], err = uuid.Parse(m.Key[cut+1:]); err != nil {
			return nil, nil, 0, fmt.Errorf("đọc khóa dòng phiếu kho: %w", err)
		}
		m.Key = m.Key[:max(cut, 0)]
		rows[i].Move = m
	}
	variantRows, err := lineVariantRows(ctx, tx, ids)
	if err != nil {
		return nil, nil, 0, err
	}
	for i := range rows {
		l := variantRows[ids[i]]
		l.Quantity, l.Total, l.Gross = rows[i].Units, rows[i].Total, rows[i].Gross
		if l.Total != nil {
			// Làm tròn nửa lên như round() của moveDetailSQL; tiền không âm.
			price := (2**l.Total + int64(l.Quantity)) / (2 * int64(l.Quantity))
			l.UnitPrice = &price
		}
		rows[i].Line = l
	}
	return rows, next, total, nil
}

// lineVariants đổi bộ lọc biến thể, mẫu thành danh sách biến thể: nil là không lọc, rỗng là không mã nào khớp.
func lineVariants(ctx context.Context, tx pgx.Tx, variant, product *uuid.UUID) ([]uuid.UUID, error) {
	if product == nil {
		if variant == nil {
			return nil, nil
		}
		return []uuid.UUID{*variant}, nil
	}
	var ids []uuid.UUID
	if err := tx.QueryRow(ctx, "SELECT ARRAY(SELECT v.variant_id FROM catalog.variants_v AS v WHERE v.product_id = $1)",
		*product).Scan(&ids); err != nil {
		return nil, fmt.Errorf("đọc biến thể của mẫu: %w", err)
	}
	if variant != nil {
		if slices.Contains(ids, *variant) {
			return []uuid.UUID{*variant}, nil
		}
		return []uuid.UUID{}, nil
	}
	return append([]uuid.UUID{}, ids...), nil
}

// lineVariantRows đọc tên, mã, ảnh của các biến thể (cả mẫu đã xóa).
func lineVariantRows(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]MoveLineRow, error) {
	res, err := tx.Query(ctx, `SELECT v.variant_id, v.product_id, v.sku, v.product_name, v.color, v.size, img.image_id, img.file_id
FROM catalog.variants_v AS v
`+variantImageJoin+`
WHERE v.variant_id = ANY($1::uuid[])`, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc biến thể của dòng phiếu kho: %w", err)
	}
	out := make(map[uuid.UUID]MoveLineRow, len(ids))
	var l MoveLineRow
	if _, err := pgx.ForEachRow(res, []any{
		&l.VariantID, &l.ProductID, &l.SKU, &l.ProductName, &l.Color, &l.Size, &l.ImageID, &l.ImageFileID,
	}, func() error {
		out[l.VariantID] = l
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc biến thể của dòng phiếu kho: %w", err)
	}
	return out, nil
}
