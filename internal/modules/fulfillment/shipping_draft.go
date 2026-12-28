package fulfillment

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// ShippingDraft là lựa chọn gửi hãng nhân viên nhập ở đơn trước khi có vận đơn (PR 11): dòng giá đã chọn (tài khoản,
// dịch vụ), kiện, khai giá, tùy chọn. Số 0, con trỏ nil: chưa nhập, lúc gửi dùng mặc định. FeeOnRefuse trỏ tới 0: đã tắt.
type ShippingDraft struct {
	CarrierAccountID                         *uuid.UUID
	Service                                  string
	WeightGrams, LengthCm, WidthCm, HeightCm int
	DeclaredValue, FeeOnRefuse               *int64
	PartialDelivery                          bool
}

// SaveShippingDraft thay cả bộ lựa chọn của đơn orderID trong tx của bên gọi, bên gọi đang khóa hay vừa chèn đơn.
func SaveShippingDraft(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, d ShippingDraft) error {
	p := store.UpsertShippingDraftParams{
		OrderID: orderID, Service: d.Service, WeightGrams: optInt4(d.WeightGrams), LengthCm: optInt4(d.LengthCm),
		WidthCm: optInt4(d.WidthCm), HeightCm: optInt4(d.HeightCm), DeclaredValue: optInt8(d.DeclaredValue),
		FeeOnRefuse: optInt8(d.FeeOnRefuse), PartialDelivery: d.PartialDelivery,
	}
	if d.CarrierAccountID != nil {
		p.CarrierAccountID = pgtype.UUID{Bytes: *d.CarrierAccountID, Valid: true}
	}
	if err := store.New(tx).UpsertShippingDraft(ctx, p); err != nil {
		return fmt.Errorf("ghi lựa chọn gửi hãng của đơn: %w", err)
	}
	return nil
}

// GetShippingDraft đọc lựa chọn của đơn orderID; nil khi chưa nhập.
func GetShippingDraft(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (*ShippingDraft, error) {
	r, err := store.New(tx).GetShippingDraft(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil //nolint:nilnil // chưa nhập không phải lỗi
	}
	if err != nil {
		return nil, fmt.Errorf("đọc lựa chọn gửi hãng của đơn: %w", err)
	}
	d := &ShippingDraft{
		Service: r.Service, WeightGrams: int(r.WeightGrams.Int32), LengthCm: int(r.LengthCm.Int32),
		WidthCm: int(r.WidthCm.Int32), HeightCm: int(r.HeightCm.Int32), DeclaredValue: int8Ptr(r.DeclaredValue),
		FeeOnRefuse: int8Ptr(r.FeeOnRefuse), PartialDelivery: r.PartialDelivery,
	}
	if r.CarrierAccountID.Valid {
		id := uuid.UUID(r.CarrierAccountID.Bytes)
		d.CarrierAccountID = &id
	}
	return d, nil
}
