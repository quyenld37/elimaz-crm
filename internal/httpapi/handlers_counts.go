package httpapi

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Số liệu cho các màn rà UI 29/11 vòng 2 (Task 576): số đếm của nhãn lọc nhanh (đơn, mẫu, khách, mã) và Việc cần làm
// ngay. Handler mỏng: mỗi số đi qua public API của module sở hữu hay gói đọc queries.

// CountOrders (GET /api/v1/orders/counts, order.read): số đơn theo 17 nhãn cùng bộ lọc của listOrders trừ nhãn; q
// (không ghi log) và customerId giải như listOrders (q không khớp khách nào → mọi nhãn 0). statusGroups chỉ trả khi có
// createdFrom.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountOrders(ctx context.Context, params gen.CountOrdersParams) (gen.CountOrdersRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f, err := listOrdersFilter(u, gen.ListOrdersParams{
		Channel: params.Channel, TrafficSourceId: params.TrafficSourceId, CareBy: params.CareBy,
		CreatedFrom: params.CreatedFrom, CreatedTo: params.CreatedTo, DuplicateSuspect: params.DuplicateSuspect,
		WarehouseId: params.WarehouseId, CarrierKey: params.CarrierKey, TrackingCode: params.TrackingCode,
		VariantId: params.VariantId, StatusGroup: params.StatusGroup, OrderType: params.OrderType,
		ReportColumn: params.ReportColumn, DateBasis: params.DateBasis, ReportFrom: params.ReportFrom, ReportTo: params.ReportTo,
		Unassigned: params.Unassigned, NoTrafficSource: params.NoTrafficSource, PageId: params.PageId,
	})
	if err != nil {
		return nil, fmt.Errorf("đếm đơn theo nhãn: %w", err)
	}
	var counts queries.OrderCountsResult
	err = h.readOrders(ctx, u, params.Q.Or(""), params.CustomerId, &f, func(tx pgx.Tx) (err error) {
		counts, err = queries.OrderCounts(ctx, tx, f)
		return orderListErr(err)
	})
	if err != nil {
		return nil, fmt.Errorf("đếm đơn theo nhãn: %w", err)
	}
	out := orderCountsOut(counts)
	if params.CreatedFrom.IsSet() {
		for _, g := range orderview.StatusGroups() {
			out.StatusGroups = append(out.StatusGroups, gen.OrderCountsStatusGroupsItem{
				Group: gen.OrderStatusGroup(g), Count: int32n(int(counts.StatusGroups[g])),
			})
		}
	}
	return out, nil
}

// orderCountsOut là OrderCounts của countOrders: 17 nhãn theo thứ tự thanh, total; 6 nhóm Nhanh (số, số cần xử lý, nhãn
// con) cộng từ chính số của nhãn nên tổng nhóm = total; 4 loại hủy (Task 635); 3 ô con của Đóng gói, số chưa in nhãn
// (Task 693).
func orderCountsOut(c queries.OrderCountsResult) *gen.OrderCounts {
	out := &gen.OrderCounts{
		Labels:      make([]gen.OrderCountsLabelsItem, 0, len(orderview.Labels())),
		Groups:      make([]gen.OrderCountsGroupsItem, 0, len(orderview.Groups())),
		CancelKinds: make([]gen.OrderCountsCancelKindsItem, 0, len(orderview.CancelKinds())),
	}
	for _, l := range orderview.Labels() {
		n := int32n(int(c.Labels[l]))
		out.Labels = append(out.Labels, gen.OrderCountsLabelsItem{Label: gen.OrderLabel(l), Count: n})
		out.Total += n
	}
	for _, g := range orderview.Groups() {
		item := gen.OrderCountsGroupsItem{Group: gen.OrderGroup(g), Labels: []gen.OrderLabel{}}
		for _, l := range orderview.GroupLabels(g) {
			n := int32n(int(c.Labels[l]))
			item.Count += n
			if orderview.NeedsAttention(l) {
				item.Attention += n
			}
			item.Labels = append(item.Labels, gen.OrderLabel(l))
		}
		out.Groups = append(out.Groups, item)
	}
	for _, st := range orderview.PackSteps() {
		out.PackSteps = append(out.PackSteps, gen.OrderCountsPackStepsItem{
			Step: gen.OrderPackStep(st), Count: int32n(int(c.PackSteps[st])),
		})
	}
	out.ToPackUnprinted = gen.NewOptInt32(int32n(int(c.ToPackUnprinted)))
	for _, k := range orderview.CancelKinds() {
		out.CancelKinds = append(out.CancelKinds, gen.OrderCountsCancelKindsItem{
			Kind: gen.OrderCancelKind(k), Count: int32n(int(c.CancelKinds[k])),
		})
	}
	return out
}

// CountProducts (GET /api/v1/catalog/products/counts, catalog.read): số mẫu theo trạng thái, thiếu ảnh; warehouseId
// thêm số theo tồn ở kho đó, cần inventory.read ở kho (thiếu → 403 như listProducts).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountProducts(ctx context.Context, params gen.CountProductsParams) (gen.CountProductsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	wh := params.WarehouseId.Or(uuid.Nil)
	if wh != uuid.Nil {
		if err := canAt(u, wh, permInvRead); err != nil {
			return nil, err
		}
	}
	var c queries.ProductCountsResult
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		c, err = queries.ProductCounts(ctx, tx, seller, wh)
		return err //nolint:wrapcheck // queries đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm mẫu: %w", err)
	}
	out := &gen.ProductCounts{
		Total: int32n(c.Total), Draft: int32n(c.Draft), Active: int32n(c.Active), Discontinued: int32n(c.Discontinued),
		OutOfStock: gen.NewOptInt32(int32n(c.OutOfStock)), MissingImage: int32n(c.MissingImage),
	}
	if s := c.Stock; s != nil {
		out.Stock = gen.NewOptProductCountsStock(gen.ProductCountsStock{
			LowStock: int32n(s.Low), OutOfStock: int32n(s.Out), Shortage: int32n(s.Shortage),
		})
	}
	return out, nil
}

// CountBalances (GET /api/v1/inventory/balances/counts, inventory.balance.read ở đúng kho warehouseId): ô tóm tắt và số của nhãn
// lọc nhanh màn Tồn kho, trên mọi mã của người bán mặc định ở kho đó (Task 597).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountBalances(ctx context.Context, params gen.CountBalancesParams) (gen.CountBalancesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if err := canAt(u, params.WarehouseId, permBalanceRead); err != nil {
		return nil, err
	}
	var c queries.BalanceCountsResult
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		c, err = queries.BalanceCounts(ctx, tx, seller, params.WarehouseId)
		return err //nolint:wrapcheck // queries đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm tồn kho: %w", err)
	}
	return &gen.BalanceCounts{
		Variants: int32n(c.Variants), AvailableUnits: c.AvailableUnits, AvailableVariants: int32n(c.AvailableVariants),
		HeldUnits: c.HeldUnits, LowStock: int32n(c.Low), OutOfStock: int32n(c.Out), Shortage: int32n(c.Shortage),
	}, nil
}

// CountCustomers (GET /api/v1/customers/counts, customer.read): số khách gốc theo tab (plan KH-2), theo nhãn, và theo
// nhóm dựng sẵn cũ (ngưỡng của shop, chưa sửa thì mặc định). levelId: mọi số chỉ tính khách đang ở hạng đó.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountCustomers(ctx context.Context, params gen.CountCustomersParams) (gen.CountCustomersRes, error) {
	level := optUUID(params.LevelId)
	var th customer.SegmentThresholds
	var c customer.SegmentCounts
	var tabs queries.CustomerTabCounts
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		if th, _, err = customer.LoadSegmentSettings(ctx, tx); err != nil {
			return err //nolint:wrapcheck // customer đã bọc
		}
		if c, err = customer.CountSegments(ctx, tx, h.now(), th, level); err != nil {
			return err //nolint:wrapcheck // customer đã bọc
		}
		tabs, err = queries.CountCustomerTabs(ctx, tx, h.now(), level)
		return err //nolint:wrapcheck // queries đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm nhóm khách: %w", err)
	}
	out := &gen.CustomerCounts{
		Total: int32n(c.Total), Common: int32n(c.Common), Lapsed: int32n(c.Lapsed), Frequent: int32n(c.Frequent),
		BigSpender: int32n(c.BigSpender), Prospect: int32n(c.Prospect), Tags: make([]gen.CustomerCountsTagsItem, 0, len(c.Tags)),
		Tabs: gen.CustomerCountsTabs{
			BuyMany: int32n(tabs.BuyMany), BuyOften: int32n(tabs.BuyOften), BuyLapsed: int32n(tabs.BuyLapsed),
		},
		Thresholds: gen.CustomerSegmentThresholds{
			FrequentMinDelivered: int32n(th.FrequentMinDelivered), BigSpendMin: th.BigSpendMin, LapsedDays: int32n(th.LapsedDays),
		},
	}
	for _, t := range c.Tags {
		out.Tags = append(out.Tags, gen.CustomerCountsTagsItem{TagId: t.TagID, Count: int32n(t.Count)})
	}
	return out, nil
}

// CountCoupons (GET /api/v1/coupons/counts, promotion.read): số mã theo tình trạng tính lúc đọc.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountCoupons(ctx context.Context) (gen.CountCouponsRes, error) {
	var c promotion.CouponCounts
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		c, err = promotion.CountCoupons(ctx, tx, h.now())
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm mã giảm giá: %w", err)
	}
	return &gen.CouponCounts{
		Total: int32n(c.Total), Running: int32n(c.Running), Upcoming: int32n(c.Upcoming),
		NearlyUsedUp: int32n(c.NearlyUsedUp), Ended: int32n(c.Ended), Disabled: int32n(c.Disabled),
	}, nil
}

// CountFlashSales (GET /api/v1/flash-sales/counts, promotion.flash.read): số đợt theo trạng thái (Task 637).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountFlashSales(ctx context.Context) (gen.CountFlashSalesRes, error) {
	var c promotion.FlashSaleCounts
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		c, err = promotion.CountFlashSales(ctx, tx)
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm đợt flash sale: %w", err)
	}
	return &gen.FlashSaleCounts{
		Total: int32n(c.Total), Draft: int32n(c.Draft), Scheduled: int32n(c.Scheduled), Open: int32n(c.Open),
		Closed: int32n(c.Closed),
	}, nil
}

// CountWebCampaigns (GET /api/v1/web-campaigns/counts, promotion.read): số chiến dịch của người bán mặc định theo trạng
// thái hiển thị lúc đọc (Task 637).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountWebCampaigns(ctx context.Context) (gen.CountWebCampaignsRes, error) {
	now := h.now()
	var c promotion.WebCampaignCounts
	if err := h.campaignRead(ctx, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		c, err = promotion.CountWebCampaigns(ctx, tx, seller, now)
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm chiến dịch giảm giá: %w", err)
	}
	return &gen.WebCampaignCounts{
		Total: int32n(c.Total), Draft: int32n(c.Draft), Paused: int32n(c.Paused), Scheduled: int32n(c.Scheduled),
		Active: int32n(c.Active), Ended: int32n(c.Ended),
	}, nil
}

const (
	permConvRead = identity.Permission("conversation.read")
	permOrdRead  = identity.Permission("order.read")
)

// GetTodo (GET /api/v1/todo, order.read): Việc cần làm ngay (HV12) của người gọi, trong một transaction đọc. Mỗi mục
// chỉ có khi người gọi có quyền của danh sách tương ứng, số trong đúng phạm vi của danh sách đó: gọi lại, đơn kẹt, cần
// xem theo kho có fulfillment.read; tin chưa đọc theo Page có conversation.read; mã sắp hết theo kho có
// inventory.read; đơn chờ duyệt giảm giá, chờ gửi hãng theo order.read (người bán mặc định).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetTodo(ctx context.Context) (gen.GetTodoRes, error) {
	out := &gen.Todo{Items: []gen.TodoItemsItem{}}
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		for _, part := range []func(context.Context, pgx.Tx, identity.AuthUser, uuid.UUID, *gen.Todo) error{
			h.todoShipping, todoConversations, todoOrders, todoStock,
		} {
			if err := part(ctx, tx, u, seller, out); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc việc cần làm: %w", err)
	}
	return out, nil
}

func todoAdd(out *gen.Todo, k gen.TodoItemsItemKind, n int) {
	out.Items = append(out.Items, gen.TodoItemsItem{Kind: k, Count: int32n(n)})
}

// todoConversations: tin chưa đọc trên các Page người gọi có conversation.read.
func todoConversations(ctx context.Context, tx pgx.Tx, u identity.AuthUser, _ uuid.UUID, out *gen.Todo) error {
	if !identity.Can(u, permConvRead, nil) {
		return nil
	}
	c, err := conversation.CountConversations(ctx, tx, u)
	if err != nil {
		return err //nolint:wrapcheck // conversation đã bọc
	}
	unread := 0
	for _, p := range c.ByPage {
		unread += int(p.Unread)
	}
	todoAdd(out, gen.TodoItemsItemKindUnreadConversations, unread)
	return nil
}

// todoOrders: đơn chờ duyệt giảm giá, chờ gửi hãng (xác nhận, đang gói, đã gói) của người bán seller; chỉ đếm hai
// trạng thái đang xử lý (index orders_status_created).
func todoOrders(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller uuid.UUID, out *gen.Todo) error {
	if !identity.Can(u, permOrdRead, nil) {
		return nil
	}
	labels, err := queries.OrderLabelCounts(ctx, tx, queries.OrderFilter{
		SellerID: seller, Statuses: []string{order.StatusNew, order.StatusConfirmed}, View: orderViewFrom(ctx),
	})
	if err != nil {
		return err //nolint:wrapcheck // queries đã bọc
	}
	todoAdd(out, gen.TodoItemsItemKindDiscountApproval, int(labels[orderview.LabelAwaitingDiscountApproval]))
	todoAdd(out, gen.TodoItemsItemKindAwaitingShipment,
		int(labels[orderview.LabelConfirmed]+labels[orderview.LabelPacking]+labels[orderview.LabelPacked]))
	return nil
}

// todoStock: mã sắp hết ở các kho người gọi có inventory.read.
func todoStock(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller uuid.UUID, out *gen.Todo) error {
	all, ids := readableWarehouses(u, permInvRead)
	if !all && len(ids) == 0 {
		return nil
	}
	n, err := queries.LowStockVariants(ctx, tx, seller, all, ids)
	if err != nil {
		return err //nolint:wrapcheck // queries đã bọc
	}
	todoAdd(out, gen.TodoItemsItemKindLowStock, n)
	return nil
}

// todoShipping thêm gọi lại (kèm quá hạn), đơn kẹt, cần xem khi người gọi có fulfillment.read ở ít nhất một kho (số
// trong các kho đó, như các danh sách vận hành); máy chủ chưa nối fulfillment thì bỏ qua.
func (h *handler) todoShipping(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller uuid.UUID, out *gen.Todo) error {
	all, ids := readableWarehouses(u, permShipRead)
	if h.d.Fulfillment == nil || (!all && len(ids) == 0) {
		return nil
	}
	c, err := h.d.Fulfillment.OpsCounts(ctx, tx, seller, all, ids)
	if err != nil {
		return err //nolint:wrapcheck // fulfillment đã bọc
	}
	out.Items = append(out.Items,
		gen.TodoItemsItem{
			Kind: gen.TodoItemsItemKindCallbacks, Count: int32n(c.CallbacksOpen),
			Overdue: gen.NewOptInt32(int32n(c.CallbacksOverdue)),
		},
		gen.TodoItemsItem{Kind: gen.TodoItemsItemKindStuckShipments, Count: int32n(c.Stuck)},
		gen.TodoItemsItem{Kind: gen.TodoItemsItemKindReviewShipments, Count: int32n(c.Review)},
	)
	return nil
}
