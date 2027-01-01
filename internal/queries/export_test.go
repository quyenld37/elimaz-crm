package queries

import (
	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// ProductsSQL cho explain_test đọc câu mà ListProducts chạy.
func ProductsSQL(f ProductFilter, inCategory []uuid.UUID) (string, []any, error) {
	return productsSQL(f, inCategory)
}

// BalancesSQL cho explain_test đọc câu mà ListBalances chạy.
func BalancesSQL(f BalanceFilter) (string, []any, error) {
	return balancesSQL(f)
}

// OrderListSQL cho orders_dynsql_test đọc câu mà OrderList chạy.
func OrderListSQL(f OrderFilter, c OrderCursor, limit int) (string, []any, error) {
	return orderListSQL(f, c, limit)
}

// WithTrackingShipments trả f đã có kết quả tra mã vận đơn (như OrderList, OrderCounts làm qua resolveTracking), để
// test kế hoạch dựng câu mà không cần transaction.
func WithTrackingShipments(f OrderFilter, code string, ids []uuid.UUID) OrderFilter {
	f.TrackingCode, f.trackingShipments = NormalizeTrackingCode(code), ids
	return f
}

// OrderLineRowsSQL: câu cố định của OrderLineRows.
const OrderLineRowsSQL = orderLineRowsSQL

// OrderCountSQL cho orders_dynsql_test đọc câu mà OrderLabelCounts chạy.
func OrderCountSQL(f OrderFilter) (string, []any, error) { return orderCountSQL(f) }

// ProductSold30SQL: câu cố định của ProductSold30.
const (
	ProductSold30SQL = productSold30SQL
	// OrderItemImagesSQL: câu cố định của OrderItemImages (Task 593).
	OrderItemImagesSQL = orderItemImagesSQL
	// OrderItemWeightsSQL: câu cố định của OrderItemWeights.
	OrderItemWeightsSQL = orderItemWeightsSQL
	ProductSizesSQL     = productSizesSQL
)

// ItemExtrasSQL cho explain_test đọc câu mà ItemExtras chạy (withWarehouse: có cột có thể bán).
func ItemExtrasSQL(withWarehouse bool) string { return itemExtrasSQL(withWarehouse) }

// BalanceCountsSQL, BalanceProductsSQL cho explain_test đọc câu mà BalanceCounts, BalanceProducts chạy.
func BalanceCountsSQL() string { return balanceCountsSQL() }

const BalanceProductsSQL = balanceProductsSQL

// ProductsStatementSQL: câu đầy đủ ListProducts chạy (có cột tổng).
func ProductsStatementSQL(f ProductFilter, inCategory []uuid.UUID) (string, []any, error) {
	q, err := buildProductsQuery(f, inCategory)
	if err != nil {
		return "", nil, err
	}
	return q.statement(), q.args, nil
}

// ProductVariantsSQL cho explain_test đọc câu mà ProductVariants chạy.
func ProductVariantsSQL(sellerID uuid.UUID, productIDs []uuid.UUID, f StockScope) (string, []any) {
	return productVariantsSQL(sellerID, productIDs, f)
}

// CustomerListSQL cho customers_dynsql_test đọc câu trang mà Customers chạy.
func CustomerListSQL(f CustomerFilter) (string, []any, error) { return customerListSQL(f) }

// StatusGroupCond cho test so điều kiện SQL của nhóm trạng thái với orderview.StatusGroupOf.
func StatusGroupCond(g orderview.StatusGroup) (string, error) { return statusGroupCond(g) }

// ReportColumnCond cho test so điều kiện SQL của cột báo cáo với orderview.ReportColumnOf.
func ReportColumnCond(c orderview.ReportColumn) (string, error) { return reportColumnCond(c) }

// BuiltSQL, CustomerPurchasesSQL cho explain_test đọc hai câu mà CustomerPurchases chạy.
type BuiltSQL = builtSQL

// CustomerPurchasesSQL trả câu một trang và câu đếm.
func CustomerPurchasesSQL(id uuid.UUID, f PurchaseFilter) (page, count BuiltSQL) {
	return customerPurchasesSQL(id, f)
}

// StockMovesSQL cho explain_test đọc câu mà StockMoves chạy (không lọc theo mã).
func StockMovesSQL(f MoveFilter) BuiltSQL { return movesSQL(f, nil, false) }

// StockMoveLinesSQL cho explain_test đọc câu trang mà StockMoveLines chạy; variants nil là mọi mã.
func StockMoveLinesSQL(f MoveFilter, variants []uuid.UUID) BuiltSQL {
	return movesSQL(f, variants, true)
}

func movesSQL(f MoveFilter, variants []uuid.UUID, perVariant bool) BuiltSQL {
	sel, _ := scopeOf(f.Scope, f.WarehouseID)
	sel.from, sel.to, sel.direction, sel.source = f.From, f.To, f.Direction, f.Source
	sel.variants, sel.perVariant = variants, perVariant
	q, _ := stockMovesQuery(sel, f.Cursor, f.Limit)
	return q
}

// MoveDocsOfCodeSQL: câu tìm chứng từ theo mã của StockMoves.
func MoveDocsOfCodeSQL() string { return docsOfCodeSQL() }

// PickColorSize cho products_dynsql_test kiểm phần lọc màu, size mà không cần database.
func PickColorSize(hits []VariantHit, code string, words []string, limit int) []VariantHit {
	return pickColorSize(hits, code, words, limit)
}
