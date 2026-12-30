package reporting

import (
	"cmp"
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Sản phẩm bán chạy theo hàng đã giao (docs/plan/ky-thuat/bao-cao-may-chu.md, PR BC-3): báo cáo Bán chạy và khối cùng tên của
// Tổng quan. Cùng tập dòng với Doanh thu (salesLinesSQL) nên hai báo cáo cùng kỳ luôn cùng Tổng; Chiết khấu ở đây
// còn gồm phần tiêu điểm (Doanh thu tách thành cột riêng). Khác bestsellers.go, nơi SL
// bán có thể tính trên đơn vừa lên và không có chiết khấu, lợi nhuận.

// Cột và chiều sắp xếp của bán chạy.
const (
	SellerSortQuantity = "quantity" // bán trừ trả
	SellerSortDiscount = "discount"
	SellerSortRevenue  = "revenue"
	SellerSortProfit   = "profit" // cần catalog.cost.read

	SortDesc = "desc"
	SortAsc  = "asc"
)

// Số dòng một trang của bán chạy.
const (
	DefaultSellersLimit = 20
	MaxSellersLimit     = 200
	maxSellersOffset    = 100_000
)

// SellersParams là kỳ, mức gộp (LevelSKU mặc định, LevelProduct), sắp xếp (mặc định SL bán giảm dần), bộ lọc và trang.
// CategoryIDs gồm cả danh mục con. WarehouseIDs là kho của đơn, và là kho đếm Tồn. Q khớp như ô tìm của báo cáo tồn.
type SellersParams struct {
	Period                    Period
	Level, Sort, Dir          string
	CategoryIDs, WarehouseIDs []uuid.UUID
	Q                         string
	Limit, Offset             int
}

// SellerSums là các số của một dòng hay của Tổng. Sold, SoldAmount: hàng khách đã nhận; Returned, ReturnedAmount: hàng khách trả
// kho đã nhận (đều không âm, tiền trước giảm giá). Revenue = SoldAmount − ReturnedAmount − Discount, có thể âm. Profit chỉ tính
// trên dòng có Giá vốn, MissingCost là số dòng thiếu; người xem thiếu DataScope.CostRead thì cả hai bằng 0 và không được trả ra
// ngoài. OnHand: Tồn hiện tại, nil khi người xem không được xem tồn ở kho đang lọc.
type SellerSums struct {
	OnHand                                                                             *int64
	Sold, Returned, SoldAmount, ReturnedAmount, Discount, Revenue, Profit, MissingCost int64
}

// SellerRow là một biến thể, hay một mẫu ở LevelProduct (VariantID nil, SKU là mã mẫu, Color và Size rỗng).
type SellerRow struct {
	ProductID              uuid.UUID
	VariantID              *uuid.UUID
	SKU, Name, Color, Size string
	SellerSums
}

// SellersReport là một trang đã sắp, Tổng và số dòng của mọi trang.
type SellersReport struct {
	Rows  []SellerRow
	Total SellerSums
	Count int64
}

// resolve điền mặc định rồi kiểm: giá trị lạ → ErrBadParams; sắp theo lợi nhuận mà không được xem giá vốn → ErrForbidden, vì thứ
// tự dòng cũng lộ lợi nhuận.
func (p SellersParams) resolve(s DataScope) (SellersParams, error) {
	p.Level, p.Sort = cmp.Or(p.Level, LevelSKU), cmp.Or(p.Sort, SellerSortQuantity)
	p.Dir, p.Limit = cmp.Or(p.Dir, SortDesc), cmp.Or(p.Limit, DefaultSellersLimit)
	_, okSort := sellerSortSQL[p.Sort]
	_, okLevel := sellerLevelSQL[p.Level]
	switch {
	case !okLevel:
		return p, fmt.Errorf("mức %q: %w", p.Level, ErrBadParams)
	case !okSort:
		return p, fmt.Errorf("sắp xếp theo %q: %w", p.Sort, ErrBadParams)
	case p.Dir != SortDesc && p.Dir != SortAsc:
		return p, fmt.Errorf("chiều sắp xếp %q: %w", p.Dir, ErrBadParams)
	case p.Limit < 1 || p.Limit > MaxSellersLimit || p.Offset < 0 || p.Offset > maxSellersOffset:
		return p, fmt.Errorf("trang limit %d, offset %d: %w", p.Limit, p.Offset, ErrBadParams)
	case p.Sort == SellerSortProfit && !s.CostRead:
		return p, fmt.Errorf("sắp xếp bán chạy theo lợi nhuận: %w", ErrForbidden)
	}
	var err error
	p.Q, err = stockSearchText(p.Q)
	return p, err
}

// seesStock cho biết s được xem tồn ở mọi kho đang lọc (rỗng: có ít nhất một kho được xem, Tồn chỉ cộng các kho đó).
func (s DataScope) seesStock(warehouses []uuid.UUID) bool {
	hidden := func(id uuid.UUID) bool { return !slices.Contains(s.WarehouseIDs, id) }
	return !s.NoInventory() && (s.AllWarehouses || !slices.ContainsFunc(warehouses, hidden))
}

// TopSellers tính bán chạy của kỳ cho phạm vi s bằng một câu, nên cộng mọi trang luôn bằng Tổng. Bằng nhau thì theo SKU. Thiếu
// người bán, thiếu kỳ, tham số lạ → ErrBadParams; xem SellersParams.resolve.
func TopSellers(ctx context.Context, tx pgx.Tx, s DataScope, p SellersParams) (SellersReport, error) {
	p, err := p.resolve(s)
	if err != nil {
		return SellersReport{}, err
	}
	rows, err := sellerRows(ctx, tx, s, p)
	if err != nil {
		return SellersReport{}, err
	}
	out := SellersReport{Rows: make([]SellerRow, 0, len(rows))}
	for _, r := range rows {
		if r.Pos == 0 { // dòng Tổng, luôn có
			out.Total, out.Count = r.SellerSums, r.Count
			continue
		}
		out.Rows = append(out.Rows, r.SellerRow)
	}
	return out, nil
}

// TopSellers tính bán chạy cho người gọi u. p.Period bị bỏ qua, kỳ đọc từ pp và trả lại; kỳ sai → lỗi của ParsePeriod. Như
// Interactive.StatusMatrix: không lấy chỗ của báo cáo, câu vẫn bị hạn giờ của TxReport.
func (r *Interactive) TopSellers(ctx context.Context, u identity.AuthUser, pp PeriodParams, p SellersParams) (Period, SellersReport, error) {
	period, err := pp.Period()
	if err != nil {
		return Period{}, SellersReport{}, err
	}
	p.Period = period
	var out SellersReport
	if err := r.readScoped(ctx, u, func(tx pgx.Tx, s DataScope) (err error) {
		out, err = TopSellers(ctx, tx, s, p)
		return err
	}); err != nil {
		return Period{}, SellersReport{}, fmt.Errorf("bán chạy theo hàng đã giao: %w", err)
	}
	return period, out, nil
}
