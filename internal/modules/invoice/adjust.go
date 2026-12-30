package invoice

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Hóa đơn điều chỉnh giảm (plan hoa-don-dien-tu-may-chu, PR HD-5; plan màn việc 10). Hóa đơn bán đang hoặc đã phát hành
// không sửa: hàng hoàn, hàng trả sau đó ra một hóa đơn điều chỉnh riêng (kind adjust, ref <ref gốc>-DC1, -DC2…), đi qua
// nháp rồi phát hành bằng đúng đường lệnh của hóa đơn bán (issue.go, issue_command.go). Mọi hàm chạy trong tx của bên gọi,
// không gọi mạng.
//
// Luật giữ cho đúng:
//   - Mỗi phiếu trả tối đa một hóa đơn điều chỉnh (return_id duy nhất): sự kiện tới hai lần, việc chạy lại không lập thêm.
//   - Mọi đường lập, dựng lại giữ khóa theo đơn rồi khóa dòng hóa đơn gốc FOR UPDATE trước khi đọc các hóa đơn điều
//     chỉnh đã có, nên hai phiếu về cùng lúc xếp hàng: số DC không trùng, tổng các điều chỉnh không vượt hóa đơn gốc.
//   - Tiền giảm của từng dòng là tiền hàng của dòng phiếu trả (order tính bằng cách chia của cash), không vượt phần còn
//     lại của dòng hóa đơn gốc.
//   - Hóa đơn điều chỉnh chỉ là nháp (phát hành được) khi hóa đơn gốc đã phát hành và có mã cơ quan thuế. Gốc còn Đang
//     phát hành: điều chỉnh nằm ở Cần xử lý chờ kết quả; gốc phát hành xong thì tự sang nháp (promoteAdjusts), gốc quay
//     về nháp thì bị giữ ở Cần xử lý tới khi Tạo lại (blockSale), lúc đó nội dung mới đã trừ hàng trả và các điều chỉnh
//     chờ bị xóa.
//
// Thứ tự khóa: ADR-46 nhóm 12e (khóa theo đơn → pháp nhân FOR SHARE khi tự phát hành → hóa đơn gốc → hóa đơn điều chỉnh).

// SkipOrderNotDelivered là mã bỏ qua của lệnh Tạo lại khi đơn không còn ở Thành công (đã lùi trạng thái, hãng hoàn) mà
// hóa đơn không bị xóa: dòng Không xuất hóa đơn, hoặc người gọi không có quyền xóa hóa đơn nháp (rebuildSale).
const SkipOrderNotDelivered = "invoice_order_not_delivered"

// Câu ghi vào ô Lỗi của hóa đơn điều chỉnh và của hóa đơn bán bị giữ lại.
const (
	textNoTaxCode     = "Hóa đơn gốc chưa có mã cơ quan thuế. Có mã rồi bấm Tạo lại hóa đơn điện tử."
	textOriginIssuing = "Hóa đơn gốc đang phát hành. Có kết quả thì hóa đơn điều chỉnh này tự chuyển sang nháp."
	textReversed      = "Đơn đã lùi trạng thái sau khi phát hành. Kiện hoàn về kho thì hóa đơn điều chỉnh này tự chuyển sang nháp."
	textSaleBlocked   = "Đơn có hàng trả hoặc đã lùi trạng thái trong lúc phát hành. Bấm Tạo lại hóa đơn điện tử."
	textRedelivered   = "Đơn đã giao lại, không cần điều chỉnh."
	textNothingLeft   = "Không còn gì để điều chỉnh."
)

// errAdjustExceeds: tổng các điều chỉnh sẽ vượt hóa đơn gốc. Hàm thuần đã chặn; đây là chốt cuối trước khi ghi.
var errAdjustExceeds = errors.New("invoice: điều chỉnh vượt hóa đơn gốc")

// remaining trả các dòng của hóa đơn gốc sau khi trừ các dòng điều chỉnh đã có (prior, khớp theo LineNo): Qty, Amount
// là phần còn lại của từng dòng. Không sửa origin.
func remaining(origin, prior []Line) []Line {
	left := slices.Clone(origin)
	for _, p := range prior {
		if i := slices.IndexFunc(left, func(l Line) bool { return l.LineNo == p.LineNo }); i >= 0 {
			left[i].Qty -= p.Qty
			left[i].Amount += p.Amount // dòng điều chỉnh giảm mang tiền âm
		}
	}
	return left
}

// adjustLines dựng các dòng điều chỉnh giảm cho phần hàng đã về back của một phiếu. origin là dòng của hóa đơn gốc,
// prior là dòng của các hóa đơn điều chỉnh đã có; held là số chiếc khách còn giữ của từng dòng đơn (sau mọi phiếu đã
// nhận). Với mỗi dòng phiếu: số giảm không quá số hóa đơn còn ghi thừa so với số khách còn giữ (phiếu đã được tính vào
// hóa đơn lúc dựng thì không giảm lần nữa); tiền giảm là tiền hàng của dòng phiếu (giảm ít chiếc hơn thì chia theo tỷ
// lệ, làm tròn xuống), không quá phần còn lại của dòng và của cả hóa đơn gốc. Dòng không giảm đồng nào thì bỏ. total là
// tổng tiền các dòng (âm hoặc 0).
func adjustLines(origin, prior []Line, back []returnedLine, held map[uuid.UUID]int32) (lines []Line, total int64) {
	left := remaining(origin, prior)
	var budget int64
	for _, l := range left {
		budget += l.Amount
	}
	for _, b := range back {
		i := slices.IndexFunc(left, func(l Line) bool {
			return l.Kind == LineItem && l.OrderItemID != nil && *l.OrderItemID == b.OrderItemID
		})
		if i < 0 {
			continue // dòng đơn không có trên hóa đơn gốc (sản phẩm không xuất, dòng 0đ đã ẩn)
		}
		qty := min(b.Qty, left[i].Qty-max(held[b.OrderItemID], 0))
		if qty <= 0 {
			continue
		}
		amount := max(b.Amount, 0)
		if qty < b.Qty {
			amount = mulDiv(amount, int64(qty), int64(b.Qty))
		}
		if amount = min(amount, max(left[i].Amount, 0), max(budget, 0)); amount == 0 {
			continue
		}
		left[i].Qty -= qty
		left[i].Amount -= amount
		budget -= amount
		total -= amount
		lines = append(lines, reduced(origin, left[i].LineNo, qty, -amount))
	}
	slices.SortStableFunc(lines, func(a, b Line) int { return int(a.LineNo - b.LineNo) })
	return mergeLines(lines), total
}

// fullAdjustLines dựng các dòng điều chỉnh giảm toàn bộ phần còn lại của hóa đơn gốc (hãng hoàn cả đơn, đơn lùi Thành
// công): mỗi dòng còn tiền hoặc còn số lượng ra một dòng đối ứng, kể cả dòng phí vận chuyển và dòng chiết khấu.
func fullAdjustLines(origin, prior []Line) (lines []Line, total int64) {
	for _, l := range remaining(origin, prior) {
		if l.Amount == 0 && l.Qty <= 0 {
			continue
		}
		total -= l.Amount
		lines = append(lines, reduced(origin, l.LineNo, max(l.Qty, 0), -l.Amount))
	}
	return lines, total
}

// reduced trả dòng điều chỉnh của dòng lineNo trong origin: chép tên, mã, đơn vị, đơn giá; số lượng qty, tiền amount.
func reduced(origin []Line, lineNo, qty int32, amount int64) Line {
	l := origin[slices.IndexFunc(origin, func(o Line) bool { return o.LineNo == lineNo })]
	l.Qty, l.Amount = qty, amount
	return l
}

// mergeLines gộp các dòng liền nhau cùng LineNo (một phiếu có hai dòng cùng dòng đơn) thành một.
func mergeLines(lines []Line) []Line {
	out := lines[:0]
	for _, l := range lines {
		if n := len(out); n > 0 && out[n-1].LineNo == l.LineNo {
			out[n-1].Qty += l.Qty
			out[n-1].Amount += l.Amount
			continue
		}
		out = append(out, l)
	}
	return out
}

// adjustStatus trả trạng thái của hóa đơn điều chỉnh theo hóa đơn gốc: gốc đã phát hành có mã cơ quan thuế → nháp; đã
// phát hành chưa có mã → Cần xử lý, lý do noTaxCode; còn Đang phát hành → Cần xử lý chờ kết quả.
func adjustStatus(originStatus string, hasTaxCode bool) (status, reason, msg string) {
	switch {
	case originStatus == StatusIssued && hasTaxCode:
		return StatusDraft, "", ""
	case originStatus == StatusIssued:
		return StatusTodo, ReasonNoTaxCode, textNoTaxCode
	}
	return StatusTodo, "", textOriginIssuing
}

// adjustDraft là nội dung một hóa đơn điều chỉnh sắp ghi.
type adjustDraft struct {
	status, reason, msg string
	lines               []Line
	total               int64
	returnID            *uuid.UUID
}

// planAdjust đọc dòng của hóa đơn gốc originID (bên gọi đã khóa) và của các hóa đơn điều chỉnh khác (trừ exceptID) rồi
// dựng dòng điều chỉnh: ret nil (đơn lùi Thành công) hoặc phiếu hoàn của hãng → giảm toàn bộ phần còn lại; phiếu khác →
// giảm phần hàng đã về của phiếu trên đơn o. Tổng các điều chỉnh vượt originTotal → errAdjustExceeds.
func planAdjust(ctx context.Context, tx pgx.Tx, originID uuid.UUID, originTotal int64, exceptID uuid.UUID, o order.Order,
	ret *order.Return,
) (lines []Line, total int64, err error) {
	q := store.New(tx)
	rows, err := q.ListInvoiceLines(ctx, []uuid.UUID{originID})
	if err != nil {
		return nil, 0, fmt.Errorf("đọc dòng hóa đơn gốc: %w", err)
	}
	origin := make([]Line, 0, len(rows))
	for _, r := range rows {
		origin = append(origin, lineOf(r))
	}
	done, err := q.PriorAdjustLines(ctx, store.PriorAdjustLinesParams{OriginID: originID, ExceptID: exceptID})
	if err != nil {
		return nil, 0, fmt.Errorf("đọc các hóa đơn điều chỉnh đã có: %w", err)
	}
	prior := make([]Line, 0, len(done))
	var priorTotal int64
	for _, d := range done {
		prior = append(prior, Line{LineNo: d.LineNo, Qty: d.Qty, Amount: d.Amount})
		priorTotal += d.Amount
	}
	if ret == nil || ret.Kind == order.ReturnCarrier {
		lines, total = fullAdjustLines(origin, prior)
	} else {
		undelivered, back, err := goneOf(ctx, tx, o)
		if err != nil {
			return nil, 0, err
		}
		lines, total = adjustLines(origin, prior, returnedOf(*ret, o), heldOf(o.Items, undelivered, back))
	}
	if total > 0 || priorTotal+total < -max(originTotal, 0) {
		return nil, 0, fmt.Errorf("hóa đơn gốc %s: %w", originID, errAdjustExceeds)
	}
	return lines, total, nil
}

// insertAdjust chèn hóa đơn điều chỉnh d của hóa đơn gốc originID (đã khóa) kèm dòng và lịch sử; created false khi phiếu
// trả của d đã có hóa đơn điều chỉnh (không chèn gì).
func insertAdjust(ctx context.Context, q *store.Queries, tenantID, originID uuid.UUID, d adjustDraft,
) (id uuid.UUID, created bool, err error) {
	id, err = q.InsertAdjustInvoice(ctx, store.InsertAdjustInvoiceParams{
		ReturnID: d.returnID, Status: d.status, Reason: d.reason, ErrorText: d.msg, Total: d.total, OriginID: originID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("chèn hóa đơn điều chỉnh: %w", err)
	}
	if err := writeLines(ctx, q, tenantID, id, d.lines, EventCreated, nil); err != nil {
		return uuid.Nil, false, err
	}
	return id, true, nil
}

// saveAdjust ghi đè hóa đơn điều chỉnh id chưa gửi hãng (bên gọi đã khóa dòng) bằng d: phần đầu, toàn bộ dòng, thêm một
// dòng lịch sử.
func saveAdjust(ctx context.Context, q *store.Queries, tenantID, id uuid.UUID, d adjustDraft, by *uuid.UUID) error {
	err := q.UpdateAdjustInvoice(ctx, store.UpdateAdjustInvoiceParams{
		Status: d.status, Reason: d.reason, ErrorText: d.msg, Total: d.total, ReturnID: d.returnID, ID: id,
	})
	if err != nil {
		return fmt.Errorf("ghi hóa đơn điều chỉnh dựng lại: %w", err)
	}
	if err := q.DeleteInvoiceLines(ctx, []uuid.UUID{id}); err != nil {
		return fmt.Errorf("xóa dòng cũ của hóa đơn điều chỉnh: %w", err)
	}
	return writeLines(ctx, q, tenantID, id, d.lines, EventRebuilt, by)
}

// dropAdjusts xóa các hóa đơn điều chỉnh chưa gửi hãng của các hóa đơn gốc originIDs (bên gọi đã khóa các hóa đơn gốc),
// kèm dòng và lịch sử; reversalOnly: chỉ hóa đơn lập lúc đơn bị lùi Thành công. Trả các mã đã xóa.
func dropAdjusts(ctx context.Context, q *store.Queries, originIDs []uuid.UUID, reversalOnly bool) ([]uuid.UUID, error) {
	rows, err := q.LockPendingAdjusts(ctx, store.LockPendingAdjustsParams{OriginIds: originIDs, ReversalOnly: reversalOnly})
	if err != nil {
		return nil, fmt.Errorf("khóa hóa đơn điều chỉnh chờ: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	if err := q.DeleteInvoiceLines(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa dòng của hóa đơn điều chỉnh chờ: %w", err)
	}
	if err := q.DeleteInvoiceEvents(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa lịch sử của hóa đơn điều chỉnh chờ: %w", err)
	}
	if err := q.DeleteAdjustInvoices(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa hóa đơn điều chỉnh chờ: %w", err)
	}
	return ids, nil
}

// dropSales xóa các hóa đơn bán ids đang là nháp hoặc cần xử lý (bên gọi đã khóa các dòng) cùng các hóa đơn điều chỉnh
// chưa gửi hãng của chúng; trả mã các hóa đơn điều chỉnh đã xóa theo.
func dropSales(ctx context.Context, q *store.Queries, ids []uuid.UUID) (adjusts []uuid.UUID, err error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if adjusts, err = dropAdjusts(ctx, q, ids, false); err != nil {
		return nil, err
	}
	if err := q.DeleteInvoiceLines(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa dòng của hóa đơn nháp: %w", err)
	}
	if err := q.DeleteInvoiceEvents(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa lịch sử của hóa đơn nháp: %w", err)
	}
	if _, err := q.DeleteInvoices(ctx, ids); err != nil {
		return nil, fmt.Errorf("xóa hóa đơn nháp: %w", err)
	}
	return adjusts, nil
}

// promoteAdjusts chạy khi hóa đơn gốc originID vừa phát hành hoặc vừa có mã cơ quan thuế (cùng transaction): các hóa đơn
// điều chỉnh đang chờ nó sang nháp, hoặc sang chờ mã cơ quan thuế. Nội dung không đổi: dòng của hóa đơn gốc đứng yên từ
// lúc sang Đang phát hành.
func promoteAdjusts(ctx context.Context, q *store.Queries, originID uuid.UUID) error {
	err := q.PromoteAdjusts(ctx, store.PromoteAdjustsParams{
		OriginID: originID, WaitingText: textOriginIssuing, NoTaxText: textNoTaxCode,
	})
	if err != nil {
		return fmt.Errorf("chuyển hóa đơn điều chỉnh đang chờ hóa đơn gốc: %w", err)
	}
	return nil
}

// blockSale chạy khi lần phát hành của hóa đơn bán id không xong và hóa đơn vừa về nháp (cùng transaction): trong lúc đó
// đã có hóa đơn điều chỉnh chờ (hàng trả, đơn lùi trạng thái) thì hóa đơn về Cần xử lý, không phát hành lại được nội
// dung cũ; bấm Tạo lại dựng theo phần khách còn giữ và xóa các điều chỉnh chờ.
func blockSale(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	if _, err := q.BlockSaleWithAdjusts(ctx, store.BlockSaleWithAdjustsParams{ErrorText: textSaleBlocked, ID: id}); err != nil {
		return fmt.Errorf("giữ hóa đơn bán có điều chỉnh chờ: %w", err)
	}
	return nil
}

// adjustReturn lập hóa đơn điều chỉnh cho phiếu ret (đã nhận) của đơn o khi hóa đơn gốc origin (đã khóa) đang hoặc đã
// phát hành. Phiếu đã có hóa đơn điều chỉnh, hoặc không còn gì để giảm: không làm gì. Phiếu hoàn của hãng dùng lại hóa đơn
// điều chỉnh lập lúc đơn lùi Thành công (gắn phiếu vào đó). draft true khi hóa đơn vừa lập, vừa dựng lại là nháp.
func adjustReturn(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, origin store.LockAdjustOriginRow, o order.Order,
	ret order.Return,
) (id uuid.UUID, draft bool, err error) {
	q := store.New(tx)
	if _, err := q.ReturnAdjust(ctx, ret.ID); err == nil {
		return uuid.Nil, false, nil // sự kiện tới lần hai
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, fmt.Errorf("đọc hóa đơn điều chỉnh của phiếu trả: %w", err)
	}
	d := adjustDraft{returnID: &ret.ID}
	d.status, d.reason, d.msg = adjustStatus(origin.Status, origin.HasTaxCode)
	var reuse uuid.UUID
	if ret.Kind == order.ReturnCarrier {
		if reuse, err = reversalAdjust(ctx, q, origin.ID); err != nil {
			return uuid.Nil, false, err
		}
	}
	if d.lines, d.total, err = planAdjust(ctx, tx, origin.ID, origin.Total, reuse, o, &ret); err != nil {
		return uuid.Nil, false, err
	}
	switch {
	case reuse != uuid.Nil && len(d.lines) == 0:
		d.status, d.reason, d.msg = StatusSkipped, "", textNothingLeft
		return uuid.Nil, false, saveAdjust(ctx, q, tenantID, reuse, d, nil)
	case reuse != uuid.Nil:
		return reuse, d.status == StatusDraft, saveAdjust(ctx, q, tenantID, reuse, d, nil)
	case len(d.lines) == 0:
		return uuid.Nil, false, nil
	}
	id, created, err := insertAdjust(ctx, q, tenantID, origin.ID, d)
	return id, created && d.status == StatusDraft, err
}

// reversalAdjust khóa và trả hóa đơn điều chỉnh chưa gửi hãng lập lúc đơn lùi Thành công của hóa đơn gốc originID (chưa
// gắn phiếu trả); uuid.Nil khi không có.
func reversalAdjust(ctx context.Context, q *store.Queries, originID uuid.UUID) (uuid.UUID, error) {
	rows, err := q.LockPendingAdjusts(ctx, store.LockPendingAdjustsParams{OriginIds: []uuid.UUID{originID}, ReversalOnly: true})
	if err != nil {
		return uuid.Nil, fmt.Errorf("khóa hóa đơn điều chỉnh của đơn lùi trạng thái: %w", err)
	}
	if len(rows) == 0 {
		return uuid.Nil, nil
	}
	return rows[0].ID, nil
}

// adjustReversed lập hóa đơn điều chỉnh giảm toàn bộ ở Cần xử lý khi đơn lùi Thành công mà hóa đơn gốc origin (đã khóa)
// đang hoặc đã phát hành. Đã có hóa đơn như vậy thì không lập nữa (đang là Không xuất hóa đơn thì dựng lại).
func adjustReversed(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, origin store.LockAdjustOriginRow) error {
	q := store.New(tx)
	rows, err := q.LockPendingAdjusts(ctx, store.LockPendingAdjustsParams{OriginIds: []uuid.UUID{origin.ID}, ReversalOnly: true})
	if err != nil {
		return fmt.Errorf("khóa hóa đơn điều chỉnh của đơn lùi trạng thái: %w", err)
	}
	var reuse uuid.UUID
	if len(rows) > 0 {
		if rows[0].Status != StatusSkipped {
			return nil // sự kiện tới lần hai
		}
		reuse = rows[0].ID
	}
	d := adjustDraft{status: StatusTodo, msg: textReversed}
	if d.lines, d.total, err = planAdjust(ctx, tx, origin.ID, origin.Total, reuse, order.Order{}, nil); err != nil || len(d.lines) == 0 {
		return err
	}
	if reuse != uuid.Nil {
		return saveAdjust(ctx, q, tenantID, reuse, d, nil)
	}
	_, _, err = insertAdjust(ctx, q, tenantID, origin.ID, d)
	return err
}

// rebuildAdjust dựng lại hóa đơn điều chỉnh id chưa gửi hãng theo lệnh Tạo lại của nhân viên by (bên gọi đã khóa dòng
// này và hóa đơn gốc của nó). Trả mã bỏ qua, rỗng là đã làm: hóa đơn gốc chưa phát hành → SkipBlocked (Tạo lại hóa đơn
// gốc trước); đơn hay phiếu trả không còn → SkipNotFound. Hóa đơn đã bị xóa cùng hóa đơn gốc trong chính lệnh này coi là
// đã làm.
func rebuildAdjust(ctx context.Context, tx pgx.Tx, tenantID, sellerID, id uuid.UUID, by *uuid.UUID) (skip string, err error) {
	q := store.New(tx)
	a, err := q.AdjustFacts(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("đọc hóa đơn điều chỉnh cần dựng lại: %w", err)
	}
	if editable(a.OriginStatus) {
		return SkipBlocked, nil
	}
	o, ret, err := adjustSource(ctx, tx, sellerID, a)
	if errors.Is(err, order.ErrNotFound) {
		return SkipNotFound, nil
	}
	if err != nil {
		return "", err
	}
	d := adjustDraft{}
	d.status, d.reason, d.msg = adjustStatus(a.OriginStatus, a.OriginHasTaxCode)
	switch {
	case ret == nil && o.Status == order.StatusDelivered:
		d = adjustDraft{status: StatusSkipped, msg: textRedelivered}
	case ret == nil && o.Status != order.StatusReturned:
		d.status, d.reason, d.msg = StatusTodo, "", textReversed
	case ret != nil && ret.Status == order.ReturnCancelled:
		d = adjustDraft{status: StatusSkipped, msg: textNothingLeft}
	}
	if d.status != StatusSkipped {
		if d.lines, d.total, err = planAdjust(ctx, tx, a.OriginID, a.OriginTotal, id, o, ret); err != nil {
			return "", err
		}
		if len(d.lines) == 0 {
			d = adjustDraft{status: StatusSkipped, msg: textNothingLeft}
		}
	}
	return "", saveAdjust(ctx, q, tenantID, id, d, by)
}

// adjustSource đọc đơn và phiếu trả (nil: hóa đơn lập lúc đơn lùi Thành công) của hóa đơn điều chỉnh a. Lỗi:
// order.ErrNotFound.
func adjustSource(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, a store.AdjustFactsRow) (order.Order, *order.Return, error) {
	o, err := order.Get(ctx, tx, sellerID, a.OrderID)
	if err != nil {
		return order.Order{}, nil, fmt.Errorf("đọc đơn của hóa đơn điều chỉnh: %w", err)
	}
	if a.ReturnID == nil {
		return o, nil, nil
	}
	ret, err := order.GetReturn(ctx, tx, sellerID, *a.ReturnID)
	if err != nil {
		return order.Order{}, nil, fmt.Errorf("đọc phiếu trả của hóa đơn điều chỉnh: %w", err)
	}
	return o, &ret, nil
}

// onReturned xử lý order.returned, order.partially_returned (kho vừa nhận một phiếu): đơn chưa có hóa đơn bán → không làm
// gì (phiếu hoàn của hãng cho đơn chưa từng Thành công không có hóa đơn gốc nên không có điều chỉnh). Hóa đơn bán chưa
// gửi hãng: đơn không còn Thành công (hãng hoàn cả đơn) → xóa nháp; còn Thành công → dựng lại theo phần khách còn giữ.
// Hóa đơn bán đang hoặc đã phát hành → lập hóa đơn điều chỉnh; shop bật tự phát hành và hóa đơn điều chỉnh là nháp thì
// xếp lệnh phát hành ngay trong cùng transaction.
func (c draftConsumer) onReturned(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, p order.ReturnReceived) error {
	if p.ReturnID == uuid.Nil {
		return nil
	}
	q := store.New(tx)
	if err := q.LockOrderInvoice(ctx, p.OrderID); err != nil {
		return fmt.Errorf("khóa đơn để lập hóa đơn điều chỉnh: %w", err)
	}
	autoIssue, err := autoIssueOn(ctx, tx) // giữ pháp nhân trước khi khóa hóa đơn (ADR-46 nhóm 12e)
	if err != nil {
		return err
	}
	origin, err := q.LockAdjustOrigin(ctx, p.OrderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("khóa hóa đơn bán của đơn có phiếu trả: %w", err)
	}
	o, err := order.Get(ctx, tx, p.SellerID, p.OrderID)
	if errors.Is(err, order.ErrNotFound) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc đơn có phiếu trả: %w", err)
	}
	if editable(origin.Status) {
		return redraft(ctx, tx, tenantID, origin, o)
	}
	ret, err := order.GetReturn(ctx, tx, p.SellerID, p.ReturnID)
	if errors.Is(err, order.ErrNotFound) || (err == nil && (ret.OrderID != o.ID || ret.Status == order.ReturnCancelled)) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc phiếu trả vừa nhận: %w", err)
	}
	id, draft, err := adjustReturn(ctx, tx, tenantID, origin, o, ret)
	if err != nil || !draft || !autoIssue {
		return err
	}
	_, err = startIssue(ctx, tx, c.queue, tenantID, id, nil)
	return err
}

// autoIssueOn: shop bật tự phát hành và pháp nhân dùng được; khi đó giữ luôn dòng pháp nhân (FOR SHARE) như Service.Issue.
func autoIssueOn(ctx context.Context, tx pgx.Tx) (bool, error) {
	s, _, err := GetSettings(ctx, tx)
	if err != nil || !s.Orders || s.Apply != ApplyIssue {
		return false, err
	}
	ent, err := shareEntity(ctx, tx)
	if errors.Is(err, ErrEntityMissing) {
		return false, nil
	}
	return err == nil && ent.usable(), err
}

// redraft xử lý hóa đơn bán chưa gửi hãng origin (đã khóa) khi kho vừa nhận một phiếu của đơn o: đơn không còn Thành
// công → xóa nháp, dòng cần xử lý (dòng Không xuất hóa đơn để nguyên); còn Thành công → dựng lại.
func redraft(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, origin store.LockAdjustOriginRow, o order.Order) error {
	switch {
	case o.Status == order.StatusDelivered:
		_, err := rebuildLocked(ctx, tx, tenantID, origin.ID, o, nil)
		return err
	case origin.Status == StatusSkipped:
		return nil
	}
	_, err := dropSales(ctx, store.New(tx), []uuid.UUID{origin.ID})
	return err
}

// onReversed xử lý order.delivery_reversed (đơn Thành công bị lùi về Đã xác nhận): hóa đơn bán còn là nháp, cần xử lý →
// xóa; đang hoặc đã phát hành → lập hóa đơn điều chỉnh giảm toàn bộ ở Cần xử lý (hóa đơn gốc không đổi). Sự kiện tới
// muộn, đơn đã giao lại → không làm gì.
func (draftConsumer) onReversed(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, p order.Changed) error {
	q := store.New(tx)
	if err := q.LockOrderInvoice(ctx, p.OrderID); err != nil {
		return fmt.Errorf("khóa đơn lùi trạng thái: %w", err)
	}
	origin, err := q.LockAdjustOrigin(ctx, p.OrderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("khóa hóa đơn bán của đơn lùi trạng thái: %w", err)
	}
	o, err := order.Get(ctx, tx, p.SellerID, p.OrderID)
	if errors.Is(err, order.ErrNotFound) || (err == nil && o.Status == order.StatusDelivered) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc đơn lùi trạng thái: %w", err)
	}
	switch origin.Status {
	case StatusTodo, StatusDraft:
		_, err := dropSales(ctx, q, []uuid.UUID{origin.ID})
		return err
	case StatusSkipped:
		return nil
	}
	return adjustReversed(ctx, tx, tenantID, origin)
}

// onRedelivered xử lý order.delivered của đơn đã có hóa đơn bán (đơn lùi Thành công rồi giao lại): xóa hóa đơn điều chỉnh
// chờ lập lúc lùi. had false: đơn chưa có hóa đơn bán, bên gọi lập như thường.
func onRedelivered(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (had bool, err error) {
	q := store.New(tx)
	if err := q.LockOrderInvoice(ctx, orderID); err != nil {
		return false, fmt.Errorf("khóa đơn để lập hóa đơn: %w", err)
	}
	sale, err := q.SaleInvoiceOfOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("đọc hóa đơn đã có của đơn: %w", err)
	}
	if _, err := q.LockInvoices(ctx, []uuid.UUID{sale.ID}); err != nil {
		return false, fmt.Errorf("khóa hóa đơn bán của đơn giao lại: %w", err)
	}
	_, err = dropAdjusts(ctx, q, []uuid.UUID{sale.ID}, true)
	return true, err
}

// badPayload là lỗi payload sự kiện hỏng: việc dead ngay, không chạy lại.
func badPayload(eventID uuid.UUID) error {
	return fmt.Errorf("sự kiện %s: payload sai: %w", eventID, queue.ErrPermanent)
}
