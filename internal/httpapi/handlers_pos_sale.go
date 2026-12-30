package httpapi

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/pos"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/queries"
)

// Hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3). Cần pos.sell (bảng route). SĐT khách do phoneGate
// che. Audit chỉ có số tiền, không có tên, SĐT khách và ghi chú.

const posSaleKeyPrefix = "elimaz-crm/pos.sale:"

// CreatePosSale (POST /api/v1/pos/sales): pos.Till.Sell trong một transaction. Hàng lấy ở kho chính; người bị giới hạn kho mà
// không có kho chính → 403. Khóa nghiệp vụ của đơn suy ra từ nhân viên và Idempotency-Key, như orderBusinessKey.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreatePosSale(ctx context.Context, req *gen.CreatePosSaleRequest, params gen.CreatePosSaleParams) (gen.CreatePosSaleRes, error) {
	till, err := h.posTill()
	if err != nil {
		return nil, err
	}
	in := posSaleInput(req)
	return posWrite(ctx, h, "bán tại quầy", func(tx pgx.Tx, u identity.AuthUser) (*gen.PosSale, error) {
		if err := requirePosWarehouse(ctx, tx, u); err != nil {
			return nil, err
		}
		if in.SellerID != nil {
			names, err := staffNames(ctx, tx, []uuid.UUID{*in.SellerID})
			if err != nil {
				return nil, err
			}
			if names[*in.SellerID] == "" {
				return nil, fmt.Errorf("nhân viên bán hàng không có: %w", pos.ErrInvalidInput)
			}
		}
		sale := in
		sale.IdempotencyKey = uuid.NewSHA1(uuid.NameSpaceOID, []byte(posSaleKeyPrefix+u.UserID.String()+":"+params.IdempotencyKey))
		s, err := till.Sell(ctx, tx, u, sale, h.now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // posWrite bọc
		}
		out := &gen.PosSale{OrderId: s.Order.ID, Code: s.Order.Code, GrandTotal: gen.Money(s.Order.GrandTotal)}
		if s.Replayed {
			return out, nil
		}
		return out, h.audit(ctx, tx, u, "pos.sale.create", "order", s.Order.ID, nil, posSaleAudit(s, sale))
	})
}

func (h *handler) posTill() (pos.Till, error) {
	if h.d.Cash == nil {
		return pos.Till{}, errNoCash
	}
	return pos.Till{Orders: h.orderWriter(), Customers: h.customerWriter(), Cash: h.d.Cash}, nil
}

// requirePosWarehouse: quầy bán, nhận trả ở kho chính; người bị giới hạn kho mà không có kho chính → errForbiddenTarget.
func requirePosWarehouse(ctx context.Context, tx pgx.Tx, u identity.AuthUser) error {
	wh, err := inventory.DefaultWarehouse(ctx, tx)
	if err != nil {
		return fmt.Errorf("đọc kho chính: %w", err)
	}
	if !u.InWarehouse(wh) {
		return errForbiddenTarget
	}
	return nil
}

// posSaleAudit là phần "sau" của audit: đơn, tiền thu, giảm tay, dòng bán khác giá.
func posSaleAudit(s pos.Sale, in pos.SaleInput) map[string]any {
	after := s.Order.AuditFields()
	after["shiftId"], after["change"] = s.ShiftID.String(), s.Change
	after["cash"], after["bankTransfer"], after["tendered"] = in.Payment.Cash, in.Payment.BankTransfer, in.Payment.Tendered
	if in.Credit != nil {
		after["returnCredit"], after["creditReturnId"] = in.Credit.Amount, in.Credit.ReturnID.String()
	}
	after["orderDiscount"], after["couponDiscount"] = in.OrderDiscount, in.CouponDiscount
	var lines int64
	for _, l := range in.Lines {
		lines += l.LineDiscount
	}
	after["lineDiscounts"] = lines
	if len(s.PriceChanges) > 0 {
		after["priceChanges"] = s.PriceChanges
	}
	return after
}

func posSaleInput(req *gen.CreatePosSaleRequest) pos.SaleInput {
	in := pos.SaleInput{
		OrderDiscount: int64(req.OrderDiscount), CouponCode: req.CouponCode.Or(""), CouponDiscount: int64(req.CouponDiscount),
		GrandTotal: int64(req.GrandTotal), SellerID: optUUID(req.SellerId), Note: req.Note.Or(""),
		Payment: pos.Payment{
			Cash: int64(req.Payment.Cash), BankTransfer: int64(req.Payment.BankTransfer), Tendered: int64(req.Payment.Tendered),
		},
	}
	for _, l := range req.Lines {
		in.Lines = append(in.Lines, pos.SaleLine{
			VariantID: l.VariantId, Qty: l.Qty, UnitPrice: int64(l.UnitPrice), PriceTyped: l.PriceTyped.Or(false),
			LineDiscount: int64(l.LineDiscount),
		})
	}
	if c, ok := req.ReturnCredit.Get(); ok {
		in.Credit = &pos.ReturnCredit{ReturnID: c.ReturnId, Amount: c.Amount}
	}
	if c, ok := req.Customer.Get(); ok {
		in.Customer = pos.SaleCustomer{
			CustomerID: optUUID(c.CustomerId), Phone: logging.Phone(strings.TrimSpace(string(c.Phone.Or("")))),
			Name: customer.Name(strings.TrimSpace(c.Name.Or(""))), SourceID: optUUID(c.SourceId), Note: customer.NoteBody(c.Note.Or("")),
			Gender: string(c.Gender.Or("")), Address: logging.Address(c.Address.Or("")),
		}
		if bd, ok := c.Birthday.Get(); ok {
			in.Customer.Birthday = &bd
		}
	}
	return in
}

// ListPosSales (GET /api/v1/pos/sales): mới nhất trước, keyset.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListPosSales(ctx context.Context, params gen.ListPosSalesParams) (gen.ListPosSalesRes, error) {
	return careRead(ctx, h, "danh sách hóa đơn tại quầy", func(tx pgx.Tx, _ identity.AuthUser) (*gen.PosBillPage, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		f, err := posSaleFilter(ctx, tx, params)
		if err != nil {
			return nil, err
		}
		rows, next, err := queries.PosSales(ctx, tx, seller, f)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		items, err := h.posBills(ctx, tx, rows)
		return &gen.PosBillPage{Items: items, NextCursor: posNextCursor(next)}, err
	})
}

func posNextCursor(c *queries.PosSaleCursor) (out gen.OptString) {
	if c != nil {
		out.SetTo(customer.ListCursor{CreatedAt: c.At, ID: c.ID}.String())
	}
	return out
}

// GetPosSale (GET /api/v1/pos/sales/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPosSale(ctx context.Context, params gen.GetPosSaleParams) (gen.GetPosSaleRes, error) {
	return careRead(ctx, h, "chi tiết hóa đơn tại quầy", func(tx pgx.Tx, _ identity.AuthUser) (*gen.PosBill, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		s, err := queries.PosSaleByID(ctx, tx, seller, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		bills, err := h.posBills(ctx, tx, []queries.PosSale{s})
		if err != nil {
			return nil, err
		}
		return &bills[0], nil
	})
}

// posSaleFilter giải ô SĐT (đủ số) và ô khách (customer.ResolveSearch) thành điều kiện của câu đọc.
func posSaleFilter(ctx context.Context, tx pgx.Tx, params gen.ListPosSalesParams) (queries.PosSaleFilter, error) {
	f := queries.PosSaleFilter{Code: params.Code.Or(""), Product: strings.TrimSpace(params.Product.Or("")), Limit: int(params.Limit.Or(50))}
	after, err := customerCursor(params.Cursor)
	if err != nil {
		return f, err
	}
	if after != nil {
		f.After = &queries.PosSaleCursor{At: after.CreatedAt, ID: after.ID}
	}
	if v, ok := params.CreatedFrom.Get(); ok {
		f.From = &v
	}
	if v, ok := params.CreatedTo.Get(); ok {
		f.Until = &v
	}
	phone, who := strings.TrimSpace(params.Phone.Or("")), strings.TrimSpace(params.Customer.Or(""))
	if phone != "" {
		if _, err := customer.NormalizePhone(phone); err != nil {
			return f, err //nolint:wrapcheck // sentinel của customer, careRead bọc
		}
	}
	for _, q := range []string{phone, who} {
		if q == "" {
			continue
		}
		m, err := customer.ResolveSearch(ctx, tx, q)
		if err != nil {
			return f, err //nolint:wrapcheck // sentinel của customer, careRead bọc
		}
		f.Customers = append(f.Customers, queries.CustomerMatch{Roots: m.Roots, NamePatterns: m.NamePatterns})
	}
	return f, nil
}

// posBills đổi hóa đơn sang JSON, đường dẫn ảnh lấy một lần cho cả trang.
func (h *handler) posBills(ctx context.Context, tx pgx.Tx, rows []queries.PosSale) ([]gen.PosBill, error) {
	out := make([]gen.PosBill, len(rows))
	var thumbs lineThumbs
	for i, s := range rows {
		out[i] = posBillOut(s)
		for j, l := range s.Lines {
			thumbs.add(l.Thumb, &out[i].Lines[j].Thumbnail)
		}
	}
	return out, h.fillThumbs(ctx, tx, thumbs)
}

// lineThumbs là ảnh của các dòng hàng trong một câu trả lời, mỗi ảnh kèm chỗ ghi đường dẫn.
type lineThumbs struct {
	thumbs []*queries.OrderThumb
	into   []*gen.OptProductCover
}

// add bỏ qua dòng chưa có ảnh.
func (t *lineThumbs) add(thumb *queries.OrderThumb, into *gen.OptProductCover) {
	if thumb != nil {
		t.thumbs, t.into = append(t.thumbs, thumb), append(t.into, into)
	}
}

// fillThumbs lấy đường dẫn của mọi ảnh trong một lần rồi ghi vào chỗ của từng ảnh.
func (h *handler) fillThumbs(ctx context.Context, tx pgx.Tx, t lineThumbs) error {
	imgs, err := h.thumbImages(ctx, tx, t.thumbs)
	if err != nil {
		return err
	}
	for i, img := range imgs {
		t.into[i].SetTo(coverOut(img))
	}
	return nil
}

func posBillOut(s queries.PosSale) gen.PosBill {
	b := gen.PosBill{
		ID: s.ID, Code: s.Code, CreatedAt: s.At, CreatedByName: s.CreatedByName, SellerName: s.SellerName,
		CustomerName: s.CustomerName, Goods: gen.Money(s.Goods), OrderDiscount: gen.Money(s.OrderDiscount),
		CouponDiscount: gen.Money(s.CouponDiscount), GrandTotal: gen.Money(s.GrandTotal),
		Payment: gen.PosBillPayment{
			Cash: gen.Money(s.Cash), BankTransfer: gen.Money(s.BankTransfer), Tendered: gen.Money(s.Tendered),
			Change: gen.Money(s.Change), ReturnCredit: gen.Money(s.ReturnCredit),
		},
		Note: s.Note, ShiftId: s.ShiftID, ShiftOpenedAt: s.ShiftOpenedAt, Lines: make([]gen.PosBillLine, len(s.Lines)),
		ReturnState: gen.PosBillReturnState(s.ReturnState()), Returns: make([]gen.PosBillReturnsItem, len(s.Returns)),
		History: []gen.PosBillHistoryItem{{At: s.At, ByName: s.CreatedByName, Text: "Lập hóa đơn"}},
	}
	if s.CustomerID != nil {
		b.CustomerId, b.CustomerCode = gen.NewOptUUID(*s.CustomerID), gen.NewOptString(s.CustomerCode)
	}
	if s.CustomerPhone != "" {
		b.CustomerPhone = gen.NewOptString(s.CustomerPhone)
	}
	if s.CreditFrom != nil {
		b.CreditFrom = gen.NewOptPosRef(gen.PosRef{ID: s.CreditFrom.ID, Code: s.CreditFrom.Code})
	}
	for i, r := range s.Returns {
		b.Returns[i] = gen.PosBillReturnsItem{ID: r.ID, Code: r.Code, RefundAmount: gen.Money(r.RefundAmount), CreatedAt: r.At}
		b.History = append(b.History, gen.PosBillHistoryItem{At: r.At, ByName: r.ByName, Text: "Trả hàng, phiếu " + r.Code})
	}
	if s.CouponCode != "" {
		b.CouponCode = gen.NewOptString(s.CouponCode)
	}
	for i, l := range s.Lines {
		b.Lines[i] = gen.PosBillLine{
			ID: l.ID, VariantId: l.VariantID, Sku: l.SKU, Name: l.Name, Color: l.Color, Size: l.Size, Qty: l.Qty,
			UnitPrice: gen.Money(l.UnitPrice), Discount: gen.Money(l.Discount), Total: gen.Money(l.Total), NetTotal: gen.Money(l.NetTotal),
			ReturnedQty: l.ReturnedQty, Refunded: gen.Money(l.Refunded),
		}
	}
	return b
}
