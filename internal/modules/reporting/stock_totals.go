package reporting

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Tổng tồn và giá trị tồn hôm nay (docs/plan/ky-thuat/tong-quan-may-chu.md, PR TQ-3): bằng tổng mọi dòng của báo cáo tồn
// hôm nay (stock.go) với cùng bộ lọc. Câu SQL ở stock_totals_dynsql.go.

// StockTotalsFilter là bộ lọc của tổng tồn: các kho (rỗng: mọi kho trong phạm vi), tiền tố SKU như StockPage.SKUPrefix,
// một sản phẩm (nil: mọi sản phẩm), chữ tìm và mức tồn như báo cáo tồn.
type StockTotalsFilter struct {
	WarehouseIDs []uuid.UUID
	Q            string
	ProductID    *uuid.UUID
	StockMatch
}

// StockTotals là tổng tồn. Quantity là tổng on_hand; Available là tổng Có thể bán, có thể âm. SaleValue, CostValue =
// Có thể bán × giá bán, × Giá vốn (đồng), chỉ cộng dòng Có thể bán > 0. Biến thể chưa có Giá vốn không vào CostValue và được đếm
// một lần ở MissingCost, dù nằm ở mấy kho. Rows là số dòng (biến thể × kho) khớp bộ lọc, MissingCostRows là số dòng
// trong đó có Có thể bán > 0 mà chưa có Giá vốn; MissingCost đếm biến thể theo cùng luật. CostValue nil (MissingCost, MissingCostRows 0) khi người xem không được xem giá vốn.
type StockTotals struct {
	Quantity, Held, InTransit, Available, SaleValue int64
	CostValue                                       *int64
	MissingCost, MissingCostRows, Rows              int64
}

// InventoryTotals tính tổng tồn hôm nay trong phạm vi kho của s. seeCost: người xem có quyền catalog.cost.read; sai thì
// không đọc Giá vốn. Lọc có kho ngoài phạm vi → ErrWarehouseForbidden; tiền tố SKU hay chữ tìm quá dài, mức tồn lạ →
// ErrBadParams.
func InventoryTotals(ctx context.Context, tx pgx.Tx, s DataScope, f StockTotalsFilter, seeCost bool) (StockTotals, error) {
	a, err := StockPage{SKUPrefix: f.Q}.resolve()
	if err != nil {
		return StockTotals{}, err
	}
	if err := f.apply(&a); err != nil {
		return StockTotals{}, err
	}
	for _, id := range f.WarehouseIDs {
		if err := (stockPage{warehouse: &id}).checkWarehouse(s); err != nil {
			return StockTotals{}, err
		}
	}
	return stockTotalsRow(ctx, tx, s, a, f, seeCost)
}

// InventoryTotals tính tổng tồn cho người gọi u. Như Filters, không lấy chỗ của báo cáo (khối của màn Tổng quan, không có
// bản chạy nền); câu vẫn bị hạn giờ của TxReport.
func (r *Interactive) InventoryTotals(ctx context.Context, u identity.AuthUser, f StockTotalsFilter, seeCost bool) (StockTotals, error) {
	var out StockTotals
	err := r.readScoped(ctx, u, func(tx pgx.Tx, s DataScope) error {
		t, err := InventoryTotals(ctx, tx, s, f, seeCost)
		out = t
		return err
	})
	if err != nil {
		return StockTotals{}, fmt.Errorf("tổng tồn: %w", err)
	}
	return out, nil
}
