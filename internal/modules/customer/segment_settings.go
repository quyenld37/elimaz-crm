package customer

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/settings"
)

// SegmentSettingsKey là khóa ngưỡng nhóm khách trong platform.settings (Task 573, HV19; mẫu fulfillment.SettingsKey).
const SegmentSettingsKey = "customer_segments"

// Khoảng cho phép của ngưỡng: chặn số vô lý (0 đơn, hàng nghìn tỉ đồng), không phải luật nghiệp vụ.
const (
	maxFrequentMinDelivered = 1000
	maxBigSpendMin          = 1_000_000_000_000
	maxLapsedDays           = 3650
)

// SettingOutOfRangeError là chi tiết của ErrSettingOutOfRange: tên JSON của ngưỡng sai đầu tiên.
type SettingOutOfRangeError struct{ Field string }

func (e *SettingOutOfRangeError) Error() string {
	return "customer: ngưỡng " + e.Field + " ngoài khoảng cho phép"
}

// Is cho errors.Is(err, ErrSettingOutOfRange).
func (e *SettingOutOfRangeError) Is(target error) bool { return target == ErrSettingOutOfRange }

// Validate kiểm khoảng: frequentMinDelivered 1–1000, bigSpendMin 1–10^12 đồng, lapsedDays 1–3650.
func (t SegmentThresholds) Validate() error {
	switch {
	case t.FrequentMinDelivered < 1 || t.FrequentMinDelivered > maxFrequentMinDelivered:
		return &SettingOutOfRangeError{Field: "frequentMinDelivered"}
	case t.BigSpendMin < 1 || t.BigSpendMin > maxBigSpendMin:
		return &SettingOutOfRangeError{Field: "bigSpendMin"}
	case t.LapsedDays < 1 || t.LapsedDays > maxLapsedDays:
		return &SettingOutOfRangeError{Field: "lapsedDays"}
	}
	return nil
}

// AuditFields là phần trước/sau của dòng audit khi sửa ngưỡng (chỉ số, không dữ liệu cá nhân).
func (t SegmentThresholds) AuditFields() map[string]any {
	return map[string]any{
		"frequentMinDelivered": t.FrequentMinDelivered, "bigSpendMin": t.BigSpendMin, "lapsedDays": t.LapsedDays,
	}
}

// LoadSegmentSettings đọc ngưỡng của tenant trong tx: chưa lưu → mặc định, version 0.
func LoadSegmentSettings(ctx context.Context, tx pgx.Tx) (SegmentThresholds, int64, error) {
	s, v, err := settings.Get(ctx, tx, SegmentSettingsKey, DefaultSegmentThresholds())
	if err != nil {
		return SegmentThresholds{}, 0, fmt.Errorf("đọc ngưỡng nhóm khách: %w", err)
	}
	return s, v, nil
}

// SaveSegmentSettings kiểm th rồi ghi khi version còn khớp (0: chưa lưu lần nào) trong tx của bên gọi (một mình, ADR-46
// nhóm 12c); trả version mới. Sai khoảng → ErrSettingOutOfRange; version lệch → ErrVersionConflict. Audit do bên gọi ghi.
func SaveSegmentSettings(ctx context.Context, tx pgx.Tx, th SegmentThresholds, version int64, userID uuid.UUID) (int64, error) {
	if err := th.Validate(); err != nil {
		return 0, err
	}
	actor := ""
	if userID != uuid.Nil {
		actor = userID.String()
	}
	err := settings.Put(ctx, tx, SegmentSettingsKey, version, th, actor)
	if errors.Is(err, settings.ErrVersionConflict) {
		return 0, fmt.Errorf("ghi ngưỡng nhóm khách: %w", ErrVersionConflict)
	}
	if err != nil {
		return 0, fmt.Errorf("ghi ngưỡng nhóm khách: %w", err)
	}
	return version + 1, nil
}
