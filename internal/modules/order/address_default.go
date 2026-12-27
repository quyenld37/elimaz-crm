package order

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Điền địa chỉ mặc định của khách vào đơn chưa có địa chỉ (Đơn hàng PR 8). Chỉ hai lệnh ghi: Confirm và gửi hãng
// (FillDefaultAddress); mở đơn chỉ gợi ý (SuggestedAddress). Đơn đã có địa chỉ, dù chưa đủ tỉnh, xã, thì giữ
// nguyên (chủ shop 23/12/2026): đè lên là gửi hàng nhầm chỗ.

// hasAddress: đơn đã có phần nào của nơi giao.
func hasAddress(a ShipAddress) bool { return a.Line != "" || a.ProvinceCode != "" || a.WardCode != "" }

// defaultShipAddress là địa chỉ mặc định của khách customerID dạng địa chỉ giao; nil khi không có hay không còn dùng
// được (mã tỉnh, xã đã đổi).
func defaultShipAddress(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (*ShipAddress, error) {
	d, err := customer.DefaultAddress(ctx, tx, customerID)
	if err != nil {
		return nil, fmt.Errorf("địa chỉ mặc định của khách: %w", err)
	}
	if d == nil {
		return nil, nil //nolint:nilnil // khách không có địa chỉ mặc định không phải lỗi
	}
	clean, err := CheckShipAddress(ctx, tx, ShipAddress{
		Name: string(d.Name), Phone: d.Phone, Line: logging.Address(d.Line), ProvinceCode: d.ProvinceCode, WardCode: d.WardCode,
		OldWardCode: d.OldArea.WardCode,
	})
	for _, bad := range []error{
		ErrInvalidInput, ErrAddressIncomplete, customer.ErrUnknownAdminUnit, customer.ErrWardNotInProvince,
	} {
		if errors.Is(err, bad) {
			return nil, nil //nolint:nilnil // địa chỉ cũ không dùng được: coi như không có
		}
	}
	if err != nil {
		return nil, err
	}
	return &clean, nil
}

// SuggestedAddress là địa chỉ mặc định của khách để màn điền sẵn vào form của đơn d (bấm Lưu mới ghi), khi đơn còn sửa
// được địa chỉ mà chưa có; nil khi đơn đã có địa chỉ hay khách không có địa chỉ mặc định dùng được. Địa chỉ lấy từ hồ sơ
// khách, không phải của đơn: bên gọi chỉ trả cho người có quyền customer.detail và order.update.
func SuggestedAddress(ctx context.Context, tx pgx.Tx, d OrderDetail) (*ShipAddress, error) {
	if !d.EditScope.Address || hasAddress(d.ShipAddress) {
		return nil, nil //nolint:nilnil // không có gì để gợi ý không phải lỗi
	}
	return defaultShipAddress(ctx, tx, d.CustomerID)
}

// fillDefaultAddress chép địa chỉ mặc định của khách vào đơn o đã khóa khi đơn chưa có địa chỉ: ghi địa chỉ (version + 1),
// order.updated (seq = version mới), báo hiệu; cập nhật AddressComplete, Version, AddressFilled của o. Đơn đã có địa chỉ,
// khách không có địa chỉ mặc định → không ghi gì.
func (w Writer) fillDefaultAddress(ctx context.Context, tx pgx.Tx, o *Order, a Actor, now time.Time) error {
	if o.AddressComplete {
		return nil
	}
	cur, err := Get(ctx, tx, o.SellerID, o.ID) // o từ dòng khóa không có địa chỉ
	if err != nil || hasAddress(cur.ShipAddress) {
		return err
	}
	addr, err := defaultShipAddress(ctx, tx, o.CustomerID)
	if err != nil || addr == nil {
		return err
	}
	raw, err := json.Marshal(*addr)
	if err != nil {
		return fmt.Errorf("ghi địa chỉ mặc định: %w", err)
	}
	phone, reversed := normalizedShipPhone(addr.Phone)
	version, err := store.New(tx).SetShipAddress(ctx, store.SetShipAddressParams{
		ShipAddress: raw, ShipPhone: string(phone), ShipPhoneReversed: reversed, AddressComplete: true, Now: now,
		SellerID: o.SellerID, ID: o.ID, Version: o.Version,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrVersionConflict // đã khóa: không xảy ra
	}
	if err != nil {
		return fmt.Errorf("ghi địa chỉ mặc định: %w", err)
	}
	o.AddressComplete, o.Version, o.AddressFilled = true, version, true
	if err := w.emit(ctx, tx, a.TenantID, *o, TopicOrderUpdated, version); err != nil {
		return err
	}
	return w.signal(ctx, tx, a.TenantID, *o)
}

// FillDefaultAddress là fillDefaultAddress cho lệnh gửi hãng, trong tx của bên gọi: khóa đơn (ADR-46 nhóm 7) rồi điền; trả
// có điền hay không. Đơn không ở confirmed hay đã có vận đơn hiện hành → không làm gì (gửi hãng tự từ chối). Không có đơn →
// ErrNotFound.
func (w Writer) FillDefaultAddress(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, a Actor, now time.Time,
) (bool, error) {
	r, err := lockLiveOrder(ctx, store.New(tx), sellerID, id)
	if err != nil {
		return false, err
	}
	if r.Status != StatusConfirmed || r.CurrentShipmentID.Valid {
		return false, nil
	}
	o := lockedOrder(r)
	a.TenantID = r.TenantID
	if err := w.fillDefaultAddress(ctx, tx, &o, a, now.UTC()); err != nil {
		return false, err
	}
	return o.AddressFilled, nil
}
