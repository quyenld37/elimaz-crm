package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// permOrderCreate: quyền lên đơn; ngoài guard, handler kiểm nó ở kho giữ hàng của đơn (orderWarehouseAt, Task 411).
const permOrderCreate = identity.Permission("order.create")

// permOrderCopy: sao chép đơn (createOrder có copiedFromOrderId). permOrderDiscount: tự nhập chiết khấu của dòng, của
// đơn khi tạo, đổi chiết khấu khi sửa. permOrderPrice: gõ giá bán khác giá niêm yết, khác giá đang lưu. Hai
// API này dùng chung cho nhiều dòng của bảng tích nên handler kiểm (PQ-1).
const (
	permOrderCopy     = identity.Permission("order.copy")
	permOrderDiscount = identity.Permission("order.discount")
	permOrderPrice    = identity.Permission("order.price")
)

// permDiscountApprove: người có quyền này tạo đơn giảm tay vượt ngưỡng không phải chờ duyệt (Q3).
const permDiscountApprove = "order.discount.approve"

// orderKeyPrefix tách không gian tên của khóa nghiệp vụ đơn (UUID v5) khỏi mọi chỗ khác dùng uuid.NewSHA1.
const orderKeyPrefix = "elimaz-crm/order.create:"

// orderBusinessKey là khóa nghiệp vụ uuid của đơn (ord.orders.idempotency_key, 04 mục 5.5) suy ra từ nhân viên và
// Idempotency-Key của yêu cầu (chuỗi tự do theo hợp đồng M0): cùng người, cùng khóa → cùng uuid.
func orderBusinessKey(userID uuid.UUID, requestKey string) uuid.UUID {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte(orderKeyPrefix+userID.String()+":"+requestKey))
}

// CreateOrder (POST /api/v1/orders, order.create): tìm-hoặc-tạo khách và tạo đơn của người bán mặc định trong một
// transaction (giữ hàng cùng lúc, order.Writer.Create) → 201; khóa nghiệp vụ (từ Idempotency-Key và nhân viên) đã có
// đơn cùng nội dung → 200 trả đơn đó. Thân kiểu M1 (không intent) tạo thẳng confirmed như M1. Từ chối nghiệp vụ (hết
// hàng, dữ liệu sai, mã giảm giá bị từ chối…) không lưu theo khóa: gửi lại cùng khóa được xử lý lại. Người có quyền
// order.discount.approve không phải chờ duyệt giảm giá (Task M2-17; máy chủ tự tính từ grant). Kho giữ hàng (bỏ trống
// → kho chính) phải nằm trong phạm vi order.create của người gọi, không thì 403 (orderWarehouseAt, Task 411). Giảm tay
// cần order.discount, copiedFromOrderId cần order.copy (createOrderAllowed, PQ-1). Có prepaid thì tiền đặt cọc, chuyển khoản
// ghi cùng transaction: tiền bị từ chối thì đơn cũng không tạo (setOrderPrepaid).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateOrder(ctx context.Context, req *gen.CreateOrderRequest, params gen.CreateOrderParams) (gen.CreateOrderRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	in, err := createOrderInput(req, orderBusinessKey(u.UserID, params.IdempotencyKey))
	if err != nil {
		return nil, err
	}
	src := order.PhoneSource{
		CustomerID: in.Customer.CustomerID, CopiedFrom: optUUID(req.CopiedFromOrderId), PhoneFrom: optUUID(req.PhoneFromOrderId),
	}
	if err := createOrderAllowed(u, &in, src); err != nil {
		return nil, err
	}
	w := order.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
	var out *gen.Order
	var replayed bool
	var refused error
	err = WriteTx(ctx, h.d, u.TenantID, func(tx pgx.Tx) (int, any, bool, error) {
		out, replayed, refused = nil, false, nil // fn có thể chạy lại (ADR-46): gán lại mỗi lần
		res, err := h.createPaidOrder(ctx, tx, w, u, req, in, src)
		switch {
		case isOrderRefusal(err):
			refused = err
			return 0, nil, false, nil
		case err != nil:
			return 0, nil, false, err
		}
		out, replayed = orderOut(res.Order), res.Replayed
		out.Warnings = make([]gen.OrderWarning, 0, len(res.Warnings))
		for _, wn := range res.Warnings {
			out.Warnings = append(out.Warnings, gen.OrderWarning{Code: wn.Code, RefId: gen.NewOptUUID(wn.RefID)})
		}
		if err := h.fillPaidAndPoints(ctx, tx, out); err != nil {
			return 0, nil, false, err
		}
		if replayed {
			return http.StatusOK, out, true, nil
		}
		if err := saveShippingDraft(ctx, tx, out.ID, req.ShippingDraft); err != nil {
			return 0, nil, false, err
		}
		return http.StatusCreated, out, true, nil
	})
	switch {
	case err != nil:
		return nil, err
	case refused != nil:
		return nil, fmt.Errorf("tạo đơn: %w", refused)
	case replayed:
		return (*gen.CreateOrderOK)(out), nil
	}
	return (*gen.CreateOrderCreated)(out), nil
}

// createPaidOrder tạo đơn rồi ghi tiền trả trước của req trong tx. in nhận theo giá trị: kho đích, bối cảnh hội thoại tính
// lại mỗi lần chạy. Gửi lại cùng khóa thì không ghi tiền nữa: tiền đã ghi ở lần đầu.
func (h *handler) createPaidOrder(
	ctx context.Context, tx pgx.Tx, w order.Writer, u identity.AuthUser, req *gen.CreateOrderRequest, in order.CreateInput,
	src order.PhoneSource,
) (order.CreateResult, error) {
	if err := orderConversationAt(ctx, tx, u, req.ConversationId, &in); err != nil {
		return order.CreateResult{}, err
	}
	wh, err := orderWarehouseAt(ctx, tx, u, in.WarehouseID)
	if err != nil {
		return order.CreateResult{}, err
	}
	in.WarehouseID = wh
	res, err := createOrder(ctx, tx, w, in, src, u, h.now().UTC())
	if err != nil || res.Replayed {
		return res, err
	}
	res.Order, err = h.setOrderPrepaid(ctx, tx, u, res.Order, req.Prepaid, "")
	return res, err
}

// createOrderAllowed kiểm phần quyền của lần tạo đơn mà route không kiểm: sao chép đơn cần order.copy, giảm tay (dòng
// hay đơn) khác 0 cần order.discount; mã giảm giá không phải giảm tay. Thiếu → errForbiddenTarget (403). Lấy SĐT từ một đơn
// cần order.read, thiếu → order.ErrSourceOrderNotFound như đơn không được xem. Không có
// order.price thì đặt in.KeepPrices: giá niêm yết đọc trong transaction nên module order so giá (lệch →
// order.ErrPriceForbidden, 403).
func createOrderAllowed(u identity.AuthUser, in *order.CreateInput, src order.PhoneSource) error {
	if src.CopiedFrom != nil && !identity.Can(u, permOrderCopy, nil) {
		return fmt.Errorf("sao chép đơn: %w", errForbiddenTarget)
	}
	if src.PhoneFrom != nil && !identity.Can(u, permOrdRead, nil) {
		return order.ErrSourceOrderNotFound
	}
	discounted := in.OrderDiscount != 0 ||
		slices.ContainsFunc(in.Lines, func(l order.LineInput) bool { return l.LineDiscount != 0 })
	if discounted && !identity.Can(u, permOrderDiscount, nil) {
		return fmt.Errorf("tạo đơn có giảm tay: %w", errForbiddenTarget)
	}
	in.KeepPrices = !identity.Can(u, permOrderPrice, nil)
	return nil
}

// fillShipPhone kiểm đơn gốc, đơn lấy SĐT của src và điền SĐT người nhận vào in khi bên gọi không gửi số (PQ-6;
// order.PhoneSource). in.ShipAddress được thay bằng bản mới: hàm chạy lại được với cùng đầu vào gốc.
func fillShipPhone(ctx context.Context, tx pgx.Tx, in *order.CreateInput, src order.PhoneSource) error {
	need := in.ShipAddress != nil && in.ShipAddress.Phone == ""
	if !need && src.CopiedFrom == nil && src.PhoneFrom == nil {
		return nil
	}
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return err //nolint:wrapcheck // sentinel của catalog
	}
	phone, err := src.Resolve(ctx, tx, seller, need)
	if err != nil || !need {
		return err //nolint:wrapcheck // sentinel của order, customer
	}
	addr := *in.ShipAddress
	addr.Phone = phone
	in.ShipAddress = &addr
	return nil
}

// orderConversationAt gắn đơn sắp tạo vào hội thoại conv (khi có; lên đơn trong khung chat, Task 176, 01 mục 6):
// conversation.OrderContext kiểm u có conversation.read trên Page của hội thoại (không → conversation.ErrNotFound, 404)
// và trả Page, người bán của Page. Đơn lưu hội thoại, Page, người bán của Page (ADR-29: hàng người bán khác bị từ chối
// như M2) và kênh theo nền tảng của Page (thay kênh bên gọi gửi). Khách của đơn phải cùng nhóm với khách của hội thoại
// (conversation.CheckOrderCustomer, Task 501; lệch → 422 conversation_customer_mismatch).
func orderConversationAt(ctx context.Context, tx pgx.Tx, u identity.AuthUser, conv gen.OptUUID, in *order.CreateInput,
) error {
	id, ok := conv.Get()
	if !ok {
		return nil
	}
	c, err := conversation.OrderContext(ctx, tx, u, id)
	if err != nil {
		return fmt.Errorf("đọc hội thoại của đơn: %w", err)
	}
	if err := conversation.CheckOrderCustomer(ctx, tx, c, in.Customer.CustomerID); err != nil {
		return fmt.Errorf("kiểm khách của đơn từ hội thoại: %w", err)
	}
	// Form lên đơn của M2 gửi sẵn manual. Nền tảng khác Zalo ghi kênh facebook: chưa nối Page nào ngoài hai nền tảng này.
	in.ConversationID, in.ChannelAccountID, in.SellerID = &c.ConversationID, &c.ChannelAccountID, c.SellerID
	in.Channel = order.ChannelFacebook
	if c.Platform == channel.PlatformZalo || c.Platform == channel.PlatformZaloPersonal {
		in.Channel = order.ChannelZalo
	}
	return nil
}

// orderWarehouseAt là kho giữ hàng của đơn sắp tạo (wh; uuid.Nil → kho chính) sau khi kiểm u có order.create ở kho
// đó: người bị giới hạn kho chỉ giữ hàng ở kho được giao (AuthUser.InWarehouse; order.create không theo đích nên Can bỏ
// qua kho).
// Ngoài phạm vi → errForbiddenTarget (403), kể cả khi kho không có (không cho biết kho có hay không). Task 411, D-02,
// docs/quyen.md.
func orderWarehouseAt(ctx context.Context, tx pgx.Tx, u identity.AuthUser, wh uuid.UUID) (uuid.UUID, error) {
	if wh == uuid.Nil {
		var err error
		if wh, err = inventory.DefaultWarehouse(ctx, tx); err != nil {
			return uuid.Nil, fmt.Errorf("đọc kho chính: %w", err)
		}
	}
	if !identity.Can(u, permOrderCreate, nil) || !u.InWarehouse(wh) {
		return uuid.Nil, errForbiddenTarget
	}
	return wh, nil
}

// createOrderInput dịch thân createOrder sang order.CreateInput. Đúng một trong customerId, customer; không gửi intent
// (kiểu M1) hay intent confirmed thì phải có shipAddress (hợp đồng) — sai → ErrInvalidInput (400).
func createOrderInput(req *gen.CreateOrderRequest, key uuid.UUID) (order.CreateInput, error) {
	in := order.CreateInput{
		IdempotencyKey: key, WarehouseID: req.WarehouseId.Or(uuid.Nil), Channel: string(req.Channel.Or("")),
		ExternalRef: req.ExternalRef.Or(""), TrafficSourceID: optUUID(req.TrafficSourceId),
		OrderDiscount: int64(req.OrderDiscount.Or(0)), ShippingFee: int64(req.ShippingFee),
		Intent: string(req.Intent.Or("")), CarrierNote: req.CarrierNote.Or(""), CareBy: optUUID(req.CareBy),
		CouponCode: req.CouponCode.Or(""), PointsRedeemed: int(req.PointsRedeemed.Or(0)),
	}
	c, hasCust := req.Customer.Get()
	switch {
	case hasCust == req.CustomerId.Set:
		return order.CreateInput{}, fmt.Errorf("tạo đơn cần đúng một trong customerId, customer: %w", order.ErrInvalidInput)
	case hasCust && req.PhoneIsCustomers.Set:
		return order.CreateInput{}, fmt.Errorf("phoneIsCustomers chỉ đi cùng customerId: %w", order.ErrInvalidInput)
	case hasCust:
		in.Customer = customer.OrderCustomerInput{
			FullName: c.FullName, Phone: string(c.Phone.Or("")), PhoneIsCustomers: c.PhoneIsCustomers.Or(false),
		}
	default:
		in.Customer = customer.OrderCustomerInput{
			CustomerID: optUUID(req.CustomerId), PhoneIsCustomers: req.PhoneIsCustomers.Or(false),
		}
	}
	if a, ok := req.ShipAddress.Get(); ok {
		in.ShipAddress = shipAddressOf(a)
	} else if in.Intent == "" || in.Intent == order.IntentConfirmed {
		return order.CreateInput{}, fmt.Errorf("tạo đơn confirmed thiếu địa chỉ giao: %w", order.ErrInvalidInput)
	}
	for _, it := range req.Items {
		in.Lines = append(in.Lines, order.LineInput{
			VariantID: it.VariantId, Quantity: it.Qty, LineDiscount: int64(it.LineDiscount.Or(0)),
			UnitPrice: optMoney(it.UnitPrice), Campaign: campaignClaimIn(it.Campaign),
		})
	}
	if r, ok := req.ReferralRef.Get(); ok {
		raw, err := json.Marshal(r)
		if err != nil {
			return order.CreateInput{}, fmt.Errorf("đọc referralRef: %w", err)
		}
		in.ReferralRef = raw
	}
	return in, nil
}

// shipAddressOf dịch địa chỉ giao của createOrder, updateOrder; SĐT rỗng khi bên gọi không gửi (PQ-6).
func shipAddressOf(a gen.ShipAddressInput) *order.ShipAddress {
	return &order.ShipAddress{
		Name: a.Name, Phone: logging.Phone(a.Phone.Or("")), Line: logging.Address(a.Line),
		ProvinceCode: a.ProvinceCode.Or(""), WardCode: a.WardCode.Or(""), OldWardCode: a.OldWardCode.Or(""),
	}
}

// shipAddressIn dịch địa chỉ giao của đơn thay thế (createReturn) sang order.ShipAddress.
func shipAddressIn(a gen.ShipAddress) *order.ShipAddress {
	return &order.ShipAddress{
		Name: a.Name, Phone: logging.Phone(a.Phone), Line: logging.Address(a.Line),
		ProvinceCode: a.ProvinceCode.Or(""), WardCode: a.WardCode.Or(""), OldWardCode: a.OldWardCode.Or(""),
	}
}

// orderActor là người làm việc trên đơn từ người dùng đã xác thực u; quyền duyệt giảm giá máy chủ tự tính từ grant
// (không bao giờ lấy từ thân yêu cầu).
func orderActor(u identity.AuthUser) order.Actor {
	return order.Actor{TenantID: u.TenantID, UserID: u.UserID, CanApproveDiscount: identity.Can(u, permDiscountApprove, nil)}
}

func optUUID(o gen.OptUUID) *uuid.UUID {
	if v, ok := o.Get(); ok {
		return &v
	}
	return nil
}

// createOrder tạo đơn và ghi audit order.create trong tx, sau khi kiểm đơn gốc và điền SĐT còn thiếu theo src; sao chép đơn thì
// audit ghi mã đơn gốc.
func createOrder(ctx context.Context, tx pgx.Tx, w order.Writer, in order.CreateInput, src order.PhoneSource,
	u identity.AuthUser, now time.Time,
) (order.CreateResult, error) {
	if err := fillShipPhone(ctx, tx, &in, src); err != nil {
		return order.CreateResult{}, err
	}
	res, err := w.Create(ctx, tx, in, orderActor(u), now)
	if err != nil || res.Replayed {
		return res, err //nolint:wrapcheck // sentinel của order
	}
	// order không nhập identity (04 mục 3): audit ghi ở đây, cùng tx.
	after := res.Order.AuditFields()
	if src.CopiedFrom != nil {
		after["copiedFromOrderId"] = src.CopiedFrom.String()
	}
	if len(res.PriceChanges) > 0 {
		after["priceChanges"] = res.PriceChanges
	}
	if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
		TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: "order.create",
		EntityType: "order", EntityID: res.Order.ID.String(), After: after, RequestID: RequestID(ctx),
	}); err != nil {
		return order.CreateResult{}, fmt.Errorf("ghi audit order.create: %w", err)
	}
	return res, nil
}

// isOrderRefusal: lỗi nghiệp vụ của lần tạo đơn (trả cho client, không lưu theo khóa), kể cả kho giữ hàng ngoài phạm
// vi của người gọi (errForbiddenTarget, Task 411: được cấp kho rồi gửi lại cùng khóa thì xử lý lại).
func isOrderRefusal(err error) bool {
	for _, e := range append(append(prepaidRefusals(), redeemRefusals()...),
		errForbiddenTarget, conversation.ErrNotFound, conversation.ErrOrderCustomerMismatch,
		order.ErrOutOfStock, order.ErrNotForSale, order.ErrMixedSellers, order.ErrTotalOverflow, order.ErrInvalidInput,
		order.ErrDuplicateOrder, order.ErrVariantNotFound, order.ErrLineDiscountExceeds, order.ErrOrderDiscountExceeds,
		order.ErrAddressIncomplete, order.ErrTrafficSourceInactive, order.ErrSourceOrderNotFound,
		order.ErrPriceForbidden, order.ErrCampaignChanged,
		customer.ErrInvalidInput, customer.ErrNotFound,
		customer.ErrInvalidPhone, customer.ErrUnknownAdminUnit, customer.ErrWardNotInProvince,
		promotion.ErrCouponRejected,
	) {
		if errors.Is(err, e) {
			return true
		}
	}
	return false
}

// GetOrder (GET /api/v1/orders/{id}, order.read): chi tiết đơn của người bán mặc định (Task M2-24, order.GetDetail):
// dòng đơn, nhãn, phạm vi sửa, khách, mã giảm giá, cảnh báo đơn trùng, phiếu trả, tên người phụ trách và người tạo,
// tên tỉnh, xã của địa chỉ (phiếu in dùng).
// suggestedAddress lấy từ hồ sơ khách nên chỉ đọc, trả cho người có customer.detail và order.update.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetOrder(ctx context.Context, params gen.GetOrderParams) (gen.GetOrderRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var d order.OrderDetail
	var suggested *order.ShipAddress
	var names map[uuid.UUID]string
	var named func(order.ShipAddress) gen.OptAddress
	var thumbs map[uuid.UUID]catalog.Image
	var weights map[uuid.UUID]int64
	var draft *fulfillment.ShippingDraft
	var money gen.Order // chỉ dùng ID, Prepaid, PointsEarned, PaymentAttempt
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		if d, err = labeledDetail(ctx, tx, seller, params.ID); err != nil {
			return err
		}
		if suggested, err = suggestedAddress(ctx, tx, u, d); err != nil {
			return err
		}
		addrs := []order.ShipAddress{d.ShipAddress}
		if suggested != nil {
			addrs = append(addrs, *suggested)
		}
		if named, err = addressNamer(ctx, tx, addrs); err != nil {
			return err
		}
		names, err = actorNamesOf(ctx, tx, []*uuid.UUID{d.CareBy, d.CreatedBy}, func(p *uuid.UUID) *uuid.UUID { return p })
		if err != nil {
			return err
		}
		if thumbs, err = h.orderItemThumbs(ctx, tx, seller, d.ID); err != nil {
			return err
		}
		if draft, err = fulfillment.GetShippingDraft(ctx, tx, d.ID); err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		money = gen.Order{ID: d.ID}
		if err = h.fillDetailMoney(ctx, tx, u, &money); err != nil {
			return err
		}
		weights, err = queries.OrderItemWeights(ctx, tx, seller, d.ID)
		return err //nolint:wrapcheck // queries đã bọc
	})
	if err != nil {
		return nil, fmt.Errorf("đọc đơn: %w", err)
	}
	out := orderDetailOut(d, names, thumbs, weights, h.now())
	if orderReadOnly(ctx) {
		out.ReadOnly = gen.NewOptBool(true)
	}
	out.ShippingDraft, out.Prepaid, out.PointsEarned = shippingDraftOut(draft), money.Prepaid, money.PointsEarned
	out.PaymentAttempt = money.PaymentAttempt
	out.ShipAddress = named(d.ShipAddress)
	if suggested != nil {
		out.SuggestedAddress = named(*suggested)
	}
	return out, nil
}

// suggestedAddress là địa chỉ gợi ý từ hồ sơ khách của đơn d; nil khi u không được xem hồ sơ khách hay không sửa được đơn.
func suggestedAddress(ctx context.Context, tx pgx.Tx, u identity.AuthUser, d order.OrderDetail) (*order.ShipAddress, error) {
	if !identity.Can(u, "customer.detail", nil) || !identity.Can(u, "order.update", nil) {
		return nil, nil //nolint:nilnil // không có gợi ý không phải lỗi
	}
	a, err := order.SuggestedAddress(ctx, tx, d)
	if err != nil {
		return nil, fmt.Errorf("địa chỉ gợi ý: %w", err)
	}
	return a, nil
}

// addressNamer tra tên tỉnh, xã và địa chỉ cũ của addrs, trả hàm dựng thân của từng địa chỉ đó.
func addressNamer(ctx context.Context, tx pgx.Tx, addrs []order.ShipAddress) (func(order.ShipAddress) gen.OptAddress, error) {
	units, err := order.AdminUnitNames(ctx, tx, addrs...)
	if err != nil {
		return nil, err //nolint:wrapcheck // order đã bọc
	}
	old, err := oldAreasOf(ctx, tx, addrs, func(a order.ShipAddress) order.ShipAddress { return a })
	if err != nil {
		return nil, err
	}
	return func(a order.ShipAddress) gen.OptAddress {
		return gen.NewOptAddress(shipAddressOut(a, units[a.ProvinceCode], units[a.WardCode], old[a.OldWardCode]))
	}, nil
}

// labeledDetail là order.GetDetail với nhãn tính đủ trục như danh sách đơn: order không đọc được trạng thái vận đơn, nên
// đơn đã gửi hãng mà lấy nhãn của GetDetail thì vẫn là "Đã xác nhận".
func labeledDetail(ctx context.Context, tx pgx.Tx, seller, id uuid.UUID) (order.OrderDetail, error) {
	d, err := order.GetDetail(ctx, tx, seller, id)
	if err != nil || d.CurrentShipmentID == nil {
		return d, err //nolint:wrapcheck // sentinel của order
	}
	ship, err := queries.ShipmentStatusOfOrder(ctx, tx, d.ID)
	if err != nil {
		return d, err //nolint:wrapcheck // queries đã bọc
	}
	axes := orderview.Axes{
		Status: d.Status, PendingReason: d.PendingReason, PackingStatus: d.PackingStatus, OrderType: d.OrderType,
		ShipmentStatus: ship,
	}
	d.Label, d.LabelBefore = orderview.Label(axes), orderview.LabelBefore(axes)
	return d, nil
}

// orderOut là thân đơn (createOrder, xác nhận…): trường M1 và trường M2 đọc được từ order.Order (Task M2-16); getOrder
// thêm khách, người phụ trách, phạm vi sửa, phiếu trả bằng orderDetailOut (Task M2-24).
func orderOut(o order.Order) *gen.Order {
	out := &gen.Order{
		ID: o.ID, Code: o.Code, Status: gen.OrderStatus(o.Status), CustomerId: o.CustomerID, Subtotal: gen.Money(o.Subtotal),
		ShippingFee: gen.Money(o.ShippingFee), GrandTotal: gen.Money(o.GrandTotal), CodAmount: gen.Money(o.CODAmount),
		CreatedAt: o.CreatedAt, Items: make([]gen.OrderItem, 0, len(o.Items)),

		Version: gen.NewOptInt64(o.Version), AddressComplete: gen.NewOptBool(o.AddressComplete),
		Label: gen.NewOptOrderLabel(gen.OrderLabel(orderview.Label(orderview.Axes{
			Status: o.Status, PendingReason: o.PendingReason, PackingStatus: o.PackingStatus, OrderType: o.OrderType,
		}))),
		WarehouseId: gen.NewOptUUID(o.WarehouseID), Channel: gen.NewOptString(o.Channel),
		CarrierNote: gen.NewOptString(o.CarrierNote), OrderType: gen.NewOptOrderOrderType(gen.OrderOrderType(o.OrderType)),
		PackingStatus:     gen.NewOptOrderPackingStatus(gen.OrderPackingStatus(o.PackingStatus)),
		PaymentStatus:     gen.NewOptOrderPaymentStatus(gen.OrderPaymentStatus(o.PaymentStatus)),
		LineDiscountTotal: gen.NewOptMoney(gen.Money(o.LineDiscountTotal)), OrderDiscount: gen.NewOptMoney(gen.Money(o.OrderDiscount)),
		CouponDiscount: gen.NewOptMoney(gen.Money(o.CouponDiscount)), DiscountTotal: gen.NewOptMoney(gen.Money(o.DiscountTotal)),
		PointsRedeemed: gen.NewOptPointsRedeemed(gen.PointsRedeemed(o.PointsRedeemed)),
		PointsDiscount: gen.NewOptMoney(gen.Money(o.PointsDiscount)),
		PrepaidTotal:   gen.NewOptMoney(gen.Money(o.PrepaidTotal)), DuplicateSuspect: gen.NewOptBool(o.DuplicateSuspect),
		ShipAddress: gen.NewOptAddress(shipAddressOut(o.ShipAddress, "", "", customer.OldArea{})),
	}
	if o.PendingReason != "" {
		out.PendingReason = gen.NewOptPendingReason(gen.PendingReason(o.PendingReason))
	}
	setOpt(&out.TrafficSourceId, o.TrafficSourceID)
	setOpt(&out.CurrentShipmentId, o.CurrentShipmentID)
	setOpt(&out.ReplacedReturnId, o.ReplacedReturnID)
	setOptTime(&out.DraftExpiresAt, o.DraftExpiresAt)
	setOptTime(&out.ConfirmedAt, o.ConfirmedAt)
	setOptTime(&out.CancelledAt, o.CancelledAt)
	if o.ExternalRef != nil {
		out.ExternalRef = gen.NewOptString(*o.ExternalRef)
	}
	if c := o.WebShipping; c != nil {
		out.WebShipping = gen.NewOptOrderWebShipping(webShippingOut(*c))
	}
	for _, it := range o.Items {
		out.Items = append(out.Items, gen.OrderItem{
			ID: it.ID, Position: it.Position, VariantId: it.VariantID, Sku: it.SKU, Name: it.Name, Qty: it.Qty,
			UnitPrice: gen.Money(it.UnitPrice), NetAmount: gen.Money(it.NetAmount),
			LineDiscount:           gen.NewOptMoney(gen.Money(it.LineDiscount)),
			AllocatedOrderDiscount: gen.NewOptMoney(gen.Money(it.AllocatedOrderDiscount)),
		})
	}
	return out
}

// webShippingOut là hãng/dịch vụ khách chọn trên website (Task 490) theo hợp đồng.
func webShippingOut(c order.WebShipChoice) gen.OrderWebShipping {
	g := gen.OrderWebShipping{
		CarrierKey: nonEmpty(c.CarrierKey), CarrierName: nonEmpty(c.CarrierName), Service: nonEmpty(c.Service),
		Fee: gen.Money(c.Fee), Estimated: c.Estimated(),
	}
	setOpt(&g.AccountId, c.AccountID)
	if c.Problem != "" {
		g.Problem = gen.NewOptOrderWebShippingProblem(gen.OrderWebShippingProblem(c.Problem))
	}
	return g
}

func nonEmpty(s string) gen.OptString {
	if s == "" {
		return gen.OptString{}
	}
	return gen.NewOptString(s)
}

func setOpt(dst *gen.OptUUID, v *uuid.UUID) {
	if v != nil {
		*dst = gen.NewOptUUID(*v)
	}
}

func setOptTime(dst *gen.OptDateTime, v *time.Time) {
	if v != nil {
		*dst = gen.NewOptDateTime(*v)
	}
}
