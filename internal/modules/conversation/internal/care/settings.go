package care

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/settings"
)

const (
	rulesKey   = "care"
	reasonsKey = "care.reasons"

	maxDays         = 365
	maxHintRunes    = 500
	maxWeekly       = 5
	maxReasons      = 50
	maxReasonRunes  = 60
	previewDays     = 30
	defaultPerWeek  = 2
	defaultAskDays  = 3
	defaultSecond   = 30
	defaultWinback  = 45
	reasonTooTight  = "chat-rong"
	reasonDefective = "hang-loi"
	reasonReturn    = "doi-tra"
)

// ruleConfig là cài đặt một kịch bản. Since: lúc bật; chỉ đơn giao, hoàn, lần mua sau lúc đó mới sinh việc. Rỗng ở kịch
// bản bật sẵn: lịch chạy lần đầu sẽ điền.
type ruleConfig struct {
	Enabled bool      `json:"enabled"`
	Days    int       `json:"days"`
	Hint    string    `json:"hint"`
	Since   time.Time `json:"since"`
}

type config struct {
	WeeklyMax int                   `json:"weeklyMax"`
	Rules     map[string]ruleConfig `json:"rules"`
}

// ruleKinds là các kịch bản theo thứ tự trên màn.
func ruleKinds() []string {
	return []string{KindAsk, KindReturned, KindUnhappy, KindSecond, KindWinback, KindVIP}
}

func defaultConfig() config {
	return config{WeeklyMax: defaultPerWeek, Rules: map[string]ruleConfig{
		KindAsk: {Enabled: true, Days: defaultAskDays, Hint: "Cảm ơn chị đã mua. Hỏi áo mặc có vừa không, chất vải có ưng không. " +
			"Nếu chật hay rộng, báo shop đổi size."},
		KindReturned: {Enabled: true, Days: 1, Hint: "Xin lỗi vì đơn chưa tới tay. Hỏi lý do không nhận, có cần gửi lại hay " +
			"đổi mẫu khác không."},
		KindUnhappy: {Enabled: true, Days: 1, Hint: "Xin lỗi trước, hỏi rõ chỗ chưa ưng. Đưa cách xử lý: đổi size, đổi mẫu " +
			"hoặc trả hàng."},
		KindSecond:  {Days: defaultSecond, Hint: "Hỏi áo đã mua mặc thế nào, rồi giới thiệu một, hai mẫu cùng kiểu, cùng size."},
		KindWinback: {Days: defaultWinback, Hint: "Hỏi thăm, báo shop vừa có mẫu mới hợp với món khách từng mua."},
		KindVIP:     {Days: defaultWinback, Hint: "Cảm ơn khách đã mua nhiều. Mời xem mẫu mới trước, hỏi khách có cần tặng mã không."},
	}}
}

func loadConfig(ctx context.Context, tx pgx.Tx) (config, int64, error) {
	c, v, err := settings.Get(ctx, tx, rulesKey, defaultConfig())
	if err != nil {
		return config{}, 0, fmt.Errorf("đọc kịch bản chăm sóc: %w", err)
	}
	return c, v, nil
}

// hint là gợi ý nên nói của một loại việc.
func (c config) hint(kind string) string {
	if kind == KindSell {
		return "Giới thiệu mẫu hợp với món khách từng mua."
	}
	return c.Rules[kind].Hint
}

// vipTag là nhãn của nhóm VIP; rỗng khi nhóm đang tắt hay đã xóa.
func vipTag(ctx context.Context, tx pgx.Tx) (pgtype.UUID, error) {
	id, enabled, ok, err := customer.CareKeyGroup(ctx, tx, customer.CareKeyVIP)
	if err != nil {
		return pgtype.UUID{}, fmt.Errorf("đọc nhóm VIP: %w", err)
	}
	return pgtype.UUID{Bytes: id, Valid: ok && enabled}, nil
}

// VIPRuleOn cho biết kịch bản VIP lâu chưa mua có đang bật không: đang bật thì chưa xóa được nhóm VIP.
func VIPRuleOn(ctx context.Context, tx pgx.Tx) (bool, error) {
	c, _, err := loadConfig(ctx, tx)
	return c.Rules[KindVIP].Enabled, err
}

// Rule là một kịch bản trên màn. OpenCount: số việc đang mở. GroupOff: nhóm khách của kịch bản đang tắt hay đã xóa, nên bật
// cũng chưa sinh việc.
type Rule struct {
	Key       string
	Enabled   bool
	Days      int
	Hint      string
	OpenCount int
	GroupOff  bool
}

// Rules là cài đặt kịch bản của shop.
type Rules struct {
	WeeklyMax int
	Items     []Rule
}

// ListRules trả các kịch bản kèm số việc đang mở.
func ListRules(ctx context.Context, tx pgx.Tx) (Rules, error) {
	c, _, err := loadConfig(ctx, tx)
	if err != nil {
		return Rules{}, err
	}
	rows, err := store.New(tx).CountOpenCareTasks(ctx)
	if err != nil {
		return Rules{}, fmt.Errorf("đếm việc theo kịch bản: %w", err)
	}
	n := map[string]int{}
	for _, r := range rows {
		n[r.Kind] = int(r.N)
	}
	vip, err := vipTag(ctx, tx)
	if err != nil {
		return Rules{}, err
	}
	out := Rules{WeeklyMax: c.WeeklyMax}
	for _, k := range ruleKinds() {
		r := c.Rules[k]
		out.Items = append(out.Items, Rule{
			Key: k, Enabled: r.Enabled, Days: r.Days, Hint: r.Hint, OpenCount: n[k], GroupOff: k == KindVIP && !vip.Valid,
		})
	}
	return out, nil
}

// RuleInput là yêu cầu sửa một kịch bản. CloseOpen: tắt thì đóng luôn các việc đang mở.
type RuleInput struct {
	Enabled   bool
	Days      int
	Hint      string
	CloseOpen bool
	RequestID string
}

// UpdateRule sửa kịch bản key. Bật lại thì chỉ tính đơn từ lúc bật; đổi số ngày của kịch bản hỏi thăm thì việc máy sinh
// chưa ai làm dời hạn theo. Xử lý không hài lòng luôn bật.
func UpdateRule(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, key string, in RuleInput, now time.Time,
) (Rules, error) {
	if !slices.Contains(ruleKinds(), key) {
		return Rules{}, ErrNotFound
	}
	if in.Days < 1 || in.Days > maxDays || utf8.RuneCountInString(in.Hint) > maxHintRunes {
		return Rules{}, ErrInvalidInput
	}
	c, version, err := loadConfig(ctx, tx)
	if err != nil {
		return Rules{}, err
	}
	old := c.Rules[key]
	next := ruleConfig{Enabled: in.Enabled || key == KindUnhappy, Days: in.Days, Hint: strings.TrimSpace(in.Hint), Since: old.Since}
	if next.Enabled && (!old.Enabled || old.Since.IsZero()) {
		next.Since = now
	}
	// Việc (nhóm 6) khóa trước cài đặt (nhóm 12c, ADR-46).
	q := store.New(tx)
	switch {
	case !next.Enabled && in.CloseOpen:
		if err := q.CloseCareTasksOfKind(ctx, store.CloseCareTasksOfKindParams{Now: now, Kind: key}); err != nil {
			return Rules{}, fmt.Errorf("đóng việc của kịch bản đã tắt: %w", err)
		}
	case key == KindAsk && next.Days != old.Days:
		if err := q.ShiftAskCareTasks(ctx, int32(next.Days-old.Days)); err != nil { //nolint:gosec // G115: hai số đều trong 1–365
			return Rules{}, fmt.Errorf("dời hạn việc hỏi thăm: %w", err)
		}
	}
	c.Rules[key] = next
	if err := settings.Put(ctx, tx, rulesKey, version, c, u.UserID.String()); err != nil {
		return Rules{}, fmt.Errorf("lưu kịch bản chăm sóc: %w", err)
	}
	if err := audit(ctx, tx, u, "care.rule_update", "care_rule", key, in.RequestID, map[string]any{
		"enabled": next.Enabled, "days": next.Days, "close_open": in.CloseOpen,
	}, now); err != nil {
		return Rules{}, err
	}
	if err := signal(ctx, tx, bus, u.TenantID, uuid.Nil); err != nil {
		return Rules{}, err
	}
	return ListRules(ctx, tx)
}

// SetWeeklyMax đặt số lần liên hệ tối đa mỗi khách mỗi tuần (1–5); đủ số thì việc mời mua lùi sang tuần sau.
func SetWeeklyMax(ctx context.Context, tx pgx.Tx, u identity.AuthUser, n int, requestID string, now time.Time) (Rules, error) {
	if n < 1 || n > maxWeekly {
		return Rules{}, ErrInvalidInput
	}
	c, version, err := loadConfig(ctx, tx)
	if err != nil {
		return Rules{}, err
	}
	c.WeeklyMax = n
	if err := settings.Put(ctx, tx, rulesKey, version, c, u.UserID.String()); err != nil {
		return Rules{}, fmt.Errorf("lưu số lần liên hệ mỗi tuần: %w", err)
	}
	if err := audit(ctx, tx, u, "care.weekly_max", "care_rule", rulesKey, requestID, map[string]any{"weekly_max": n},
		now); err != nil {
		return Rules{}, err
	}
	return ListRules(ctx, tx)
}

// Preview ước số việc mỗi tuần nếu kịch bản key chạy với days ngày, theo 30 ngày qua.
func Preview(ctx context.Context, tx pgx.Tx, key string, days int, now time.Time) (int, error) {
	if days < 1 || days > maxDays {
		return 0, ErrInvalidInput
	}
	q := store.New(tx)
	since := now.AddDate(0, 0, -previewDays)
	var n int32
	var err error
	switch key {
	case KindAsk:
		n, err = q.PreviewOrderCare(ctx, store.PreviewOrderCareParams{Status: "delivered", Since: since})
	case KindReturned:
		n, err = q.PreviewOrderCare(ctx, store.PreviewOrderCareParams{Status: "returned", Since: since})
	case KindUnhappy:
		n, err = q.PreviewUnhappyCare(ctx, since)
	case KindSecond, KindWinback, KindVIP:
		var vip pgtype.UUID
		if vip, err = vipTag(ctx, tx); err != nil {
			return 0, err
		}
		n, err = q.PreviewSalesCare(ctx, store.PreviewSalesCareParams{
			Kind: key, Days: int32(days), Since: since, Now: now, VipTag: vip,
		})
	default:
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("ước số việc của kịch bản: %w", err)
	}
	return (int(n)*7 + previewDays - 1) / previewDays, nil
}

// Reason là một phản hồi của khách khi gặp được. Active tắt thì không hiện để chọn nữa, lịch sử vẫn còn chữ.
type Reason struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Happy  bool   `json:"happy"`
	Active bool   `json:"active"`
}

type reasonList struct {
	Items []Reason `json:"items"`
}

func loadReasons(ctx context.Context, tx pgx.Tx) ([]Reason, int64, error) {
	l, v, err := settings.Get(ctx, tx, reasonsKey, reasonList{Items: []Reason{
		{ID: "hai-long", Name: "Hài lòng", Happy: true, Active: true},
		{ID: reasonTooTight, Name: "Chật, rộng", Active: true},
		{ID: "chat-vai", Name: "Chất không ưng", Active: true},
		{ID: reasonDefective, Name: "Hàng lỗi", Active: true},
		{ID: reasonReturn, Name: "Muốn đổi, trả", Active: true},
		{ID: "khac", Name: "Khác", Happy: true, Active: true},
	}})
	if err != nil {
		return nil, 0, fmt.Errorf("đọc phản hồi chăm sóc: %w", err)
	}
	return l.Items, v, nil
}

func reasonByID(list []Reason, id string) *Reason {
	if i := slices.IndexFunc(list, func(r Reason) bool { return r.ID == id }); i >= 0 {
		return &list[i]
	}
	return nil
}

// ListReasons trả các phản hồi theo thứ tự nút.
func ListReasons(ctx context.Context, tx pgx.Tx) ([]Reason, error) {
	l, _, err := loadReasons(ctx, tx)
	return l, err
}

func plain(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }

// withReason thêm in (ID rỗng) hay thay mục cùng ID; trả danh sách mới và mục đã lưu.
func withReason(list []Reason, in Reason) ([]Reason, Reason, error) {
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	if in.Name == "" || utf8.RuneCountInString(in.Name) > maxReasonRunes {
		return nil, Reason{}, ErrInvalidInput
	}
	if slices.ContainsFunc(list, func(r Reason) bool { return r.ID != in.ID && plain(r.Name) == plain(in.Name) }) {
		return nil, Reason{}, ErrReasonExists
	}
	list = slices.Clone(list)
	if in.ID != "" {
		at := reasonByID(list, in.ID)
		if at == nil {
			return nil, Reason{}, ErrNotFound
		}
		*at = in
		return list, in, nil
	}
	if len(list) >= maxReasons {
		return nil, Reason{}, ErrInvalidInput
	}
	in.ID = uuid.NewString()
	return append(list, in), in, nil
}

// SaveReason thêm (ID rỗng) hay sửa một phản hồi. Kết quả đã ghi giữ nguyên hài lòng hay không của lúc ghi.
func SaveReason(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, in Reason, requestID string,
	now time.Time,
) (Reason, error) {
	list, version, err := loadReasons(ctx, tx)
	if err != nil {
		return Reason{}, err
	}
	list, saved, err := withReason(list, in)
	if err != nil {
		return Reason{}, err
	}
	return saved, putReasons(ctx, tx, bus, u, list, version, requestID, now)
}

// OrderReasons xếp lại thứ tự; ids phải đủ và đúng các mục đang có.
func OrderReasons(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, ids []string, requestID string,
	now time.Time,
) ([]Reason, error) {
	list, version, err := loadReasons(ctx, tx)
	if err != nil {
		return nil, err
	}
	next := make([]Reason, 0, len(list))
	for _, id := range ids {
		r := reasonByID(list, id)
		if r == nil || reasonByID(next, id) != nil {
			return nil, ErrInvalidInput
		}
		next = append(next, *r)
	}
	if len(next) != len(list) {
		return nil, ErrInvalidInput
	}
	return next, putReasons(ctx, tx, bus, u, next, version, requestID, now)
}

func putReasons(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, list []Reason, version int64,
	requestID string, now time.Time,
) error {
	if err := settings.Put(ctx, tx, reasonsKey, version, reasonList{Items: list}, u.UserID.String()); err != nil {
		return fmt.Errorf("lưu phản hồi chăm sóc: %w", err)
	}
	if err := audit(ctx, tx, u, "care.reasons_update", "care_reason", reasonsKey, requestID,
		map[string]any{"count": len(list)}, now); err != nil {
		return err
	}
	return signal(ctx, tx, bus, u.TenantID, uuid.Nil)
}
