package httpapi

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// ListOrders (GET /api/v1/orders, order.read): một trang đơn của người bán mặc định, mới nhất trước, keyset (Task
// M2-24; M3 Task M3-28: lọc theo hãng, trạng thái vận đơn, tiền COD, đóng gói; mỗi dòng có vận đơn hiện hành và số dư
// COD, mọi nhãn lọc được). Phần tìm (q, khách) giải bằng order.ResolveListSearch, câu danh sách ghép view ở
// queries.OrderList (spec 04 mục 3). Con trỏ hỏng → 400 invalid_input; q chỉ chữ số dưới 4 số → 422 query_too_short.
// Không ghi q vào log.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListOrders(ctx context.Context, params gen.ListOrdersParams) (gen.ListOrdersRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f, err := listOrdersFilter(u, params)
	if err != nil {
		return nil, fmt.Errorf("danh sách đơn: %w", err)
	}
	var cursor queries.OrderCursor
	if s, ok := params.Cursor.Get(); ok {
		c, err := order.ParseCursor(s)
		if err != nil {
			return nil, fmt.Errorf("danh sách đơn: %w", err)
		}
		cursor = queries.OrderCursor{CreatedAt: c.CreatedAt, ID: c.ID}
	}
	var next queries.OrderCursor
	out := &gen.OrderPage{Items: []gen.OrderListItem{}}
	err = h.readOrders(ctx, u, params.Q.Or(""), params.CustomerId, &f, func(tx pgx.Tx) error {
		rows, after, err := queries.OrderList(ctx, tx, f, cursor, int(params.Limit.Or(0)))
		if err != nil {
			return orderListErr(err)
		}
		next = after
		out.Items, err = h.orderPageItems(ctx, tx, f.SellerID, rows)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách đơn: %w", err)
	}
	if next != (queries.OrderCursor{}) {
		out.NextCursor = gen.NewOptString(order.Cursor{CreatedAt: next.CreatedAt, ID: next.ID}.String())
	}
	return out, nil
}

// orderPageItems dựng các dòng danh sách đơn của rows, cùng thứ tự: dòng sản phẩm, ảnh, vận đơn, địa chỉ, tên nhân viên,
// "Hay hoàn". Dùng chung cho listOrders và đơn nghi trùng của một đơn.
func (h *handler) orderPageItems(ctx context.Context, tx pgx.Tx, seller uuid.UUID, rows []queries.OrderListRow,
) ([]gen.OrderListItem, error) {
	names, err := actorNamesOf(ctx, tx, rows, func(r queries.OrderListRow) *uuid.UUID { return r.CareBy })
	if err != nil {
		return nil, err
	}
	lines, extras, err := h.orderPageParts(ctx, tx, seller, rows)
	if err != nil {
		return nil, err
	}
	old, err := oldAreasOf(ctx, tx, slices.Collect(maps.Values(extras)), func(x order.ListExtra) order.ShipAddress { return x.ShipAddress })
	if err != nil {
		return nil, err
	}
	// Ngưỡng "Hay hoàn" của cài đặt vận chuyển (cùng nguồn với getCustomerDeliveryStats).
	set, _, err := fulfillment.LoadSettings(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // fulfillment đã bọc
	}
	rr := customer.ReturnRisk{
		WatchMinReturned: set.ReturnRisk.WatchMinReturned, HighMinReturned: set.ReturnRisk.HighMinReturned,
		HighRateBP: set.ReturnRisk.HighRateBP,
	}
	out := make([]gen.OrderListItem, 0, len(rows))
	for _, r := range rows {
		item := orderPageItemOut(r, names, lines[r.ID])
		if x, ok := extras[r.ID]; ok {
			item.ShipAddress = gen.NewOptAddress(shipAddressOut(x.ShipAddress, x.ProvinceName, x.WardName, old[x.ShipAddress.OldWardCode]))
			item.CarrierNote = nonEmpty(x.CarrierNote)
			l := returnLinksOut(x.Links)
			item.SourceOrderId, item.SourceOrderCode, item.CollectAmount = l.sourceID, l.sourceCode, l.collect
			item.ReturnOrders = l.returns
		}
		item.CustomerOftenReturns = gen.NewOptBool(customer.RiskOfCounts(r.CustomerDelivered, r.CustomerReturned, rr) == customer.RiskHigh)
		out = append(out, item)
	}
	return out, nil
}

// shipAddressOut là địa chỉ giao của đơn trong thân trả về (có SĐT, địa chỉ: không ghi log).
func shipAddressOut(a order.ShipAddress, provinceName, wardName string, old customer.OldArea) gen.Address {
	return gen.Address{
		Name: a.Name, Phone: string(a.Phone), Line: string(a.Line),
		ProvinceCode: nonEmpty(a.ProvinceCode), ProvinceName: nonEmpty(provinceName),
		WardCode: nonEmpty(a.WardCode), WardName: nonEmpty(wardName), OldArea: oldAreaOut(old),
	}
}

// orderPageItemOut là một dòng danh sách đơn: nhãn (và nhãn trước khi chờ hãng), hủy, đóng gói, vận đơn, COD, tổng
// giảm, số dòng, ảnh món và các dòng sản phẩm.
func orderPageItemOut(r queries.OrderListRow, names map[uuid.UUID]string, ln orderListLines) gen.OrderListItem {
	item := gen.OrderListItem{
		ID: r.ID, Code: r.Code, Label: gen.OrderLabel(r.Label), Status: gen.OrderStatus(r.Status),
		CustomerId: r.CustomerRootID, CustomerName: r.CustomerName, ShipPhone: nonEmpty(string(r.ShipPhone)),
		GrandTotal: gen.Money(r.GrandTotal), CodAmount: gen.Money(r.CodAmount), ItemCount: int32(r.ItemCount), //nolint:gosec // tổng số lượng của một đơn
		Channel: nonEmpty(r.Channel), CreatedAt: r.CreatedAt, DuplicateSuspect: r.DuplicateSuspect,
		CancelledViaCarrier:    gen.NewOptBool(r.CancelledViaCarrier),
		CustomerDeliveredCount: gen.NewOptInt32(int32n(r.CustomerDelivered)),
		CustomerReturnedCount:  gen.NewOptInt32(int32n(r.CustomerReturned)),
		ResendNeeded:           gen.NewOptBool(r.ResendNeeded),
	}
	if r.PendingReason != "" {
		item.PendingReason = gen.NewOptPendingReason(gen.PendingReason(r.PendingReason))
	}
	if r.CancelReason != "" {
		item.CancelReason = gen.NewOptCancelReason(gen.CancelReason(r.CancelReason))
	}
	if r.CancelKind != "" {
		item.CancelKind = gen.NewOptOrderCancelKind(gen.OrderCancelKind(r.CancelKind))
	}
	// packing_status NOT NULL (none | picking | packed): luôn có.
	item.PackingStatus = gen.NewOptOrderListItemPackingStatus(gen.OrderListItemPackingStatus(r.PackingStatus))
	setOpt(&item.TrafficSourceId, r.TrafficSource)
	if r.CareBy != nil {
		item.CareBy = gen.NewOptActor(gen.Actor{ID: *r.CareBy, Name: names[*r.CareBy]})
	}
	if sh := r.Shipment; sh != nil {
		item.Shipment = gen.NewOptOrderShipmentSummary(orderShipmentOut(sh))
	}
	if c := r.COD; c != nil {
		item.Cod = gen.NewOptOrderCodSummary(gen.OrderCodSummary{
			ToCollect: gen.SignedMoney(c.ToCollect), CarrierHolding: gen.SignedMoney(c.CarrierHolding),
			ShopReceived: gen.SignedMoney(c.ShopReceived),
		})
	}
	if r.OrderType == order.OrderTypeCustomerReturn {
		item.Kind = gen.NewOptOrderListItemKind(gen.OrderListItemKindCustomerReturn)
	}
	item.DiscountTotal = gen.NewOptMoney(gen.Money(r.DiscountTotal))
	if r.LabelBefore != "" {
		item.LabelBefore = gen.NewOptOrderLabel(gen.OrderLabel(r.LabelBefore))
	}
	item.PaymentExpiresAt = optTime(ln.payBy)
	item.LineCount = gen.NewOptInt32(int32n(ln.count))
	item.Thumbnails = []gen.ProductCover{}
	item.Lines = make([]gen.OrderListLine, 0, len(ln.lines))
	for i, l := range ln.lines {
		line := gen.OrderListLine{
			Name: l.Name, Sku: l.SKU, Qty: int32n(l.Quantity), UnitPrice: gen.Money(l.UnitPrice),
			LineDiscount: gen.NewOptMoney(gen.Money(l.LineDiscount)),
		}
		if img := ln.images[i]; img != nil {
			line.Thumbnail = gen.NewOptProductCover(coverOut(*img))
			if i < queries.MaxThumbs { // ảnh của tối đa MaxThumbs dòng đầu, dòng không có ảnh thì bỏ (Task 576)
				item.Thumbnails = append(item.Thumbnails, coverOut(*img))
			}
		}
		item.Lines = append(item.Lines, line)
	}
	return item
}

// orderLinks là phần liên kết đơn gốc, đơn trả hàng (ADR-52) của thân đơn; mọi trường trống khi đơn không có liên kết.
type orderLinks struct {
	sourceID   gen.OptUUID
	sourceCode gen.OptString
	collect    gen.OptSignedMoney
	returns    []gen.OrderRef
}

func returnLinksOut(l order.ReturnLinks) orderLinks {
	var out orderLinks
	if l.Source != nil {
		out.sourceID, out.sourceCode = gen.NewOptUUID(l.Source.ID), gen.NewOptString(l.Source.Code)
		out.collect = gen.NewOptSignedMoney(gen.SignedMoney(l.CollectAmount))
	}
	for _, r := range l.Returns {
		out.returns = append(out.returns, gen.OrderRef{ID: r.ID, Code: r.Code})
	}
	return out
}

// readOrders chạy read trong transaction đọc của người bán mặc định sau khi giải phần tìm của danh sách đơn (q, khách:
// order.ResolveListSearch) vào f cùng SellerID; q không khớp khách nào thì không gọi read (danh sách rỗng, mọi số đếm
// 0). Dùng chung cho listOrders và countOrders.
func (h *handler) readOrders(ctx context.Context, u identity.AuthUser, q string, customerID gen.OptUUID,
	f *queries.OrderFilter, read func(tx pgx.Tx) error,
) error {
	return h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		s, err := order.ResolveListSearch(ctx, tx, q, optUUID(customerID))
		if err != nil || s.Empty {
			return err //nolint:wrapcheck // lỗi của order đã bọc
		}
		f.SellerID, f.View = seller, orderViewFrom(ctx)
		f.Search = queries.OrderSearch{
			CustomerRoots: s.CustomerRoots, NameRoots: s.NameRoots, Code: s.Code, Phone: s.Phone, PhoneTail: s.PhoneTail,
		}
		return read(tx)
	})
}

// thumbnailsOut là ảnh món của một dòng danh sách (mảng rỗng khi không có ảnh).
func thumbnailsOut(imgs []catalog.Image) []gen.ProductCover {
	out := make([]gen.ProductCover, 0, len(imgs))
	for _, img := range imgs {
		out = append(out, coverOut(img))
	}
	return out
}

// orderListLines là các dòng đầu của một đơn trong danh sách (tối đa queries.MaxListLines), tổng số dòng, và ảnh đã
// có đường dẫn của từng dòng (images cùng độ dài với lines; nil khi mẫu chưa có ảnh). payBy: hạn chuyển khoản, nil khi đơn
// không chờ chuyển khoản.
type orderListLines struct {
	count  int
	lines  []queries.OrderLineRow
	images []*catalog.Image
	payBy  *time.Time
}

// orderPageParts đọc phần của trang danh sách nằm ngoài câu chính, mỗi phần một câu cho cả trang: dòng sản phẩm kèm
// ảnh (orderListLines), hạn của đơn chờ chuyển khoản, và địa chỉ giao, ghi chú gửi hãng (order.ListExtras).
func (h *handler) orderPageParts(ctx context.Context, tx pgx.Tx, seller uuid.UUID, rows []queries.OrderListRow,
) (map[uuid.UUID]orderListLines, map[uuid.UUID]order.ListExtra, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	var waiting []uuid.UUID
	for _, r := range rows {
		ids = append(ids, r.ID)
		if r.PendingReason == order.PendingAwaitingPayment {
			waiting = append(waiting, r.ID)
		}
	}
	lines, err := h.orderListLines(ctx, tx, seller, ids)
	if err != nil {
		return nil, nil, err
	}
	if len(waiting) > 0 && h.d.Cash != nil {
		by, err := h.d.Cash.PaymentDeadlines(ctx, tx, waiting)
		if err != nil {
			return nil, nil, err //nolint:wrapcheck // cash đã bọc
		}
		for id, at := range by {
			ln := lines[id]
			ln.payBy = &at
			lines[id] = ln
		}
	}
	extras, err := order.ListExtras(ctx, tx, seller, ids)
	if err != nil {
		return nil, nil, err //nolint:wrapcheck // order đã bọc
	}
	return lines, extras, nil
}

// orderListLines đọc dòng sản phẩm, số dòng và ảnh món của các đơn trong trang (một câu queries.OrderLineRows) rồi lấy
// đường dẫn ảnh bằng một lời gọi catalog.ResolveImages (như ảnh bìa của danh sách mẫu); trả theo mã đơn.
func (h *handler) orderListLines(ctx context.Context, tx pgx.Tx, seller uuid.UUID, ids []uuid.UUID,
) (map[uuid.UUID]orderListLines, error) {
	byOrder, err := queries.OrderLineRows(ctx, tx, seller, ids, queries.MaxListLines)
	if err != nil {
		return nil, err //nolint:wrapcheck // queries đã bọc
	}
	var thumbs []*queries.OrderThumb
	for _, id := range ids {
		for _, l := range byOrder[id].Lines {
			thumbs = append(thumbs, l.Thumb)
		}
	}
	imgs, err := h.thumbImages(ctx, tx, thumbs)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]orderListLines, len(byOrder))
	next := 0 // imgs xếp đúng thứ tự duyệt ở trên
	for _, id := range ids {
		list := byOrder[id]
		ln := orderListLines{count: list.LineCount, lines: list.Lines, images: make([]*catalog.Image, len(list.Lines))}
		for i, l := range list.Lines {
			if l.Thumb != nil {
				ln.images[i] = &imgs[next]
				next++
			}
		}
		out[id] = ln
	}
	return out, nil
}

// orderItemThumbs đọc ảnh món của từng dòng đơn orderID (queries.OrderItemImages) rồi lấy đường dẫn ảnh bằng một lời
// gọi catalog.ResolveImages; trả theo mã dòng (chi tiết đơn, Task 593).
func (h *handler) orderItemThumbs(ctx context.Context, tx pgx.Tx, seller, orderID uuid.UUID,
) (map[uuid.UUID]catalog.Image, error) {
	byItem, err := queries.OrderItemImages(ctx, tx, seller, orderID)
	if err != nil {
		return nil, err //nolint:wrapcheck // queries đã bọc
	}
	items := make([]uuid.UUID, 0, len(byItem))
	imgs := make([]catalog.Image, 0, len(byItem))
	for item, t := range byItem {
		items = append(items, item)
		imgs = append(imgs, catalog.Image{ID: t.ImageID, FileID: t.FileID})
	}
	if err := catalog.ResolveImages(ctx, tx, imgs, h.imageView()); err != nil {
		return nil, err //nolint:wrapcheck // catalog đã bọc
	}
	out := make(map[uuid.UUID]catalog.Image, len(items))
	for i, item := range items {
		out[item] = imgs[i]
	}
	return out, nil
}

// orderShipmentOut là khối vận đơn hiện hành của một dòng danh sách đơn.
func orderShipmentOut(sh *queries.OrderShipment) gen.OrderShipmentSummary {
	sum := gen.OrderShipmentSummary{
		Code: sh.Code, CarrierKey: sh.CarrierKey, TrackingCode: nonEmpty(sh.TrackingCode),
		Status: gen.ShipmentStatus(sh.Status), Label: gen.NewOptString(fulfillment.StatusLabel(sh.CarrierKey, sh.Status, sh.SubStatus)),
		NeedsReview: gen.NewOptBool(sh.NeedsReview), ID: gen.NewOptUUID(sh.ID),
		CarrierAccountId: gen.NewOptUUID(sh.CarrierAccountID),
	}
	if sh.Mode != "" {
		sum.Mode = gen.NewOptCarrierAccountMode(gen.CarrierAccountMode(sh.Mode))
	}
	setOptTime(&sum.StuckSince, sh.StuckSince)
	setOptTime(&sum.LabelPrintedAt, sh.LabelPrintedAt)
	return sum
}

// orderListErr đổi lỗi bộ lọc của queries.OrderList sang sentinel của order (errors.go ánh xạ sentinel của order).
func orderListErr(err error) error {
	if errors.Is(err, queries.ErrInvalidOrderFilter) {
		return fmt.Errorf("%w: %w", order.ErrInvalidInput, err)
	}
	return err
}

// listOrdersFilter dịch tham số của listOrders do u gọi sang queries.OrderFilter (chưa có SellerID, Search). Lỗi: của
// orderReport.
func listOrdersFilter(u identity.AuthUser, p gen.ListOrdersParams) (queries.OrderFilter, error) {
	report, err := orderReport(u, p)
	if err != nil {
		return queries.OrderFilter{}, err
	}
	f := queries.OrderFilter{
		Report: report, PageID: optUUID(p.PageId), Unassigned: p.Unassigned.Or(false), NoTrafficSource: p.NoTrafficSource.Or(false),
		TrafficSourceIDs: p.TrafficSourceId, CareBy: optUUID(p.CareBy), CarrierKey: p.CarrierKey.Or(""),
		CODState: string(p.CodState.Or("")), PackingStatus: string(p.PackingStatus.Or("")),
		WarehouseID: optUUID(p.WarehouseId), PackStep: orderview.PackStep(p.PackStep.Or("")),
		TrackingCode: p.TrackingCode.Or(""), VariantID: optUUID(p.VariantId),
		StatusGroup: orderview.StatusGroup(p.StatusGroup.Or("")), OrderType: string(p.OrderType.Or("")),
	}
	if v, ok := p.LabelPrinted.Get(); ok {
		f.LabelPrinted = &v
	}
	for _, s := range p.ShipmentStatus {
		f.ShipmentStatuses = append(f.ShipmentStatuses, string(s))
	}
	for _, l := range p.Label {
		f.Labels = append(f.Labels, orderview.LabelKey(l))
	}
	for _, k := range p.CancelKind {
		f.CancelKinds = append(f.CancelKinds, orderview.CancelKind(k))
	}
	for _, s := range p.Status {
		f.Statuses = append(f.Statuses, string(s))
	}
	for _, r := range p.PendingReason {
		f.PendingReasons = append(f.PendingReasons, string(r))
	}
	for _, c := range p.Channel {
		f.Channels = append(f.Channels, string(c))
	}
	if v, ok := p.CreatedFrom.Get(); ok {
		f.CreatedFrom = &v
	}
	if v, ok := p.CreatedTo.Get(); ok {
		f.CreatedTo = &v
	}
	if v, ok := p.DuplicateSuspect.Get(); ok {
		f.DuplicateSuspect = &v
	}
	return f, nil
}

// GetOrderTimeline (GET /api/v1/orders/{id}/timeline, order.read): lịch sử thao tác của đơn (đổi trạng thái, tên trường
// đã sửa, ghi chú, phiếu trả của order.Timeline; sự kiện vận đơn, phiếu thu của queries.OrderShippingTimeline — M3 Task
// M3-28), mới nhất trước (order.SortTimeline), kèm nguồn (actorType) và tên người làm; đơn không có (hay của tenant,
// người bán khác) → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetOrderTimeline(ctx context.Context, params gen.GetOrderTimelineParams) (gen.GetOrderTimelineRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var (
		items []order.OrderTimelineItem
		names map[uuid.UUID]string
	)
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		items, err = order.Timeline(ctx, tx, seller, params.ID, orderAudit)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		ship, err := queries.OrderShippingTimeline(ctx, tx, seller, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // lỗi của queries đã bọc
		}
		for _, s := range ship {
			items = append(items, order.OrderTimelineItem{
				At: s.At, Kind: s.Kind, RefID: s.RefID, ActorID: s.ActorID, ActorType: s.ActorType, Summary: s.Summary,
			})
		}
		order.SortTimeline(items)
		names, err = actorNamesOf(ctx, tx, items, func(it order.OrderTimelineItem) *uuid.UUID { return it.ActorID })
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("lịch sử thao tác của đơn: %w", err)
	}
	out := &gen.OrderTimeline{Items: make([]gen.TimelineItem, 0, len(items))}
	for _, it := range items {
		out.Items = append(out.Items, timelineItemOut(timelineEntry{
			At: it.At, Kind: it.Kind, RefID: it.RefID, ActorID: it.ActorID, ActorType: it.ActorType, Summary: it.Summary,
			Note: string(it.Note), IsNote: it.Kind == order.TimelineNote,
		}, names))
	}
	return out, nil
}

// orderAudit là order.AuditSource: audit của đơn đọc bằng identity.ListEntityAudit (order không nhập identity).
func orderAudit(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) ([]order.AuditChange, error) {
	recs, err := identity.ListEntityAudit(ctx, tx, "order", orderID.String())
	if err != nil {
		return nil, err //nolint:wrapcheck // lỗi của identity đã bọc
	}
	out := make([]order.AuditChange, 0, len(recs))
	for _, r := range recs {
		c := order.AuditChange{ID: r.ID, Action: r.Action, Edited: r.ListedFields, At: r.CreatedAt}
		if id, err := uuid.Parse(r.ActorID); err == nil {
			c.ActorID = &id
		}
		out = append(out, c)
	}
	return out, nil
}

// AddOrderNote (POST /api/v1/orders/{id}/notes, order.note): thêm ghi chú nội bộ (chỉ ghi thêm, không gửi hãng) cho
// đơn của người bán mặc định; audit order.add_note không chép nội dung. Thân rỗng → 400 invalid_input; đơn không có →
// 404. Trả ghi chú kèm tên người viết, 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AddOrderNote(ctx context.Context, req *gen.AddOrderNoteRequest, params gen.AddOrderNoteParams) (gen.AddOrderNoteRes, error) {
	return h.writeNote(ctx, isOrderChangeRefusal, "ghi chú đơn", func(tx pgx.Tx, u identity.AuthUser) (writtenNote, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return writtenNote{}, fmt.Errorf("người bán mặc định: %w", err)
		}
		n, err := order.AddNote(ctx, tx, seller, params.ID, req.Body, order.Actor{TenantID: u.TenantID, UserID: u.UserID},
			time.Now().UTC())
		if err != nil {
			return writtenNote{}, err //nolint:wrapcheck // sentinel của order
		}
		if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
			TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: "order.add_note",
			EntityType: "order", EntityID: n.OrderID.String(), After: map[string]any{"noteId": n.ID.String()},
			RequestID: RequestID(ctx),
		}); err != nil {
			return writtenNote{}, fmt.Errorf("ghi audit order.add_note: %w", err)
		}
		return writtenNote{ID: n.ID, Body: string(n.Body), AuthorID: n.AuthorID, CreatedAt: n.CreatedAt}, nil
	})
}

// ClaimOrder (POST /api/v1/orders/{id}/claim, order.update): ghi "nhận đơn" vào lịch sử thao tác, mỗi người mỗi đơn một lần;
// lần sau vẫn 204, không ghi thêm. Đơn không có, đã xóa → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ClaimOrder(ctx context.Context, params gen.ClaimOrderParams) (gen.ClaimOrderRes, error) {
	if _, err := h.refusableWrite(ctx, http.StatusNoContent, isOrderChangeRefusal, "nhận đơn", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, fmt.Errorf("người bán mặc định: %w", err)
		}
		first, err := order.Claim(ctx, tx, seller, params.ID, u.UserID, orderAudit)
		if err != nil || !first {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
			TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: order.ActionClaim,
			EntityType: "order", EntityID: params.ID.String(), RequestID: RequestID(ctx),
		}); err != nil {
			return nil, fmt.Errorf("ghi audit %s: %w", order.ActionClaim, err)
		}
		return nil, nil //nolint:nilnil // 204 không có thân
	}); err != nil {
		return nil, err
	}
	return &gen.ClaimOrderNoContent{}, nil
}

// orderDetailOut là thân getOrder (Task M2-24): orderOut của đơn cộng nhãn, phạm vi sửa, khách, mã, cảnh báo, phiếu trả,
// lý do hủy, người phụ trách, người tạo (tên từ names), ảnh (Task 593) và khối lượng từng dòng (thumbs, weights theo mã dòng).
func orderDetailOut(d order.OrderDetail, names map[uuid.UUID]string, thumbs map[uuid.UUID]catalog.Image,
	weights map[uuid.UUID]int64, now time.Time,
) *gen.Order {
	out := orderOut(d.Order)
	out.CancelledViaCarrier = gen.NewOptBool(d.CancelledViaCarrier)
	for i := range out.Items {
		if img, ok := thumbs[out.Items[i].ID]; ok {
			out.Items[i].Thumbnail = gen.NewOptProductCover(thumbnailsOut([]catalog.Image{img})[0])
		}
		if g, ok := weights[out.Items[i].ID]; ok {
			out.Items[i].WeightGrams = gen.NewOptInt32(int32(g)) //nolint:gosec // ≤ 50.000 (CHECK của database)
		}
		if c := d.Items[i].Campaign; c != nil {
			out.Items[i].Campaign = gen.NewOptLineCampaign(lineCampaignOut(*c))
		}
	}
	out.Label = gen.NewOptOrderLabel(gen.OrderLabel(d.Label))
	if d.LabelBefore != "" {
		out.LabelBefore = gen.NewOptOrderLabel(gen.OrderLabel(d.LabelBefore))
	}
	s := d.EditScope
	out.EditScope = gen.NewOptEditScope(gen.EditScope{
		Lines: s.Lines, Discounts: s.Discounts, Coupon: s.Coupon, Address: s.Address, Shipping: s.ShippingFee,
		CarrierNote: s.CarrierNote, CareBy: s.CareBy, TrafficSource: s.TrafficSource,
	})
	c := d.Customer
	out.Customer = gen.NewOptOrderCustomer(gen.OrderCustomer{
		ID: c.ID, RootId: c.RootID, Code: c.Code, FullName: string(c.FullName), Stats: gen.NewOptCustomerStats(statsOut(c.Stats, now)),
	})
	out.CouponCode = nonEmpty(d.CouponCode)
	out.Warnings = make([]gen.OrderWarning, 0, len(d.Warnings))
	for _, w := range d.Warnings {
		out.Warnings = append(out.Warnings, gen.OrderWarning{Code: w.Code, RefId: gen.NewOptUUID(w.RefID)})
	}
	out.Returns = make([]gen.ReturnSummary, 0, len(d.Returns))
	for _, r := range d.Returns {
		out.Returns = append(out.Returns, gen.ReturnSummary{
			ID: r.ID, Code: r.Code, Kind: gen.ReturnKind(r.Kind), Status: gen.ReturnStatus(r.Status),
		})
	}
	if d.OrderType == order.OrderTypeCustomerReturn {
		out.Kind = gen.NewOptOrderKind(gen.OrderKindCustomerReturn)
	}
	l := returnLinksOut(d.Links)
	out.SourceOrderId, out.SourceOrderCode, out.CollectAmount = l.sourceID, l.sourceCode, l.collect
	out.ReturnOrders = l.returns
	if d.CancelReason != nil {
		out.CancelReason = gen.NewOptCancelReason(gen.CancelReason(*d.CancelReason))
	}
	if d.Status == order.StatusCancelled { // cùng luật với danh sách đơn: kiểu đã lưu, đơn cũ suy từ lý do
		reason := ""
		if d.CancelReason != nil {
			reason = *d.CancelReason
		}
		out.CancelKind = gen.NewOptOrderCancelKind(gen.OrderCancelKind(
			orderview.CancelKindOf(d.CancelKind, reason, d.CancelledViaCarrier)))
	}
	if d.CancelNote != nil {
		out.CancelNote = gen.NewOptString(*d.CancelNote)
	}
	if d.CareBy != nil {
		out.CareBy = gen.NewOptActor(gen.Actor{ID: *d.CareBy, Name: names[*d.CareBy]})
	}
	if d.CreatedBy != nil {
		out.CreatedBy = gen.NewOptActor(gen.Actor{ID: *d.CreatedBy, Name: names[*d.CreatedBy]})
	}
	return out
}

// thumbImages lấy đường dẫn của các ảnh khác nil trong thumbs bằng một lời gọi catalog.ResolveImages, giữ thứ tự.
func (h *handler) thumbImages(ctx context.Context, tx pgx.Tx, thumbs []*queries.OrderThumb) ([]catalog.Image, error) {
	var imgs []catalog.Image
	for _, t := range thumbs {
		if t != nil {
			imgs = append(imgs, catalog.Image{ID: t.ImageID, FileID: t.FileID})
		}
	}
	if err := catalog.ResolveImages(ctx, tx, imgs, h.imageView()); err != nil {
		return nil, err //nolint:wrapcheck // catalog đã bọc
	}
	return imgs, nil
}
