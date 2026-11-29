package fulfillment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Cài đặt tự gửi hãng (đề xuất 29/11/2026, Task 580 = Task A). Lưu ở platform.settings khóa AutoDispatchKey; mỗi lần
// lưu thành công ghi thêm một dòng nhật ký (fulfillment.auto_dispatch_changes) trong cùng transaction. Chấm luật (Task
// 581) và việc nền (Task 582) đọc cài đặt này; mặc định TẮT.

// AutoDispatchKey là khóa cài đặt tự gửi trong platform.settings.
const AutoDispatchKey = "fulfillment_auto_dispatch"

// Khoảng cho phép của các tham số thời gian.
const (
	minHoldMinutes, maxHoldMinutes = 30, 60 // đề xuất mục 1.1: 30–60 phút
	minPrepaidHold                 = 5
	minBatchEvery, maxBatchEvery   = 10, 120
	minutesPerDay                  = 24 * 60
	maxTags, maxTagRunes           = 20, 50
)

// Hãng và kênh được phép tự gửi (ràng buộc Task 580: chỉ Viettel Post, chỉ kênh Website). Thêm hãng hay kênh là đổi mã
// ở đây (kèm test), không phải đổi cài đặt.
var (
	autoDispatchCarriers = []string{"viettelpost"} //nolint:gochecknoglobals // danh sách hằng
	autoDispatchChannels = []string{"web"}         //nolint:gochecknoglobals // danh sách hằng
)

// RuleSetting là cài đặt một luật: bật/tắt và giá trị các ngưỡng (khóa theo RuleParamDef.Key).
type RuleSetting struct {
	Enabled bool           `json:"enabled"`
	Params  map[string]int `json:"params"`
}

// AutoDispatchSettings là cài đặt tự gửi hãng của shop.
type AutoDispatchSettings struct {
	// Enabled: công tắc toàn shop (nút tắt khẩn cấp). Mặc định false.
	Enabled bool `json:"enabled"`
	// Shadow: chạy thử bóng, chỉ ghi "sẽ gửi / cần duyệt" mà không gửi. Mặc định true; chỉ khi false (và Enabled) mới
	// gửi thật.
	Shadow bool `json:"shadow"`
	// Carriers, Channels: bật theo hãng, theo kênh; chỉ đúng các khóa được phép (viettelpost; web).
	Carriers map[string]bool `json:"carriers"`
	Channels map[string]bool `json:"channels"`
	// HoldMinutes: giữ đơn trước khi chấm luật (30–60); PrepaidHoldMinutes: đơn đã trả trước đủ giữ ngắn hơn.
	HoldMinutes        int `json:"holdMinutes"`
	PrepaidHoldMinutes int `json:"prepaidHoldMinutes"`
	// BatchEveryMinutes: chu kỳ lô gửi trong khung giờ làm; khung tính bằng phút từ 00:00 giờ Việt Nam.
	BatchEveryMinutes int  `json:"batchEveryMinutes"`
	WorkStartMinute   int  `json:"workStartMinute"`
	WorkEndMinute     int  `json:"workEndMinute"`
	WorkOnSunday      bool `json:"workOnSunday"`
	// CutoffMinute: giờ chốt, đơn hết giữ sau giờ này đi lô sáng hôm sau; nil = tắt lô cuối (chưa chốt giờ, mục 1.2).
	CutoffMinute *int `json:"cutoffMinute"`
	// BlockTags: thẻ khách chặn tự gửi (K3); TrustTags: thẻ khách quen (K9). So tên thẻ không phân biệt hoa thường.
	BlockTags []string `json:"blockTags"`
	TrustTags []string `json:"trustTags"`
	// Rules: cài đặt mọi luật của RuleCatalog.
	Rules map[string]RuleSetting `json:"rules"`
}

// DefaultAutoDispatchSettings trả cài đặt mặc định (mục "Đã chốt theo /goal"): TẮT, chạy bóng, Viettel Post, kênh web,
// giữ 45 phút, lô mỗi 30 phút trong 08:00–20:00 không Chủ nhật, không lô cuối, ngưỡng như đề xuất. Mới mỗi lần gọi.
func DefaultAutoDispatchSettings() AutoDispatchSettings {
	return AutoDispatchSettings{
		Shadow:             true,
		Carriers:           map[string]bool{"viettelpost": true},
		Channels:           map[string]bool{"web": true},
		HoldMinutes:        45,
		PrepaidHoldMinutes: 15,
		BatchEveryMinutes:  30,
		WorkStartMinute:    8 * 60,
		WorkEndMinute:      20 * 60,
		BlockTags:          []string{"Bom hàng", "Không gửi tự động"},
		TrustTags:          []string{"Khách quen"},
		Rules:              defaultRules(),
	}
}

func defaultRules() map[string]RuleSetting {
	out := map[string]RuleSetting{}
	for _, d := range RuleCatalog() {
		params := map[string]int{}
		for _, p := range d.Params {
			params[p.Key] = p.Default
		}
		out[d.Code] = RuleSetting{Enabled: true, Params: params}
	}
	return out
}

// fillMissing bù luật và tham số còn thiếu (cài đặt lưu từ bản cũ hơn danh mục) bằng mặc định.
func (s *AutoDispatchSettings) fillMissing() {
	def := defaultRules()
	if s.Rules == nil {
		s.Rules = map[string]RuleSetting{}
	}
	for code, d := range def {
		cur, ok := s.Rules[code]
		if !ok {
			s.Rules[code] = d
			continue
		}
		if cur.Params == nil {
			cur.Params = map[string]int{}
		}
		for k, v := range d.Params {
			if _, has := cur.Params[k]; !has {
				cur.Params[k] = v
			}
		}
		s.Rules[code] = cur
	}
}

func outOfRange(field string) error { return &SettingOutOfRangeError{Field: field} }

// Validate kiểm luật của cài đặt; sai → *SettingOutOfRangeError của trường đầu tiên (tên JSON, vd "rules.K1.params.rateBp").
func (s AutoDispatchSettings) Validate() error {
	if err := validateKeySet("carriers", s.Carriers, autoDispatchCarriers); err != nil {
		return err
	}
	if err := validateKeySet("channels", s.Channels, autoDispatchChannels); err != nil {
		return err
	}
	if s.HoldMinutes < minHoldMinutes || s.HoldMinutes > maxHoldMinutes {
		return outOfRange("holdMinutes")
	}
	if s.PrepaidHoldMinutes < minPrepaidHold || s.PrepaidHoldMinutes > s.HoldMinutes {
		return outOfRange("prepaidHoldMinutes")
	}
	if s.BatchEveryMinutes < minBatchEvery || s.BatchEveryMinutes > maxBatchEvery {
		return outOfRange("batchEveryMinutes")
	}
	if s.WorkStartMinute < 0 || s.WorkStartMinute >= minutesPerDay {
		return outOfRange("workStartMinute")
	}
	if s.WorkEndMinute <= s.WorkStartMinute || s.WorkEndMinute > minutesPerDay {
		return outOfRange("workEndMinute")
	}
	if c := s.CutoffMinute; c != nil && (*c < s.WorkStartMinute || *c > s.WorkEndMinute) {
		return outOfRange("cutoffMinute")
	}
	if err := validateTags("blockTags", s.BlockTags); err != nil {
		return err
	}
	if err := validateTags("trustTags", s.TrustTags); err != nil {
		return err
	}
	for _, t := range s.TrustTags {
		if slices.ContainsFunc(s.BlockTags, func(b string) bool { return strings.EqualFold(b, t) }) {
			return outOfRange("trustTags")
		}
	}
	return s.validateRules()
}

func validateKeySet(name string, m map[string]bool, allowed []string) error {
	for _, k := range slices.Sorted(maps.Keys(m)) {
		if !slices.Contains(allowed, k) {
			return outOfRange(name + "." + k)
		}
	}
	for _, k := range allowed {
		if _, ok := m[k]; !ok {
			return outOfRange(name + "." + k)
		}
	}
	return nil
}

func validateTags(name string, tags []string) error {
	if len(tags) > maxTags {
		return outOfRange(name)
	}
	seen := map[string]bool{}
	for _, t := range tags {
		key := strings.ToLower(t)
		if t == "" || t != strings.TrimSpace(t) || utf8.RuneCountInString(t) > maxTagRunes || seen[key] {
			return outOfRange(name)
		}
		seen[key] = true
	}
	return nil
}

func (s AutoDispatchSettings) validateRules() error {
	catalog := RuleCatalog()
	known := map[string]bool{}
	for _, d := range catalog {
		known[d.Code] = true
	}
	for _, code := range slices.Sorted(maps.Keys(s.Rules)) {
		if !known[code] {
			return outOfRange("rules." + code)
		}
	}
	for _, d := range catalog {
		r, ok := s.Rules[d.Code]
		if !ok {
			return outOfRange("rules." + d.Code)
		}
		have := map[string]bool{}
		for _, p := range d.Params {
			have[p.Key] = true
			v, ok := r.Params[p.Key]
			if !ok || v < p.Min || v > p.Max {
				return outOfRange("rules." + d.Code + ".params." + p.Key)
			}
		}
		for _, k := range slices.Sorted(maps.Keys(r.Params)) {
			if !have[k] {
				return outOfRange("rules." + d.Code + ".params." + k)
			}
		}
	}
	return nil
}

// FieldChange là một trường đổi giữa hai bản cài đặt: đường dẫn JSON có dấu chấm, giá trị cũ và mới (null: chưa đặt).
type FieldChange struct {
	Field string `json:"field"`
	Old   any    `json:"old"`
	New   any    `json:"new"`
}

// DiffAutoDispatch liệt kê các trường khác nhau giữa hai bản, theo thứ tự tên; danh sách (thẻ) coi là một giá trị.
func DiffAutoDispatch(before, after AutoDispatchSettings) []FieldChange {
	b, a := flattenSettings(before), flattenSettings(after)
	fields := map[string]struct{}{}
	for k := range b {
		fields[k] = struct{}{}
	}
	for k := range a {
		fields[k] = struct{}{}
	}
	out := []FieldChange{}
	for _, k := range slices.Sorted(maps.Keys(fields)) {
		if !reflect.DeepEqual(b[k], a[k]) {
			out = append(out, FieldChange{Field: k, Old: b[k], New: a[k]})
		}
	}
	return out
}

func flattenSettings(s AutoDispatchSettings) map[string]any {
	raw, err := json.Marshal(s)
	if err != nil { // kiểu chỉ gồm số, chuỗi, map: không thể lỗi
		panic(fmt.Sprintf("fulfillment: mã hóa cài đặt tự gửi: %v", err))
	}
	var tree map[string]any
	if err := json.Unmarshal(raw, &tree); err != nil {
		panic(fmt.Sprintf("fulfillment: giải cài đặt tự gửi: %v", err))
	}
	out := map[string]any{}
	var walk func(prefix string, v any)
	walk = func(prefix string, v any) {
		if m, ok := v.(map[string]any); ok {
			for k, x := range m {
				p := k
				if prefix != "" {
					p = prefix + "." + k
				}
				walk(p, x)
			}
			return
		}
		out[prefix] = v
	}
	walk("", tree)
	return out
}

// LoadAutoDispatch đọc cài đặt tự gửi của tenant trong tx: chưa lưu → mặc định, version 0; luật hay tham số thiếu
// được bù bằng mặc định.
func LoadAutoDispatch(ctx context.Context, tx pgx.Tx) (AutoDispatchSettings, int64, error) {
	s, v, err := settings.Get(ctx, tx, AutoDispatchKey, DefaultAutoDispatchSettings())
	if err != nil {
		return AutoDispatchSettings{}, 0, fmt.Errorf("đọc cài đặt tự gửi: %w", err)
	}
	s.fillMissing()
	return s, v, nil
}

// SaveAutoDispatch kiểm s rồi ghi khi version còn khớp (0: chưa lưu lần nào), cùng một dòng nhật ký các trường đổi,
// trong tx của bên gọi; trả version mới. Không có trường nào đổi → không ghi, trả lại version hiện tại. Sai luật →
// ErrSettingOutOfRange; version lệch → ErrVersionConflict. Audit do bên gọi ghi.
func SaveAutoDispatch(ctx context.Context, tx pgx.Tx, s AutoDispatchSettings, version int64, a Actor) (int64, error) {
	if err := s.Validate(); err != nil {
		return 0, err
	}
	before, current, err := LoadAutoDispatch(ctx, tx)
	if err != nil {
		return 0, err
	}
	if current != version {
		return 0, fmt.Errorf("ghi cài đặt tự gửi: %w", ErrVersionConflict)
	}
	changes := DiffAutoDispatch(before, s)
	if len(changes) == 0 && version > 0 {
		return version, nil
	}
	by := ""
	var changedBy pgtype.UUID
	if a.UserID != uuid.Nil {
		by = a.UserID.String()
		changedBy = pgtype.UUID{Bytes: a.UserID, Valid: true}
	}
	if err := settings.Put(ctx, tx, AutoDispatchKey, version, s, by); err != nil {
		if errors.Is(err, settings.ErrVersionConflict) {
			return 0, fmt.Errorf("ghi cài đặt tự gửi: %w", ErrVersionConflict)
		}
		return 0, fmt.Errorf("ghi cài đặt tự gửi: %w", err)
	}
	raw, err := json.Marshal(changes)
	if err != nil {
		return 0, fmt.Errorf("mã hóa nhật ký cài đặt tự gửi: %w", err)
	}
	if err := store.New(tx).InsertAutoDispatchChange(ctx, store.InsertAutoDispatchChangeParams{
		TenantID: a.TenantID, VersionBefore: version, VersionAfter: version + 1, ChangedBy: changedBy, Changes: raw,
	}); err != nil {
		return 0, fmt.Errorf("ghi nhật ký cài đặt tự gửi: %w", err)
	}
	return version + 1, nil
}

// AutoDispatchChange là một dòng nhật ký đổi cài đặt tự gửi. ChangedBy là uuid.Nil khi không rõ người làm.
type AutoDispatchChange struct {
	ID            uuid.UUID
	VersionBefore int64
	VersionAfter  int64
	ChangedBy     uuid.UUID
	ChangedAt     time.Time
	Changes       []FieldChange
}

// ListAutoDispatchChanges trả tối đa limit dòng nhật ký, mới nhất trước; beforeVersion > 0 chỉ lấy các lần có
// VersionAfter nhỏ hơn (trang kế tiếp).
func ListAutoDispatchChanges(ctx context.Context, tx pgx.Tx, limit int, beforeVersion int64) ([]AutoDispatchChange, error) {
	rows, err := store.New(tx).ListAutoDispatchChanges(ctx, store.ListAutoDispatchChangesParams{
		BeforeVersion: beforeVersion, RowLimit: int32(limit), //nolint:gosec // limit do bên gọi giới hạn ≤ 100
	})
	if err != nil {
		return nil, fmt.Errorf("đọc nhật ký cài đặt tự gửi: %w", err)
	}
	out := make([]AutoDispatchChange, 0, len(rows))
	for _, r := range rows {
		c := AutoDispatchChange{ID: r.ID, VersionBefore: r.VersionBefore, VersionAfter: r.VersionAfter, ChangedAt: r.ChangedAt}
		if r.ChangedBy.Valid {
			c.ChangedBy = r.ChangedBy.Bytes
		}
		if err := json.Unmarshal(r.Changes, &c.Changes); err != nil {
			return nil, fmt.Errorf("giải nhật ký cài đặt tự gửi %s: %w", r.ID, err)
		}
		out = append(out, c)
	}
	return out, nil
}
