package order

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
)

// ListExtra là phần của dòng danh sách đơn mà view công bố không có: địa chỉ giao (có SĐT, địa chỉ: chỉ đưa vào thân
// trả về, không vào log hay audit) kèm tên tỉnh, xã theo danh mục (rỗng khi không có mã hay mã không còn trong danh
// mục), ghi chú gửi hãng, và liên kết đơn gốc, đơn trả hàng.
type ListExtra struct {
	ShipAddress            ShipAddress
	ProvinceName, WardName string
	CarrierNote            string
	Links                  ReturnLinks // đơn gốc, đơn trả hàng liên quan (ADR-52)
}

// ListExtras trả ListExtra của các đơn ids của người bán sellerID, hai câu cho cả trang (đơn của người bán, tenant
// khác hay đã xóa: không có trong kết quả). Chạy trong tenancy.WithTenant.
func ListExtras(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]ListExtra, error) {
	out := make(map[uuid.UUID]ListExtra, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	q := store.New(tx)
	links, err := readReturnLinks(ctx, q, sellerID, ids)
	if err != nil {
		return nil, err
	}
	rows, err := q.OrderListExtras(ctx, store.OrderListExtrasParams{SellerID: sellerID, Ids: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc địa chỉ giao của các đơn: %w", err)
	}
	for _, r := range rows {
		x := ListExtra{CarrierNote: r.CarrierNote, ProvinceName: r.ProvinceName, WardName: r.WardName, Links: links[r.ID]}
		if err := json.Unmarshal(r.ShipAddress, &x.ShipAddress); err != nil {
			return nil, fmt.Errorf("đọc địa chỉ giao của đơn: %w", err)
		}
		out[r.ID] = x
	}
	return out, nil
}

// AdminUnitNames tra tên tỉnh, xã của các địa chỉ addrs theo mã (danh mục customer.admin_units_v), để hiện; mã rỗng hay
// không còn trong danh mục thì không có trong kết quả. Chạy trong tenancy.WithTenant.
func AdminUnitNames(ctx context.Context, tx pgx.Tx, addrs ...ShipAddress) (map[string]string, error) {
	codes := []string{}
	for _, a := range addrs {
		for _, c := range []string{a.ProvinceCode, a.WardCode} {
			if c != "" {
				codes = append(codes, c)
			}
		}
	}
	out := map[string]string{}
	if len(codes) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).OrderAdminUnitNames(ctx, codes)
	if err != nil {
		return nil, fmt.Errorf("đọc tên tỉnh, xã của địa chỉ giao: %w", err)
	}
	for _, r := range rows {
		out[r.Code] = r.Name
	}
	return out, nil
}
