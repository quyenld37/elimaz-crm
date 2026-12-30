package promotion

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/settings"
)

// LoyaltySettingsKey là khóa cài đặt tích điểm trong platform.settings (plan tich-diem-may-chu, TD-1).
const LoyaltySettingsKey = "loyalty"

// Giới hạn của cài đặt tích điểm.
const (
	minEarnUnit     = 1_000
	maxEarnUnit     = 10_000_000
	maxRedeemValue  = 100_000
	maxMinRedeem    = 1_000_000
	maxRedeemPct    = 100
	defEarnUnit     = 10_000
	defRedeemValue  = 100
	defMinRedeem    = 100
	defMaxRedeemPct = 20
)

// LoyaltySettings là cài đặt tích và tiêu điểm của shop.
type LoyaltySettings struct {
	Enabled        bool  `json:"enabled"`
	EarnUnit       int64 `json:"earnUnit"`       // số đồng cho 1 điểm
	RedeemValue    int64 `json:"redeemValue"`    // 1 điểm đáng bao nhiêu đồng
	MinRedeem      int   `json:"minRedeem"`      // số điểm tiêu ít nhất mỗi lần
	MaxRedeemPct   int   `json:"maxRedeemPct"`   // tiêu tối đa bao nhiêu % tiền hàng của đơn
	SkipDiscounted bool  `json:"skipDiscounted"` // không tích cho đơn có chiết khấu hoặc coupon
	SkipRedeemed   bool  `json:"skipRedeemed"`   // không tích cho đơn có tiêu điểm
}

// defaultLoyaltySettings là số khi shop chưa lưu: chương trình tắt.
func defaultLoyaltySettings() LoyaltySettings {
	return LoyaltySettings{
		EarnUnit: defEarnUnit, RedeemValue: defRedeemValue, MinRedeem: defMinRedeem, MaxRedeemPct: defMaxRedeemPct,
	}
}

// Validate kiểm giới hạn; sai → *SettingOutOfRangeError của ô đầu tiên.
func (s LoyaltySettings) Validate() error {
	for _, f := range []struct {
		name        string
		v, min, max int64
	}{
		{"earnUnit", s.EarnUnit, minEarnUnit, maxEarnUnit},
		{"redeemValue", s.RedeemValue, 1, maxRedeemValue},
		{"minRedeem", int64(s.MinRedeem), 1, maxMinRedeem},
		{"maxRedeemPct", int64(s.MaxRedeemPct), 1, maxRedeemPct},
	} {
		if f.v < f.min || f.v > f.max {
			return &SettingOutOfRangeError{Field: f.name}
		}
	}
	return nil
}

// GetLoyaltySettings đọc cài đặt tích điểm của tenant trong tx: chưa lưu → số mặc định, chương trình tắt, version 0.
func GetLoyaltySettings(ctx context.Context, tx pgx.Tx) (LoyaltySettings, int64, error) {
	s, v, err := settings.Get(ctx, tx, LoyaltySettingsKey, defaultLoyaltySettings())
	if err != nil {
		return LoyaltySettings{}, 0, fmt.Errorf("đọc cài đặt tích điểm: %w", err)
	}
	return s, v, nil
}

// PutLoyaltySettings kiểm s rồi ghi khi version còn khớp (0: chưa lưu lần nào) trong tx của bên gọi (một mình, ADR-46
// nhóm 12c); version mới là version+1. Sai luật → ErrSettingOutOfRange; version lệch → ErrVersionConflict. Người ghi và số
// cũ, số mới do bên gọi ghi vào audit.
func PutLoyaltySettings(ctx context.Context, tx pgx.Tx, version int64, s LoyaltySettings) error {
	if err := s.Validate(); err != nil {
		return err
	}
	err := settings.Put(ctx, tx, LoyaltySettingsKey, version, s, "")
	if errors.Is(err, settings.ErrVersionConflict) {
		return fmt.Errorf("ghi cài đặt tích điểm: %w", ErrVersionConflict)
	}
	if err != nil {
		return fmt.Errorf("ghi cài đặt tích điểm: %w", err)
	}
	return nil
}
