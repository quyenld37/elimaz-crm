package pos

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/pos/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Quyền kiểm theo nội dung lệnh bán (route chỉ đòi pos.sell).
const (
	permDiscount identity.Permission = "order.discount"
	permPrice    identity.Permission = "order.price"
)

// Till lập hóa đơn tại quầy: ghi qua module đơn, khách, tiền.
type Till struct {
	Orders    order.Writer
	Customers customer.Writer
	Cash      *cash.Service
}

// SaleLine là một dòng hóa đơn. UnitPrice là giá mỗi cái màn hình đang tính, đã trừ chiến dịch; PriceTyped: giá đó do nhân
// viên gõ. LineDiscount là giảm tay của cả dòng (đồng).
type SaleLine struct {
	VariantID    uuid.UUID
	Qty          int32
	UnitPrice    int64
	PriceTyped   bool
	LineDiscount int64
}

// SaleCustomer là khách của hóa đơn. Không CustomerID, Phone, Name → "Khách lẻ". Các trường còn lại: xem Sell.
type SaleCustomer struct {
	CustomerID *uuid.UUID
	Phone      logging.Phone
	Name       customer.Name
	Gender     string
	Birthday   *time.Time
	Address    logging.Address
	SourceID   *uuid.UUID
	Note       customer.NoteBody
}

func (c SaleCustomer) walkIn() bool { return c.CustomerID == nil && c.Phone == "" && c.Name == "" }

// notes là các ghi chú phải thêm vào hồ sơ khách: địa chỉ gõ tay rồi ghi chú, bỏ cái rỗng.
func (c SaleCustomer) notes() (out []string) {
	if a := strings.TrimSpace(string(c.Address)); a != "" {
		out = append(out, "Địa chỉ: "+a)
	}
	if n := strings.TrimSpace(string(c.Note)); n != "" {
		out = append(out, n)
	}
	return out
}

// Payment là tiền của hóa đơn: tiền mặt shop giữ lại, chuyển khoản, tiền mặt khách đưa.
type Payment struct{ Cash, BankTransfer, Tendered int64 }

// ReturnCredit là tiền trừ từ phiếu trả ReturnID vào hóa đơn mới (đổi hàng).
type ReturnCredit struct {
	ReturnID uuid.UUID
	Amount   int64
}

// SaleInput là một lệnh bán. CouponDiscount, GrandTotal là số màn hình đang hiện, máy chủ chỉ dùng để so. SellerID là nhân
// viên bán hàng (nil: thu ngân). Credit nil: không đổi hàng.
type SaleInput struct {
	IdempotencyKey uuid.UUID
	Lines          []SaleLine
	OrderDiscount  int64
	CouponCode     string
	CouponDiscount int64
	GrandTotal     int64
	Payment        Payment
	Credit         *ReturnCredit
	SellerID       *uuid.UUID
	Note           string
	Customer       SaleCustomer
}

// LogValue chỉ ghi số dòng và tổng tiền: ghi chú, khách là dữ liệu cá nhân.
func (in SaleInput) LogValue() slog.Value {
	return slog.GroupValue(slog.Int("lines", len(in.Lines)), slog.Int64("grandTotal", in.GrandTotal))
}

// Sale là hóa đơn vừa lập. Replayed: khóa nghiệp vụ đã có hóa đơn cùng nội dung, lần này không ghi gì. PriceChanges: các dòng
// bán khác giá niêm yết, để ghi audit.
type Sale struct {
	Order        order.Order
	ShiftID      uuid.UUID
	Change       int64
	Replayed     bool
	PriceChanges []order.PriceChange
}

// Sell lập một hóa đơn tại quầy trong tx của bên gọi: khóa ca đang mở, tạo đơn kênh store, so số màn hình gửi với số máy chủ
// tính, ghi phiếu thu, trừ tồn và giao xong, rồi ghi pos.sales. Lỗi nào cũng để bên gọi lùi cả transaction. Khóa ca trước mọi
// dòng khác (ADR-46 nhóm 4a) nên hai hóa đơn của một cửa hàng nối tiếp nhau, và ca đang kết thì chờ.
//
// Khách: có CustomerID thì dùng; có Phone thì tìm theo số, chưa có thì tạo với Name, Gender, Birthday; chỉ có Name thì
// tạo khách không SĐT; không có gì thì "Khách lẻ". Address, Note mỗi thứ thành một ghi chú ở hồ sơ (địa chỉ gõ tay không có mã
// tỉnh, xã nên không vào sổ địa chỉ giao được), hóa đơn "Khách lẻ" thì bỏ qua.
//
// Đổi hàng (Credit): khóa phiếu trả ngay sau ca; cash + bankTransfer + Credit.Amount = tổng hóa đơn; phần trừ thành phiếu thu
// exchange_credit và phiếu trả ghi lại hóa đơn này, mỗi phiếu một lần. Không có phiếu → ErrReturnNotFound; đã dùng →
// ErrCreditUsed; phiếu lập ở ca khác → ErrCreditOtherShift; trừ quá tiền trả khách của phiếu → ErrCreditExceeds.
//
// Lỗi: ErrShiftNotOpen, ErrShiftStale; giá màn hình khác giá đang chạy → *order.CampaignChangedError; gõ giá khi thiếu
// order.price → order.ErrPriceForbidden; giảm tay khi thiếu order.discount → order.ErrDiscountForbidden; giảm tay
// dòng đang ăn giá chiến dịch → order.ErrInvalidInput (ADR-56); ErrTotalsChanged;
// ErrPaymentShort; và mọi lỗi của order.Writer.CreateStoreSale.
func (t Till) Sell(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in SaleInput, now time.Time) (Sale, error) {
	in.Note = strings.TrimSpace(in.Note)
	if err := in.check(); err != nil {
		return Sale{}, err
	}
	if in.manualDiscount() && !identity.Can(u, permDiscount, nil) {
		return Sale{}, fmt.Errorf("giảm tay ở quầy: %w", order.ErrDiscountForbidden)
	}
	q := store.New(tx)
	shift, err := lockForSale(ctx, q, now)
	if err != nil {
		return Sale{}, err
	}
	credit, err := lockCredit(ctx, q, in.Credit, shift.ID)
	if err != nil {
		return Sale{}, err
	}
	res, err := t.createOrder(ctx, tx, u, in, now)
	if err != nil {
		return Sale{}, err
	}
	o := res.Order
	out := Sale{Order: o, ShiftID: shift.ID, Change: in.Payment.Tendered - in.Payment.Cash, Replayed: res.Replayed, PriceChanges: res.PriceChanges}
	if res.Replayed {
		return out, nil
	}
	if o.CouponDiscount != in.CouponDiscount || o.GrandTotal != in.GrandTotal {
		return Sale{}, fmt.Errorf("hóa đơn: %w", ErrTotalsChanged)
	}
	if err := credit.check(); err != nil {
		return Sale{}, err
	}
	if err := in.Payment.check(o.GrandTotal - credit.amount); err != nil {
		return Sale{}, err
	}
	if err := t.collect(ctx, tx, u, o.ID, in.Payment, now); err != nil {
		return Sale{}, err
	}
	if err := t.useCredit(ctx, tx, q, u, o.ID, credit, now); err != nil {
		return Sale{}, err
	}
	actor := orderActor(u)
	if err := t.Orders.CompleteStoreSale(ctx, tx, o.SellerID, o.ID, actor, now); err != nil {
		return Sale{}, fmt.Errorf("giao hàng tại quầy: %w", err)
	}
	if err := t.addNotes(ctx, tx, u, o, in, now); err != nil {
		return Sale{}, err
	}
	if err := q.InsertSale(ctx, store.InsertSaleParams{
		OrderID: o.ID, TenantID: u.TenantID, ShiftID: shift.ID, CashierID: u.UserID, SoldAt: now.UTC(), Cash: in.Payment.Cash,
		BankTransfer: in.Payment.BankTransfer, ReturnCredit: credit.amount, Tendered: in.Payment.Tendered, Change: out.Change,
	}); err != nil {
		return Sale{}, fmt.Errorf("ghi hóa đơn vào ca: %w", err)
	}
	return out, nil
}

// check kiểm phần không cần database: số tiền trong trần, chữ hợp lệ. Số lượng, số dòng do module đơn kiểm.
func (in SaleInput) check() error {
	sums := []int64{in.OrderDiscount, in.CouponDiscount, in.GrandTotal, in.Payment.Cash, in.Payment.BankTransfer, in.Payment.Tendered}
	for _, l := range in.Lines {
		sums = append(sums, l.UnitPrice, l.LineDiscount)
	}
	if in.Credit != nil {
		sums = append(sums, in.Credit.Amount-1) // trừ 0 đồng là đầu vào sai
	}
	if !moneyOK(sums...) {
		return fmt.Errorf("số tiền của hóa đơn: %w", ErrInvalidInput)
	}
	if len(in.Lines) == 0 || !textOK(in.Note) {
		return fmt.Errorf("hóa đơn: %w", ErrInvalidInput)
	}
	return nil
}

func (in SaleInput) manualDiscount() bool {
	for _, l := range in.Lines {
		if l.LineDiscount != 0 {
			return true
		}
	}
	return in.OrderDiscount != 0
}

// check so tiền thu với phần khách phải trả total (tổng hóa đơn trừ tiền phiếu trả): thu thiếu, hay
// khách đưa ít hơn phần tiền mặt → ErrPaymentShort; thu thừa → ErrInvalidInput (tiền thừa nằm ở Tendered, không nằm ở Cash).
func (p Payment) check(total int64) error {
	switch paid := p.Cash + p.BankTransfer; {
	case paid < total || p.Tendered < p.Cash:
		return fmt.Errorf("thu tiền: %w", ErrPaymentShort)
	case paid > total:
		return fmt.Errorf("thu quá tổng hóa đơn: %w", ErrInvalidInput)
	}
	return nil
}

// lockForSale khóa ca đang mở cho lệnh bán, lệnh trả; chưa mở → ErrShiftNotOpen, ca hôm trước → ErrShiftStale.
func lockForSale(ctx context.Context, q *store.Queries, now time.Time) (Shift, error) {
	r, err := q.LockOpenShift(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return Shift{}, fmt.Errorf("quầy: %w", ErrShiftNotOpen)
	}
	if err != nil {
		return Shift{}, fmt.Errorf("khóa ca đang mở: %w", err)
	}
	s := Shift(r)
	if s.Stale(now) {
		return Shift{}, fmt.Errorf("ca %s: %w", s.ID, ErrShiftStale)
	}
	return s, nil
}

// lockedCredit là phiếu trả đã khóa kèm số tiền hóa đơn này muốn trừ; giá trị rỗng: không đổi hàng.
type lockedCredit struct {
	returnID       uuid.UUID
	code           string
	amount, refund int64
	used           bool
	otherShift     bool // phiếu lập ở ca khác ca đang mở
}

func lockCredit(ctx context.Context, q *store.Queries, in *ReturnCredit, shiftID uuid.UUID) (lockedCredit, error) {
	if in == nil {
		return lockedCredit{}, nil
	}
	r, err := q.LockReturn(ctx, in.ReturnID)
	if errors.Is(err, pgx.ErrNoRows) {
		return lockedCredit{}, fmt.Errorf("phiếu trả %s: %w", in.ReturnID, ErrReturnNotFound)
	}
	if err != nil {
		return lockedCredit{}, fmt.Errorf("khóa phiếu trả: %w", err)
	}
	return lockedCredit{
		returnID: in.ReturnID, code: r.Code, amount: in.Amount, refund: r.RefundAmount, used: r.CreditUsedBy != nil,
		otherShift: r.ShiftID != shiftID,
	}, nil
}

// check chạy sau khi biết hóa đơn không phải gửi lại: gửi lại thì phiếu đã dùng cho chính hóa đơn đó.
func (c lockedCredit) check() error {
	switch {
	case c.used:
		return fmt.Errorf("phiếu trả %s: %w", c.returnID, ErrCreditUsed)
	case c.otherShift:
		return fmt.Errorf("phiếu trả %s: %w", c.returnID, ErrCreditOtherShift)
	case c.amount > c.refund:
		return fmt.Errorf("phiếu trả %s: %w", c.returnID, ErrCreditExceeds)
	}
	return nil
}

// useCredit ghi phần trừ thành phiếu thu của hóa đơn orderID và đánh dấu phiếu trả đã dùng.
func (t Till) useCredit(ctx context.Context, tx pgx.Tx, q *store.Queries, u identity.AuthUser, orderID uuid.UUID, c lockedCredit,
	now time.Time,
) error {
	if c.amount == 0 {
		return nil
	}
	if err := t.Cash.RecordReturnCredit(ctx, tx, u.TenantID, orderID, c.amount, "Trừ tiền phiếu trả "+c.code, now, cashActor(u)); err != nil {
		return fmt.Errorf("trừ tiền phiếu trả: %w", err)
	}
	n, err := q.UseReturnCredit(ctx, store.UseReturnCreditParams{OrderID: orderID, ReturnID: c.returnID})
	if err != nil {
		return fmt.Errorf("ghi phiếu trả đã dùng: %w", err)
	}
	if n == 0 {
		return fmt.Errorf("phiếu trả %s: %w", c.returnID, ErrCreditUsed)
	}
	return nil
}

// createOrder so giá từng dòng rồi tạo đơn kênh store.
func (t Till) createOrder(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in SaleInput, now time.Time) (order.CreateResult, error) {
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return order.CreateResult{}, fmt.Errorf("người bán của quầy: %w", err)
	}
	ids := make([]uuid.UUID, len(in.Lines))
	for i, l := range in.Lines {
		ids[i] = l.VariantID
	}
	prices, err := order.QuoteStaffCampaigns(ctx, tx, seller, ids, now)
	if err != nil {
		return order.CreateResult{}, fmt.Errorf("giá đang chạy: %w", err)
	}
	lines, err := orderLines(in.Lines, prices, identity.Can(u, permPrice, nil))
	if err != nil {
		return order.CreateResult{}, err
	}
	care := in.SellerID
	if care == nil {
		care = &u.UserID
	}
	c := in.Customer
	res, err := t.Orders.CreateStoreSale(ctx, tx, order.StoreSaleInput{
		IdempotencyKey: in.IdempotencyKey, Lines: lines, OrderDiscount: in.OrderDiscount, CouponCode: in.CouponCode,
		TrafficSourceID: c.SourceID, CareBy: care,
		Customer: customer.OrderCustomerInput{
			CustomerID: c.CustomerID, FullName: string(c.Name), Phone: string(c.Phone), PhoneIsCustomers: c.Phone != "",
			Birthday: c.Birthday, Gender: c.Gender, WalkIn: c.walkIn(),
		},
	}, orderActor(u), now)
	if err != nil {
		return order.CreateResult{}, fmt.Errorf("lập hóa đơn: %w", err)
	}
	return res, nil
}

// orderLines đổi dòng của quầy thành dòng đơn theo giá đang chạy prices. Giá màn hình bằng giá đang chạy → nêu chiến dịch của
// dòng (nếu có). Khác mà PriceTyped → giá gõ tay, cần canPrice (không → order.ErrPriceForbidden). Khác mà không gõ → giá đã đổi
// sau khi màn hình đọc: *order.CampaignChangedError kèm giá mới của mọi dòng lệch. Biến thể không có trong prices là không bán
// được: để module đơn từ chối đúng lý do.
func orderLines(in []SaleLine, prices []order.CampaignPrice, canPrice bool) ([]order.LineInput, error) {
	running := make(map[uuid.UUID]order.CampaignPrice, len(prices))
	for _, p := range prices {
		running[p.VariantID] = p
	}
	out := make([]order.LineInput, len(in))
	var changed []order.CampaignPrice
	for i, l := range in {
		out[i] = order.LineInput{VariantID: l.VariantID, Quantity: l.Qty, LineDiscount: l.LineDiscount}
		p, ok := running[l.VariantID]
		price := p.ListPrice
		if p.Campaign != nil {
			price -= p.Campaign.UnitDiscount
		}
		switch {
		case !ok:
		case l.UnitPrice == price:
			out[i].Campaign = p.Campaign.Claim()
		case !l.PriceTyped:
			changed = append(changed, p)
		case !canPrice:
			return nil, fmt.Errorf("gõ giá ở quầy: %w", order.ErrPriceForbidden)
		default:
			out[i].UnitPrice = &l.UnitPrice
		}
	}
	if len(changed) > 0 {
		return nil, fmt.Errorf("giá ở quầy: %w", &order.CampaignChangedError{Lines: changed})
	}
	return out, nil
}

// collect ghi phiếu thu cho từng hình thức khác 0. Đơn vừa tạo trong cùng transaction nên RecordPayment chỉ khóa lại chính nó.
func (t Till) collect(ctx context.Context, tx pgx.Tx, u identity.AuthUser, orderID uuid.UUID, p Payment, now time.Time) error {
	for _, m := range []struct {
		method string
		amount int64
	}{{cash.MethodCash, p.Cash}, {cash.MethodBankTransfer, p.BankTransfer}} {
		if m.amount == 0 {
			continue
		}
		if _, err := t.Cash.RecordPayment(ctx, tx, u.TenantID, cash.PaymentInput{
			OrderID: orderID, Method: m.method, Amount: m.amount, ReceivedAt: now,
		}, cashActor(u)); err != nil {
			return fmt.Errorf("thu tiền hóa đơn: %w", err)
		}
	}
	return nil
}

// addNotes ghi ghi chú hóa đơn (created_at bằng lúc lập: chi tiết hóa đơn nhận ra nó theo giờ này) và ghi chú khách.
func (t Till) addNotes(ctx context.Context, tx pgx.Tx, u identity.AuthUser, o order.Order, in SaleInput, now time.Time) error {
	if in.Note != "" {
		if _, err := order.AddNote(ctx, tx, o.SellerID, o.ID, in.Note, orderActor(u), now); err != nil {
			return fmt.Errorf("ghi chú hóa đơn: %w", err)
		}
	}
	if in.Customer.walkIn() {
		return nil
	}
	for _, body := range in.Customer.notes() {
		if _, err := t.Customers.AddNote(ctx, tx, o.CustomerID, body, customer.Actor{Type: customer.ActorStaff, ID: u.UserID}, now); err != nil {
			return fmt.Errorf("ghi chú khách: %w", err)
		}
	}
	return nil
}

// orderActor: thu ngân có order.discount được giảm tay không cần duyệt (đơn không bao giờ chờ duyệt, order.decideApproval).
func orderActor(u identity.AuthUser) order.Actor {
	return order.Actor{TenantID: u.TenantID, UserID: u.UserID}
}

func cashActor(u identity.AuthUser) cash.Actor {
	return cash.Actor{Type: cash.ActorStaff, ID: u.UserID}
}

// moneyOK: mọi số tiền từ 0 tới trần maxMoney.
func moneyOK(sums ...int64) bool {
	for _, v := range sums {
		if v < 0 || v > maxMoney {
			return false
		}
	}
	return true
}
