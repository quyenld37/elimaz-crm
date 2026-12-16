package order

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
)

// nextCode là chỗ duy nhất sinh mã đơn: "DH" + 8 chữ số ngẫu nhiên (crypto/rand). Chủ shop 16/12: mã khách thấy không
// được đánh số liên tiếp (dò được đơn của người khác, lộ số đơn của shop); thay sequence của Q26. Mã cũ DH0000001… giữ.
// Vẫn khớp CHECK ^DH[0-9]{7,}$ và ô tìm "DH" + số.
// shortcut: hai đơn cùng lúc rút trúng cùng một mã chưa có (xác suất ~1e-8) thì đơn sau lỗi unique, khách đặt lại; đổi
// sang bắt lỗi unique rồi thử lại nếu shop lên hàng triệu đơn.
func nextCode(ctx context.Context, tx pgx.Tx) (string, error) {
	q := store.New(tx)
	for range 8 {
		n, err := rand.Int(rand.Reader, big.NewInt(100_000_000))
		if err != nil {
			return "", fmt.Errorf("sinh mã đơn: %w", err)
		}
		code := fmt.Sprintf("DH%08d", n.Int64())
		taken, err := q.OrderCodeTaken(ctx, code)
		if err != nil {
			return "", fmt.Errorf("sinh mã đơn: %w", err)
		}
		if !taken {
			return code, nil
		}
	}
	return "", errors.New("sinh mã đơn: 8 lần rút đều trùng mã đã có")
}

// nextReturnCode là chỗ duy nhất sinh mã phiếu trả (kế hoạch M2, Task M2-05): 'TH' || lpad(nextval(
// 'ord.return_code_seq'), 7, '0'). Cùng cách của nextCode: không khóa dòng, có thể nhảy số, không trùng.
func nextReturnCode(ctx context.Context, tx pgx.Tx) (string, error) {
	code, err := store.New(tx).NextReturnCode(ctx)
	if err != nil {
		return "", fmt.Errorf("sinh mã phiếu trả: %w", err)
	}
	return code, nil
}

// Codes trả mã đơn của các đơn ids thuộc người bán sellerID (ADR-29); id không có, của người bán hay tenant khác bị bỏ.
// Dùng cho danh sách lượt dùng mã giảm giá (Task M2-14): chỉ mã đơn, không nội dung.
func Codes(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := make(map[uuid.UUID]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).OrderCodes(ctx, store.OrderCodesParams{SellerID: sellerID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc mã đơn: %w", err)
	}
	for _, r := range rows {
		out[r.ID] = r.Code
	}
	return out, nil
}

// ItemOrder là đơn của một dòng đơn: mã đơn và mã hiển thị.
type ItemOrder struct {
	OrderID uuid.UUID
	Code    string
}

// ItemOrders trả đơn của các dòng đơn itemIDs thuộc người bán sellerID (ADR-29), theo mã dòng đơn; dòng không có, của
// người bán hay tenant khác bị bỏ. Dùng cho danh sách đơn đang giữ biến thể thiếu sau kiểm kho (Task 406): chỉ mã, không
// nội dung đơn.
func ItemOrders(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, itemIDs []uuid.UUID) (map[uuid.UUID]ItemOrder, error) {
	out := make(map[uuid.UUID]ItemOrder, len(itemIDs))
	if len(itemIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).ItemOrders(ctx, store.ItemOrdersParams{SellerID: sellerID, ItemIds: itemIDs})
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của dòng đơn: %w", err)
	}
	for _, r := range rows {
		out[r.ItemID] = ItemOrder{OrderID: r.OrderID, Code: r.Code}
	}
	return out, nil
}
