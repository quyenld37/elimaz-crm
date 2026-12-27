package affiliate

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Chế độ chương trình.
const (
	ModeOff   = "off"
	ModePilot = "pilot"
	ModeOn    = "on"
)

// Mô hình khi khách bấm link của nhiều CTV.
const (
	ModelLastClick  = "last_click"
	ModelFirstClick = "first_click"
)

// Nhóm CTV.
const (
	TierReferrer  = "referrer"
	TierCTV       = "ctv"
	TierKOC       = "koc"
	TierStrategic = "strategic"
)

func isTier(s string) bool {
	return slices.Contains([]string{TierReferrer, TierCTV, TierKOC, TierStrategic}, s)
}

const settingsKey = "affiliate"

// TaxPolicy là chính sách khấu trừ thuế khi chi.
type TaxPolicy = calc.TaxPolicy

// Settings là cài đặt chương trình CTV (platform.settings, khóa "affiliate").
type Settings struct {
	Mode              string   `json:"mode"`
	Model             string   `json:"model"`
	WindowDays        int      `json:"windowDays"`
	CodeBeatsLink     bool     `json:"codeBeatsLink"`
	ProxyOrders       bool     `json:"proxyOrders"`
	ApproveWaitDays   int      `json:"approveWaitDays"`
	RequireCODSettled bool     `json:"requireCodSettled"`
	PayoutThreshold   int64    `json:"payoutThreshold"`
	TwoPersonPayout   bool     `json:"twoPersonPayout"`
	TwoPersonRules    bool     `json:"twoPersonRules"`
	PilotMaxActive    int      `json:"pilotMaxActive"`
	OpenTiers         []string `json:"openTiers"`
	// BurstThreshold: máy không dùng nữa (thay bằng BuyerHoldAmount), chỉ lưu và trả ở API để không phá hợp đồng.
	BurstThreshold int `json:"burstThreshold"`
	// BuyerHoldAmount, BuyerHoldDays: một người nhận mua qua một CTV từ số tiền này trong số ngày này thì giữ đơn.
	BuyerHoldAmount int64     `json:"buyerHoldAmount"`
	BuyerHoldDays   int       `json:"buyerHoldDays"`
	Tax             TaxPolicy `json:"tax"`
	TaxNote         string    `json:"taxNote"`
	// PayoutsLocked: đối soát thấy sổ lệch; không lập, duyệt, ghi chi tới khi mở khóa.
	PayoutsLocked bool `json:"payoutsLocked"`
}

// DefaultSettings là mặc định của kế hoạch (QĐ2–QĐ13, QĐ25, QĐ35): chương trình tắt; duyệt hoa hồng không chờ tiền thu hộ
// về shop (chủ shop 24/12).
func DefaultSettings() Settings {
	return Settings{
		Mode: ModeOff, Model: ModelLastClick, WindowDays: 7, CodeBeatsLink: true, ProxyOrders: true, ApproveWaitDays: 14,
		RequireCODSettled: false, PayoutThreshold: 200_000, TwoPersonPayout: true, PilotMaxActive: 30,
		OpenTiers: []string{TierCTV, TierKOC, TierStrategic}, BurstThreshold: 3,
		BuyerHoldAmount: 3_000_000, BuyerHoldDays: 30,
		Tax: TaxPolicy{RateBP: 1000, Threshold: 5_000_000},
	}
}

// LoadSettings đọc cài đặt và version của nó (0: chưa lưu lần nào).
func LoadSettings(ctx context.Context, tx pgx.Tx) (Settings, int64, error) {
	s, v, err := settings.Get(ctx, tx, settingsKey, DefaultSettings())
	if err != nil {
		err = fmt.Errorf("đọc cài đặt CTV: %w", err)
	}
	return s, v, err
}

func (s Settings) validate() error {
	between := func(v, lo, hi int) bool { return v >= lo && v <= hi }
	for _, c := range []struct {
		field string
		ok    bool
	}{
		{"mode", slices.Contains([]string{ModeOff, ModePilot, ModeOn}, s.Mode)},
		{"model", s.Model == ModelLastClick || s.Model == ModelFirstClick},
		{"windowDays", between(s.WindowDays, 1, 30)},
		{"approveWaitDays", between(s.ApproveWaitDays, 0, 60)},
		{"payoutThreshold", s.PayoutThreshold >= 0 && s.PayoutThreshold <= 50_000_000},
		{"pilotMaxActive", between(s.PilotMaxActive, 1, 500)},
		{"burstThreshold", between(s.BurstThreshold, 2, 50)},
		{"buyerHoldAmount", s.BuyerHoldAmount >= 100_000 && s.BuyerHoldAmount <= 1_000_000_000},
		{"buyerHoldDays", between(s.BuyerHoldDays, 1, 90)},
		{"taxRateBp", between(s.Tax.RateBP, 0, 3000)},
		{"taxThreshold", s.Tax.Threshold >= 0 && s.Tax.Threshold <= 1_000_000_000},
		{"openTiers", !slices.ContainsFunc(s.OpenTiers, func(t string) bool { return !isTier(t) })},
	} {
		if !c.ok {
			return invalid(c.field)
		}
	}
	return nil
}

// SaveSettings lưu cài đặt in khi version còn khớp, trả bản trước và sau. Xác nhận thuế và khóa kỳ chi không đổi được ở
// đây; đổi chính sách thuế thì mất xác nhận. Mở chương trình khi thiếu điều kiện → *MissingError.
func (w Writer) SaveSettings(ctx context.Context, tx pgx.Tx, in Settings, version int64, a Actor, now time.Time,
) (before, after Settings, err error) {
	if err := in.validate(); err != nil {
		return Settings{}, Settings{}, err
	}
	before, _, err = LoadSettings(ctx, tx)
	if err != nil {
		return Settings{}, Settings{}, err
	}
	in.PayoutsLocked, in.TaxNote, in.Tax.ConfirmedAt = before.PayoutsLocked, before.TaxNote, before.Tax.ConfirmedAt
	if in.Tax.RateBP != before.Tax.RateBP || in.Tax.Threshold != before.Tax.Threshold {
		in.Tax.ConfirmedAt, in.TaxNote = nil, ""
	}
	if in.Mode != before.Mode && in.Mode != ModeOff {
		if err := checkMode(ctx, tx, in, now); err != nil {
			return Settings{}, Settings{}, err
		}
	}
	return before, in, w.putSettings(ctx, tx, version, in, a)
}

func (w Writer) putSettings(ctx context.Context, tx pgx.Tx, version int64, s Settings, a Actor) error {
	by := ""
	if a.StaffID != uuid.Nil {
		by = a.StaffID.String()
	}
	err := settings.Put(ctx, tx, settingsKey, version, s, by)
	if errors.Is(err, settings.ErrVersionConflict) {
		return ErrVersionConflict
	}
	if err != nil {
		return fmt.Errorf("lưu cài đặt CTV: %w", err)
	}
	return w.signal(ctx, tx, a.TenantID)
}

// checkMode kiểm điều kiện mở chương trình: có quy tắc mặc định đang hiệu lực và điều khoản đã phát hành; mở hẳn cần thêm
// một kỳ thử đã đóng và thuế đã xác nhận (QĐ33).
func checkMode(ctx context.Context, tx pgx.Tx, s Settings, now time.Time) error {
	q := store.New(tx)
	var missing []string
	rules, err := rulesAt(ctx, q, now)
	if err != nil {
		return err
	}
	if !slices.ContainsFunc(rules, func(r calc.Rule) bool { return r.Scope == calc.ScopeDefault }) {
		missing = append(missing, "default_rule")
	}
	_, ok, err := CurrentTerms(ctx, tx)
	if err != nil {
		return err
	}
	if !ok {
		missing = append(missing, "published_terms")
	}
	if s.Mode == ModeOn {
		closed, err := q.TrialClosed(ctx)
		if err != nil {
			return fmt.Errorf("đọc kỳ thử: %w", err)
		}
		if !closed {
			missing = append(missing, "trial_run")
		}
		if s.Tax.ConfirmedAt == nil {
			missing = append(missing, "tax_confirmation")
		}
	}
	if len(missing) > 0 {
		return &MissingError{Missing: missing}
	}
	return nil
}

// ConfirmTax ghi nhận chính sách thuế hiện tại đã được kế toán xác nhận, kèm ghi chú 10–500 ký tự.
func (w Writer) ConfirmTax(ctx context.Context, tx pgx.Tx, version int64, note string, a Actor, now time.Time) (Settings, error) {
	if n := utf8.RuneCountInString(note); n < 10 || n > 500 {
		return Settings{}, invalid("note")
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Settings{}, err
	}
	s.Tax.ConfirmedAt, s.TaxNote = &now, note
	return s, w.putSettings(ctx, tx, version, s, a)
}

// UnlockPayouts mở khóa kỳ chi; lần đối soát gần nhất phải khớp.
func (w Writer) UnlockPayouts(ctx context.Context, tx pgx.Tx, version int64, a Actor) (Settings, error) {
	runs, err := store.New(tx).ListReconcileRuns(ctx)
	if err != nil {
		return Settings{}, fmt.Errorf("đọc lần đối soát: %w", err)
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Settings{}, err
	}
	if !s.PayoutsLocked || len(runs) == 0 || !runs[0].Ok {
		return Settings{}, ErrInvalidTransition
	}
	s.PayoutsLocked = false
	return s, w.putSettings(ctx, tx, version, s, a)
}

// AuditFields là cài đặt cho nhật ký thao tác.
func (s Settings) AuditFields() map[string]any {
	return map[string]any{
		"mode": s.Mode, "model": s.Model, "windowDays": s.WindowDays, "codeBeatsLink": s.CodeBeatsLink,
		"proxyOrders": s.ProxyOrders, "approveWaitDays": s.ApproveWaitDays, "requireCodSettled": s.RequireCODSettled,
		"payoutThreshold": s.PayoutThreshold, "twoPersonPayout": s.TwoPersonPayout, "twoPersonRules": s.TwoPersonRules,
		"pilotMaxActive": s.PilotMaxActive, "openTiers": s.OpenTiers, "burstThreshold": s.BurstThreshold,
		"buyerHoldAmount": s.BuyerHoldAmount, "buyerHoldDays": s.BuyerHoldDays,
		"taxRateBp": s.Tax.RateBP, "taxThreshold": s.Tax.Threshold, "taxConfirmed": s.Tax.ConfirmedAt != nil,
		"payoutsLocked": s.PayoutsLocked,
	}
}
