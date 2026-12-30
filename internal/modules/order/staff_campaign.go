package order

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Giá chiến dịch ở đơn nhân viên lên và đơn chốt live (KM-5, ADR-56). Đơn web đi đường riêng (webquote.go, web.go).

// errCampaignRowMoved: câu ghi chiến dịch không gặp đúng một dòng đơn (không xảy ra trong cùng transaction).
var errCampaignRowMoved = errors.New("order: không ghi được chiến dịch lên dòng đơn")

// CampaignClaim là chiến dịch bên gọi nêu cho một dòng: mã và số tiền giảm mỗi cái nhân viên đang thấy. Máy chủ tính lại,
// lệch → *CampaignChangedError. Không đi cùng giá bán gõ tay, cũng không đi cùng giảm dòng trừ hóa đơn quầy (ErrInvalidInput).
type CampaignClaim struct {
	ID           uuid.UUID
	UnitDiscount int64
}

// ItemCampaign là chiến dịch đang áp trên một dòng: UnitDiscount là giảm mỗi cái, NoCoupon là chiến dịch cấm mã giảm giá.
// Name rỗng khi chiến dịch đã xóa.
type ItemCampaign struct {
	ID                uuid.UUID
	Name              string
	Revision, Percent int
	UnitDiscount      int64
	NoCoupon          bool
}

// total là giảm của cả dòng qty cái. UnitDiscount < đơn giá nên tích tràn thì tiền dòng cũng tràn (pricing.Compute chặn).
func (c *ItemCampaign) total(qty int32) int64 { return c.UnitDiscount * int64(qty) }

// is: claim nêu đúng chiến dịch c với đúng số tiền giảm mỗi cái.
func (c *ItemCampaign) is(claim *CampaignClaim) bool {
	return c != nil && claim != nil && c.ID == claim.ID && c.UnitDiscount == claim.UnitDiscount
}

// Claim nêu lại chiến dịch của dòng khi sửa đơn (giữ giảm mỗi cái đã lưu); dòng không có chiến dịch → nil.
func (c *ItemCampaign) Claim() *CampaignClaim {
	if c == nil {
		return nil
	}
	return &CampaignClaim{ID: c.ID, UnitDiscount: c.UnitDiscount}
}

// CampaignPrice là giá chiến dịch hiện tại của một biến thể cho đơn nhân viên: giá niêm yết và chiến dịch thắng (nil: không
// có chiến dịch nào áp được).
type CampaignPrice struct {
	VariantID uuid.UUID
	ListPrice int64
	Campaign  *ItemCampaign
}

// CampaignChangedError là chi tiết của ErrCampaignChanged: giá hiện tại của các dòng lệch, theo thứ tự gửi.
type CampaignChangedError struct{ Lines []CampaignPrice }

func (e *CampaignChangedError) Error() string {
	return fmt.Sprintf("order: chiến dịch của %d dòng đã đổi hoặc hết", len(e.Lines))
}

// Is cho errors.Is(err, ErrCampaignChanged).
func (e *CampaignChangedError) Is(target error) bool { return target == ErrCampaignChanged }

func campaignChanged(lines []CampaignPrice) error {
	if len(lines) == 0 {
		return nil
	}
	return &CampaignChangedError{Lines: lines}
}

// validClaim: không nêu chiến dịch, hoặc nêu đủ mà không gõ giá, không giảm dòng.
func validClaim(c *CampaignClaim, unitPrice *int64, lineDiscount int64) bool {
	return c == nil || (c.ID != uuid.Nil && c.UnitDiscount > 0 && money(c.UnitDiscount) && unitPrice == nil && lineDiscount == 0)
}

func sameClaim(a, b *CampaignClaim) bool { return a == b || (a != nil && b != nil && *a == *b) }

// QuoteStaffCampaigns trả giá chiến dịch lúc now của các biến thể ids (1–100) cho đơn nhân viên lên, theo thứ tự ids; biến
// thể nhân viên không bán được (ngừng bán, của người bán khác) không có trong kết quả. Chỉ đọc; tạo đơn tính lại.
func QuoteStaffCampaigns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, ids []uuid.UUID, now time.Time) ([]CampaignPrice, error) {
	if len(ids) == 0 || len(ids) > maxItems || slices.Contains(ids, uuid.Nil) {
		return nil, fmt.Errorf("%w: hỏi giá chiến dịch cần 1–%d biến thể", ErrInvalidInput, maxItems)
	}
	sale, err := catalog.VariantsForSale(ctx, tx, seller, ids, catalog.ForStaff)
	if err != nil {
		return nil, fmt.Errorf("đọc biến thể hỏi giá chiến dịch: %w", err)
	}
	vs := make([]catalog.SaleVariant, 0, len(sale))
	for _, id := range ids {
		if v, ok := sale[id]; ok {
			vs = append(vs, v)
			delete(sale, id) // mã gửi hai lần chỉ trả một dòng
		}
	}
	running, err := runningCampaigns(ctx, tx, seller, vs, promotion.PlaceStaff, now)
	if err != nil {
		return nil, err
	}
	out := make([]CampaignPrice, 0, len(vs))
	for _, v := range vs {
		out = append(out, campaignPrice(v, running))
	}
	return out, nil
}

// campaignPrice là giá hiện tại của biến thể v theo các chiến dịch thắng running.
func campaignPrice(v catalog.SaleVariant, running map[uuid.UUID]promotion.Applied) CampaignPrice {
	out := CampaignPrice{VariantID: v.ID, ListPrice: v.Price}
	if a, ok := running[v.ID]; ok {
		out.Campaign = &ItemCampaign{
			ID: a.CampaignID, Name: a.Name, Revision: a.Revision, Percent: a.Percent, UnitDiscount: a.Discount, NoCoupon: !a.AllowCoupon,
		}
	}
	return out
}

// runningCampaigns trả chiến dịch thắng của các biến thể vs ở now cho nơi hỏi place (danh mục của mẫu đọc từ
// catalog.products_v).
func runningCampaigns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, vs []catalog.SaleVariant, place promotion.Place, now time.Time,
) (map[uuid.UUID]promotion.Applied, error) {
	if len(vs) == 0 {
		return map[uuid.UUID]promotion.Applied{}, nil
	}
	var products []uuid.UUID
	for _, v := range vs {
		if !slices.Contains(products, v.ProductID) {
			products = append(products, v.ProductID)
		}
	}
	rows, err := store.New(tx).ProductCategories(ctx, store.ProductCategoriesParams{SellerID: seller, ProductIds: products})
	if err != nil {
		return nil, fmt.Errorf("đọc danh mục của mẫu: %w", err)
	}
	cats := make(map[uuid.UUID]uuid.UUID, len(rows))
	for _, r := range rows {
		if r.CategoryID.Valid {
			cats[r.ProductID] = uuid.UUID(r.CategoryID.Bytes)
		}
	}
	refs := make([]promotion.VariantRef, len(vs))
	for i, v := range vs {
		refs[i] = promotion.VariantRef{VariantID: v.ID, ProductID: v.ProductID, CategoryID: cats[v.ProductID], ListPrice: v.Price}
	}
	out, err := promotion.ActiveForVariants(ctx, tx, seller, refs, place, now)
	if err != nil {
		return nil, fmt.Errorf("chiến dịch của dòng đơn: %w", err)
	}
	return out, nil
}

// applyCampaigns đặt chiến dịch và giảm dòng cho lines (cùng thứ tự với in): dòng nêu chiến dịch phải đúng chiến dịch, đúng
// số tiền giảm lúc now, không thì giá hiện tại của nó nằm trong kết quả; auto: dòng không nêu, không gõ giá, không giảm tay
// được tự áp chiến dịch đang chạy.
func applyCampaigns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, in []LineInput, lines []line, auto bool, now time.Time,
) ([]CampaignPrice, error) {
	self := func(l LineInput) bool { return auto && l.UnitPrice == nil && l.LineDiscount == 0 }
	var vs []catalog.SaleVariant
	for i, l := range in {
		if l.Campaign != nil || self(l) {
			vs = append(vs, lines[i].variant)
		}
	}
	running, err := runningCampaigns(ctx, tx, seller, vs, promotion.PlaceStaff, now)
	if err != nil {
		return nil, err
	}
	var changed []CampaignPrice
	for i, l := range in {
		p := campaignPrice(lines[i].variant, running)
		switch {
		case l.Campaign != nil && !p.Campaign.is(l.Campaign):
			changed = append(changed, p)
		case p.Campaign != nil && (l.Campaign != nil || self(l)):
			lines[i].campaign, lines[i].discount = p.Campaign, l.LineDiscount+p.Campaign.total(l.Quantity)
		}
	}
	return changed, nil
}

// withoutCampaign bỏ phần giảm chiến dịch off khỏi giảm dòng: giảm chiến dịch không phải giảm tay, không xét ngưỡng duyệt.
func withoutCampaign(t pricing.Totals, off int64) pricing.Totals {
	t.LineDiscountTotal -= off
	return t
}

// writeCampaign ghi chiến dịch c (nil: xóa dấu) lên dòng qty cái của biến thể variant trong đơn orderID.
func writeCampaign(ctx context.Context, q *store.Queries, seller, orderID, variant uuid.UUID, c *ItemCampaign, qty int32) error {
	p := store.SetOrderItemWebCampaignParams{SellerID: seller, OrderID: orderID, VariantID: variant}
	if c != nil {
		p.CampaignID = pgtype.UUID{Bytes: c.ID, Valid: true}
		p.CampaignRevision = pgtype.Int4{Int32: int32(c.Revision), Valid: true} //nolint:gosec // G115: revision của promotion là int4
		p.CampaignPercent = pgtype.Int4{Int32: int32(c.Percent), Valid: true}   //nolint:gosec // G115: 1–99
		p.CampaignDiscount = pgtype.Int8{Int64: c.total(qty), Valid: true}
		p.NoCoupon = c.NoCoupon
	}
	n, err := q.SetOrderItemWebCampaign(ctx, p)
	if err != nil {
		return fmt.Errorf("ghi chiến dịch lên dòng đơn: %w", err)
	}
	if n != 1 {
		return errCampaignRowMoved
	}
	return nil
}

// attachCampaigns đọc chiến dịch của các dòng đơn o vào Item.Campaign. Đơn web giữ nil: giá của nó khách đã chốt trên web,
// sửa đơn web không theo luật ở đây.
func attachCampaigns(ctx context.Context, q *store.Queries, o *Order) error {
	if o.Channel == ChannelWeb {
		return nil
	}
	rows, err := q.ItemCampaigns(ctx, store.ItemCampaignsParams{SellerID: o.SellerID, OrderID: o.ID})
	if err != nil {
		return fmt.Errorf("đọc chiến dịch của dòng đơn: %w", err)
	}
	for _, r := range rows {
		i := slices.IndexFunc(o.Items, func(it Item) bool { return it.ID == r.ID })
		if i < 0 {
			continue
		}
		o.Items[i].Campaign = &ItemCampaign{
			ID: r.WebCampaignID.Bytes, Name: r.Name, Revision: int(r.WebCampaignRevision.Int32), Percent: int(r.WebCampaignPercent.Int32),
			UnitDiscount: r.WebCampaignDiscount.Int64 / int64(o.Items[i].Qty), NoCoupon: r.NoCoupon,
		}
	}
	return nil
}

// manualDiscount là giảm tay của dòng: giảm chiến dịch không tính.
func (it Item) manualDiscount() int64 {
	if it.Campaign != nil {
		return it.LineDiscount - it.Campaign.total(it.Qty)
	}
	return it.LineDiscount
}

// asInput đổi dòng đã lưu về dòng nhập để so khi gửi lại cùng khóa (replay): dòng có chiến dịch là dòng nêu chiến dịch đó,
// hay dòng trống khi đơn tự áp chiến dịch (auto).
func (it Item) asInput(auto bool) LineInput {
	l := LineInput{VariantID: it.VariantID, Quantity: it.Qty, LineDiscount: it.manualDiscount()}
	if !auto {
		l.Campaign = it.Campaign.Claim()
	}
	return l
}

// couponNet là nền mã của đơn đã tính t (chưa có mã). Đơn có dòng cấm mã (blocked): chỉ dòng được áp, nền từng dòng là tiền
// sau giảm dòng và giảm cấp đơn; bases là nền chia mã về dòng. Không dòng nào cấm mã: bases nil, nền là cả tạm tính sau giảm.
func couponNet(t pricing.Totals, blocked func(i int) bool) (bases []int64, base int64) {
	some := false
	lines := slices.Clone(t.Lines)
	for i := range lines {
		lines[i].Base = lines[i].Net
		some = some || blocked(i)
	}
	if !some {
		return nil, t.Subtotal - t.LineDiscountTotal - t.OrderDiscount
	}
	return couponBases(lines, func(i int) bool { return !blocked(i) })
}
