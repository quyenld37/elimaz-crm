package queries

import "github.com/google/uuid"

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

// OrderCountSQL cho orders_dynsql_test đọc câu mà OrderLabelCounts chạy.
func OrderCountSQL(f OrderFilter) (string, []any, error) { return orderCountSQL(f) }

// ProductSold30SQL, OrderThumbsSQL: câu cố định của ProductSold30, OrderLineThumbs.
const (
	ProductSold30SQL = productSold30SQL
	OrderThumbsSQL   = orderThumbsSQL
	// OrderItemImagesSQL: câu cố định của OrderItemImages (Task 593).
	OrderItemImagesSQL = orderItemImagesSQL
	ProductSizesSQL    = productSizesSQL
)

// ItemExtrasSQL cho explain_test đọc câu mà ItemExtras chạy (withWarehouse: có cột có thể bán).
func ItemExtrasSQL(withWarehouse bool) string { return itemExtrasSQL(withWarehouse) }

// BalanceCountsSQL, BalanceProductsSQL cho explain_test đọc câu mà BalanceCounts, BalanceProducts chạy.
func BalanceCountsSQL() string { return balanceCountsSQL() }

const BalanceProductsSQL = balanceProductsSQL
