package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng ngưỡng nhóm khách (Task 573, HV19): platform.settings khóa "customer_segments". Đọc cần customer.read, sửa cần
// order.settings.manage (QĐ-573-3: chủ, quản lý; không thêm quyền mới). Audit ghi ở đây, cùng tx.

// GetCustomerSegmentSettings (GET /api/v1/customer-segment-settings): chưa lưu lần nào → mặc định, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCustomerSegmentSettings(ctx context.Context) (gen.GetCustomerSegmentSettingsRes, error) {
	var th customer.SegmentThresholds
	var version int64
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		th, version, err = customer.LoadSegmentSettings(ctx, tx)
		return err //nolint:wrapcheck // customer đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc ngưỡng nhóm khách: %w", err)
	}
	return segmentSettingsOut(th, version), nil
}

// UpdateCustomerSegmentSettings (PUT /api/v1/customer-segment-settings): ghi cả bộ khi version khớp (0: chưa lưu lần
// nào); ngoài khoảng → 422 setting_out_of_range; version cũ → 409 version_conflict. Từ chối không lưu theo khóa chống trùng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCustomerSegmentSettings(ctx context.Context, req *gen.UpdateCustomerSegmentSettingsRequest, _ gen.UpdateCustomerSegmentSettingsParams) (gen.UpdateCustomerSegmentSettingsRes, error) {
	next := customer.SegmentThresholds{
		FrequentMinDelivered: int(req.FrequentMinDelivered), BigSpendMin: req.BigSpendMin, LapsedDays: int(req.LapsedDays),
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isCustomerRefusal, "ghi ngưỡng nhóm khách",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := customer.LoadSegmentSettings(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // customer đã bọc
			}
			version, err := customer.SaveSegmentSettings(ctx, tx, next, req.Version, u.UserID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của customer
			}
			return segmentSettingsOut(next, version), h.audit(ctx, tx, u, "customer.segment_settings.update",
				"customer.segment_settings", u.TenantID, before.AuditFields(), next.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.CustomerSegmentSettings), nil //nolint:forcetypeassert // fn trên trả *gen.CustomerSegmentSettings
}

func segmentSettingsOut(th customer.SegmentThresholds, version int64) *gen.CustomerSegmentSettings {
	return &gen.CustomerSegmentSettings{
		FrequentMinDelivered: int32n(th.FrequentMinDelivered), BigSpendMin: th.BigSpendMin, LapsedDays: int32n(th.LapsedDays),
		Version: version,
	}
}
