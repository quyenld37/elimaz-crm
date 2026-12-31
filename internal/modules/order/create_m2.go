package order

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Ý định lúc tạo đơn (05 mục 2). Rỗng là yêu cầu kiểu M1 (lớp bọc CreateManual, thân createOrder không intent): tạo
// thẳng confirmed với luật địa chỉ của M1.
const (
	IntentDraft     = "draft"
	IntentNew       = "new"
	IntentConfirmed = "confirmed"
)

// Loại đơn được tạo bằng Create (CHECK của ord.orders.order_type; customer_return do luồng trả hàng tạo).
const (
	OrderTypeShip     = "ship"
	OrderTypeExchange = "exchange"
	// OrderTypeCustomerReturn: đơn trả hàng sinh từ phiếu khách trả (ADR-52, return_order.go); không tạo bằng Create.
	OrderTypeCustomerReturn = "customer_return"
)

// WarningPhoneBelongsToOtherCustomer là cảnh báo khi SĐT nhân viên đánh dấu là của khách đang thuộc nhóm khách khác (RefID là gốc
// nhóm đó, DH13); đơn vẫn tạo, không tự gộp.
const WarningPhoneBelongsToOtherCustomer = "phone_belongs_to_other_customer"

const (
	maxCouponCodeRunes    = 64
	maxCarrierNoteRunes   = 500
	maxExternalRefRunes   = 120
	maxUnitCodeRunes      = 16
	maxReferralKeys       = 20
	maxReferralValueRunes = 200
	externalRefKey        = "orders_external_ref_key"
)

// LiveRefPrefix là phần đầu ExternalRef của đơn chốt từ comment live (conversation tạo): giá theo live, không sửa tay.
const LiveRefPrefix = "fb_comment:"

// LineInput là một dòng đơn nhập: biến thể, số lượng (> 0, int32 như inventory.ReserveLine), giảm giá dòng (đồng),
// UnitPrice là giá bán nhân viên gõ (nil: giá hiện hành của biến thể), chỉ ở đơn được sửa giá (staffOrder). Campaign: giá
// theo chiến dịch nhân viên đang thấy (KM-5), không có ở đơn web, đơn đổi hàng.
type LineInput struct {
	VariantID    uuid.UUID
	Quantity     int32
	LineDiscount int64
	UnitPrice    *int64
	Campaign     *CampaignClaim
}

// PriceChange là một dòng có giá bán gõ tay khác giá trước đó (tạo đơn, dòng mới: giá của biến thể; dòng đang có: giá
// đang lưu). Bên gọi ghi vào audit.
type PriceChange struct {
	SKU  string `json:"sku"`
	From int64  `json:"from"`
	To   int64  `json:"to"`
}

// staffOrder: đơn kênh channel, mã ngoài externalRef là đơn nhân viên lên: được gõ giá bán, được vượt tồn
// (docs/yeu-cau/ban-am.md). Đơn web (kể cả flash sale) và đơn chốt live theo giá máy chủ, hết hàng thì chặn.
func staffOrder(channel, externalRef string) bool {
	return channel != ChannelWeb && !strings.HasPrefix(externalRef, LiveRefPrefix)
}

// staffMade là staffOrder của đơn đã có.
func (o Order) staffMade() bool {
	ref := ""
	if o.ExternalRef != nil {
		ref = *o.ExternalRef
	}
	return staffOrder(o.Channel, ref)
}

func validUnitPrice(p *int64) bool { return p == nil || money(*p) }

func samePrice(a, b *int64) bool { return a == b || (a != nil && b != nil && *a == *b) }

// CreateInput là một lần tạo đơn (kế hoạch M2, Task M2-16). SellerID rỗng → catalog.DefaultSeller; WarehouseID rỗng →
// inventory.DefaultWarehouse; Channel rỗng → manual; OrderType rỗng → ship. ShipAddress nil chỉ được với ý định
// draft, new. CouponCode (Task M2-17): rỗng là không dùng mã; cắt khoảng trắng hai đầu, không phân biệt hoa thường.
type CreateInput struct {
	IdempotencyKey                   uuid.UUID
	SellerID, WarehouseID            uuid.UUID
	Channel, ExternalRef             string
	TrafficSourceID                  *uuid.UUID
	Customer                         customer.OrderCustomerInput
	ShipAddress                      *ShipAddress
	Lines                            []LineInput
	OrderDiscount                    int64
	CouponCode                       string
	PointsRedeemed                   int // số điểm khách tiêu (TD-5); 0: không tiêu
	ShippingFee                      int64
	Intent                           string
	CarrierNote                      string
	CareBy                           *uuid.UUID
	ConversationID, ChannelAccountID *uuid.UUID
	ReferralRef                      json.RawMessage
	OrderType                        string
	ReplacedReturnID                 *uuid.UUID
	// AllowInactiveSource (Task 268): nhận nguồn đơn đã tắt. Chỉ việc nhập bảng tính dự phòng đặt (nguồn hệ thống
	// "fallback" bị nhân viên tắt không làm hỏng cả lô, D4-1); mọi đường khác để false.
	AllowInactiveSource bool
	// KeepPrices: người lên đơn không được gõ giá bán — đơn giá mọi dòng phải đúng giá hiện hành của biến thể (sai →
	// ErrPriceForbidden).
	KeepPrices bool
	// AutoCampaign: dòng không nêu chiến dịch, không gõ giá, không giảm tay được tự áp chiến dịch đang chạy (chốt live: không
	// có người xem giá).
	AutoCampaign bool

	// counter: hóa đơn tại quầy, chỉ CreateStoreSale đặt (không xuất nên form lên đơn không tạo được đơn kênh store).
	counter bool
}

// Warning là cảnh báo kèm đơn vừa tạo (đơn vẫn tạo): Code (WarningPhoneBelongsToOtherCustomer, possible_duplicate) và
// mã liên quan.
type Warning struct {
	Code  string
	RefID uuid.UUID
}

// CreateResult là kết quả Create: đơn đủ dòng như Get, cảnh báo, Replayed khi khóa nghiệp vụ đã có đơn cùng nội dung
// (trả đơn đó, không ghi gì). PriceChanges: các dòng bán khác giá của biến thể (rỗng khi Replayed).
type CreateResult struct {
	Order        Order
	Warnings     []Warning
	Replayed     bool
	PriceChanges []PriceChange
}

// Create tạo đơn trong tx của bên gọi (04 mục 3 quy tắc 3: một transaction; mọi lỗi → bên gọi lùi cả transaction, không
// còn khách mới, đơn, giữ hàng nào). Thứ tự (ADR-46: khách nhóm 5 → đơn nhóm 7 → tồn nhóm 11; đọc không khóa đi trước):
//
//  1. Kiểm đầu vào không cần database (ErrInvalidInput), gộp dòng cùng biến thể, chọn người bán, kho mặc định.
//  2. Khóa nghiệp vụ đã có đơn: cùng nội dung (mã băm, fingerprint) → trả đơn đó, Replayed; khác → ErrDuplicateOrder.
//  3. Nguồn đơn đang bật (ErrTrafficSourceInactive); biến thể bán được của người bán (ErrNotForSale, ErrMixedSellers,
//     ErrVariantNotFound), đơn giá hiện hành; tiền bằng pricing.Compute (ErrLineDiscountExceeds,
//     ErrOrderDiscountExceeds, ErrTotalOverflow); địa chỉ (customer.ValidateUnits khi đủ tỉnh, xã); ý định confirmed cần
//     địa chỉ đủ (ErrAddressIncomplete).
//     Ngưỡng giảm giá (decideApproval): giảm tay vượt ngưỡng → ghi người tạo vào discount_approved_by; không đơn nào
//     phải chờ duyệt (NeedsApproval luôn false từ 23/12/2026).
//  4. customer.Writer.FindOrCreateForOrder; đã chọn khách mà SĐT thuộc nhóm khác → WarningPhoneBelongsToOtherCustomer.
//     Hồ sơ chưa có địa chỉ nào thì nhận địa chỉ giao của đơn (customerOf).
//  5. Chèn đơn (mã từ nextCode, cod_amount = grand_total; nháp hạn now + DraftTTL), dòng theo thứ tự nhập.
//  6. Có CouponCode: promotion.Writer.Redeem (nhóm 10; bị từ chối → *promotion.RejectError, bên gọi lùi cả lần tạo); có
//     PointsRedeemed: promotion.SetOrderRedeem sau mã, vì trần tính trên tiền sau mã. Tính lại tiền, ghi tổng đơn và phần
//     chia về dòng (applyDiscounts).
//  7. Giữ hàng (inventory.Writer.Reserve, theo variant_id tăng dần; thiếu → *OutOfStockError, trừ đơn nhân viên lên:
//     staffOrder, được vượt tồn; hóa đơn quầy không được vượt).
//  8. recordCreated: lịch sử, sự kiện order.created (+ order.confirmed), báo hiệu.
//
// Audit do bên gọi ghi bằng Order.AuditFields (order không nhập identity). Không giữ trạng thái giữa các lần chạy lại.
func (w Writer) Create(ctx context.Context, tx pgx.Tx, in CreateInput, a Actor, now time.Time) (CreateResult, error) {
	return w.create(ctx, tx, in, nil, a, now)
}

// webPricing là phần riêng của đơn web (CreateFromWeb) khi tạo đơn; nil ở mọi đơn khác. Giảm dòng của đơn web là giảm
// chiến dịch CRM tự tính (QĐ33), không phải giảm tay: không xét ngưỡng duyệt giảm tay. noCoupon là các biến thể thuộc
// chiến dịch cấm mã (QĐ29): không vào nền mã, không nhận phần chia mã (couponBases, như QuoteWeb). website là website của
// khóa kết nối, ghi lên đơn (WS-3); không nằm ở CreateInput để đơn nhân viên lập không nêu được.
type webPricing struct {
	noCoupon map[uuid.UUID]bool
	website  uuid.UUID
}

// create là thân của Create; web khác nil cho đơn web (CreateInput của đơn web không có giảm tay cấp đơn).
func (w Writer) create(ctx context.Context, tx pgx.Tx, in CreateInput, web *webPricing, a Actor, now time.Time,
) (CreateResult, error) {
	stock, err := w.stock()
	if err != nil {
		return CreateResult{}, err
	}
	now = now.UTC()
	p, err := prepare(in)
	if err != nil {
		return CreateResult{}, err
	}
	if web != nil && in.OrderDiscount != 0 {
		return CreateResult{}, fmt.Errorf("%w: đơn web không có giảm cấp đơn", ErrInvalidInput)
	}
	p.web = web
	if err := p.resolveDefaults(ctx, tx); err != nil {
		return CreateResult{}, err
	}
	if res, found, err := replay(ctx, tx, p); found || err != nil {
		return res, err
	}
	d, err := p.draft(ctx, tx, a, now)
	if err != nil {
		return CreateResult{}, err
	}
	cust, err := w.customerOf(ctx, tx, p, a, now)
	if err != nil {
		return CreateResult{}, err
	}
	var warnings []Warning
	if cust.PhoneConflictWith != nil {
		warnings = append(warnings, Warning{Code: WarningPhoneBelongsToOtherCustomer, RefID: *cust.PhoneConflictWith})
	}
	id, itemIDs, reserve, err := insertOrder(ctx, tx, p, d, cust.CustomerID, a, now)
	if err != nil {
		return CreateResult{}, err
	}
	if p.coupon != "" || in.PointsRedeemed > 0 {
		if err := w.applyDiscounts(ctx, tx, p, d, cust, id, itemIDs, a, now); err != nil {
			return CreateResult{}, err
		}
	}
	if _, err := stock.Reserve(ctx, tx, reserve, inventory.Actor{Type: a.stockKind(), ID: a.UserID}); err != nil {
		if ie, ok := errors.AsType[*inventory.InsufficientError](err); ok {
			return CreateResult{}, &OutOfStockError{VariantID: ie.VariantID, Available: ie.Available}
		}
		return CreateResult{}, fmt.Errorf("giữ hàng: %w", err)
	}
	o, err := Get(ctx, tx, p.seller, id)
	if err != nil {
		return CreateResult{}, err
	}
	if err := w.recordCreated(ctx, tx, o, a, now); err != nil {
		return CreateResult{}, err
	}
	return CreateResult{Order: o, Warnings: warnings, PriceChanges: priceChanges(d.lines)}, nil
}

// customerOf tìm hoặc tạo khách của đơn (khóa hồ sơ và gốc), rồi lưu địa chỉ giao vào hồ sơ chưa có địa chỉ nào (chủ shop
// 28/12/2026). Địa chỉ thiếu tỉnh, xã thì không lưu. Đơn website không lưu: khách tự khai SĐT, chưa chắc là chủ hồ sơ.
func (w Writer) customerOf(ctx context.Context, tx pgx.Tx, p prepared, a Actor, now time.Time) (customer.OrderCustomer, error) {
	cw := customer.Writer{Events: w.Events, Queue: w.Queue, Realtime: w.Realtime}
	actor := customer.Actor{Type: a.Type, ID: a.UserID}
	c, err := cw.FindOrCreateForOrder(ctx, tx, p.customerInput(), actor, now)
	if err != nil {
		return customer.OrderCustomer{}, fmt.Errorf("khách của đơn: %w", err)
	}
	if !p.unitsComplete || p.channel == ChannelWeb {
		return c, nil
	}
	if err := cw.SaveFirstAddress(ctx, tx, c.CustomerID, customer.AddressInput{
		Name: p.addr.Name, Phone: string(p.addr.Phone), Line: string(p.addr.Line),
		ProvinceCode: p.addr.ProvinceCode, WardCode: p.addr.WardCode, OldWardCode: p.addr.OldWardCode,
	}, actor, now); err != nil {
		return customer.OrderCustomer{}, fmt.Errorf("lưu địa chỉ vào hồ sơ khách: %w", err)
	}
	return c, nil
}

// prepared là đầu vào đã kiểm, chuẩn hóa (dòng đã gộp, địa chỉ đã cắt khoảng trắng, mặc định đã chọn).
type prepared struct {
	in             CreateInput
	coupon         string
	seller, wh     uuid.UUID
	lines          []LineInput
	addr           *ShipAddress
	status         string
	channel, oType string
	unitsComplete  bool
	web            *webPricing
}

// prepare kiểm phần đầu vào không cần database.
func prepare(in CreateInput) (prepared, error) {
	p := prepared{in: in, wh: in.WarehouseID, seller: in.SellerID, channel: in.Channel, oType: in.OrderType}
	if p.channel == "" {
		p.channel = ChannelManual
	}
	if p.oType == "" {
		p.oType = OrderTypeShip
	}
	if in.IdempotencyKey == uuid.Nil || len(in.Lines) == 0 || len(in.Lines) > maxItems ||
		!money(in.ShippingFee) || !money(in.OrderDiscount) || !validPoints(in.PointsRedeemed) ||
		!channelAllowed(p.channel, in.counter) ||
		!slices.Contains([]string{OrderTypeShip, OrderTypeExchange}, p.oType) ||
		!optText(in.CarrierNote, maxCarrierNoteRunes) || !optText(in.ExternalRef, maxExternalRefRunes) ||
		!validReferral(in.ReferralRef) {
		return prepared{}, ErrInvalidInput
	}
	if in.CouponCode != "" {
		if p.coupon = strings.TrimSpace(in.CouponCode); !validText(p.coupon, maxCouponCodeRunes) {
			return prepared{}, fmt.Errorf("%w: mã giảm giá", ErrInvalidInput)
		}
	}
	if err := checkLines(in.Lines, staffOrder(p.channel, in.ExternalRef), p.channel != ChannelWeb && p.oType == OrderTypeShip); err != nil {
		return prepared{}, err
	}
	var err error
	if p.lines, err = mergeLines(in.Lines); err != nil {
		return prepared{}, err
	}
	switch in.Intent {
	case IntentDraft, IntentNew:
		p.status = in.Intent
	case IntentConfirmed, "":
		p.status = StatusConfirmed
	default:
		return prepared{}, ErrInvalidInput
	}
	if in.counter { // khách cầm hàng về: không có địa chỉ giao
		return p, nil
	}
	if in.ShipAddress == nil {
		switch in.Intent {
		case "":
			return prepared{}, fmt.Errorf("%w: đơn kiểu M1 cần địa chỉ giao", ErrInvalidInput)
		case IntentConfirmed:
			return prepared{}, ErrAddressIncomplete
		}
		return p, nil
	}
	if p.addr, err = cleanAddress(*in.ShipAddress); err != nil {
		return prepared{}, err
	}
	p.unitsComplete = p.addr.ProvinceCode != "" && p.addr.WardCode != ""
	if in.Intent == IntentConfirmed && !p.unitsComplete {
		return prepared{}, ErrAddressIncomplete
	}
	return p, nil
}

// channelAllowed: kênh nhân viên và website tạo được; kênh store chỉ khi counter (CreateStoreSale).
func channelAllowed(channel string, counter bool) bool {
	if counter {
		return channel == ChannelStore
	}
	return slices.Contains([]string{ChannelManual, ChannelFacebook, ChannelZalo, ChannelWeb}, channel)
}

// checkLines kiểm từng dòng đơn nhập; editable: đơn được gõ giá bán; campaigns: dòng được nêu chiến dịch.
func checkLines(lines []LineInput, editable, campaigns bool) error {
	for _, l := range lines {
		if l.VariantID == uuid.Nil || l.Quantity <= 0 || !money(l.LineDiscount) || !validUnitPrice(l.UnitPrice) {
			return ErrInvalidInput
		}
		if l.UnitPrice != nil && !editable {
			return fmt.Errorf("%w: đơn không được sửa giá bán", ErrInvalidInput)
		}
		if !validClaim(l.Campaign, l.UnitPrice, l.LineDiscount) || (l.Campaign != nil && !campaigns) {
			return fmt.Errorf("%w: chiến dịch của dòng đơn", ErrInvalidInput)
		}
	}
	return nil
}

// cleanAddress kiểm địa chỉ giao theo luật M1 (tên, SĐT, số nhà) và độ dài mã tỉnh, xã; trả bản đã cắt khoảng trắng.
func cleanAddress(in ShipAddress) (*ShipAddress, error) {
	a := ShipAddress{
		Name:         strings.TrimSpace(in.Name),
		Phone:        logging.Phone(strings.TrimSpace(string(in.Phone))),
		Line:         logging.Address(strings.TrimSpace(string(in.Line))),
		ProvinceCode: strings.TrimSpace(in.ProvinceCode),
		WardCode:     strings.TrimSpace(in.WardCode),
		OldWardCode:  strings.TrimSpace(in.OldWardCode),
	}
	if !validText(a.Name, maxNameRunes) || !validText(string(a.Line), maxLineRunes) ||
		!phoneRe.MatchString(string(a.Phone)) || !optText(a.ProvinceCode, maxUnitCodeRunes) ||
		!optText(a.WardCode, maxUnitCodeRunes) || !optText(a.OldWardCode, maxUnitCodeRunes) ||
		(a.OldWardCode != "" && (a.ProvinceCode == "" || a.WardCode == "")) {
		return nil, ErrInvalidInput
	}
	return &a, nil
}

func money(v int64) bool { return v >= 0 && v <= maxMoney }

func validPoints(n int) bool { return n >= 0 && n <= promotion.MaxRedeemPoints }

// optText: rỗng, hoặc chữ hợp lệ không quá limit ký tự.
func optText(s string, limit int) bool { return s == "" || validText(s, limit) }

// validReferral: rỗng, hoặc đối tượng JSON tối đa 20 khóa, mỗi giá trị là chuỗi tối đa 200 ký tự (hợp đồng).
func validReferral(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return true
	}
	var m map[string]string
	if err := json.Unmarshal(raw, &m); err != nil || m == nil || len(m) > maxReferralKeys {
		return false
	}
	for _, v := range m {
		if utf8.RuneCountInString(v) > maxReferralValueRunes || !utf8.ValidString(v) {
			return false
		}
	}
	return true
}

// resolveDefaults chọn người bán mặc định và kho chính khi đầu vào bỏ trống (chỉ đọc).
func (p *prepared) resolveDefaults(ctx context.Context, tx pgx.Tx) error {
	var err error
	if p.seller == uuid.Nil {
		if p.seller, err = catalog.DefaultSeller(ctx, tx); err != nil {
			return fmt.Errorf("người bán của đơn: %w", err)
		}
	}
	if p.wh == uuid.Nil {
		if p.wh, err = inventory.DefaultWarehouse(ctx, tx); err != nil {
			return fmt.Errorf("chọn kho giữ hàng: %w", err)
		}
	}
	return nil
}

// customerInput là đầu vào tìm-hoặc-tạo khách: SĐT khách vắng mà nhân viên đánh dấu SĐT người nhận là của khách thì
// dùng SĐT người nhận (DH12: không đánh dấu thì SĐT người nhận không thành số của khách).
func (p prepared) customerInput() customer.OrderCustomerInput {
	c := p.in.Customer
	if c.Phone == "" && c.PhoneIsCustomers && p.addr != nil {
		c.Phone = string(p.addr.Phone)
	}
	return c
}

// fingerprint là mã băm nội dung của một lần tạo đơn (QĐ1 của Task 73): phần đầu vào còn đọc lại được từ đơn đã lưu.
// Khách chỉ tính khi đầu vào chọn khách có sẵn (khách mới được tạo trong chính lần đó). Coupon là mã giảm giá viết hoa
// (mã không phân biệt hoa thường; đơn đã lưu: promotion.OrderCouponCode — lượt đang hiệu lực, hay lượt đã trả khi đơn
// hủy, Task M2-21). Giá bán gõ tay không nằm trong mã băm (đơn đã lưu không biết giá là gõ tay hay của biến thể): replay
// so riêng (samePrices).
type fingerprint struct {
	Coupon                                  string
	Seller, Warehouse                       uuid.UUID
	Channel, ExternalRef, CarrierNote, Type string
	TrafficSource, Customer, CareBy         *uuid.UUID
	Conversation, ChannelAccount, Replaced  *uuid.UUID
	Lines                                   []LineInput
	ShippingFee, OrderDiscount              int64
	Points                                  int
	Address                                 ShipAddress
}

func (f fingerprint) sum() []byte {
	b, _ := json.Marshal(f) //nolint:errchkjson // chỉ chuỗi, số, uuid
	s := sha256.Sum256(b)
	return s[:]
}

// fingerprintOf: mã băm của đầu vào đã chuẩn hóa.
func (p prepared) fingerprint() []byte {
	f := fingerprint{
		Seller: p.seller, Warehouse: p.wh, Channel: p.channel, ExternalRef: p.in.ExternalRef,
		CarrierNote: p.in.CarrierNote, Type: p.oType, TrafficSource: p.in.TrafficSourceID, Customer: p.in.Customer.CustomerID,
		CareBy: p.in.CareBy, Conversation: p.in.ConversationID, ChannelAccount: p.in.ChannelAccountID,
		Replaced: p.in.ReplacedReturnID, ShippingFee: p.in.ShippingFee, OrderDiscount: p.in.OrderDiscount,
		Coupon: strings.ToUpper(p.coupon), Points: p.in.PointsRedeemed,
	}
	f.Lines = slices.Clone(p.lines)
	for i := range f.Lines {
		f.Lines[i].UnitPrice = nil
	}
	if p.addr != nil {
		f.Address = *p.addr
	}
	return f.sum()
}

// storedFingerprint: mã băm của đơn đã lưu o (mã giảm giá đang dùng coupon), so được với prepared.fingerprint của đầu
// vào withCustomer (auto: CreateInput.AutoCampaign). Dòng của o đã có chiến dịch (attachCampaigns).
func storedFingerprint(o Order, coupon string, withCustomer, auto bool) []byte {
	f := fingerprint{
		Coupon: strings.ToUpper(coupon),
		Seller: o.SellerID, Warehouse: o.WarehouseID, Channel: o.Channel, CarrierNote: o.CarrierNote, Type: o.OrderType,
		TrafficSource: o.TrafficSourceID, CareBy: o.CareBy, Conversation: o.ConversationID,
		ChannelAccount: o.ChannelAccountID, Replaced: o.ReplacedReturnID, ShippingFee: o.ShippingFee,
		OrderDiscount: o.OrderDiscount, Points: o.PointsRedeemed, Address: o.ShipAddress,
	}
	if o.ExternalRef != nil {
		f.ExternalRef = *o.ExternalRef
	}
	if withCustomer {
		f.Customer = &o.CustomerID
	}
	for _, it := range o.Items {
		f.Lines = append(f.Lines, it.asInput(auto))
	}
	return f.sum()
}

// samePrices: mọi dòng gõ giá của p có đúng đơn giá đã lưu ở đơn o (một biến thể một dòng).
func (p prepared) samePrices(o Order) bool {
	stored := make(map[uuid.UUID]int64, len(o.Items))
	for _, it := range o.Items {
		stored[it.VariantID] = it.UnitPrice
	}
	for _, l := range p.lines {
		if l.UnitPrice != nil && stored[l.VariantID] != *l.UnitPrice {
			return false
		}
	}
	return true
}

// replay: khóa nghiệp vụ của p đã có đơn → (đơn, true, nil) khi cùng nội dung, ErrDuplicateOrder khi khác.
func replay(ctx context.Context, tx pgx.Tx, p prepared) (CreateResult, bool, error) {
	id, err := store.New(tx).OrderByIdempotencyKey(ctx, store.OrderByIdempotencyKeyParams{
		SellerID: p.seller, IdempotencyKey: p.in.IdempotencyKey,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return CreateResult{}, false, nil
	}
	if err != nil {
		return CreateResult{}, false, fmt.Errorf("đọc đơn theo khóa nghiệp vụ: %w", err)
	}
	o, err := Get(ctx, tx, p.seller, id)
	if errors.Is(err, ErrNotFound) { // đơn của khóa này đã bị xóa: khóa vẫn giữ chỗ (unique), không tạo lại được
		return CreateResult{}, false, ErrDuplicateOrder
	}
	if err != nil {
		return CreateResult{}, false, err
	}
	if err := attachCampaigns(ctx, store.New(tx), &o); err != nil {
		return CreateResult{}, false, err
	}
	coupon, err := promotion.OrderCouponCode(ctx, tx, id)
	if err != nil {
		return CreateResult{}, false, fmt.Errorf("mã giảm giá của đơn đã có: %w", err)
	}
	if !bytes.Equal(storedFingerprint(o, coupon, p.in.Customer.CustomerID != nil, p.in.AutoCampaign), p.fingerprint()) ||
		!p.samePrices(o) {
		return CreateResult{}, false, ErrDuplicateOrder
	}
	return CreateResult{Order: o, Replayed: true}, true, nil
}

// drafted là phần đã kiểm với database và tính của đơn, trước khi ghi. pricing là đầu vào tính tiền (chưa có mã);
// version là version lúc tạo (số sự kiện order.* của lần tạo).
type drafted struct {
	lines          []line
	pricing        pricing.Input
	totals         pricing.Totals
	approval       approval
	version        int64
	addrComplete   bool
	draftExpiresAt pgtype.Timestamptz
}

// pricedLines đọc biến thể bán được, đơn giá và chiến dịch lúc now của các dòng; KeepPrices mà có dòng lệch giá hiện hành →
// ErrPriceForbidden; chiến dịch nêu đã đổi → *CampaignChangedError.
func (p prepared) pricedLines(ctx context.Context, tx pgx.Tx, now time.Time) ([]line, error) {
	who := catalog.ForStaff
	if p.web != nil {
		who = catalog.ForWeb
	}
	lines, err := saleLines(ctx, tx, p.seller, p.lines, who)
	if err != nil {
		return nil, err
	}
	if p.in.KeepPrices && len(priceChanges(lines)) > 0 {
		return nil, ErrPriceForbidden
	}
	if p.web != nil {
		return lines, nil
	}
	changed, err := applyCampaigns(ctx, tx, p.seller, p.lines, lines, p.in.AutoCampaign, now)
	if err != nil {
		return nil, err
	}
	return lines, campaignChanged(changed)
}

// draft đọc (không khóa) nguồn đơn, biến thể, đơn vị hành chính, cài đặt; tính tiền và xét ngưỡng duyệt giảm giá
// của người gọi a.
func (p prepared) draft(ctx context.Context, tx pgx.Tx, a Actor, now time.Time) (drafted, error) {
	if p.in.TrafficSourceID != nil && !p.in.AllowInactiveSource {
		if err := ActiveSource(ctx, tx, *p.in.TrafficSourceID); err != nil {
			return drafted{}, err
		}
	}
	lines, err := p.pricedLines(ctx, tx, now)
	if err != nil {
		return drafted{}, err
	}
	in := pricing.Input{OrderDiscount: p.in.OrderDiscount, ShippingFee: p.in.ShippingFee}
	var campaigns int64
	for i, l := range lines {
		if l.campaign != nil {
			campaigns += l.discount
		}
		in.Lines = append(in.Lines, pricing.Line{
			Key: i, Qty: int64(l.qty), UnitPrice: l.price, LineDiscount: l.discount,
		})
	}
	totals, err := pricing.Compute(in)
	if err != nil {
		return drafted{}, pricingError(err)
	}
	// Cài đặt chỉ cần cho đơn nháp (hạn) và đơn có giảm tay (ngưỡng duyệt; tỷ lệ 0 không bao giờ vượt ngưỡng ≥ 0): đơn
	// kiểu M1 không đòi tenant đã có dòng cài đặt.
	// Đơn web: giảm dòng là giảm chiến dịch (webPricing), không xét ngưỡng. Đơn nhân viên: bỏ phần giảm chiến dịch.
	manual := withoutCampaign(totals, campaigns)
	var s Settings
	if p.status == StatusDraft || (p.web == nil && pricing.ManualDiscountBP(manual) > 0) {
		if s, err = LoadSettings(ctx, tx); err != nil {
			return drafted{}, err
		}
	}
	d := drafted{lines: lines, pricing: in, totals: totals, approval: approval{status: p.status}}
	if p.web == nil {
		d.approval = decideApproval(p.status, manual, s, a, now)
	}
	// version = số sự kiện của lần tạo (created seq 1, confirmed seq 2): version luôn bằng seq của sự kiện cuối.
	d.version = 1
	if d.approval.status == StatusConfirmed {
		d.version = 2
	}
	if p.unitsComplete {
		if err := validateUnits(ctx, tx, *p.addr); err != nil {
			return drafted{}, err
		}
		d.addrComplete = true
	}
	if d.approval.status == StatusDraft {
		d.draftExpiresAt = pgtype.Timestamptz{Time: now.Add(s.DraftTTL), Valid: true}
	}
	return d, nil
}

// pricingError đổi lỗi của pricing.Compute sang sentinel của order (ErrMoneyOverflow → ErrTotalOverflow của M1, Q30).
func pricingError(err error) error {
	for _, m := range [...][2]error{
		{pricing.ErrLineDiscountExceeds, ErrLineDiscountExceeds},
		{pricing.ErrOrderDiscountExceeds, ErrOrderDiscountExceeds},
		{pricing.ErrMoneyOverflow, ErrTotalOverflow},
	} {
		if errors.Is(err, m[0]) {
			return m[1]
		}
	}
	return fmt.Errorf("%w: %w", ErrInvalidInput, err) // pricing.ErrNegative: đã chặn ở prepare
}

// insertOrder lấy mã đơn, chèn đơn và dòng đơn (position theo thứ tự nhập); trả mã đơn, mã các dòng theo thứ tự nhập
// và các dòng giữ hàng theo variant_id tăng dần.
func insertOrder(ctx context.Context, tx pgx.Tx, p prepared, d drafted, customerID uuid.UUID, a Actor, now time.Time,
) (uuid.UUID, []uuid.UUID, []inventory.ReserveLine, error) {
	code, err := nextCode(ctx, tx)
	if err != nil {
		return uuid.Nil, nil, nil, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, nil, nil, fmt.Errorf("sinh mã đơn: %w", err)
	}
	addrJSON, shipPhone, reversed := []byte("{}"), logging.Phone(""), ""
	if p.addr != nil {
		if addrJSON, err = json.Marshal(*p.addr); err != nil {
			return uuid.Nil, nil, nil, fmt.Errorf("ghi địa chỉ giao: %w", err)
		}
		shipPhone, reversed = normalizedShipPhone(p.addr.Phone)
	}
	status, confirmedAt := d.approval.status, pgtype.Timestamptz{}
	if status == StatusConfirmed {
		confirmedAt = pgtype.Timestamptz{Time: now, Valid: true}
	}
	var website pgtype.UUID
	if p.web != nil {
		website = pgtype.UUID{Bytes: p.web.website, Valid: true}
	}
	t := d.totals
	err = store.New(tx).InsertOrder(ctx, store.InsertOrderParams{
		ID: id, SellerID: p.seller, Code: code, CustomerID: customerID, Channel: p.channel,
		IdempotencyKey: p.in.IdempotencyKey, Status: status, PendingReason: d.approval.pending, ShipAddress: addrJSON, ShipPhone: string(shipPhone),
		ShipPhoneReversed: reversed, AddressComplete: d.addrComplete, Subtotal: t.Subtotal,
		LineDiscountTotal: t.LineDiscountTotal, OrderDiscount: t.OrderDiscount, CouponDiscount: t.CouponDiscount,
		DiscountTotal: t.DiscountTotal, ShippingFeeCharged: t.ShippingFee, CodAmount: t.GrandTotal,
		GrandTotal: t.GrandTotal, CreatedBy: a.id(), Version: d.version, WarehouseID: p.wh,
		TrafficSourceID: db.NullUUID(p.in.TrafficSourceID), ExternalRef: pgtype.Text{String: p.in.ExternalRef, Valid: p.in.ExternalRef != ""},
		ReferralRef: p.in.ReferralRef, DraftExpiresAt: d.draftExpiresAt, CarrierNote: p.in.CarrierNote,
		CareBy: db.NullUUID(p.in.CareBy), ConversationID: db.NullUUID(p.in.ConversationID),
		ChannelAccountID: db.NullUUID(p.in.ChannelAccountID), OrderType: p.oType, ReplacedReturnID: db.NullUUID(p.in.ReplacedReturnID),
		ConfirmedAt: confirmedAt, ConfirmedBy: confirmedBy(status, a), DiscountApprovedBy: d.approval.approvedBy,
		DiscountApprovedAt: d.approval.approvedAt, WebsiteID: website, Now: now,
	})
	if pe, ok := errors.AsType[*pgconn.PgError](err); ok && pe.Code == pgUniqueViolate {
		switch pe.ConstraintName {
		case idempotencyIdx:
			return uuid.Nil, nil, nil, ErrDuplicateOrder
		case externalRefKey:
			return uuid.Nil, nil, nil, fmt.Errorf("%w: mã ngoài đã có đơn", ErrInvalidInput)
		}
	}
	if err != nil {
		return uuid.Nil, nil, nil, fmt.Errorf("ghi đơn: %w", err)
	}
	itemIDs, reserve, err := insertItems(ctx, tx, id, p, d)
	if err != nil {
		return uuid.Nil, nil, nil, err
	}
	return id, itemIDs, reserve, nil
}

func confirmedBy(status string, a Actor) pgtype.UUID {
	if status != StatusConfirmed {
		return pgtype.UUID{}
	}
	return a.id()
}

// insertItems chèn dòng đơn theo thứ tự nhập (position 1, 2, …), ảnh chụp mã, tên, đơn giá; trả mã dòng theo thứ tự
// nhập và dòng giữ hàng theo variant_id tăng dần (ADR-46 nhóm 11).
func insertItems(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, p prepared, d drafted,
) ([]uuid.UUID, []inventory.ReserveLine, error) {
	q := store.New(tx)
	ids := make([]uuid.UUID, len(d.lines))
	reserve := make([]inventory.ReserveLine, len(d.lines))
	for i, l := range d.lines {
		id, err := uuid.NewV7()
		if err != nil {
			return nil, nil, fmt.Errorf("sinh mã dòng đơn: %w", err)
		}
		ids[i] = id
		lt := d.totals.Lines[i]
		if err := q.InsertOrderItem(ctx, store.InsertOrderItemParams{
			ID: id, SellerID: p.seller, OrderID: orderID, Position: int32(i + 1), VariantID: l.variant.ID,
			SkuSnapshot: l.variant.SKU, NameSnapshot: l.variant.Name, Quantity: l.qty, UnitPrice: l.price,
			LineDiscount: l.discount, AllocatedOrderDiscount: lt.Allocated, NetAmount: lt.Net,
		}); err != nil {
			return nil, nil, fmt.Errorf("ghi dòng đơn: %w", err)
		}
		if l.campaign != nil {
			if err := writeCampaign(ctx, q, p.seller, orderID, l.variant.ID, l.campaign, l.qty); err != nil {
				return nil, nil, err
			}
		}
		reserve[i] = inventory.ReserveLine{
			OrderItemID: id, VariantID: l.variant.ID, WarehouseID: p.wh, Qty: l.qty,
			AllowNegative: p.channel != ChannelStore && staffOrder(p.channel, p.in.ExternalRef),
		}
	}
	slices.SortFunc(reserve, func(x, y inventory.ReserveLine) int { return bytes.Compare(x.VariantID[:], y.VariantID[:]) })
	return ids, reserve, nil
}

// line là một dòng đơn đã kiểm: biến thể bán được, số lượng, giảm dòng, đơn giá bán (giá gõ tay, không gõ thì giá hiện
// hành của biến thể, Q23), chiến dịch đang áp (discount khi đó là giảm chiến dịch cả dòng).
type line struct {
	variant  catalog.SaleVariant
	qty      int32
	discount int64
	price    int64
	campaign *ItemCampaign
}

// priceChanges là các dòng có đơn giá bán khác giá của biến thể.
func priceChanges(ls []line) []PriceChange {
	var out []PriceChange
	for _, l := range ls {
		if l.price != l.variant.Price {
			out = append(out, PriceChange{SKU: l.variant.SKU, From: l.variant.Price, To: l.price})
		}
	}
	return out
}

// saleLines đọc các biến thể của đơn mà who bán được trong một câu (catalog.VariantsForSale); biến thể thiếu trong kết quả được hỏi
// lại từng cái theo thứ tự nhập để biết lý do: không bán được → ErrNotForSale; có ở người bán khác của shop →
// ErrMixedSellers (KH14); không có trong shop (kể cả của tenant khác) → ErrVariantNotFound.
func saleLines(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, in []LineInput, who catalog.Audience) ([]line, error) {
	ids := make([]uuid.UUID, len(in))
	for i, l := range in {
		ids[i] = l.VariantID
	}
	sale, err := catalog.VariantsForSale(ctx, tx, sellerID, ids, who)
	if err != nil {
		return nil, fmt.Errorf("kiểm biến thể: %w", err)
	}
	out := make([]line, len(in))
	for i, l := range in {
		v, ok := sale[l.VariantID]
		if !ok {
			return nil, missingVariant(ctx, tx, sellerID, l.VariantID, who)
		}
		out[i] = line{variant: v, qty: l.Quantity, discount: l.LineDiscount, price: v.Price}
		if l.UnitPrice != nil {
			out[i].price = *l.UnitPrice
		}
	}
	return out, nil
}

// missingVariant trả lý do who không bán được biến thể id của người bán sellerID.
func missingVariant(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, who catalog.Audience) error {
	_, err := catalog.VariantForSale(ctx, tx, sellerID, id, who)
	switch {
	case errors.Is(err, catalog.ErrNotForSale):
		return ErrNotForSale
	case errors.Is(err, catalog.ErrNotFound):
		found, err := store.New(tx).VariantExists(ctx, id)
		if err != nil {
			return fmt.Errorf("kiểm biến thể: %w", err)
		}
		if found {
			return ErrMixedSellers
		}
		return ErrVariantNotFound
	case err != nil:
		return fmt.Errorf("kiểm biến thể: %w", err)
	}
	// Vừa đổi sang bán được giữa hai câu: coi như ngừng bán lúc kiểm; nhân viên gửi lại.
	return ErrNotForSale
}
