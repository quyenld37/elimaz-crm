package httpapi

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
)

// ListOldAdminUnits (GET /api/v1/old-admin-units, x-authenticated như listAdminUnits): địa giới trước 01/07/2025; parent
// rỗng → tỉnh cũ, mã tỉnh → quận huyện, mã quận huyện → xã kèm các xã mới.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListOldAdminUnits(ctx context.Context, params gen.ListOldAdminUnitsParams) (gen.ListOldAdminUnitsRes, error) {
	var units []customer.OldUnit
	err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		units, err = customer.ListOldUnits(ctx, tx, params.Parent.Or(""))
		return err //nolint:wrapcheck // lỗi của customer đã bọc
	})
	if err != nil {
		return nil, fmt.Errorf("đọc danh mục địa giới cũ: %w", err)
	}
	out := &gen.OldAdminUnitList{Items: make([]gen.OldAdminUnit, 0, len(units))}
	for _, u := range units {
		item := gen.OldAdminUnit{Code: u.Code, Name: u.Name, NewAreas: make([]gen.NewArea, 0, len(u.Successors))}
		for _, s := range u.Successors {
			item.NewAreas = append(item.NewAreas, gen.NewArea{
				ProvinceCode: s.Province.Code, ProvinceName: s.Province.Name, WardCode: s.Ward.Code, WardName: s.Ward.Name,
			})
		}
		out.Items = append(out.Items, item)
	}
	return out, nil
}

// oldAreaOut là phần địa chỉ cũ của địa chỉ trả về; không có khi địa chỉ nhập theo tỉnh, xã hiện hành.
func oldAreaOut(a customer.OldArea) gen.OptOldArea {
	if a.WardCode == "" {
		return gen.OptOldArea{}
	}
	return gen.NewOptOldArea(gen.OldArea(a))
}

// oldAreasOf tra địa chỉ cũ của các địa chỉ giao trong rows (chỉ hỏi database khi có đơn nhập theo địa chỉ cũ).
func oldAreasOf[T any](ctx context.Context, tx pgx.Tx, rows []T, addr func(T) order.ShipAddress) (map[string]customer.OldArea, error) {
	codes := make([]string, 0, len(rows))
	for _, r := range rows {
		codes = append(codes, addr(r).OldWardCode)
	}
	return customer.OldAreas(ctx, tx, codes...) //nolint:wrapcheck // customer đã bọc
}
