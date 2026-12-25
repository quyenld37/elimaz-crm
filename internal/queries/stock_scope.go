package queries

import "github.com/google/uuid"

// StockScope là phạm vi kho người gọi được xem: mọi kho, hoặc đúng các kho WarehouseIDs (rỗng: không kho nào).
// Hidden: người gọi không có quyền xem kho, không đọc gì.
type StockScope struct {
	AllWarehouses bool
	WarehouseIDs  []uuid.UUID
	Hidden        bool
}
