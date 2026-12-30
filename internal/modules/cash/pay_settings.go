package cash

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// PaySettingsKey là khóa cài đặt thanh toán trực tuyến trong platform.settings (plan thanh-toan-truc-tuyen-may-chu, TT-3).
const PaySettingsKey = "payment.online"

// Hạn thanh toán của một lượt, tính bằng phút.
const (
	defaultExpiresMinutes = 30
	minExpiresMinutes     = 10
	maxExpiresMinutes     = 120
)

// PaySettings là hai công tắc và hạn thanh toán của shop.
type PaySettings struct {
	WebCheckoutEnabled bool `json:"webCheckoutEnabled"` // nhận chuyển khoản QR trên web
	OrderLinkEnabled   bool `json:"orderLinkEnabled"`   // cho tạo link thanh toán trên đơn
	ExpiresMinutes     int  `json:"expiresMinutes"`     // chỉ áp cho đơn tạo sau khi đổi
}

// ChangedFields là tên các ô khác old (cho audit).
func (p PaySettings) ChangedFields(old PaySettings) []string {
	out := []string{}
	if p.WebCheckoutEnabled != old.WebCheckoutEnabled {
		out = append(out, "webCheckoutEnabled")
	}
	if p.OrderLinkEnabled != old.OrderLinkEnabled {
		out = append(out, "orderLinkEnabled")
	}
	if p.ExpiresMinutes != old.ExpiresMinutes {
		out = append(out, "expiresMinutes")
	}
	return out
}

// DefaultPaySettings là cài đặt khi shop chưa lưu: hai công tắc tắt, hạn 30 phút.
func DefaultPaySettings() PaySettings { return PaySettings{ExpiresMinutes: defaultExpiresMinutes} }

// GetPaySettings đọc cài đặt thanh toán của tenant trong tx: chưa lưu → mặc định, version 0.
func GetPaySettings(ctx context.Context, tx pgx.Tx) (PaySettings, int64, error) {
	p, v, err := settings.Get(ctx, tx, PaySettingsKey, DefaultPaySettings())
	if err != nil {
		return PaySettings{}, 0, fmt.Errorf("đọc cài đặt thanh toán: %w", err)
	}
	return p, v, nil
}

// PutPaySettings ghi next khi version còn khớp (0: chưa lưu lần nào) trong tx của bên gọi (ADR-46 nhóm 12c), trả bản
// trước; version mới là version+1. Chỉ lúc bật một công tắc mới đòi tài khoản đang dùng đủ hai khóa: đang bật mà tài
// khoản tạm dừng thì vẫn tắt, đổi hạn được. Lỗi: ErrPaymentConfigInvalid (hạn ngoài 10–120 phút), ErrPaymentConfigConflict,
// ErrPaymentAccountNotReady. Audit do bên gọi ghi.
func PutPaySettings(ctx context.Context, tx pgx.Tx, version int64, next PaySettings, actor uuid.UUID) (PaySettings, error) {
	if next.ExpiresMinutes < minExpiresMinutes || next.ExpiresMinutes > maxExpiresMinutes {
		return PaySettings{}, fmt.Errorf("%w: ô expiresMinutes", ErrPaymentConfigInvalid)
	}
	before, saved, err := GetPaySettings(ctx, tx)
	if err != nil {
		return PaySettings{}, err
	}
	if saved != version {
		return PaySettings{}, ErrPaymentConfigConflict
	}
	if (next.WebCheckoutEnabled && !before.WebCheckoutEnabled) || (next.OrderLinkEnabled && !before.OrderLinkEnabled) {
		ready, err := providerAccountReady(ctx, tx)
		if err != nil {
			return PaySettings{}, err
		}
		if !ready {
			return PaySettings{}, ErrPaymentAccountNotReady
		}
	}
	by := ""
	if actor != uuid.Nil {
		by = actor.String()
	}
	err = settings.Put(ctx, tx, PaySettingsKey, version, next, by)
	if errors.Is(err, settings.ErrVersionConflict) {
		return PaySettings{}, fmt.Errorf("ghi cài đặt thanh toán: %w", ErrPaymentConfigConflict)
	}
	if err != nil {
		return PaySettings{}, fmt.Errorf("ghi cài đặt thanh toán: %w", err)
	}
	return before, nil
}

// WebPayment là phần website cần biết để hiện cách thanh toán.
type WebPayment struct {
	BankQREnabled  bool
	ExpiresMinutes int
}

// GetWebPayment trả phần website cần: QR chỉ bật khi công tắc web bật và tài khoản nhận tiền vẫn dùng được (đang dùng, đủ hai khóa).
func GetWebPayment(ctx context.Context, tx pgx.Tx) (WebPayment, error) {
	p, _, err := GetPaySettings(ctx, tx)
	if err != nil {
		return WebPayment{}, err
	}
	out := WebPayment{ExpiresMinutes: p.ExpiresMinutes}
	if p.WebCheckoutEnabled {
		out.BankQREnabled, err = providerAccountReady(ctx, tx)
	}
	return out, err
}

func providerAccountReady(ctx context.Context, tx pgx.Tx) (bool, error) {
	ready, err := store.New(tx).ProviderAccountReady(ctx)
	if err != nil {
		return false, fmt.Errorf("kiểm tài khoản nhận tiền: %w", err)
	}
	return ready, nil
}
