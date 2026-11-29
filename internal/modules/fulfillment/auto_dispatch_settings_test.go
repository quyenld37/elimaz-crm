package fulfillment_test

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

func ptr[T any](v T) *T { return &v }

// Mặc định đúng mục "Đã chốt theo /goal" của đề xuất tự gửi (Task 580): TẮT, chạy bóng, một hãng, một kênh, giữ 45
// phút, 08:00–20:00, không lô cuối, ngưỡng từng luật như mục 3.
func TestAutoDispatchDefaults(t *testing.T) {
	t.Parallel()
	d := fulfillment.DefaultAutoDispatchSettings()
	if d.Enabled || !d.Shadow {
		t.Errorf("mặc định phải TẮT và chạy bóng: enabled=%v shadow=%v", d.Enabled, d.Shadow)
	}
	if d.HoldMinutes != 45 || d.PrepaidHoldMinutes != 15 || d.BatchEveryMinutes != 30 {
		t.Errorf("giữ/giữ trả trước/lô: %d %d %d", d.HoldMinutes, d.PrepaidHoldMinutes, d.BatchEveryMinutes)
	}
	if d.WorkStartMinute != 8*60 || d.WorkEndMinute != 20*60 || d.WorkOnSunday || d.CutoffMinute != nil {
		t.Errorf("khung giờ: %d–%d CN=%v chốt=%v", d.WorkStartMinute, d.WorkEndMinute, d.WorkOnSunday, d.CutoffMinute)
	}
	if !d.Carriers["viettelpost"] || len(d.Carriers) != 1 || !d.Channels["web"] || len(d.Channels) != 1 {
		t.Errorf("hãng/kênh: %v %v", d.Carriers, d.Channels)
	}
	if !slices.Equal(d.BlockTags, []string{"Bom hàng", "Không gửi tự động"}) || !slices.Equal(d.TrustTags, []string{"Khách quen"}) {
		t.Errorf("thẻ: %v %v", d.BlockTags, d.TrustTags)
	}
	wantParams := map[string]map[string]int{
		"K1": {"rateBp": 2500, "minFinished": 2}, "K2": {"rateBp": 5000, "minFinished": 2},
		"K4": {"minReturns": 3, "days": 180}, "K5": {"codAmount": 700000}, "K6": {"orders": 2, "hours": 24},
		"K8": {"customers": 2, "days": 30}, "D1": {"codAmount": 1500000}, "D2": {"maxItems": 5, "maxVariants": 3},
		"D6": {"percent": 50}, "P2": {"percent": 30}, "A6": {"diffAmount": 15000},
	}
	for code, want := range wantParams {
		r, ok := d.Rules[code]
		if !ok || !r.Enabled {
			t.Errorf("luật %s phải có và bật", code)
			continue
		}
		for k, v := range want {
			if r.Params[k] != v {
				t.Errorf("%s.%s: mong %d, có %d", code, k, v, r.Params[k])
			}
		}
	}
	if err := d.Validate(); err != nil {
		t.Errorf("mặc định phải hợp lệ: %v", err)
	}
}

// Danh mục: mã không trùng, mỗi luật có mặc định trong khoảng, mọi luật của đề xuất (trừ LOẠI D9, D10, A5 và A7 chưa
// có dữ liệu) có mặt.
func TestRuleCatalog(t *testing.T) {
	t.Parallel()
	cat := fulfillment.RuleCatalog()
	seen := map[string]bool{}
	for _, r := range cat {
		if seen[r.Code] {
			t.Errorf("mã trùng %s", r.Code)
		}
		seen[r.Code] = true
		if r.Title == "" || (r.Level != "block" && r.Level != "warn" && r.Level != "priority") {
			t.Errorf("%s: tiêu đề/mức sai: %q %q", r.Code, r.Title, r.Level)
		}
		for _, p := range r.Params {
			if p.Min > p.Default || p.Default > p.Max || p.Label == "" {
				t.Errorf("%s.%s: mặc định %d ngoài [%d,%d]", r.Code, p.Key, p.Default, p.Min, p.Max)
			}
		}
	}
	for _, code := range []string{
		"K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "K9", "D1", "D2", "D3", "D4", "D5", "D6",
		"D7", "D8", "P1", "P2", "A1", "A2", "A3", "A4", "A6", "H1", "H2", "H3",
	} {
		if !seen[code] {
			t.Errorf("thiếu luật %s", code)
		}
	}
	for _, code := range []string{"D9", "D10", "A5", "A7"} {
		if seen[code] {
			t.Errorf("%s không phải luật cài đặt được", code)
		}
	}
}

func TestAutoDispatchValidate(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name, field string
		edit        func(*fulfillment.AutoDispatchSettings)
	}{
		{"giữ 29", "holdMinutes", func(s *fulfillment.AutoDispatchSettings) { s.HoldMinutes = 29 }},
		{"giữ 61", "holdMinutes", func(s *fulfillment.AutoDispatchSettings) { s.HoldMinutes = 61 }},
		{"giữ trả trước 4", "prepaidHoldMinutes", func(s *fulfillment.AutoDispatchSettings) { s.PrepaidHoldMinutes = 4 }},
		{"giữ trả trước > giữ", "prepaidHoldMinutes", func(s *fulfillment.AutoDispatchSettings) { s.PrepaidHoldMinutes = 46 }},
		{"lô 9", "batchEveryMinutes", func(s *fulfillment.AutoDispatchSettings) { s.BatchEveryMinutes = 9 }},
		{"lô 121", "batchEveryMinutes", func(s *fulfillment.AutoDispatchSettings) { s.BatchEveryMinutes = 121 }},
		{"bắt đầu âm", "workStartMinute", func(s *fulfillment.AutoDispatchSettings) { s.WorkStartMinute = -1 }},
		{"kết thúc 1441", "workEndMinute", func(s *fulfillment.AutoDispatchSettings) { s.WorkEndMinute = 1441 }},
		{"khung rỗng", "workEndMinute", func(s *fulfillment.AutoDispatchSettings) { s.WorkEndMinute = s.WorkStartMinute }},
		{"chốt trước khung", "cutoffMinute", func(s *fulfillment.AutoDispatchSettings) { s.CutoffMinute = ptr(7 * 60) }},
		{"chốt sau khung", "cutoffMinute", func(s *fulfillment.AutoDispatchSettings) { s.CutoffMinute = ptr(20*60 + 1) }},
		{"hãng lạ", "carriers.ghn", func(s *fulfillment.AutoDispatchSettings) { s.Carriers["ghn"] = true }},
		{"thiếu hãng", "carriers.viettelpost", func(s *fulfillment.AutoDispatchSettings) { delete(s.Carriers, "viettelpost") }},
		{"kênh chat chưa cho", "channels.facebook", func(s *fulfillment.AutoDispatchSettings) { s.Channels["facebook"] = true }},
		{"thiếu luật", "rules.K1", func(s *fulfillment.AutoDispatchSettings) { delete(s.Rules, "K1") }},
		{"luật lạ", "rules.Z9", func(s *fulfillment.AutoDispatchSettings) { s.Rules["Z9"] = fulfillment.RuleSetting{Enabled: true} }},
		{"ngưỡng dưới", "rules.K1.params.rateBp", func(s *fulfillment.AutoDispatchSettings) { s.Rules["K1"].Params["rateBp"] = 0 }},
		{"ngưỡng trên", "rules.K1.params.rateBp", func(s *fulfillment.AutoDispatchSettings) { s.Rules["K1"].Params["rateBp"] = 10001 }},
		{"thiếu tham số", "rules.D1.params.codAmount", func(s *fulfillment.AutoDispatchSettings) { delete(s.Rules["D1"].Params, "codAmount") }},
		{"tham số lạ", "rules.D1.params.x", func(s *fulfillment.AutoDispatchSettings) { s.Rules["D1"].Params["x"] = 1 }},
		{"COD âm", "rules.D1.params.codAmount", func(s *fulfillment.AutoDispatchSettings) { s.Rules["D1"].Params["codAmount"] = -1 }},
		{"thẻ rỗng", "blockTags", func(s *fulfillment.AutoDispatchSettings) { s.BlockTags = append(s.BlockTags, "  ") }},
		{"thẻ trùng", "blockTags", func(s *fulfillment.AutoDispatchSettings) { s.BlockTags = append(s.BlockTags, "bom hàng") }},
		{"thẻ vừa chặn vừa ưu tiên", "trustTags", func(s *fulfillment.AutoDispatchSettings) { s.TrustTags = append(s.TrustTags, "Bom hàng") }},
		{"thẻ quá dài", "trustTags", func(s *fulfillment.AutoDispatchSettings) {
			s.TrustTags = append(s.TrustTags, strings.Repeat("a", 51))
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s := fulfillment.DefaultAutoDispatchSettings()
			c.edit(&s)
			err := s.Validate()
			var oor *fulfillment.SettingOutOfRangeError
			if !errors.Is(err, fulfillment.ErrSettingOutOfRange) || !errors.As(err, &oor) || oor.Field != c.field {
				t.Fatalf("mong ErrSettingOutOfRange trường %q, có %v", c.field, err)
			}
		})
	}
	// Biên đúng khoảng thì đạt.
	ok := fulfillment.DefaultAutoDispatchSettings()
	ok.HoldMinutes, ok.PrepaidHoldMinutes, ok.BatchEveryMinutes = 30, 30, 10
	ok.CutoffMinute = ptr(ok.WorkEndMinute)
	ok.WorkOnSunday = true
	ok.Rules["K1"].Params["rateBp"] = 10000
	ok.Rules["D1"].Params["codAmount"] = 0
	if err := ok.Validate(); err != nil {
		t.Errorf("biên hợp lệ bị từ chối: %v", err)
	}
}

// Diff liệt kê đúng các trường đổi, đường dẫn có dấu chấm; không đổi → rỗng; giờ chốt từ tắt sang bật hiện null → số.
func TestDiffAutoDispatch(t *testing.T) {
	t.Parallel()
	a := fulfillment.DefaultAutoDispatchSettings()
	if d := fulfillment.DiffAutoDispatch(a, a); len(d) != 0 {
		t.Fatalf("không đổi mà có diff: %v", d)
	}
	b := fulfillment.DefaultAutoDispatchSettings()
	b.Enabled = true
	b.HoldMinutes = 40
	b.CutoffMinute = ptr(14 * 60)
	b.Rules["D1"].Params["codAmount"] = 2000000
	b.BlockTags = []string{"Bom hàng"}
	got := map[string][2]any{}
	for _, c := range fulfillment.DiffAutoDispatch(a, b) {
		got[c.Field] = [2]any{c.Old, c.New}
	}
	want := map[string][2]any{
		"enabled": {false, true}, "holdMinutes": {float64(45), float64(40)}, "cutoffMinute": {nil, float64(840)},
		"rules.D1.params.codAmount": {float64(1500000), float64(2000000)},
		"blockTags":                 {[]any{"Bom hàng", "Không gửi tự động"}, []any{"Bom hàng"}},
	}
	if len(got) != len(want) {
		t.Fatalf("mong %d trường đổi, có %d: %v", len(want), len(got), got)
	}
	for f, w := range want {
		g, ok := got[f]
		if !ok || !equalAny(g[0], w[0]) || !equalAny(g[1], w[1]) {
			t.Errorf("%s: mong %v, có %v", f, w, g)
		}
	}
}

func equalAny(a, b any) bool {
	sa, aok := a.([]any)
	sb, bok := b.([]any)
	if aok || bok {
		return aok && bok && slices.Equal(sa, sb)
	}
	return a == b
}

func loadAD(t *testing.T, s *testkit.Staff, tenant uuid.UUID) (fulfillment.AutoDispatchSettings, int64) {
	t.Helper()
	var got fulfillment.AutoDispatchSettings
	var v int64
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		got, v, err = fulfillment.LoadAutoDispatch(t.Context(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return got, v
}

func listAD(t *testing.T, s *testkit.Staff, tenant uuid.UUID, limit int, before int64) []fulfillment.AutoDispatchChange {
	t.Helper()
	var list []fulfillment.AutoDispatchChange
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		list, err = fulfillment.ListAutoDispatchChanges(t.Context(), tx, limit, before)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return list
}

func saveAD(t *testing.T, s *testkit.Staff, tenant uuid.UUID, in fulfillment.AutoDispatchSettings, version int64, who uuid.UUID) (int64, error) {
	t.Helper()
	var nv int64
	err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) (err error) {
		nv, err = fulfillment.SaveAutoDispatch(t.Context(), tx, in, version, fulfillment.Actor{TenantID: tenant, UserID: who})
		return err //nolint:wrapcheck // test
	})
	if err != nil {
		return nv, fmt.Errorf("lưu cài đặt tự gửi: %w", err)
	}
	return nv, nil
}

// Chưa lưu → mặc định, version 0; lưu → đọc lại đúng, version +1, nhật ký có đúng dòng đổi (ai, trước/sau); version cũ →
// ErrVersionConflict và không thêm dòng nhật ký; sai luật → không lưu; tenant khác không thấy.
func TestAutoDispatchSaveLoadLog(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	def, v := loadAD(t, s, a)
	if v != 0 || def.Enabled {
		t.Fatalf("chưa lưu: version %d enabled %v", v, def.Enabled)
	}
	who := uuid.New()
	next := fulfillment.DefaultAutoDispatchSettings()
	next.Enabled = true
	next.HoldMinutes = 50
	nv, err := saveAD(t, s, a, next, 0, who)
	if err != nil || nv != 1 {
		t.Fatalf("lưu lần đầu: %d %v", nv, err)
	}
	got, v := loadAD(t, s, a)
	if v != 1 || !got.Enabled || got.HoldMinutes != 50 || got.Rules["D1"].Params["codAmount"] != 1500000 {
		t.Fatalf("đọc lại: v=%d %+v", v, got)
	}
	if _, err := saveAD(t, s, a, next, 0, who); !errors.Is(err, fulfillment.ErrVersionConflict) {
		t.Fatalf("version cũ: mong ErrVersionConflict, có %v", err)
	}
	bad := next
	bad.HoldMinutes = 99
	if _, err := saveAD(t, s, a, bad, 1, who); !errors.Is(err, fulfillment.ErrSettingOutOfRange) {
		t.Fatalf("sai luật: %v", err)
	}
	if nv, err := saveAD(t, s, a, got, 1, who); err != nil || nv != 1 {
		t.Fatalf("lưu y nguyên phải giữ version 1 và không ghi nhật ký: %d %v", nv, err)
	}
	second := got
	second.Rules = fulfillment.DefaultAutoDispatchSettings().Rules
	second.Rules["D1"].Params["codAmount"] = 1800000
	if nv, err = saveAD(t, s, a, second, 1, who); err != nil || nv != 2 {
		t.Fatalf("lưu lần hai: %d %v", nv, err)
	}
	assertAutoDispatchLog(t, s, a, b, who)
}

// Nhật ký sau hai lần lưu: mới nhất trước, đúng người, trường, cũ/mới; phân trang; tenant khác không thấy.
func assertAutoDispatchLog(t *testing.T, s *testkit.Staff, a, b, who uuid.UUID) {
	t.Helper()
	list := listAD(t, s, a, 50, 0)
	if len(list) != 2 || list[0].VersionAfter != 2 || list[1].VersionAfter != 1 {
		t.Fatalf("nhật ký (mới nhất trước, đúng 2 lần lưu thành công): %+v", list)
	}
	c := list[0]
	if c.ChangedBy != who || len(c.Changes) != 1 || c.Changes[0].Field != "rules.D1.params.codAmount" ||
		c.Changes[0].Old != float64(1500000) || c.Changes[0].New != float64(1800000) {
		t.Errorf("dòng nhật ký lần hai: %+v", c)
	}
	if c.VersionBefore != 1 || c.ChangedAt.IsZero() {
		t.Errorf("version trước/giờ: %+v", c)
	}
	// Phân trang: beforeVersion=2 chỉ còn lần một.
	if page := listAD(t, s, a, 50, 2); len(page) != 1 || page[0].VersionAfter != 1 {
		t.Fatalf("trang sau: %+v", page)
	}
	// Tenant B không thấy gì.
	if other, v := loadAD(t, s, b); v != 0 || other.Enabled {
		t.Errorf("tenant khác bị lẫn: v=%d %+v", v, other)
	}
	if other := listAD(t, s, b, 50, 0); len(other) != 0 {
		t.Errorf("nhật ký tenant khác: %+v", other)
	}
}

// Hai lần lưu song song cùng version: đúng một thắng, một ErrVersionConflict, nhật ký chỉ có một dòng.
func TestAutoDispatchConcurrentSave(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	var wg sync.WaitGroup
	errs := make([]error, 4)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			in := fulfillment.DefaultAutoDispatchSettings()
			in.HoldMinutes = 30 + i
			_, errs[i] = saveAD(t, s, a, in, 0, uuid.New())
		}()
	}
	wg.Wait()
	ok, conflict := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, fulfillment.ErrVersionConflict):
			conflict++
		default:
			t.Errorf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 || conflict != 3 {
		t.Fatalf("mong 1 thắng 3 xung đột, có %d/%d", ok, conflict)
	}
	if n := s.CountIn(t, a, `SELECT count(*) FROM fulfillment.auto_dispatch_changes`); n != 1 {
		t.Errorf("nhật ký phải đúng 1 dòng, có %d", n)
	}
}

// Dữ liệu đã lưu thiếu luật/tham số mới (bản cũ) vẫn đọc ra đủ bằng mặc định.
func TestAutoDispatchLoadFillsMissing(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	if err := tenancy.WithTenant(t.Context(), s.App, a, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO platform.settings (tenant_id, key, value)
			VALUES (current_setting('app.tenant_id')::uuid, 'fulfillment_auto_dispatch',
			'{"enabled": true, "rules": {"D1": {"enabled": false, "params": {}}}}')`)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	got, _ := loadAD(t, s, a)
	if !got.Enabled || got.Rules["D1"].Enabled || got.Rules["D1"].Params["codAmount"] != 1500000 || !got.Rules["K1"].Enabled {
		t.Fatalf("điền mặc định cho phần thiếu: %+v", got.Rules["D1"])
	}
	if err := got.Validate(); err != nil {
		t.Fatal(err)
	}
}
