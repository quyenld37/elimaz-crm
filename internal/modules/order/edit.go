package order

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/bits"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/state"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Tên trường của lần sửa (khớp tên trường của UpdateOrderRequest), ghi ở EditResult.Fields cho audit.
const (
	EditFieldLines         = "lines"
	EditFieldUnitPrice     = "unitPrice" // luôn đi cùng EditFieldLines
	EditFieldOrderDiscount = "orderDiscount"
	EditFieldCouponCode    = "couponCode"
	EditFieldPoints        = "pointsRedeemed"
	EditFieldShippingFee   = "shippingFee"
	EditFieldShipAddress   = "shipAddress"
	EditFieldCarrierNote   = "carrierNote"
	EditFieldCareBy        = "careBy"
	EditFieldTrafficSource = "trafficSourceId"
)

const (
	// releaseOrderEdited là lý do nhả giữ hàng của dòng bị bỏ khi sửa đơn.
	releaseOrderEdited = "order_edited"
	// shipmentAttached đặt vào orderview.Axes.ShipmentStatus khi đơn có vận đơn hiện hành: order không đọc trạng thái
	// vận đơn (của fulfillment), state.Editable chỉ cần biết có hay không.
	shipmentAttached = "attached"
)

// EditLine là một dòng mong muốn của đơn sau sửa. ItemID: dòng đang có (giữ đơn giá, ảnh chụp lúc đặt, KH11; VariantID
// phải đúng biến thể của dòng); nil: dòng mới (chụp giá hiện hành), trừ khi biến thể trùng một dòng đang có mà không
// dòng nào khác trỏ tới — khi đó là dòng đang có. UnitPrice là giá bán gõ tay (chỉ đơn staffOrder, đơn khác →
// ErrInvalidInput); nil: dòng đang có giữ giá đang lưu, dòng mới lấy giá hiện hành. Campaign (KM-5; đơn web, đơn đổi hàng →
// ErrInvalidInput): nêu đúng chiến dịch đang lưu của dòng thì giữ giảm mỗi cái đó, kể cả khi chiến dịch đã hết, nhân theo số
// lượng; nêu khác thì tính lại như dòng mới. Dòng đang có chiến dịch mà không nêu: còn y nguyên thì giữ, đổi gì cũng mất dấu.
type EditLine struct {
	ItemID       *uuid.UUID
	VariantID    uuid.UUID
	Quantity     int32
	LineDiscount int64
	UnitPrice    *int64
	Campaign     *CampaignClaim
}

// EditInput là một lần sửa đơn (kế hoạch M2, Task M2-20): Version là version người sửa đã đọc; trường nil là không
// sửa. Lines là danh sách dòng mong muốn, đủ cả dòng giữ nguyên (dòng không có trong danh sách bị bỏ). CouponCode ""
// là bỏ mã. ClearCareBy bỏ người phụ trách (không đi cùng CareBy); TrafficSourceID chỉ đặt được. KeepDiscounts: người sửa không được đổi
// giảm tay — giảm đơn, giảm dòng phải như đang lưu, dòng mới không giảm (sai → ErrDiscountForbidden).
// KeepPrices: người sửa không được gõ giá bán — dòng đang có giữ giá đang lưu (kể cả khi giá niêm yết đã đổi), dòng mới
// theo giá hiện hành (sai → ErrPriceForbidden).
// KeepShipPhone: người sửa không gửi SĐT người nhận — giữ số đang lưu (ShipAddress.Phone bỏ qua), xem keepPhone.
type EditInput struct {
	Version         int64
	Lines           *[]EditLine
	OrderDiscount   *int64
	CouponCode      *string
	PointsRedeemed  *int // số điểm khách tiêu sau khi sửa (TD-5); 0: bỏ tiêu điểm
	ShippingFee     *int64
	ShipAddress     *ShipAddress
	CarrierNote     *string
	CareBy          *uuid.UUID
	ClearCareBy     bool
	TrafficSourceID *uuid.UUID
	KeepDiscounts   bool
	KeepPrices      bool
	KeepShipPhone   bool
	AutoCampaign    bool // dòng mới tự áp chiến dịch đang chạy (chốt live), như CreateInput.AutoCampaign
}

// EditResult là đơn sau sửa (như Get) và tên các trường đã đổi (EditField*, theo thứ tự cố định; rỗng khi không trường
// nào khác giá trị hiện tại — khi đó không ghi gì, version giữ nguyên). PriceChanges: các dòng đổi giá bán bằng tay.
// RemainingBefore: tiền còn phải thu của đơn trước khi sửa, đọc dưới khóa đơn.
type EditResult struct {
	Order           Order
	Fields          []string
	PriceChanges    []PriceChange
	RemainingBefore int64
}

// Edit sửa đơn id của người bán sellerID trong tx của bên gọi (một transaction: lỗi nào bên gọi cũng lùi cả lần sửa,
// đơn, dòng, mã, giữ hàng còn nguyên — DH10). Thứ tự (ADR-46):
//
//  1. Kiểm đầu vào không cần database (ErrInvalidInput). Khóa đơn FOR UPDATE (không có → ErrNotFound); version khác →
//     ErrVersionConflict; khóa mọi dòng đơn theo id (nhóm 7).
//  2. So với đơn hiện tại: chỉ trường khác giá trị hiện tại là sửa. state.Editable: trường không sửa được →
//     ErrLockedByShipment khi đơn có vận đơn hiện hành, ngược lại ErrInvalidTransition.
//  3. Dòng giữ nguyên giữ đơn giá cũ (KH11), dòng mới chụp giá hiện hành, trừ dòng gõ giá (UnitPrice); dòng mới cùng người bán, còn bán (ErrNotForSale,
//     ErrMixedSellers, ErrVariantNotFound). Đơn confirmed đổi địa chỉ phải đủ tỉnh, xã (ErrAddressIncomplete).
//  4. Tiền bằng pricing.Compute. Ngưỡng duyệt giảm giá (khi dòng hoặc giảm giá đổi, tỷ lệ giảm tay mới vượt ngưỡng và
//     lớn hơn tỷ lệ cũ): ghi người sửa vào cột người duyệt. Không còn chờ duyệt (NeedsApproval luôn false từ 23/12/2026).
//     Sau khi tính cả mã: bỏ dòng có phiếu trả, giảm dòng xuống dưới số khách trả hay đổi giá sau giảm của dòng đó →
//     ErrReturnNotAllowed (keepReturnedLines).
//  5. Mã (nhóm 10): đổi mã → promotion.LockCoupons(cũ, mới) (id tăng dần, cùng thứ tự với ExpireDrafts), rồi Detach,
//     Redeem (đủ luật hiện hành); "" → Detach; giữ mã mà tạm tính sau giảm đổi → promotion.Reprice (chỉ luật theo tiền:
//     min_subtotal, phần giảm > 0). Bị từ chối → *promotion.RejectError.
//     Rồi tới điểm khách tiêu (applyPoints): thiếu trừ thêm, thừa trả lại, quá trần hay không đủ điểm → lỗi của
//     promotion.SetOrderRedeem.
//  6. Ghi dòng (sửa dòng giữ nguyên, chèn dòng mới nối sau position lớn nhất) và đơn (version + 1).
//  7. Giữ hàng (nhóm 11) theo variant_id tăng dần trên mọi biến thể bị chạm: dòng bị bỏ → ReleaseHeldByItems
//     (order_edited), dòng giữ nguyên đổi số lượng → ResizeHeld (bước edit_v<version mới>), dòng mới → Reserve; thiếu →
//     *OutOfStockError. Rồi xóa dòng bị bỏ.
//  8. Sự kiện order.updated (seq = version mới), báo hiệu.
//
// Audit do bên gọi ghi bằng EditResult.Fields và Order.AuditFields. Không giữ trạng thái giữa các lần chạy lại.
func (w Writer) Edit(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, in EditInput, a Actor, now time.Time,
) (EditResult, error) {
	stock, err := w.stock()
	if err != nil {
		return EditResult{}, err
	}
	now = now.UTC()
	req, err := prepareEdit(in)
	if err != nil {
		return EditResult{}, err
	}
	q := store.New(tx)
	locked, err := lockLiveOrder(ctx, q, sellerID, id)
	if err != nil {
		return EditResult{}, err
	}
	if locked.Version != in.Version {
		return EditResult{}, ErrVersionConflict
	}
	if _, err := q.LockOrderItems(ctx, store.LockOrderItemsParams{SellerID: sellerID, OrderID: id}); err != nil {
		return EditResult{}, fmt.Errorf("khóa dòng đơn: %w", err)
	}
	cur, err := Get(ctx, tx, sellerID, id)
	if err != nil {
		return EditResult{}, err
	}
	if err := attachCampaigns(ctx, q, &cur); err != nil {
		return EditResult{}, err
	}
	if err := req.keepPhone(ctx, tx, cur); err != nil {
		return EditResult{}, err
	}
	coupon, err := promotion.OrderCouponCode(ctx, tx, id)
	if err != nil {
		return EditResult{}, fmt.Errorf("mã giảm giá của đơn: %w", err)
	}
	p, err := planEdit(cur, coupon, req)
	if err != nil || len(p.fields) == 0 {
		return EditResult{Order: cur, RemainingBefore: cur.CODAmount}, err
	}
	if in.KeepDiscounts && p.manualDiscountChanged(cur) {
		return EditResult{}, ErrDiscountForbidden
	}
	if err := checkEditable(cur, p.fields); err != nil {
		return EditResult{}, err
	}
	if err := checkFlashLinesKept(ctx, q, cur, p.fields); err != nil {
		return EditResult{}, err
	}
	noCoupon, err := noCouponItems(ctx, q, cur)
	if err != nil {
		return EditResult{}, err
	}
	e := editRun{
		w: w, stock: stock, tx: tx, q: q, cur: cur, tenant: locked.TenantID, p: p, a: a, now: now, noCoupon: noCoupon,
	}
	if err := e.run(ctx); err != nil {
		return EditResult{}, err
	}
	o, err := Get(ctx, tx, sellerID, id)
	if err != nil {
		return EditResult{}, err
	}
	return EditResult{
		Order: o, Fields: e.p.fields, PriceChanges: e.priceChanges, RemainingBefore: locked.CodAmount,
	}, nil
}

// editRequest là EditInput đã kiểm phần không cần database (mã cắt khoảng trắng, địa chỉ đã làm sạch).
type editRequest struct {
	in     EditInput
	coupon *string
	addr   *ShipAddress
}

// prepareEdit kiểm EditInput không cần database.
func prepareEdit(in EditInput) (editRequest, error) {
	r := editRequest{in: in}
	if !validEditFields(in) {
		return editRequest{}, ErrInvalidInput
	}
	if in.CouponCode != nil {
		c := strings.TrimSpace(*in.CouponCode)
		if c != "" && !validText(c, maxCouponCodeRunes) {
			return editRequest{}, fmt.Errorf("%w: mã giảm giá", ErrInvalidInput)
		}
		r.coupon = &c
	}
	if in.ShipAddress != nil && !in.KeepShipPhone { // giữ số cũ: kiểm ở keepPhone, khi đã đọc đơn
		var err error
		if r.addr, err = cleanAddress(*in.ShipAddress); err != nil {
			return editRequest{}, err
		}
	}
	if in.Lines != nil {
		if err := validEditLines(*in.Lines); err != nil {
			return editRequest{}, err
		}
	}
	return r, nil
}

// validEditFields: giảm đơn, phí ship, ghi chú, người phụ trách, nguồn đơn của in hợp lệ.
func validEditFields(in EditInput) bool {
	return (in.OrderDiscount == nil || money(*in.OrderDiscount)) && (in.ShippingFee == nil || money(*in.ShippingFee)) &&
		(in.PointsRedeemed == nil || validPoints(*in.PointsRedeemed)) &&
		(in.CarrierNote == nil || optText(*in.CarrierNote, maxCarrierNoteRunes)) &&
		(in.CareBy == nil || (*in.CareBy != uuid.Nil && !in.ClearCareBy)) &&
		(in.TrafficSourceID == nil || *in.TrafficSourceID != uuid.Nil)
}

// validEditLines: 1–100 dòng, biến thể có, số lượng > 0, giảm dòng hợp lệ, không hai dòng cùng biến thể hay cùng itemId.
func validEditLines(ls []EditLine) error {
	if len(ls) == 0 || len(ls) > maxItems {
		return fmt.Errorf("%w: số dòng %d", ErrInvalidInput, len(ls))
	}
	variants := make(map[uuid.UUID]bool, len(ls))
	items := make(map[uuid.UUID]bool, len(ls))
	for _, l := range ls {
		if l.VariantID == uuid.Nil || l.Quantity <= 0 || !money(l.LineDiscount) || !validUnitPrice(l.UnitPrice) ||
			!validClaim(l.Campaign, l.UnitPrice, l.LineDiscount) || variants[l.VariantID] || (l.ItemID != nil && items[*l.ItemID]) {
			return fmt.Errorf("%w: dòng sửa", ErrInvalidInput)
		}
		variants[l.VariantID] = true
		if l.ItemID != nil {
			items[*l.ItemID] = true
		}
	}
	return nil
}

// editedLine là một dòng của đơn sau sửa: item khác nil là dòng giữ nguyên (ảnh chụp từ item). price nil: đơn giá của
// item, dòng mới thì giá hiện hành của biến thể. campaign: chiến dịch đang áp sau sửa (discount là giảm của nó); claim: chiến
// dịch nêu còn phải kiểm (readLines).
type editedLine struct {
	item     *Item
	variant  uuid.UUID
	qty      int32
	discount int64
	price    *int64
	campaign *ItemCampaign
	claim    *CampaignClaim
}

// editPlan là phần so sánh của lần sửa với đơn hiện tại (chưa đọc database thêm).
type editPlan struct {
	req     editRequest
	fields  []string
	lines   []editedLine // giữ nguyên theo position, rồi dòng mới theo thứ tự nhập
	removed []Item
	coupon  string // mã đang dùng của đơn ("" khi không)

	orderDiscount, shippingFee int64
	points                     int
	addr                       ShipAddress
	carrierNote                string
	careBy, trafficSource      *uuid.UUID
}

// has: trường field có trong các trường đổi.
func (p editPlan) has(field string) bool { return slices.Contains(p.fields, field) }

// planEdit so req với đơn cur (mã đang dùng coupon), trả các trường thật sự đổi và giá trị sau sửa.
func planEdit(cur Order, coupon string, req editRequest) (editPlan, error) {
	p := editPlan{
		req: req, coupon: coupon, orderDiscount: cur.OrderDiscount, shippingFee: cur.ShippingFee, addr: cur.ShipAddress,
		points:      cur.PointsRedeemed,
		carrierNote: cur.CarrierNote, careBy: cur.CareBy, trafficSource: cur.TrafficSourceID,
	}
	in := req.in
	if in.Lines != nil {
		if !cur.staffMade() &&
			slices.ContainsFunc(*in.Lines, func(l EditLine) bool { return l.UnitPrice != nil }) {
			return editPlan{}, fmt.Errorf("%w: đơn không được sửa giá bán", ErrInvalidInput)
		}
		if (cur.Channel == ChannelWeb || cur.OrderType != OrderTypeShip) &&
			slices.ContainsFunc(*in.Lines, func(l EditLine) bool { return l.Campaign != nil }) {
			return editPlan{}, fmt.Errorf("%w: đơn không nêu chiến dịch", ErrInvalidInput)
		}
		changed, err := p.planLines(cur, *in.Lines)
		if err != nil {
			return editPlan{}, err
		}
		if changed {
			p.fields = append(p.fields, EditFieldLines)
		}
	} else {
		for i := range cur.Items {
			it := cur.Items[i]
			p.lines = append(p.lines, editedLine{item: &it, variant: it.VariantID, qty: it.Qty, discount: it.LineDiscount, campaign: it.Campaign})
		}
	}
	p.planFields(cur)
	return p, nil
}

// planFields ghi các trường ngoài dòng đơn thật sự khác giá trị hiện tại của cur và giá trị sau sửa.
func (p *editPlan) planFields(cur Order) {
	in, req, coupon := p.req.in, p.req, p.coupon
	if in.OrderDiscount != nil && *in.OrderDiscount != cur.OrderDiscount {
		p.orderDiscount = *in.OrderDiscount
		p.fields = append(p.fields, EditFieldOrderDiscount)
	}
	if req.coupon != nil && !strings.EqualFold(*req.coupon, coupon) {
		p.fields = append(p.fields, EditFieldCouponCode)
	}
	if in.PointsRedeemed != nil && *in.PointsRedeemed != cur.PointsRedeemed {
		p.points = *in.PointsRedeemed
		p.fields = append(p.fields, EditFieldPoints)
	}
	if in.ShippingFee != nil && *in.ShippingFee != cur.ShippingFee {
		p.shippingFee = *in.ShippingFee
		p.fields = append(p.fields, EditFieldShippingFee)
	}
	if req.addr != nil && *req.addr != cur.ShipAddress {
		p.addr = *req.addr
		p.fields = append(p.fields, EditFieldShipAddress)
	}
	if in.CarrierNote != nil && *in.CarrierNote != cur.CarrierNote {
		p.carrierNote = *in.CarrierNote
		p.fields = append(p.fields, EditFieldCarrierNote)
	}
	if (in.CareBy != nil && (cur.CareBy == nil || *cur.CareBy != *in.CareBy)) || (in.ClearCareBy && cur.CareBy != nil) {
		p.careBy = in.CareBy
		p.fields = append(p.fields, EditFieldCareBy)
	}
	if in.TrafficSourceID != nil && (cur.TrafficSourceID == nil || *cur.TrafficSourceID != *in.TrafficSourceID) {
		p.trafficSource = in.TrafficSourceID
		p.fields = append(p.fields, EditFieldTrafficSource)
	}
}

// planLines dựng p.lines, p.removed từ danh sách dòng mong muốn; trả true khi khác dòng hiện tại.
func (p *editPlan) planLines(cur Order, want []EditLine) (bool, error) {
	byID := make(map[uuid.UUID]*Item, len(cur.Items))
	byVariant := make(map[uuid.UUID]*Item, len(cur.Items))
	for i := range cur.Items {
		byID[cur.Items[i].ID], byVariant[cur.Items[i].VariantID] = &cur.Items[i], &cur.Items[i]
	}
	kept := make(map[uuid.UUID]EditLine, len(want))
	for _, l := range want {
		if l.ItemID == nil {
			continue
		}
		it, ok := byID[*l.ItemID]
		if !ok || it.VariantID != l.VariantID {
			return false, fmt.Errorf("%w: dòng đơn không có hoặc khác biến thể", ErrInvalidInput)
		}
		kept[it.ID] = l
	}
	var added []editedLine
	for _, l := range want {
		if l.ItemID != nil {
			continue
		}
		if it, ok := byVariant[l.VariantID]; ok {
			if _, taken := kept[it.ID]; taken {
				return false, fmt.Errorf("%w: hai dòng cùng biến thể", ErrInvalidInput)
			}
			kept[it.ID] = l // cùng biến thể với dòng đang có: vẫn là dòng đó (giữ đơn giá)
			continue
		}
		added = append(added, editedLine{
			variant: l.VariantID, qty: l.Quantity, discount: l.LineDiscount, price: l.UnitPrice, claim: l.Campaign,
		})
	}
	changed := len(added) > 0
	for i := range cur.Items {
		it := &cur.Items[i]
		l, ok := kept[it.ID]
		if !ok {
			p.removed = append(p.removed, *it)
			changed = true
			continue
		}
		el := keptLine(it, l)
		changed = changed || el.qty != it.Qty || el.discount != it.LineDiscount || el.claim != nil || el.campaign != it.Campaign ||
			(l.UnitPrice != nil && *l.UnitPrice != it.UnitPrice)
		p.lines = append(p.lines, el)
	}
	p.lines = append(p.lines, added...)
	return changed, nil
}

// keptLine là dòng đang có it theo dòng mong muốn l (luật chiến dịch: EditLine.Campaign).
func keptLine(it *Item, l EditLine) editedLine {
	out := editedLine{item: it, variant: it.VariantID, qty: l.Quantity, discount: l.LineDiscount, price: l.UnitPrice}
	untouched := l.Campaign == nil && l.Quantity == it.Qty && l.LineDiscount == it.LineDiscount &&
		(l.UnitPrice == nil || *l.UnitPrice == it.UnitPrice)
	switch {
	case it.Campaign != nil && (untouched || it.Campaign.is(l.Campaign)):
		out.campaign, out.discount = it.Campaign, it.Campaign.total(l.Quantity)
	default:
		out.claim = l.Campaign
	}
	return out
}

// manualDiscount là giảm tay của dòng sau sửa: giảm chiến dịch không tính.
func (l editedLine) manualDiscount() int64 {
	if l.campaign != nil || l.claim != nil {
		return 0
	}
	return l.discount
}

// manualDiscountChanged: giảm đơn khác đơn cur, dòng giữ lại đổi giảm tay, hay dòng mới có giảm tay. Bỏ dòng, đổi số lượng
// mà giữ nguyên giảm dòng không tính.
func (p editPlan) manualDiscountChanged(cur Order) bool {
	return p.orderDiscount != cur.OrderDiscount || slices.ContainsFunc(p.lines, func(l editedLine) bool {
		if l.item == nil {
			return l.manualDiscount() != 0
		}
		return l.manualDiscount() != l.item.manualDiscount()
	})
}

// checkEditable hỏi state.Editable cho mọi trường đổi của đơn cur.
func checkEditable(cur Order, fields []string) error {
	axes := orderview.Axes{Status: cur.Status, PendingReason: cur.PendingReason, PackingStatus: cur.PackingStatus}
	if cur.CurrentShipmentID != nil {
		axes.ShipmentStatus = shipmentAttached
	}
	s := state.Editable(axes)
	allowed := map[string]bool{
		EditFieldLines: s.Lines, EditFieldOrderDiscount: s.Discounts, EditFieldCouponCode: s.Coupon,
		EditFieldShippingFee: s.ShippingFee, EditFieldShipAddress: s.Address, EditFieldCarrierNote: s.CarrierNote,
		EditFieldPoints: s.Discounts, EditFieldCareBy: s.CareBy, EditFieldTrafficSource: s.TrafficSource,
	}
	for _, f := range fields {
		switch {
		case allowed[f]:
		case cur.CurrentShipmentID != nil:
			return fmt.Errorf("%w: %s", ErrLockedByShipment, f)
		default:
			return fmt.Errorf("%w: sửa %s của đơn %s", ErrInvalidTransition, f, cur.Status)
		}
	}
	return nil
}

// editRun là phần đọc thêm và ghi của một lần sửa đã qua kiểm (Edit bước 3–8).
type editRun struct {
	w      Writer
	stock  inventory.Writer
	tx     pgx.Tx
	q      *store.Queries
	cur    Order
	tenant uuid.UUID
	p      editPlan
	a      Actor
	now    time.Time
	// noCoupon: dòng đơn web thuộc chiến dịch cấm mã lúc đặt (theo mã dòng; nil ở đơn không phải web).
	noCoupon map[uuid.UUID]bool
	// sameCoupon: mã trong p là mã cũ của đơn dùng lại (mở lại đơn), không ghi là trường nhân viên đã sửa.
	sameCoupon bool
	// redeemAgain: tiêu lại số điểm đã trả khách lúc hủy (mở lại đơn), theo cài đặt hiện hành.
	redeemAgain bool

	// Kết quả tính (gán lại mỗi lần run).
	sale            map[uuid.UUID]line // dòng mới theo biến thể
	addrComplete    bool
	totals          pricing.Totals
	pending, record bool
	version         int64
	added           map[uuid.UUID]uuid.UUID // biến thể → mã dòng mới vừa chèn
	priceChanges    []PriceChange
}

func (e *editRun) run(ctx context.Context) error {
	e.sale, e.addrComplete, e.pending, e.record = nil, e.cur.AddressComplete, false, false
	e.added = make(map[uuid.UUID]uuid.UUID)
	if err := e.readMore(ctx); err != nil {
		return err
	}
	e.recordPriceChanges()
	if e.p.req.in.KeepPrices && len(e.priceChanges) > 0 {
		return ErrPriceForbidden
	}
	in := e.pricingInput()
	t, err := pricing.Compute(in)
	if err != nil {
		return pricingError(err)
	}
	if err := e.decideApproval(ctx, t); err != nil {
		return err
	}
	e.version = e.cur.Version + 1
	bases, base := e.couponBase(t)
	if in.CouponDiscount, err = e.applyCoupon(ctx, base, bases != nil); err != nil {
		return err
	}
	if in.PointsDiscount, err = e.applyPoints(ctx, goodsAfter(t, in.CouponDiscount)); err != nil {
		return err
	}
	if e.totals, err = priceWith(in, t, bases); err != nil {
		return err
	}
	if err := e.keepReturnedLines(ctx); err != nil {
		return err
	}
	if err := e.writeLines(ctx); err != nil {
		return err
	}
	if err := e.writeOrder(ctx); err != nil {
		return err
	}
	if err := e.applyStock(ctx); err != nil {
		return err
	}
	o := e.cur
	o.Version, o.AddressComplete = e.version, e.addrComplete
	if err := e.w.emit(ctx, e.tx, e.tenant, o, TopicOrderUpdated, e.version); err != nil {
		return err
	}
	if err := e.w.signal(ctx, e.tx, e.tenant, o); err != nil {
		return err
	}
	if !e.pending {
		return nil
	}
	return e.w.applyTransition(ctx, e.tx, &o, state.Status(o.Status), PendingDiscountApproval,
		reasonDiscountOverThreshold, e.a, e.now)
}

// keepReturnedLines: đơn sau sửa (e.totals đã tính) giữ mọi dòng có phiếu trả trỏ tới; dòng có phiếu khách trả chưa hủy
// giữ số lượng không dưới số khách trả và giữ nguyên giá sau giảm của một cái. Không thì ErrReturnNotAllowed: bỏ dòng
// sẽ vỡ khóa ngoại của phiếu, giảm số thì lách được luật chặn trả quá số đã mua, đổi giá thì tiền hoàn trên phiếu sai
// (chủ shop 25/12/2026: muốn sửa thì hủy phiếu trước).
func (e *editRun) keepReturnedLines(ctx context.Context) error {
	if !e.p.has(EditFieldLines) && !e.p.has(EditFieldOrderDiscount) && !e.p.has(EditFieldCouponCode) &&
		!e.p.has(EditFieldPoints) {
		return nil
	}
	rows, err := e.q.ReturnUseOfItems(ctx, e.cur.ID)
	if err != nil {
		return fmt.Errorf("đọc phiếu trả của dòng đơn: %w", err)
	}
	for _, r := range rows {
		i := slices.IndexFunc(e.p.lines, func(l editedLine) bool { return l.item != nil && l.item.ID == r.OrderItemID })
		if i < 0 {
			return fmt.Errorf("%w: bỏ dòng %s có phiếu trả", ErrReturnNotAllowed, r.OrderItemID)
		}
		l := e.p.lines[i]
		if r.Returned > 0 && (l.qty < r.Returned ||
			!sameUnitNet(l.item.NetAmount, int64(l.item.Qty), e.totals.Lines[i].Net, int64(l.qty))) {
			return fmt.Errorf("%w: dòng %s có phiếu khách trả %d", ErrReturnNotAllowed, r.OrderItemID, r.Returned)
		}
	}
	return nil
}

// sameUnitNet: hai dòng (doanh thu net, số lượng qty) có cùng giá sau giảm của một cái (so tích chéo, không chia).
func sameUnitNet(net1, qty1, net2, qty2 int64) bool {
	h1, l1 := bits.Mul64(uint64(net1), uint64(qty2)) //nolint:gosec // tiền, số lượng không âm
	h2, l2 := bits.Mul64(uint64(net2), uint64(qty1)) //nolint:gosec // tiền, số lượng không âm
	return h1 == h2 && l1 == l2
}

// readMore đọc (không khóa) phần cần cho các trường đổi: biến thể của dòng mới, chiến dịch, đơn vị hành chính, nguồn đơn.
func (e *editRun) readMore(ctx context.Context) error {
	if err := e.readLines(ctx); err != nil {
		return err
	}
	if e.p.has(EditFieldShipAddress) {
		a := e.p.addr
		e.addrComplete = a.ProvinceCode != "" && a.WardCode != ""
		if e.addrComplete {
			if err := validateUnits(ctx, e.tx, a); err != nil {
				return err
			}
		} else if e.cur.Status == StatusConfirmed {
			return ErrAddressIncomplete
		}
	}
	if e.p.has(EditFieldTrafficSource) {
		return ActiveSource(ctx, e.tx, *e.p.trafficSource)
	}
	return nil
}

// readLines đọc biến thể của dòng mới và chiến dịch của các dòng nêu chiến dịch (hay tự áp, EditInput.AutoCampaign), ghi giảm
// chiến dịch vào e.p.lines. Chiến dịch nêu đã đổi → *CampaignChangedError.
func (e *editRun) readLines(ctx context.Context) error {
	var fresh []LineInput
	var at []int
	for i, l := range e.p.lines {
		if l.item == nil {
			fresh = append(fresh, LineInput{
				VariantID: l.variant, Quantity: l.qty, LineDiscount: l.discount, UnitPrice: l.price, Campaign: l.claim,
			})
			at = append(at, i)
		}
	}
	var changed []CampaignPrice
	if len(fresh) > 0 {
		ls, err := saleLines(ctx, e.tx, e.cur.SellerID, fresh, catalog.ForStaff)
		if err != nil {
			return err
		}
		if changed, err = applyCampaigns(ctx, e.tx, e.cur.SellerID, fresh, ls, e.p.req.in.AutoCampaign, e.now); err != nil {
			return err
		}
		e.sale = make(map[uuid.UUID]line, len(ls))
		for i, l := range ls {
			e.sale[l.variant.ID] = l
			e.p.lines[at[i]].campaign, e.p.lines[at[i]].discount = l.campaign, l.discount
		}
	}
	more, err := e.claimsOnKept(ctx)
	if err != nil {
		return err
	}
	return campaignChanged(append(changed, more...))
}

// claimsOnKept áp chiến dịch mới nêu cho dòng đang có (bỏ món rồi thêm lại đúng món đó). Chiến dịch tính trên giá niêm yết:
// dòng đang bán giá khác giá niêm yết thì không áp được.
func (e *editRun) claimsOnKept(ctx context.Context) ([]CampaignPrice, error) {
	var ids []uuid.UUID
	for _, l := range e.p.lines {
		if l.item != nil && l.claim != nil {
			ids = append(ids, l.variant)
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	sale, err := catalog.VariantsForSale(ctx, e.tx, e.cur.SellerID, ids, catalog.ForStaff)
	if err != nil {
		return nil, fmt.Errorf("kiểm biến thể: %w", err)
	}
	var changed []CampaignPrice
	for i, l := range e.p.lines {
		if l.item == nil || l.claim == nil {
			continue
		}
		v, ok := sale[l.variant]
		if !ok || v.Price != l.item.UnitPrice {
			changed = append(changed, CampaignPrice{VariantID: l.variant, ListPrice: l.item.UnitPrice})
			continue
		}
		one := []line{{variant: v, qty: l.qty}}
		bad, err := applyCampaigns(ctx, e.tx, e.cur.SellerID, []LineInput{{VariantID: v.ID, Quantity: l.qty, Campaign: l.claim}}, one, false, e.now)
		if err != nil {
			return nil, err
		}
		changed = append(changed, bad...)
		e.p.lines[i].campaign, e.p.lines[i].discount = one[0].campaign, one[0].discount
	}
	return changed, nil
}

// recordPriceChanges ghi các dòng đổi giá bán bằng tay và thêm EditFieldUnitPrice vào các trường đổi (cùng luật khóa với
// EditFieldLines, đã kiểm ở checkEditable).
func (e *editRun) recordPriceChanges() {
	e.priceChanges = nil
	for _, l := range e.p.lines {
		sku, from := "", int64(0)
		if l.item != nil {
			sku, from = l.item.SKU, l.item.UnitPrice
		} else {
			v := e.sale[l.variant].variant
			sku, from = v.SKU, v.Price
		}
		if to := e.unitPrice(l); to != from {
			e.priceChanges = append(e.priceChanges, PriceChange{SKU: sku, From: from, To: to})
		}
	}
	if len(e.priceChanges) > 0 {
		e.p.fields = append(slices.Clone(e.p.fields), EditFieldUnitPrice)
	}
}

// unitPrice là đơn giá của dòng l sau sửa.
func (e *editRun) unitPrice(l editedLine) int64 {
	switch {
	case l.item == nil:
		return e.sale[l.variant].price
	case l.price != nil:
		return *l.price
	}
	return l.item.UnitPrice
}

// pricingInput là đầu vào tính tiền của đơn sau sửa (chưa có mã): Key là chỉ số trong e.p.lines.
func (e *editRun) pricingInput() pricing.Input {
	in := pricing.Input{OrderDiscount: e.p.orderDiscount, ShippingFee: e.p.shippingFee}
	for i, l := range e.p.lines {
		in.Lines = append(in.Lines, pricing.Line{
			Key: i, Qty: int64(l.qty), UnitPrice: e.unitPrice(l), LineDiscount: l.discount,
		})
	}
	return in
}

// decideApproval xét ngưỡng duyệt khi dòng hoặc giảm cấp đơn đổi (t là tiền sau sửa, chưa có mã; Quyết định 9 của
// Task 77, siết ở Task M2-32 theo review độc lập C-02): tỷ lệ giảm tay mới vượt ngưỡng và lớn hơn tỷ lệ cũ, hoặc số tiền
// giảm tay tăng → không cần duyệt (NeedsApproval, luôn thế từ 23/12/2026): ghi người sửa vào cột người duyệt; hai nhánh
// sau (đơn confirmed: ErrDiscountNeedsApproval; đơn new, draft: chờ duyệt) không còn tới được, giữ tới khi thu hẹp. Chỉ
// bỏ qua khi cả tỷ lệ lẫn số tiền giảm tay không tăng.
func (e *editRun) decideApproval(ctx context.Context, t pricing.Totals) error {
	if !e.p.has(EditFieldLines) && !e.p.has(EditFieldOrderDiscount) {
		return nil
	}
	var now, before int64 // giảm chiến dịch sau và trước sửa: không phải giảm tay
	for _, l := range e.p.lines {
		if l.campaign != nil {
			now += l.discount
		}
	}
	for _, it := range e.cur.Items {
		before += it.LineDiscount - it.manualDiscount()
	}
	t = withoutCampaign(t, now)
	was := withoutCampaign(pricing.Totals{
		Subtotal: e.cur.Subtotal, LineDiscountTotal: e.cur.LineDiscountTotal, OrderDiscount: e.cur.OrderDiscount,
	}, before)
	bp, old := pricing.ManualDiscountBP(t), pricing.ManualDiscountBP(was)
	moreMoney := t.LineDiscountTotal+t.OrderDiscount > was.LineDiscountTotal+was.OrderDiscount
	if bp == 0 || (bp <= old && !moreMoney) {
		return nil
	}
	s, err := LoadSettings(ctx, e.tx)
	if err != nil {
		return err
	}
	switch {
	case !overThreshold(t, s):
	case !NeedsApproval(t, s, e.a.CanApproveDiscount):
		e.record = e.a.UserID != uuid.Nil && e.cur.PendingReason != PendingDiscountApproval
	case e.cur.Status == StatusConfirmed:
		return ErrDiscountNeedsApproval
	case e.cur.PendingReason != PendingDiscountApproval:
		e.pending = true
	}
	return nil
}

// couponBase là nền mã của đơn sau sửa (t: tiền sau sửa, chưa có mã) theo couponNet.
func (e *editRun) couponBase(t pricing.Totals) (bases []int64, base int64) {
	return couponNet(t, func(i int) bool { return e.blocksCoupon(e.p.lines[i]) })
}

// blocksCoupon: dòng l sau sửa thuộc chiến dịch cấm mã (đơn web: cờ lúc đặt, noCoupon).
func (e *editRun) blocksCoupon(l editedLine) bool {
	return (l.item != nil && e.noCoupon[l.item.ID]) || (l.campaign != nil && l.campaign.NoCoupon)
}

// hadBlocked: trước sửa, đơn nhân viên có dòng thuộc chiến dịch cấm mã.
func (e *editRun) hadBlocked() bool {
	return slices.ContainsFunc(e.cur.Items, func(it Item) bool { return it.Campaign != nil && it.Campaign.NoCoupon })
}

// noCouponItems đọc các dòng cấm mã của đơn web cur (đã khóa); đơn khác → nil, không đọc.
func noCouponItems(ctx context.Context, q *store.Queries, cur Order) (map[uuid.UUID]bool, error) {
	if cur.Channel != ChannelWeb {
		return nil, nil
	}
	ids, err := q.NoCouponItemIDs(ctx, store.NoCouponItemIDsParams{SellerID: cur.SellerID, OrderID: cur.ID})
	if err != nil {
		return nil, fmt.Errorf("đọc dòng cấm mã của đơn: %w", err)
	}
	m := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		m[id] = true
	}
	return m, nil
}

// applyCoupon đổi lượt mã theo lần sửa (nhóm 10) và trả phần giảm của mã sau sửa (base: nền mã của couponBase; blocked:
// đơn có dòng cấm mã). Giữ mã mà không còn món được áp (blocked, base 0) → gỡ mã, trả lượt, ghi chú đơn (chủ shop
// duyệt 05/12/2026).
func (e *editRun) applyCoupon(ctx context.Context, base int64, blocked bool) (int64, error) {
	oldBase := e.cur.Subtotal - e.cur.LineDiscountTotal - e.cur.OrderDiscount
	switch {
	case e.p.has(EditFieldCouponCode):
		return e.changeCoupon(ctx, base)
	case e.p.coupon != "" && blocked && base == 0:
		if err := promotion.Detach(ctx, e.tx, e.cur.ID); err != nil {
			return 0, fmt.Errorf("gỡ mã không còn món được áp: %w", err)
		}
		if _, err := AddNote(ctx, e.tx, e.cur.SellerID, e.cur.ID,
			"Đã gỡ mã "+e.p.coupon+" vì không còn món được áp mã", e.a, e.now); err != nil {
			return 0, err
		}
		return 0, nil
	case e.p.coupon != "" && (blocked || e.hadBlocked() || base != oldBase):
		// Đơn khôi phục từ giao dịch ngân hàng giữ tiền giảm của mã mà không còn lượt mã đang hiệu lực (ReopenInput.KeepCoupon,
		// chủ shop 30/12/2026): Reprice không thấy lượt sẽ trả 0 và đơn lặng lẽ đắt lên. Giữ số đã ghi, không vượt nền mới.
		holds, err := promotion.HoldsCoupon(ctx, e.tx, e.cur.ID)
		if err != nil {
			return 0, fmt.Errorf("đọc lượt mã của đơn: %w", err)
		}
		if !holds {
			return min(e.cur.CouponDiscount, base), nil
		}
		// Giữ mã đã áp: chỉ tính lại theo tiền (mã tắt, hết hạn sau lúc áp vẫn giữ; Task 433, C-03). Đơn có dòng cấm mã
		// luôn tính lại (oldBase là cả tạm tính, không so được với nền chỉ gồm dòng được áp).
		d, err := promotion.Reprice(ctx, e.tx, e.cur.ID, base)
		if err != nil {
			return 0, fmt.Errorf("tính lại mã giảm giá: %w", err)
		}
		return d, nil
	}
	return e.cur.CouponDiscount, nil
}

// changeCoupon đổi mã của đơn theo lần sửa (bỏ mã cũ nếu có, áp mã mới trên nền base) và trả phần giảm của mã mới.
func (e *editRun) changeCoupon(ctx context.Context, base int64) (int64, error) {
	// Đổi mã chạm hai dòng mã: khóa cả hai theo id tăng dần trước Detach, Redeem (cùng thứ tự với ExpireDrafts).
	if err := promotion.LockCoupons(ctx, e.tx, []string{e.p.coupon, *e.p.req.coupon}); err != nil {
		return 0, fmt.Errorf("khóa mã cũ và mã mới: %w", err)
	}
	if e.p.coupon != "" {
		if err := promotion.Detach(ctx, e.tx, e.cur.ID); err != nil {
			return 0, fmt.Errorf("bỏ mã giảm giá: %w", err)
		}
	}
	code := *e.p.req.coupon
	if code == "" {
		return 0, nil
	}
	eval, err := e.evalInput(ctx, base)
	if err != nil {
		return 0, err
	}
	r, err := promotion.Writer{Events: e.w.Events, Queue: e.w.Queue}.Redeem(ctx, e.tx, code,
		promotion.OrderRef{TenantID: e.tenant, ID: e.cur.ID, Version: e.version}, eval)
	if err != nil {
		return 0, fmt.Errorf("dùng mã giảm giá: %w", err)
	}
	return r.Discount, nil
}

// evalInput là phần của đơn sau sửa mà luật mã cần khi áp mã mới (SĐT người nhận, khách gốc hiện tại; mã gắn SĐT còn
// khớp khi SĐT đó là danh tính của nhóm khách — promotion kiểm, cùng luật với lúc tạo đơn, Task 433).
func (e *editRun) evalInput(ctx context.Context, base int64) (promotion.EvalInput, error) {
	root, err := customer.RootOf(ctx, e.tx, e.cur.CustomerID)
	if err != nil {
		return promotion.EvalInput{}, fmt.Errorf("khách gốc của đơn: %w", err)
	}
	return promotion.EvalInput{
		Base: base, Channel: e.cur.Channel, CustomerID: e.cur.CustomerID, CustomerRootID: root, Phone: e.p.addr.Phone,
		SellerID: e.cur.SellerID, Now: e.now,
	}, nil
}

// writeLines sửa dòng giữ nguyên và chèn dòng mới (nối sau position lớn nhất hiện có, kể cả dòng sắp xóa) khi tiền
// dòng có thể đổi.
func (e *editRun) writeLines(ctx context.Context) error {
	if !e.p.has(EditFieldLines) && !e.p.has(EditFieldOrderDiscount) && !e.p.has(EditFieldCouponCode) &&
		e.totals.CouponDiscount == e.cur.CouponDiscount && e.totals.PointsDiscount == e.cur.PointsDiscount {
		return nil
	}
	upd := store.UpdateEditedItemsParams{Now: e.now, SellerID: e.cur.SellerID, OrderID: e.cur.ID}
	var pos int32
	for _, it := range e.cur.Items {
		pos = max(pos, it.Position)
	}
	for i, l := range e.p.lines {
		lt := e.totals.Lines[i]
		if l.item != nil {
			upd.Ids = append(upd.Ids, l.item.ID)
			upd.Quantities = append(upd.Quantities, l.qty)
			upd.LineDiscounts = append(upd.LineDiscounts, l.discount)
			upd.UnitPrices = append(upd.UnitPrices, e.unitPrice(l))
			upd.Allocated, upd.Net = append(upd.Allocated, lt.Allocated), append(upd.Net, lt.Net)
			continue
		}
		id, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("sinh mã dòng đơn: %w", err)
		}
		pos++
		v := e.sale[l.variant].variant
		if err := e.q.InsertOrderItem(ctx, store.InsertOrderItemParams{
			ID: id, SellerID: e.cur.SellerID, OrderID: e.cur.ID, Position: pos, VariantID: v.ID, SkuSnapshot: v.SKU,
			NameSnapshot: v.Name, Quantity: l.qty, UnitPrice: e.unitPrice(l), LineDiscount: l.discount,
			AllocatedOrderDiscount: lt.Allocated, NetAmount: lt.Net,
		}); err != nil {
			return fmt.Errorf("ghi dòng đơn mới: %w", err)
		}
		e.added[l.variant] = id
	}
	if err := e.writeCampaigns(ctx); err != nil || len(upd.Ids) == 0 {
		return err
	}
	n, err := e.q.UpdateEditedItems(ctx, upd)
	if err != nil {
		return fmt.Errorf("sửa dòng đơn: %w", err)
	}
	if n != int64(len(upd.Ids)) {
		return fmt.Errorf("%w: sửa %d/%d dòng đơn", ErrVersionConflict, n, len(upd.Ids)) // đã khóa: không xảy ra
	}
	return nil
}

// writeCampaigns ghi hay xóa dấu chiến dịch của các dòng có dấu đổi (dòng mới vừa chèn, dòng đổi số lượng, dòng mất dấu).
func (e *editRun) writeCampaigns(ctx context.Context) error {
	for _, l := range e.p.lines {
		var before *ItemCampaign
		same := false
		if l.item != nil {
			before, same = l.item.Campaign, l.qty == l.item.Qty
		}
		if l.campaign == before && (same || before == nil) {
			continue
		}
		if err := writeCampaign(ctx, e.q, e.cur.SellerID, e.cur.ID, l.variant, l.campaign, l.qty); err != nil {
			return err
		}
	}
	return nil
}

// writeOrder ghi đơn sau sửa khi version còn khớp (đơn đã khóa: không khớp là lỗi lập trình, vẫn trả
// ErrVersionConflict để lùi).
func (e *editRun) writeOrder(ctx context.Context) error {
	t := e.totals
	edited := e.p.fields
	if e.sameCoupon {
		edited = slices.DeleteFunc(slices.Clone(edited), func(f string) bool { return f == EditFieldCouponCode })
	}
	prm := store.UpdateOrderEditParams{
		SetAddress: e.p.has(EditFieldShipAddress), AddressComplete: e.addrComplete, Subtotal: t.Subtotal,
		LineDiscountTotal: t.LineDiscountTotal, OrderDiscount: t.OrderDiscount, CouponDiscount: t.CouponDiscount,
		PointsRedeemed: int32(e.p.points), //nolint:gosec // validPoints: ≤ promotion.MaxRedeemPoints
		PointsDiscount: t.PointsDiscount,
		DiscountTotal:  t.DiscountTotal, ShippingFeeCharged: t.ShippingFee, GrandTotal: t.GrandTotal,
		CarrierNote: e.p.carrierNote, CareBy: db.NullUUID(e.p.careBy), TrafficSourceID: db.NullUUID(e.p.trafficSource),
		RecordApproval: e.record, ApprovedBy: e.a.id(), Now: e.now, SellerID: e.cur.SellerID, ID: e.cur.ID,
		Version: e.cur.Version, PaymentStatus: editedPaymentStatus(e.cur, t.GrandTotal), FieldsEdited: edited,
	}
	if prm.SetAddress {
		var err error
		if prm.NewAddress, err = json.Marshal(e.p.addr); err != nil {
			return fmt.Errorf("ghi địa chỉ giao: %w", err)
		}
		phone, reversed := normalizedShipPhone(e.p.addr.Phone)
		prm.ShipPhone, prm.ShipPhoneReversed = string(phone), reversed
	}
	v, err := e.q.UpdateOrderEdit(ctx, prm)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrVersionConflict
	}
	if err != nil {
		return fmt.Errorf("ghi đơn sau sửa: %w", err)
	}
	e.version = v
	return nil
}

// editedPaymentStatus là trạng thái thanh toán của đơn cur sau khi tổng đơn thành grand: tổng không đổi hoặc đã hoàn
// tiền (refunded, M3) → giữ; còn lại theo luật của ApplyPaymentTotals (unpaid khi chưa trả, paid khi đã trả đủ, partial).
func editedPaymentStatus(cur Order, grand int64) string {
	switch {
	case grand == cur.GrandTotal || cur.PaymentStatus == "refunded":
		return cur.PaymentStatus
	case cur.PrepaidTotal == 0:
		return PaymentUnpaid
	case cur.PrepaidTotal >= grand:
		return PaymentPaid
	}
	return PaymentPartial
}

// stockChange là việc giữ hàng của một biến thể bị chạm: nhả dòng bị bỏ, đổi số lượng dòng giữ nguyên, giữ dòng mới.
type stockChange struct {
	variant, item uuid.UUID
	qty           int32
	kind          int
}

const (
	stockRelease = iota
	stockResize
	stockReserve
)

// applyStock đổi giữ hàng (nhóm 11) theo variant_id tăng dần trên mọi biến thể bị chạm (mỗi lần gọi inventory khóa
// đúng một số dư), rồi xóa dòng bị bỏ (giữ hàng của chúng đã nhả).
func (e *editRun) applyStock(ctx context.Context) error {
	var cs []stockChange
	for _, it := range e.p.removed {
		cs = append(cs, stockChange{variant: it.VariantID, item: it.ID, kind: stockRelease})
	}
	for _, l := range e.p.lines {
		switch {
		case l.item == nil:
			cs = append(cs, stockChange{variant: l.variant, item: e.added[l.variant], qty: l.qty, kind: stockReserve})
		case l.qty != l.item.Qty:
			cs = append(cs, stockChange{variant: l.variant, item: l.item.ID, qty: l.qty, kind: stockResize})
		}
	}
	slices.SortFunc(cs, func(x, y stockChange) int { return bytes.Compare(x.variant[:], y.variant[:]) })
	a := inventory.Actor{Type: e.a.stockKind(), ID: e.a.UserID}
	step := "edit_v" + strconv.FormatInt(e.version, 10)
	for _, c := range cs {
		var err error
		switch c.kind {
		case stockRelease:
			err = e.stock.ReleaseHeldByItems(ctx, e.tx, []uuid.UUID{c.item}, releaseOrderEdited, a)
		case stockResize:
			err = e.stock.ResizeHeld(ctx, e.tx, c.item, c.qty, step, a)
		default:
			_, err = e.stock.Reserve(ctx, e.tx, []inventory.ReserveLine{{
				OrderItemID: c.item, VariantID: c.variant, WarehouseID: e.cur.WarehouseID, Qty: c.qty,
				AllowNegative: e.cur.staffMade(),
			}}, a)
		}
		if ie, ok := errors.AsType[*inventory.InsufficientError](err); ok {
			return &OutOfStockError{VariantID: ie.VariantID, Available: ie.Available}
		}
		if err != nil {
			return fmt.Errorf("đổi giữ hàng khi sửa đơn: %w", err)
		}
	}
	if len(e.p.removed) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, len(e.p.removed))
	for i, it := range e.p.removed {
		ids[i] = it.ID
	}
	n, err := e.q.DeleteOrderItems(ctx, store.DeleteOrderItemsParams{SellerID: e.cur.SellerID, OrderID: e.cur.ID, Ids: ids})
	if err != nil {
		return fmt.Errorf("xóa dòng đơn bị bỏ: %w", err)
	}
	if n != int64(len(ids)) {
		return fmt.Errorf("%w: xóa %d/%d dòng đơn", ErrVersionConflict, n, len(ids)) // đã khóa: không xảy ra
	}
	return nil
}

// checkFlashLinesKept: đơn có dòng flash sale không sửa được dòng (kế hoạch M5 Task 202): số đơn vị suất, claims của
// khách gắn đúng số lượng dòng flash; đổi số lượng hay xóa dòng làm lệch và chặn đường nhả suất → ErrInvalidTransition.
func checkFlashLinesKept(ctx context.Context, q *store.Queries, cur Order, fields []string) error {
	if !slices.Contains(fields, EditFieldLines) {
		return nil
	}
	rows, err := q.FlashLinesOfOrder(ctx, store.FlashLinesOfOrderParams{SellerID: cur.SellerID, OrderID: cur.ID})
	if err != nil {
		return fmt.Errorf("đọc dòng flash của đơn: %w", err)
	}
	if len(rows) > 0 {
		return fmt.Errorf("%w: đơn flash sale không sửa dòng", ErrInvalidTransition)
	}
	return nil
}
