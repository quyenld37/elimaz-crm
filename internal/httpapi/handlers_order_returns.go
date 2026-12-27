package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/queries"
)

// Phiếu trả, đổi hàng (kế hoạch M2, Task M2-22): sáu operation của người bán mặc định. Từ chối nghiệp vụ (đơn chưa
// giao, vượt số, phiếu sai trạng thái, version cũ, hết hàng của đơn thay thế…) không lưu theo khóa. Audit chỉ ghi mã,
// số, trạng thái (lý do trả: chỉ có hay không).

// exchangeKeyPrefix tách không gian tên khóa nghiệp vụ của đơn thay thế khỏi khóa của createOrder.
const exchangeKeyPrefix = "elimaz-crm/order.return.exchange:"

// exchangeBusinessKey là khóa nghiệp vụ của đơn thay thế suy ra từ nhân viên và Idempotency-Key của createReturn.
func exchangeBusinessKey(userID uuid.UUID, requestKey string) uuid.UUID {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte(exchangeKeyPrefix+userID.String()+":"+requestKey))
}

func (h *handler) orderWriter() order.Writer {
	return order.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}
}

// orderWriteWithBefore là orderWriteAsDefaultSeller có đọc đơn id trước khi ghi: change nhận thêm before (đơn lúc chưa
// đổi, mốc "trước" của audit). Đơn không có → lỗi của order.Get, change không chạy. Từ chối theo isOrderCancelRefusal. change
// làm shop phải hoàn tiền phiếu đổi của đơn đã chi hoa hồng → chỉ Chủ shop (exchangeRefundAllowed).
func (h *handler) orderWriteWithBefore(ctx context.Context, status int, what string, id uuid.UUID,
	change func(tx pgx.Tx, w order.Writer, u identity.AuthUser, a order.Actor, before order.Order, seller uuid.UUID) (any, error),
) (any, error) {
	return h.orderWriteAsDefaultSeller(ctx, status, isOrderCancelRefusal, what, func(tx pgx.Tx, w order.Writer,
		u identity.AuthUser, seller uuid.UUID, a order.Actor,
	) (any, error) {
		before, err := order.Get(ctx, tx, seller, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		owed, err := cash.ExchangeRefundOwed(ctx, tx, seller, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // cash đã bọc
		}
		out, err := change(tx, w, u, a, before, seller)
		if err != nil {
			return nil, err
		}
		return out, exchangeRefundAllowed(ctx, tx, u, seller, id, owed)
	})
}

// orderWriteAsDefaultSeller chạy change (một đường ghi của order) trong refusableWrite với người bán mặc định của shop
// (ADR-29) và người làm dựng từ nhân viên đã xác thực (quyền duyệt giảm giá tính từ grant, không từ thân yêu cầu).
func (h *handler) orderWriteAsDefaultSeller(ctx context.Context, status int, refusal func(error) bool, what string,
	change func(tx pgx.Tx, w order.Writer, u identity.AuthUser, seller uuid.UUID, a order.Actor) (any, error),
) (any, error) {
	w := h.orderWriter()
	return h.refusableWrite(ctx, status, refusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return change(tx, w, u, seller, orderActor(u))
	})
}

// isReturnRefusal: lỗi nghiệp vụ của order, inventory (đã ánh xạ ở errors.go), lỗi của lần tạo đơn thay thế và đơn đã chi
// hoa hồng (paidCommissionAllowed).
func isReturnRefusal(err error) bool {
	if errors.Is(err, affiliate.ErrCommissionPaid) {
		return true
	}
	if _, _, ok := orderError(err); ok {
		return true
	}
	if _, _, ok := inventoryError(err); ok {
		return true
	}
	return isOrderRefusal(err)
}

// CreateReturn (POST /api/v1/orders/{id}/returns, order.return): phiếu khách trả theo dòng, hoặc đổi hàng kèm đơn thay
// thế (cùng transaction, giữ hàng của đơn mới) → 201 phiếu requested; chưa đổi tồn. Phiếu khách trả sinh đơn trả hàng. Audit order.return.create. Đổi hàng
// còn cần order.create ở kho của đơn gốc (Task 436, B-06; docs/quyen.md), giảm dòng ở đơn thay thế cần order.discount
// (PQ-1) → không thì 403, không lưu theo khóa. Đơn đã chi hoa hồng: xem paidCommissionAllowed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateReturn(ctx context.Context, req *gen.CreateReturnRequest, params gen.CreateReturnParams) (gen.CreateReturnRes, error) {
	in := order.CreateReturnInput{Kind: string(req.Kind), Reason: req.Reason.Or(""), ReturnFee: int64(req.ReturnFee.Or(0))}
	if v, ok := req.RefundAmount.Get(); ok {
		n := int64(v)
		in.RefundAmount = &n
	}
	for _, l := range req.Lines {
		in.Lines = append(in.Lines, order.ReturnLineInput{OrderItemID: l.OrderItemId, Quantity: int(l.Qty)})
	}
	out, err := h.orderWriteAsDefaultSeller(ctx, http.StatusCreated, isReturnRefusal, "tạo phiếu trả", func(tx pgx.Tx,
		w order.Writer, u identity.AuthUser, seller uuid.UUID, a order.Actor,
	) (any, error) {
		in.Replacement = replacementInput(req, u.UserID, params.IdempotencyKey)
		if in.Replacement != nil {
			if err := createOrderAllowed(u, in.Replacement, order.PhoneSource{}); err != nil {
				return nil, err
			}
			if err := exchangeWarehouseAllowed(ctx, tx, u, seller, params.ID); err != nil {
				return nil, err
			}
		}
		r, err := w.CreateReturn(ctx, tx, seller, params.ID, in, a, h.now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		if err := paidCommissionAllowed(ctx, tx, u, seller, r); err != nil {
			return nil, err
		}
		return returnOut(r), h.audit(ctx, tx, u, "order.return.create", "return", r.ID, nil, returnAudit(r))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Return), nil //nolint:forcetypeassert // fn trên trả *gen.Return
}

// paidCommissionAllowed chặn người không phải Chủ shop lập phiếu r làm shop hoàn tiền cho đơn đã chi hoa hồng (CTV-9): phiếu
// khách trả, và phiếu đổi mà shop phải trả lại tiền chênh → *affiliate.CommissionPaidError (409, kèm số tiền). Gọi sau
// CreateReturn trong cùng transaction: đơn đã khóa, số tiền là số thật của phiếu và đơn thay thế; lỗi thì lùi cả phiếu.
func paidCommissionAllowed(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller uuid.UUID, r order.Return) error {
	if r.Kind == order.ReturnExchange {
		if r.ReplacementOrderID == nil {
			return fmt.Errorf("phiếu đổi %s không có đơn thay thế", r.ID)
		}
		repl, err := order.Get(ctx, tx, seller, *r.ReplacementOrderID)
		if err != nil {
			return fmt.Errorf("đọc đơn thay thế: %w", err)
		}
		if cash.ExchangeRefundDue(r.RefundAmount, repl.GrandTotal) == 0 {
			return nil
		}
	}
	return ownerIfCommissionPaid(ctx, tx, u, r.OrderID)
}

// ownerIfCommissionPaid: đơn orderID, hay đơn nào mà nó thay thế qua các lần đổi hàng, đã chi hoa hồng mà u không phải Chủ
// shop → *affiliate.CommissionPaidError.
func ownerIfCommissionPaid(ctx context.Context, tx pgx.Tx, u identity.AuthUser, orderID uuid.UUID) error {
	owner, err := identity.IsOwner(ctx, tx, u)
	if err != nil || owner {
		return err //nolint:wrapcheck // identity đã bọc
	}
	origins, err := cash.ExchangeOrigins(ctx, tx, orderID)
	if err != nil {
		return err //nolint:wrapcheck // cash đã bọc
	}
	return affiliate.CheckCommissionPaid(ctx, tx, orderID, origins...) //nolint:wrapcheck // affiliate đã bọc
}

// exchangeRefundAllowed chặn u làm phát sinh hay tăng khoản phải hoàn của phiếu đổi đã tạo đơn thay thế orderID khi đã chi
// hoa hồng (ownerIfCommissionPaid; CTV-9). before là cash.ExchangeRefundOwed trước lần ghi; gọi sau lần ghi, cùng tx. Mọi
// route để nhân viên nhận phiếu đổi, hủy, xóa hay sửa tiền đơn phải gọi; đường của hãng và việc nền không gọi.
func exchangeRefundAllowed(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller, orderID uuid.UUID, before int64) error {
	owed, err := cash.ExchangeRefundOwed(ctx, tx, seller, orderID)
	if err != nil || owed <= before {
		return err //nolint:wrapcheck // cash đã bọc
	}
	return ownerIfCommissionPaid(ctx, tx, u, orderID)
}

// exchangeWarehouseAllowed kiểm người gọi u có order.create ở kho giữ hàng của đơn thay thế — kho của đơn gốc orderID
// (createReplacement không cho chọn kho) — như createOrder (orderWarehouseAt, Task 411). Đọc không khóa trước khi
// CreateReturn khóa đơn (warehouse_id NOT NULL, không đổi sau khi tạo). Không có đơn → order.ErrNotFound; ngoài phạm vi →
// errForbiddenTarget.
func exchangeWarehouseAllowed(ctx context.Context, tx pgx.Tx, u identity.AuthUser, seller, orderID uuid.UUID) error {
	orig, err := order.Get(ctx, tx, seller, orderID)
	if err != nil {
		return err //nolint:wrapcheck // sentinel của order
	}
	_, err = orderWarehouseAt(ctx, tx, u, orig.WarehouseID)
	return err
}

// replacementInput dịch phần replacement của createReturn sang order.CreateInput (nil khi không gửi).
func replacementInput(req *gen.CreateReturnRequest, userID uuid.UUID, key string) *order.CreateInput {
	r, ok := req.Replacement.Get()
	if !ok {
		return nil
	}
	in := &order.CreateInput{
		IdempotencyKey: exchangeBusinessKey(userID, key), ShippingFee: int64(r.ShippingFee.Or(0)),
	}
	if a, ok := r.ShipAddress.Get(); ok {
		in.ShipAddress = shipAddressIn(a)
	}
	for _, it := range r.Items {
		in.Lines = append(in.Lines, order.LineInput{
			VariantID: it.VariantId, Quantity: it.Qty, LineDiscount: int64(it.LineDiscount.Or(0)),
		})
	}
	return in
}

// ListReturns (GET /api/v1/returns, order.return.read): phiếu của người bán mặc định, mới nhất trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListReturns(ctx context.Context, params gen.ListReturnsParams) (gen.ListReturnsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f := order.ReturnFilter{
		Status: string(params.Status.Or("")), Kind: string(params.Kind.Or("")), Limit: int(params.Limit.Or(0)),
		Q: params.Q.Or(""), PhoneHidden: !identity.Can(u, permOrdRead, nil), OrderID: optUUID(params.OrderId),
	}
	if at, ok := params.CreatedFrom.Get(); ok {
		f.CreatedFrom = &at
	}
	if at, ok := params.CreatedTo.Get(); ok {
		f.CreatedTo = &at
	}
	code, byCode := params.TrackingCode.Get()
	byCode = byCode && queries.NormalizeTrackingCode(code) != ""
	if c, ok := params.Cursor.Get(); ok {
		cur, err := order.ParseReturnCursor(c)
		if err != nil {
			return nil, fmt.Errorf("đọc con trỏ: %w", err)
		}
		f.After = &cur
	}
	var rs []order.Return
	var names map[uuid.UUID]string
	var next *order.ReturnCursor
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		if byCode {
			// G11 (Task 649): mã không khớp vận đơn nào thì trang rỗng, không phải "mọi phiếu".
			ids, err := queries.ShipmentIDsByTrackingCode(ctx, tx, seller, code)
			if err != nil || len(ids) == 0 {
				return err //nolint:wrapcheck // lỗi đã bọc ở queries
			}
			f.ShipmentIDs = ids
		}
		var err error
		rs, next, err = order.ListReturns(ctx, tx, seller, f)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		names, err = fillReturns(ctx, tx, rs)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách phiếu trả: %w", err)
	}
	items, err := h.returnsOut(ctx, u, rs, names)
	if err != nil {
		return nil, err
	}
	out := &gen.ReturnPage{Items: items}
	if next != nil {
		out.NextCursor = gen.NewOptString(next.String())
	}
	return out, nil
}

// GetReturn (GET /api/v1/returns/{returnId}, order.return.read): một phiếu kèm dòng; phiếu của người bán khác → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetReturn(ctx context.Context, params gen.GetReturnParams) (gen.GetReturnRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var one []order.Return
	var names map[uuid.UUID]string
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		r, err := order.GetReturn(ctx, tx, seller, params.ReturnId)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của order
		}
		one = []order.Return{r}
		names, err = fillReturns(ctx, tx, one)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("đọc phiếu trả: %w", err)
	}
	out, err := h.returnsOut(ctx, u, one, names)
	if err != nil {
		return nil, err
	}
	return &out[0], nil
}

// ReceiveReturn (POST /api/v1/returns/{returnId}/receive, order.return.receive): kho ghi tình trạng từng dòng và nhập
// lại kho cùng lúc → 200 phiếu restocked. Thân có sellable, damaged, missing ở bất kỳ dòng nào → nhận theo số lượng
// (M3-23; số không gửi là 0, condition bỏ qua; lệch → 422 qty_mismatch); không thì tình trạng cả dòng như M2. Audit
// order.return.receive (phần trước/sau của phiếu). Phiếu đổi mà shop phải hoàn tiền: xem exchangeRefundAllowed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ReceiveReturn(ctx context.Context, req *gen.ReceiveReturnRequest, params gen.ReceiveReturnParams) (gen.ReceiveReturnRes, error) {
	byQty := slices.ContainsFunc(req.Lines, func(l gen.ReceiveReturnRequestLinesItem) bool {
		return l.Sellable.Set || l.Damaged.Set || l.Missing.Set
	})
	return h.returnChange(ctx, "order.return.receive", "nhận phiếu trả", func(tx pgx.Tx, w order.Writer, seller uuid.UUID, a order.Actor) (order.Return, error) {
		if byQty {
			return w.ReceiveReturnQty(ctx, tx, seller, params.ReturnId, req.Version, receiveQtyLines(req.Lines), a,
				h.now().UTC())
		}
		return w.ReceiveReturn(ctx, tx, seller, params.ReturnId, req.Version, receiveLines(req.Lines), a, h.now().UTC())
	}, params.ReturnId)
}

// receiveLines: thân M2, tình trạng cả dòng.
func receiveLines(in []gen.ReceiveReturnRequestLinesItem) []order.ReceiveLine {
	out := make([]order.ReceiveLine, 0, len(in))
	for _, l := range in {
		out = append(out, order.ReceiveLine{OrderItemID: l.OrderItemId, Condition: string(l.Condition)})
	}
	return out
}

// receiveQtyLines: thân theo số lượng; số không gửi là 0.
func receiveQtyLines(in []gen.ReceiveReturnRequestLinesItem) []order.ReceiveQtyLine {
	out := make([]order.ReceiveQtyLine, 0, len(in))
	for _, l := range in {
		out = append(out, order.ReceiveQtyLine{
			OrderItemID: l.OrderItemId, Sellable: l.Sellable.Or(0), Damaged: l.Damaged.Or(0), Missing: l.Missing.Or(0),
		})
	}
	return out
}

// CloseReturn (POST /api/v1/returns/{returnId}/close, order.return): phiếu restocked → closed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CloseReturn(ctx context.Context, req *gen.VersionRequest, params gen.CloseReturnParams) (gen.CloseReturnRes, error) {
	return h.returnChange(ctx, "order.return.close", "đóng phiếu trả", func(tx pgx.Tx, w order.Writer, seller uuid.UUID, a order.Actor) (order.Return, error) {
		return w.CloseReturn(ctx, tx, seller, params.ReturnId, req.Version, a, h.now().UTC())
	}, params.ReturnId)
}

// CancelReturn (POST /api/v1/returns/{returnId}/cancel, order.return): phiếu requested → cancelled; phiếu đổi hủy luôn
// đơn thay thế chưa gửi hãng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelReturn(ctx context.Context, req *gen.VersionRequest, params gen.CancelReturnParams) (gen.CancelReturnRes, error) {
	return h.returnChange(ctx, "order.return.cancel", "hủy phiếu trả", func(tx pgx.Tx, w order.Writer, seller uuid.UUID, a order.Actor) (order.Return, error) {
		return w.CancelReturn(ctx, tx, seller, params.ReturnId, req.Version, a, h.now().UTC())
	}, params.ReturnId)
}

// returnChange chạy một lần đổi phiếu id (nhận, đóng, hủy) của người bán mặc định trong WriteTx, ghi audit action với
// phần trước/sau của phiếu, trả 200 phiếu sau đổi.
func (h *handler) returnChange(ctx context.Context, action, what string,
	change func(tx pgx.Tx, w order.Writer, seller uuid.UUID, a order.Actor) (order.Return, error), id uuid.UUID,
) (*gen.Return, error) {
	out, err := h.orderWriteAsDefaultSeller(ctx, http.StatusOK, isReturnRefusal, what, func(tx pgx.Tx, w order.Writer,
		u identity.AuthUser, seller uuid.UUID, a order.Actor,
	) (any, error) {
		before, err := order.GetReturn(ctx, tx, seller, id)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		r, err := change(tx, w, seller, a)
		if err != nil {
			return nil, err
		}
		if before.Status == order.ReturnRequested && r.ReplacementOrderID != nil { // vừa nhận (phiếu hủy thì không còn khoản hoàn)
			if err := exchangeRefundAllowed(ctx, tx, u, seller, *r.ReplacementOrderID, 0); err != nil {
				return nil, err
			}
		}
		return returnOut(r), h.audit(ctx, tx, u, action, "return", r.ID, returnAudit(before), returnAudit(r))
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Return), nil //nolint:forcetypeassert // fn trên trả *gen.Return
}

// returnAudit: mã, loại, trạng thái, tiền hoàn, số dòng theo tình trạng; lý do trả chỉ có hay không.
func returnAudit(r order.Return) map[string]any {
	m := map[string]any{
		"code": r.Code, "kind": r.Kind, "status": r.Status, "refundAmount": r.RefundAmount, "orderId": r.OrderID.String(),
		"items": len(r.Items), "version": r.Version, "hasReason": r.Reason != "",
		"returnFee": r.ReturnFee,
	}
	if r.ReturnOrderID != nil {
		m["returnOrderId"] = r.ReturnOrderID.String()
	}
	if r.ReplacementOrderID != nil {
		m["replacementOrderId"] = r.ReplacementOrderID.String()
	}
	if r.ReceivedAt != nil {
		conds := map[string]int{}
		for _, it := range r.Items {
			conds[it.Condition]++
		}
		m["conditions"] = conds
	}
	return m
}

// fillReturns điền mã vận đơn vào rs và đọc tên người tạo phiếu.
func fillReturns(ctx context.Context, tx pgx.Tx, rs []order.Return) (map[uuid.UUID]string, error) {
	if err := fillReturnTracking(ctx, tx, rs); err != nil {
		return nil, err
	}
	return actorNamesOf(ctx, tx, rs, func(r order.Return) *uuid.UUID { return r.CreatedBy })
}

// returnsOut là returnOut của từng phiếu cộng phần chỉ đường đọc có: người tạo, ảnh món, và SĐT người nhận khi người gọi có
// order.read (như listOrders).
func (h *handler) returnsOut(ctx context.Context, u identity.AuthUser, rs []order.Return, names map[uuid.UUID]string) ([]gen.Return, error) {
	var keys []queries.ItemKey
	for _, r := range rs {
		for _, it := range r.Items {
			k := queries.ItemKey{VariantID: it.VariantID}
			if it.ProductID != nil {
				k.ProductID = *it.ProductID
			}
			keys = append(keys, k)
		}
	}
	extras, err := h.itemExtras(ctx, u, uuid.Nil, keys)
	if err != nil {
		return nil, err
	}
	phone := identity.Can(u, permOrdRead, nil)
	out := make([]gen.Return, 0, len(rs))
	for _, r := range rs {
		g := returnOut(r)
		if phone {
			g.CustomerPhone = nonEmpty(string(r.CustomerPhone))
		}
		if r.CreatedBy != nil {
			g.CreatedBy = gen.NewOptActor(gen.Actor{ID: *r.CreatedBy, Name: names[*r.CreatedBy]})
		}
		for i := range g.Items {
			g.Items[i].Thumbnail, extras = extras[0].cover, extras[1:] // cùng thứ tự với keys
		}
		out = append(out, *g)
	}
	return out, nil
}

// fillReturnTracking điền mã vận đơn của vận đơn gắn từng phiếu (đọc view fulfillment qua internal/queries: order không
// được gọi fulfillment). Vận đơn không có hay chưa có mã thì để rỗng.
func fillReturnTracking(ctx context.Context, tx pgx.Tx, rs []order.Return) error {
	ids := make([]uuid.UUID, 0, len(rs))
	for _, r := range rs {
		if r.ShipmentID != nil {
			ids = append(ids, *r.ShipmentID)
		}
	}
	codes, err := queries.TrackingCodesOfShipments(ctx, tx, ids)
	if err != nil {
		return fmt.Errorf("đọc mã vận đơn của phiếu trả: %w", err)
	}
	for i := range rs {
		if rs[i].ShipmentID != nil {
			rs[i].TrackingCode = codes[*rs[i].ShipmentID]
		}
	}
	return nil
}

// returnOut là thân Return; condition và ba số sellable, damaged, missing của dòng chỉ có sau khi kho nhận.
func returnOut(r order.Return) *gen.Return {
	out := &gen.Return{
		ID: r.ID, Code: r.Code, OrderId: r.OrderID, Kind: gen.ReturnKind(r.Kind), Status: gen.ReturnStatus(r.Status),
		RefundAmount: gen.Money(r.RefundAmount), Items: make([]gen.ReturnItem, 0, len(r.Items)), CreatedAt: r.CreatedAt,
		Version: r.Version, ReturnFee: gen.NewOptMoney(gen.Money(r.ReturnFee)), ReturnOrderCode: nonEmpty(r.ReturnOrderCode),
		OrderCode: nonEmpty(r.OrderCode), CustomerName: nonEmpty(r.CustomerName),
	}
	setOpt(&out.ReturnOrderId, r.ReturnOrderID)
	if r.Reason != "" {
		out.Reason = gen.NewOptString(r.Reason)
	}
	if r.ShipmentID != nil {
		out.ShipmentId = gen.NewOptUUID(*r.ShipmentID)
	}
	if r.TrackingCode != "" {
		out.TrackingCode = gen.NewOptString(r.TrackingCode)
	}
	if r.ReplacementOrderID != nil {
		out.ReplacementOrderId = gen.NewOptUUID(*r.ReplacementOrderID)
	}
	if r.ReceivedAt != nil {
		out.ReceivedAt = gen.NewOptDateTime(*r.ReceivedAt)
	}
	for _, it := range r.Items {
		item := gen.ReturnItem{
			ID: it.ID, OrderItemId: it.OrderItemID, Qty: int32(it.Quantity), //nolint:gosec // ≤ 10.000 (hợp đồng)
			RefundAmount: gen.Money(it.RefundAmount), Name: nonEmpty(it.Name), Sku: nonEmpty(it.SKU),
			UnitPrice: gen.NewOptMoney(gen.Money(it.UnitPrice)), Discount: gen.NewOptMoney(gen.Money(it.Discount)),
		}
		// Dòng trộn (mixed, M3-23) không có tên tình trạng trong hợp đồng: bỏ trường ("trộn thì rỗng").
		if r.ReceivedAt != nil && it.Condition != order.ConditionMixed {
			item.Condition = gen.NewOptReturnItemCondition(gen.ReturnItemCondition(it.Condition))
		}
		if r.ReceivedAt != nil {
			item.Sellable = gen.NewOptInt32(int32(it.Sellable)) //nolint:gosec // ≤ qty của dòng (≤ 10.000)
			item.Damaged = gen.NewOptInt32(int32(it.Damaged))   //nolint:gosec // như trên
			item.Missing = gen.NewOptInt32(int32(it.Missing))   //nolint:gosec // như trên
		}
		out.Items = append(out.Items, item)
	}
	return out
}
