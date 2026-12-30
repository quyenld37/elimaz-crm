package invoice

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Tạo, dựng lại, xóa hóa đơn nháp (plan hoa-don-dien-tu-may-chu, PR HD-3). Mọi hàm chạy trong tx của bên gọi
// (tenancy.WithTenant), không gọi mạng. Đơn đọc qua order.Get (không khóa dòng đơn); sản phẩm, tồn đọc qua view đã công
// bố. Mỗi đơn tối đa một hóa đơn bán, ref là mã đơn: chạy lại bao nhiêu lần cũng ra một hóa đơn. Hóa đơn đang hoặc đã
// phát hành (issuing, issued) không hàm nào ở đây sửa, xóa. Thứ tự khóa: ADR-46 nhóm 12e.

// MaxBulk là số hóa đơn tối đa của một lệnh nhiều dòng.
const MaxBulk = 100

// Mã lý do một dòng bị bỏ qua trong lệnh nhiều dòng (BulkSkip.Code); trùng mã lỗi của hợp đồng API.
const (
	SkipNotFound     = "not_found"
	SkipIssuedLocked = "invoice_issued_locked"
	SkipNotDraft     = "invoice_not_draft"
)

// Loại dòng lịch sử của hóa đơn (invoice.invoice_events.kind). HD-4, HD-5 thêm loại của mình.
const (
	EventCreated = "created"
	EventRebuilt = "rebuilt"
)

const startDayLayout = "2006-01-02"

// BulkResult là kết quả lệnh nhiều dòng: Done số hóa đơn đã làm, Skipped các dòng bỏ qua kèm lý do. Deleted là số hóa đơn
// trong Done mà lệnh Tạo lại đã xóa (đơn không còn ở Thành công), để lớp HTTP ghi audit xóa.
type BulkResult struct {
	Done    int
	Deleted int
	Skipped []BulkSkip
}

// BulkSkip là một dòng bị bỏ qua: Ref rỗng khi không có hóa đơn đó.
type BulkSkip struct {
	Ref, Code string
}

// AuditFields là phần sau của dòng audit: chỉ số đếm và mã tham chiếu, không dữ liệu người mua.
func (r BulkResult) AuditFields() map[string]any {
	return map[string]any{"done": r.Done, "skipped": len(r.Skipped)}
}

// CreateForOrder tạo hóa đơn của đơn orderID (của sellerID) theo lệnh nhân viên by, trong tx của bên gọi; đơn đã có hóa
// đơn thì trả hóa đơn đó (created false). Không xét dòng Đơn hàng và kiểu tự tạo của cài đặt: đó là luật của đường tự
// động. Lỗi: order.ErrNotFound, ErrOrderNotDelivered, ErrOrderUnsupported, ErrOrderBeforeStart, ErrEntityMissing,
// ErrEntityInactive.
func CreateForOrder(ctx context.Context, tx pgx.Tx, tenantID, sellerID, orderID, by uuid.UUID,
) (id uuid.UUID, created bool, err error) {
	o, err := order.Get(ctx, tx, sellerID, orderID)
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("đọc đơn cần tạo hóa đơn: %w", err)
	}
	s, _, err := GetSettings(ctx, tx)
	if err != nil {
		return uuid.Nil, false, err
	}
	if err := invoiceable(o, s); err != nil {
		return uuid.Nil, false, err
	}
	ent, err := GetEntity(ctx, tx)
	if err != nil {
		return uuid.Nil, false, err
	}
	if !ent.usable() {
		return uuid.Nil, false, ErrEntityInactive
	}
	return draftOrder(ctx, tx, tenantID, ent.ID, o, s, &by)
}

// usable: pháp nhân đang bật và hãng đã nhận tài khoản.
func (e Entity) usable() bool { return e.Active && e.Status == EntityActive }

// invoiceable kiểm đơn o có được lập hóa đơn không: đã giao thành công, là đơn giao hàng (không phải đơn đổi, trả),
// không phải kênh bán lẻ tại cửa hàng (đang khóa), tạo từ ngày bắt đầu áp dụng (giờ Việt Nam).
func invoiceable(o order.Order, s Settings) error {
	switch {
	case o.Status != order.StatusDelivered:
		return ErrOrderNotDelivered
	case o.OrderType != order.OrderTypeShip, o.Channel == order.ChannelStore:
		return ErrOrderUnsupported
	case s.StartDay == "" || o.CreatedAt.In(vietnam()).Format(startDayLayout) < s.StartDay:
		return ErrOrderBeforeStart
	}
	return nil
}

func vietnam() *time.Location { return time.FixedZone("ICT", 7*3600) }

// draftOrder dựng và chèn hóa đơn bán của đơn o; đơn đã có hóa đơn (kể cả máy khác vừa chèn) thì trả hóa đơn đó.
func draftOrder(ctx context.Context, tx pgx.Tx, tenantID, entityID uuid.UUID, o order.Order, s Settings, by *uuid.UUID,
) (id uuid.UUID, created bool, err error) {
	q := store.New(tx)
	// Khóa theo đơn trước khi đọc thông tin xuất hóa đơn: PutOrderBuyer chạy cùng lúc phải chờ rồi thấy hóa đơn này.
	if err := q.LockOrderInvoice(ctx, o.ID); err != nil {
		return uuid.Nil, false, fmt.Errorf("khóa đơn để lập hóa đơn: %w", err)
	}
	b, err := buildFor(ctx, tx, o, s)
	if err != nil {
		return uuid.Nil, false, err
	}
	id, err = q.InsertInvoice(ctx, store.InsertInvoiceParams{
		TenantID: tenantID, EntityID: entityID, Ref: o.Code, OrderID: o.ID, OrderCode: o.Code,
		Channel: o.Channel, Status: b.Status, Reason: b.Reason, ErrorText: b.ErrorText, BuyerName: b.Buyer.Name,
		BuyerPhone: string(b.Buyer.Phone), BuyerAddress: string(b.Buyer.Address), BuyerTaxCode: b.Buyer.TaxCode,
		PayMethod: b.PayMethod, Total: b.Total, SoldAt: o.CreatedAt,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		cur, err := q.SaleInvoiceOfOrder(ctx, o.ID)
		if err != nil {
			return uuid.Nil, false, fmt.Errorf("đọc hóa đơn đã có của đơn: %w", err)
		}
		return cur.ID, false, nil
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("chèn hóa đơn: %w", err)
	}
	if err := writeLines(ctx, q, tenantID, id, b.Lines, EventCreated, by); err != nil {
		return uuid.Nil, false, err
	}
	return id, true, nil
}

// buildFor đọc điều build cần (phần khách đã nhận của đơn, sản phẩm của các dòng, thông tin xuất hóa đơn của đơn, tên
// tỉnh xã) rồi dựng. Đơn giao một phần: hóa đơn chỉ gồm phần khách đã nhận; hàng khách trả mà kho đã nhận cũng không
// vào hóa đơn (tiền trừ đúng số tiền hàng của phiếu trả); phí ship giữ nguyên của đơn.
func buildFor(ctx context.Context, tx pgx.Tx, o order.Order, s Settings) (Built, error) {
	q := store.New(tx)
	facts := orderFacts{
		Code: o.Code, ShippingFee: o.ShippingFee, CODAmount: o.CODAmount, PrepaidTotal: o.PrepaidTotal,
		CustomerName: o.ShipAddress.Name, CustomerPhone: string(o.ShipAddress.Phone),
	}
	for _, it := range o.Items {
		facts.Items = append(facts.Items, orderItem{
			ID: it.ID, VariantID: it.VariantID, Name: it.Name, SKU: it.SKU, Qty: it.Qty, UnitPrice: it.UnitPrice,
			NetAmount: it.NetAmount,
		})
	}
	undelivered, back, err := goneOf(ctx, tx, o)
	if err != nil {
		return Built{}, err
	}
	facts.Items = afterReturns(deliveredItems(facts.Items, undelivered), back)
	vs, err := variantsOf(ctx, q, o.SellerID, facts.Items)
	if err != nil {
		return Built{}, err
	}
	units, err := order.AdminUnitNames(ctx, tx, o.ShipAddress)
	if err != nil {
		return Built{}, fmt.Errorf("đọc tên tỉnh, xã của đơn: %w", err)
	}
	facts.CustomerAddress = joinAddress(string(o.ShipAddress.Line), units[o.ShipAddress.WardCode], units[o.ShipAddress.ProvinceCode])
	buyer, err := orderBuyer(ctx, q, o.ID)
	if err != nil {
		return Built{}, err
	}
	return build(facts, s, vs, buyer), nil
}

// variantsOf đọc điều build cần biết về sản phẩm của các dòng items.
func variantsOf(ctx context.Context, q *store.Queries, sellerID uuid.UUID, items []orderItem) (map[uuid.UUID]variantFacts, error) {
	ids := make([]uuid.UUID, 0, len(items))
	for _, it := range items {
		ids = append(ids, it.VariantID)
	}
	rows, err := q.DraftVariants(ctx, store.DraftVariantsParams{SellerID: sellerID, VariantIds: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc sản phẩm của đơn cần lập hóa đơn: %w", err)
	}
	vs := make(map[uuid.UUID]variantFacts, len(rows))
	for _, r := range rows {
		vs[r.VariantID] = variantFacts{
			InvoiceName: r.InvoiceName, ProductName: r.ProductName, ProductCode: r.ProductCode, Unit: r.Unit,
			CostPrice: r.CostPrice, NegativeStock: r.NegativeStock,
		}
	}
	return vs, nil
}

// joinAddress ghép số nhà, xã, tỉnh bằng dấu phẩy, bỏ phần rỗng.
func joinAddress(parts ...string) string {
	parts = slices.DeleteFunc(parts, func(p string) bool { return strings.TrimSpace(p) == "" })
	return strings.Join(parts, ", ")
}

// writeLines chèn dòng của hóa đơn id và một dòng lịch sử loại kind.
func writeLines(ctx context.Context, q *store.Queries, tenantID, id uuid.UUID, lines []Line, kind string, by *uuid.UUID) error {
	if len(lines) > 0 {
		p := store.InsertInvoiceLinesParams{TenantID: tenantID, InvoiceID: id}
		for _, l := range lines {
			vid, item := uuid.Nil, uuid.Nil
			if l.VariantID != nil {
				vid = *l.VariantID
			}
			if l.OrderItemID != nil {
				item = *l.OrderItemID
			}
			p.LineNos, p.Kinds, p.VariantIds = append(p.LineNos, l.LineNo), append(p.Kinds, l.Kind), append(p.VariantIds, vid)
			p.OrderItemIds = append(p.OrderItemIds, item)
			p.Codes, p.Names, p.Units = append(p.Codes, l.Code), append(p.Names, l.Name), append(p.Units, l.Unit)
			p.Qtys, p.UnitPrices, p.Amounts = append(p.Qtys, l.Qty), append(p.UnitPrices, l.UnitPrice), append(p.Amounts, l.Amount)
		}
		if err := q.InsertInvoiceLines(ctx, p); err != nil {
			return fmt.Errorf("chèn dòng hóa đơn: %w", err)
		}
	}
	if err := q.InsertInvoiceEvent(ctx, store.InsertInvoiceEventParams{TenantID: tenantID, InvoiceID: id, Kind: kind, By: by}); err != nil {
		return fmt.Errorf("ghi lịch sử hóa đơn: %w", err)
	}
	return nil
}

// editable: hóa đơn chưa gửi hãng, còn dựng lại được.
func editable(status string) bool {
	return slices.Contains([]string{StatusTodo, StatusDraft, StatusSkipped}, status)
}

// Rebuild dựng lại các hóa đơn ids (đơn của người bán sellerID) từ đơn và cài đặt hiện tại (sau khi ghép tên, thêm đơn vị
// tính, sửa cài đặt), trong tx của bên gọi; khóa các hóa đơn (và hóa đơn gốc của các hóa đơn điều chỉnh trong ids) theo mã
// tăng dần. Hóa đơn bán dựng theo phần khách còn giữ, các hóa đơn điều chỉnh chờ của nó bị xóa; hóa đơn điều chỉnh dựng
// lại theo hóa đơn gốc và phiếu trả (rebuildAdjust). Đơn không còn ở Thành công (đã lùi trạng thái, hãng hoàn): không còn
// gì để xuất; canDelete (người gọi có quyền xóa hóa đơn nháp, lớp HTTP xét) thì hóa đơn bán nháp, cần xử lý bị xóa cùng
// các hóa đơn điều chỉnh chờ của nó, tính vào Done và Deleted; không thì giữ nguyên, bỏ qua với SkipOrderNotDelivered.
// Bỏ qua kèm lý do: hóa đơn đang hoặc đã phát hành, hóa đơn không có, đơn không còn, đơn không còn ở Thành công
// (SkipOrderNotDelivered), hóa đơn điều chỉnh mà hóa đơn gốc chưa phát hành (SkipBlocked). Lỗi: ErrTooMany.
func Rebuild(ctx context.Context, tx pgx.Tx, tenantID, sellerID uuid.UUID, ids []uuid.UUID, by uuid.UUID, canDelete bool,
) (BulkResult, error) {
	rows, res, err := lockForRebuild(ctx, tx, ids)
	if err != nil {
		return BulkResult{}, err
	}
	for _, r := range rows {
		skip, deleted := SkipIssuedLocked, false
		switch {
		case !editable(r.Status):
		case r.Kind == KindAdjust:
			skip, err = rebuildAdjust(ctx, tx, tenantID, sellerID, r.ID, &by)
		default:
			skip, deleted, err = rebuildSale(ctx, tx, tenantID, sellerID, r, &by, canDelete)
		}
		switch {
		case err != nil:
			return BulkResult{}, err
		case skip != "":
			res.Skipped = append(res.Skipped, BulkSkip{Ref: r.Ref, Code: skip})
			continue
		case deleted:
			res.Deleted++
		}
		res.Done++
	}
	return res, nil
}

// rebuildSale dựng lại hóa đơn bán r (đã khóa, chưa gửi hãng) từ đơn của nó; trả mã bỏ qua, rỗng là đã làm. Đơn không
// còn ở Thành công: hóa đơn nháp, cần xử lý bị xóa cùng các hóa đơn điều chỉnh chờ của nó khi canDelete (deleted true,
// như consumer làm khi sự kiện tới lúc hóa đơn còn là nháp); dòng Không xuất hóa đơn, hoặc người gọi không có quyền xóa:
// để nguyên, bỏ qua với SkipOrderNotDelivered.
func rebuildSale(ctx context.Context, tx pgx.Tx, tenantID, sellerID uuid.UUID, r store.LockInvoicesRow, by *uuid.UUID,
	canDelete bool,
) (skip string, deleted bool, err error) {
	o, err := order.Get(ctx, tx, sellerID, r.OrderID)
	if errors.Is(err, order.ErrNotFound) {
		return SkipNotFound, false, nil
	}
	if err != nil {
		return "", false, fmt.Errorf("đọc đơn của hóa đơn cần dựng lại: %w", err)
	}
	rebuilt, err := rebuildLocked(ctx, tx, tenantID, r.ID, o, by)
	switch {
	case err != nil || rebuilt:
		return "", false, err
	case !canDelete || r.Status == StatusSkipped:
		return SkipOrderNotDelivered, false, nil
	}
	if _, err := dropSales(ctx, store.New(tx), []uuid.UUID{r.ID}); err != nil {
		return "", false, err
	}
	return "", true, nil
}

// rebuildLocked dựng lại hóa đơn bán id (bên gọi đã khóa dòng và thấy còn sửa được) từ đơn o: xóa các hóa đơn điều chỉnh
// chờ của nó (nội dung mới đã trừ hàng trả), ghi đè phần đầu, thay toàn bộ dòng, thêm một dòng lịch sử. Đơn không còn ở
// Thành công (đã lùi trạng thái, hãng hoàn) thì không đổi gì, rebuilt false.
func rebuildLocked(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID, o order.Order, by *uuid.UUID) (rebuilt bool, err error) {
	if o.Status != order.StatusDelivered {
		return false, nil
	}
	s, _, err := GetSettings(ctx, tx)
	if err != nil {
		return false, err
	}
	b, err := buildFor(ctx, tx, o, s)
	if err != nil {
		return false, err
	}
	q := store.New(tx)
	if _, err := dropAdjusts(ctx, q, []uuid.UUID{id}, false); err != nil {
		return false, err
	}
	err = q.UpdateRebuiltInvoice(ctx, store.UpdateRebuiltInvoiceParams{
		ID: id, Status: b.Status, Reason: b.Reason, ErrorText: b.ErrorText, BuyerName: b.Buyer.Name,
		BuyerPhone: string(b.Buyer.Phone), BuyerAddress: string(b.Buyer.Address), BuyerTaxCode: b.Buyer.TaxCode,
		PayMethod: b.PayMethod, Total: b.Total, SoldAt: o.CreatedAt, Channel: o.Channel,
	})
	if err != nil {
		return false, fmt.Errorf("ghi hóa đơn dựng lại: %w", err)
	}
	if err := q.DeleteInvoiceLines(ctx, []uuid.UUID{id}); err != nil {
		return false, fmt.Errorf("xóa dòng cũ của hóa đơn: %w", err)
	}
	return true, writeLines(ctx, q, tenantID, id, b.Lines, EventRebuilt, by)
}

// Delete xóa các hóa đơn bán ids đang là nháp hoặc cần xử lý, trong tx của bên gọi (xóa xong, đơn tạo lại hóa đơn được),
// kèm các hóa đơn điều chỉnh chưa gửi hãng của chúng. Hóa đơn điều chỉnh không xóa riêng được, bỏ qua với SkipNotDraft:
// phiếu trả không phát lại sự kiện và không đường nào lập lại nó, xóa là mất phần phải điều chỉnh của hóa đơn đã phát
// hành; hóa đơn điều chỉnh trong ids bị xóa theo hóa đơn bán cùng lô thì tính là đã làm. Hóa đơn "Không xuất hóa đơn" bỏ
// qua với SkipNotDraft; đang hoặc đã phát hành với SkipIssuedLocked. Lỗi: ErrTooMany.
func Delete(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (BulkResult, error) {
	rows, res, err := lockForBulk(ctx, tx, ids)
	if err != nil {
		return BulkResult{}, err
	}
	var gone []uuid.UUID
	var adjusts []store.LockInvoicesRow
	for _, r := range rows {
		switch {
		case !editable(r.Status):
			res.Skipped = append(res.Skipped, BulkSkip{Ref: r.Ref, Code: SkipIssuedLocked})
		case r.Kind == KindAdjust:
			adjusts = append(adjusts, r)
		case r.Status == StatusSkipped:
			res.Skipped = append(res.Skipped, BulkSkip{Ref: r.Ref, Code: SkipNotDraft})
		default:
			gone = append(gone, r.ID)
		}
	}
	dropped, err := dropSales(ctx, store.New(tx), gone)
	if err != nil {
		return BulkResult{}, err
	}
	res.Done = len(gone)
	for _, a := range adjusts {
		if slices.Contains(dropped, a.ID) {
			res.Done++
			continue
		}
		res.Skipped = append(res.Skipped, BulkSkip{Ref: a.Ref, Code: SkipNotDraft})
	}
	return res, nil
}

// lockForBulk khóa các hóa đơn ids (bỏ mã lặp) theo mã tăng dần; mã không có hóa đơn vào Skipped với SkipNotFound.
func lockForBulk(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]store.LockInvoicesRow, BulkResult, error) {
	return lockWith(ctx, tx, ids, nil)
}

// lockForRebuild là lockForBulk khóa thêm hóa đơn gốc của các hóa đơn điều chỉnh trong ids, cùng một lượt theo mã tăng
// dần (hóa đơn gốc không đổi sau khi chèn nên đọc trước khi khóa là đủ); chỉ trả các hóa đơn trong ids.
func lockForRebuild(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]store.LockInvoicesRow, BulkResult, error) {
	origins, err := store.New(tx).AdjustOrigins(ctx, ids)
	if err != nil {
		return nil, BulkResult{}, fmt.Errorf("đọc hóa đơn gốc của hóa đơn điều chỉnh: %w", err)
	}
	return lockWith(ctx, tx, ids, origins)
}

// lockWith khóa các hóa đơn ids và extra theo mã tăng dần, trả các hóa đơn trong ids.
func lockWith(ctx context.Context, tx pgx.Tx, ids, extra []uuid.UUID) ([]store.LockInvoicesRow, BulkResult, error) {
	ids = slices.Clone(ids)
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	ids = slices.Compact(ids)
	if len(ids) == 0 || len(ids) > MaxBulk {
		return nil, BulkResult{}, ErrTooMany
	}
	rows, err := store.New(tx).LockInvoices(ctx, slices.Concat(ids, extra))
	if err != nil {
		return nil, BulkResult{}, fmt.Errorf("khóa hóa đơn: %w", err)
	}
	rows = slices.DeleteFunc(rows, func(r store.LockInvoicesRow) bool { return !slices.Contains(ids, r.ID) })
	res := BulkResult{Skipped: []BulkSkip{}}
	for range len(ids) - len(rows) {
		res.Skipped = append(res.Skipped, BulkSkip{Code: SkipNotFound})
	}
	return rows, res, nil
}
