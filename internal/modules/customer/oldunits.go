package customer

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
)

// OldArea là nơi theo địa giới trước 01/07/2025 mà khách đọc: xã, quận huyện, tỉnh cũ. Giá trị rỗng: địa chỉ nhập theo
// tỉnh, xã hiện hành.
type OldArea struct {
	WardCode, WardName         string
	DistrictCode, DistrictName string
	ProvinceCode, ProvinceName string
}

// OldUnit là một đơn vị của danh mục cũ. Successors chỉ có ở xã: các xã đang dùng nhận xã cũ này (nhiều hơn một khi xã
// cũ bị tách; nhân viên chọn, không tự đoán).
type OldUnit struct {
	Code, Name string
	Successors []AdminUnitPair
}

// ListOldUnits trả các đơn vị cũ ngay dưới parent, theo mã: rỗng → tỉnh cũ, mã tỉnh cũ → quận huyện, mã quận huyện → xã
// kèm Successors. Mã không có trong danh mục cũ cho danh sách rỗng.
func ListOldUnits(ctx context.Context, tx pgx.Tx, parent string) ([]OldUnit, error) {
	q := store.New(tx)
	rows, err := q.ListOldAdminUnits(ctx, pgtype.Text{String: parent, Valid: parent != ""})
	if err != nil {
		return nil, fmt.Errorf("đọc danh mục địa giới cũ: %w", err)
	}
	next, err := q.ListOldWardSuccessors(ctx, parent)
	if err != nil {
		return nil, fmt.Errorf("đọc xã mới của xã cũ: %w", err)
	}
	became := map[string][]AdminUnitPair{}
	for _, r := range next {
		became[r.OldCode] = append(became[r.OldCode], AdminUnitPair{
			Province: AdminUnit{Code: r.ProvinceCode, Level: AdminProvince, Name: r.ProvinceName},
			Ward:     AdminUnit{Code: r.WardCode, Level: AdminWard, ParentCode: r.ProvinceCode, Name: r.WardName},
		})
	}
	out := make([]OldUnit, 0, len(rows))
	for _, r := range rows {
		out = append(out, OldUnit{Code: r.Code, Name: r.Name, Successors: became[r.Code]})
	}
	return out, nil
}

// OldAreas tra nơi theo địa giới cũ của các mã xã cũ codes, để hiện; mã rỗng hay không có thì không có trong kết quả.
func OldAreas(ctx context.Context, tx pgx.Tx, codes ...string) (map[string]OldArea, error) {
	want := make([]string, 0, len(codes))
	for _, c := range codes {
		if c != "" {
			want = append(want, c)
		}
	}
	out := make(map[string]OldArea, len(want))
	if len(want) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).GetOldAreas(ctx, want)
	if err != nil {
		return nil, fmt.Errorf("đọc địa chỉ cũ: %w", err)
	}
	for _, r := range rows {
		out[r.WardCode] = OldArea(r)
	}
	return out, nil
}

// ValidateOldWard kiểm xã cũ oldWardCode đã nhập (trọn hay một phần) vào xã wardCode của địa chỉ; không thì
// ErrUnknownAdminUnit. oldWardCode rỗng: không kiểm gì.
func ValidateOldWard(ctx context.Context, tx pgx.Tx, oldWardCode, wardCode string) error {
	if oldWardCode == "" {
		return nil
	}
	ok, err := store.New(tx).OldWardBecame(ctx, store.OldWardBecameParams{OldCode: oldWardCode, NewCode: wardCode})
	if err != nil {
		return fmt.Errorf("kiểm xã cũ: %w", err)
	}
	if !ok {
		return ErrUnknownAdminUnit
	}
	return nil
}
