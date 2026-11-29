package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng tự gửi hãng (đề xuất 29/11/2026, Task 580): cài đặt tự gửi (platform.settings khóa
// fulfillment_auto_dispatch) và nhật ký đổi cài đặt. Đọc và sửa cần fulfillment.auto_dispatch.manage (toàn shop: Chủ,
// Quản lý); chuyển sang gửi thật cần thêm fulfillment.auto_dispatch.go_live (chỉ Chủ). Audit ghi ở đây, cùng tx.

const (
	permAutoDispatchGoLive = identity.Permission("fulfillment.auto_dispatch.go_live")
	autoDispatchPageMax    = 100
	autoDispatchPageDef    = 50
)

// GetAutoDispatchSettings (GET /api/v1/fulfillment-auto-dispatch/settings).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetAutoDispatchSettings(ctx context.Context) (gen.GetAutoDispatchSettingsRes, error) {
	var s fulfillment.AutoDispatchSettings
	var version int64
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		s, version, err = fulfillment.LoadAutoDispatch(ctx, tx)
		return err //nolint:wrapcheck // fulfillment đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc cài đặt tự gửi: %w", err)
	}
	return autoDispatchOut(s, version), nil
}

// UpdateAutoDispatchSettings (PUT /api/v1/fulfillment-auto-dispatch/settings): ghi cả bộ khi version khớp; chỉ Chủ được
// chuyển sang gửi thật. Từ chối không lưu theo khóa chống trùng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateAutoDispatchSettings(ctx context.Context, req *gen.UpdateAutoDispatchSettingsRequest, _ gen.UpdateAutoDispatchSettingsParams) (gen.UpdateAutoDispatchSettingsRes, error) {
	next := autoDispatchIn(req)
	out, err := h.refusableWrite(ctx, http.StatusOK, isShipmentRefusal, "ghi cài đặt tự gửi",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := fulfillment.LoadAutoDispatch(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // fulfillment đã bọc
			}
			live := func(s fulfillment.AutoDispatchSettings) bool { return s.Enabled && !s.Shadow }
			if live(next) && !live(before) && !identity.Can(u, permAutoDispatchGoLive, nil) {
				return nil, errForbiddenTarget
			}
			version, err := fulfillment.SaveAutoDispatch(ctx, tx, next, req.Version, fulfillment.Actor{TenantID: u.TenantID, UserID: u.UserID})
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			if version != req.Version { // có trường đổi
				if err := h.audit(ctx, tx, u, "fulfillment.auto_dispatch.update", "fulfillment.auto_dispatch", u.TenantID,
					map[string]any{"version": req.Version}, map[string]any{"version": version, "fields": changedFields(before, next)}); err != nil {
					return nil, err
				}
			}
			return autoDispatchOut(next, version), nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AutoDispatchSettings), nil //nolint:forcetypeassert // fn trên trả *gen.AutoDispatchSettings
}

func changedFields(before, after fulfillment.AutoDispatchSettings) []string {
	diff := fulfillment.DiffAutoDispatch(before, after)
	out := make([]string, 0, len(diff))
	for _, c := range diff {
		out = append(out, c.Field)
	}
	return out
}

// ListAutoDispatchChanges (GET /api/v1/fulfillment-auto-dispatch/changes): mới nhất trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListAutoDispatchChanges(ctx context.Context, params gen.ListAutoDispatchChangesParams) (gen.ListAutoDispatchChangesRes, error) {
	limit := int(params.Limit.Or(autoDispatchPageDef))
	if limit < 1 || limit > autoDispatchPageMax {
		limit = autoDispatchPageDef
	}
	var rows []fulfillment.AutoDispatchChange
	names := map[uuid.UUID]string{}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		// Đọc limit+1 dòng để biết còn trang sau.
		rows, err = fulfillment.ListAutoDispatchChanges(ctx, tx, limit+1, params.BeforeVersion.Or(0))
		if err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		names, err = changerNames(ctx, tx, rows)
		return err
	}); err != nil {
		return nil, fmt.Errorf("đọc nhật ký cài đặt tự gửi: %w", err)
	}
	page := &gen.AutoDispatchChangePage{Items: make([]gen.AutoDispatchChange, 0, len(rows))}
	if len(rows) > limit {
		rows = rows[:limit]
		page.NextBeforeVersion = gen.NewOptInt64(rows[limit-1].VersionAfter)
	}
	for _, r := range rows {
		page.Items = append(page.Items, autoDispatchChangeOut(r, names[r.ChangedBy]))
	}
	return page, nil
}

// changerNames trả tên nhân viên của các dòng nhật ký; nhân viên không còn thì không có tên.
func changerNames(ctx context.Context, tx pgx.Tx, rows []fulfillment.AutoDispatchChange) (map[uuid.UUID]string, error) {
	names := map[uuid.UUID]string{}
	for _, r := range rows {
		if _, done := names[r.ChangedBy]; done || r.ChangedBy == uuid.Nil {
			continue
		}
		st, err := identity.GetStaff(ctx, tx, r.ChangedBy)
		switch {
		case errors.Is(err, identity.ErrStaffNotFound):
			names[r.ChangedBy] = ""
		case err != nil:
			return nil, fmt.Errorf("tên người đổi cài đặt: %w", err)
		default:
			names[r.ChangedBy] = st.DisplayName
		}
	}
	return names, nil
}

func autoDispatchChangeOut(r fulfillment.AutoDispatchChange, name string) gen.AutoDispatchChange {
	c := gen.AutoDispatchChange{
		ID: r.ID, VersionBefore: r.VersionBefore, VersionAfter: r.VersionAfter, ChangedAt: r.ChangedAt,
		Changes: make([]gen.AutoDispatchFieldChange, 0, len(r.Changes)),
	}
	if r.ChangedBy != uuid.Nil {
		c.ChangedById = gen.NewOptUUID(r.ChangedBy)
		if name != "" {
			c.ChangedByName = gen.NewOptString(name)
		}
	}
	for _, f := range r.Changes {
		c.Changes = append(c.Changes, gen.AutoDispatchFieldChange{Field: f.Field, Old: jsonText(f.Old), New: jsonText(f.New)})
	}
	return c
}

func jsonText(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "null"
	}
	return string(b)
}

func autoDispatchIn(req *gen.UpdateAutoDispatchSettingsRequest) fulfillment.AutoDispatchSettings {
	s := fulfillment.AutoDispatchSettings{
		Enabled: req.Enabled, Shadow: req.Shadow, Carriers: map[string]bool(req.Carriers), Channels: map[string]bool(req.Channels),
		HoldMinutes: int(req.HoldMinutes), PrepaidHoldMinutes: int(req.PrepaidHoldMinutes),
		BatchEveryMinutes: int(req.BatchEveryMinutes), WorkStartMinute: int(req.WorkStartMinute),
		WorkEndMinute: int(req.WorkEndMinute), WorkOnSunday: req.WorkOnSunday,
		BlockTags: append([]string{}, req.BlockTags...), TrustTags: append([]string{}, req.TrustTags...),
		Rules: make(map[string]fulfillment.RuleSetting, len(req.Rules)),
	}
	if !req.CutoffMinute.Null {
		c := int(req.CutoffMinute.Value)
		s.CutoffMinute = &c
	}
	for code, r := range req.Rules {
		params := make(map[string]int, len(r.Params))
		for k, v := range r.Params {
			params[k] = int(v)
		}
		s.Rules[code] = fulfillment.RuleSetting{Enabled: r.Enabled, Params: params}
	}
	return s
}

func autoDispatchOut(s fulfillment.AutoDispatchSettings, version int64) *gen.AutoDispatchSettings {
	out := &gen.AutoDispatchSettings{
		Enabled: s.Enabled, Shadow: s.Shadow, Carriers: s.Carriers, Channels: s.Channels,
		HoldMinutes: int32(s.HoldMinutes), PrepaidHoldMinutes: int32(s.PrepaidHoldMinutes), //nolint:gosec // đã Validate
		BatchEveryMinutes: int32(s.BatchEveryMinutes), WorkStartMinute: int32(s.WorkStartMinute), //nolint:gosec // đã Validate
		WorkEndMinute: int32(s.WorkEndMinute), WorkOnSunday: s.WorkOnSunday, //nolint:gosec // đã Validate
		BlockTags: append([]string{}, s.BlockTags...), TrustTags: append([]string{}, s.TrustTags...),
		Rules: make(gen.AutoDispatchSettingsRules, len(s.Rules)), Version: version,
		CutoffMinute: gen.NilInt32{Null: true},
	}
	if s.CutoffMinute != nil {
		out.CutoffMinute = gen.NewNilInt32(int32(*s.CutoffMinute)) //nolint:gosec // đã Validate
	}
	for code, r := range s.Rules {
		params := make(gen.AutoDispatchRuleParams, len(r.Params))
		for k, v := range r.Params {
			params[k] = int64(v)
		}
		out.Rules[code] = gen.AutoDispatchRule{Enabled: r.Enabled, Params: params}
	}
	for _, d := range fulfillment.RuleCatalog() {
		def := gen.AutoDispatchRuleDef{
			Code: d.Code, Group: d.Group, Level: gen.AutoDispatchRuleDefLevel(d.Level), Title: d.Title,
			Params: make([]gen.AutoDispatchRuleParamDef, 0, len(d.Params)),
		}
		for _, p := range d.Params {
			def.Params = append(def.Params, gen.AutoDispatchRuleParamDef{
				Key: p.Key, Label: p.Label, Unit: p.Unit, Min: int64(p.Min), Max: int64(p.Max), Default: int64(p.Default),
			})
		}
		out.Catalog = append(out.Catalog, def)
	}
	return out
}

const (
	shadowDaysDefault = fulfillment.ShadowDefaultDays
	shadowDaysMax     = fulfillment.ShadowMaxDays
)

// GetAutoDispatchShadowReport (GET /api/v1/fulfillment-auto-dispatch/shadow-report): báo cáo khớp/lệch của chạy thử
// bóng cho `days` ngày giờ Việt Nam gần nhất (Task 585). Chỉ đọc.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetAutoDispatchShadowReport(ctx context.Context, params gen.GetAutoDispatchShadowReportParams) (gen.GetAutoDispatchShadowReportRes, error) {
	days := int(params.Days.Or(shadowDaysDefault))
	if days < 1 || days > shadowDaysMax {
		days = shadowDaysDefault
	}
	now := time.Now().UTC()
	local := now.In(time.FixedZone("ICT", 7*3600))
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, local.Location())
	var rep fulfillment.ShadowReport
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		rep, err = fulfillment.ShadowReportFor(ctx, tx, today.AddDate(0, 0, 1-days), today.AddDate(0, 0, 1), now, 0)
		return err //nolint:wrapcheck // fulfillment đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc báo cáo chạy thử bóng: %w", err)
	}
	return shadowReportOut(rep), nil
}

func shadowDayOut(d fulfillment.ShadowDay) gen.AutoDispatchShadowDay {
	out := gen.AutoDispatchShadowDay{
		Date: d.Date, MatchSend: int32(d.MatchSend), MatchHold: int32(d.MatchHold), WrongSend: int32(d.WrongSend), //nolint:gosec // ≤ 5000 đơn
		OverHold: int32(d.OverHold), Pending: int32(d.Pending), Resolved: int32(d.Resolved()), //nolint:gosec // ≤ 5000 đơn
	}
	if d.Rated {
		out.MatchRateBp = gen.NewOptInt32(int32(d.MatchRateBP)) //nolint:gosec // ≤ 10000
	}
	return out
}

func shadowReportOut(r fulfillment.ShadowReport) *gen.AutoDispatchShadowReport {
	out := &gen.AutoDispatchShadowReport{
		Days: make([]gen.AutoDispatchShadowDay, 0, len(r.Days)), Total: shadowDayOut(r.Sum),
		OverHoldRules: make([]gen.AutoDispatchShadowRuleCount, 0, len(r.OverHoldRules)),
		SentHours:     make([]gen.AutoDispatchShadowHour, 0, len(r.SentHours)),
		Ready:         r.Ready, NotReadyReasons: append([]string{}, r.Why...),
		RequiredMatchRateBp: fulfillment.ShadowMatchRateBP, RequiredDays: fulfillment.ShadowMinDays,
		RequiredResolved: fulfillment.ShadowMinResolved,
	}
	for _, d := range r.Days {
		out.Days = append(out.Days, shadowDayOut(d))
	}
	for _, c := range r.OverHoldRules {
		out.OverHoldRules = append(out.OverHoldRules, gen.AutoDispatchShadowRuleCount{Code: c.Code, Count: int32(c.Count)}) //nolint:gosec // ≤ 5000
	}
	for _, x := range r.SentHours {
		out.SentHours = append(out.SentHours, gen.AutoDispatchShadowHour{Hour: int32(x.Hour), Count: int32(x.Count)}) //nolint:gosec // ≤ 5000
	}
	return out
}
