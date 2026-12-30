package fulfillment_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// printEnv là một tenant thử với một người sửa mẫu in.
type printEnv struct {
	t      *testing.T
	s      *testkit.Staff
	tenant uuid.UUID
	user   uuid.UUID
}

func newPrintEnv(t *testing.T) *printEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	return &printEnv{t: t, s: s, tenant: a, user: s.User(t, a, "mau-in@elimaz.test", "active")}
}

// app chạy fn bằng crm_app như máy chủ thật: đúng quyền trên bảng và RLS của tenant (s.Exec, s.TryExec chạy bằng chủ bảng).
func (e *printEnv) app(tenant uuid.UUID, fn func(pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.s.App, tenant, fn) //nolint:wrapcheck // test
}

func (e *printEnv) exec(tenant uuid.UUID, fn func(pgx.Tx) error) {
	e.t.Helper()
	if err := e.app(tenant, fn); err != nil {
		e.t.Fatal(err)
	}
}

// save lưu mẫu kind từ version; body "" là quay về mẫu gốc.
func (e *printEnv) save(kind, body string, copies int16, version int32) (c fulfillment.PrintTemplateChange, err error) {
	e.t.Helper()
	next := fulfillment.PrintTemplate{Kind: kind, Copies: copies, Version: version}
	if body != "" {
		next.Body = &body
	}
	err = e.app(e.tenant, func(tx pgx.Tx) (err error) {
		c, err = fulfillment.SavePrintTemplate(e.t.Context(), tx, fulfillment.Actor{TenantID: e.tenant, UserID: e.user}, next)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *printEnv) mustSave(kind, body string, copies int16, version int32) fulfillment.PrintTemplateChange {
	e.t.Helper()
	c, err := e.save(kind, body, copies, version)
	if err != nil {
		e.t.Fatal(err)
	}
	return c
}

func (e *printEnv) current(tenant uuid.UUID, kind string) (out fulfillment.PrintTemplate) {
	e.t.Helper()
	e.exec(tenant, func(tx pgx.Tx) error {
		all, err := fulfillment.ListPrintTemplates(e.t.Context(), tx)
		for _, p := range all {
			if p.Kind == kind {
				out = p
			}
		}
		if len(all) != 7 {
			e.t.Errorf("mong 7 loại phiếu, có %d", len(all))
		}
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *printEnv) history(tenant uuid.UUID, f fulfillment.PrintHistoryFilter) (out []fulfillment.PrintTemplateVersion) {
	e.t.Helper()
	e.exec(tenant, func(tx pgx.Tx) (err error) {
		out, _, err = fulfillment.ListPrintTemplateVersions(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return out
}

func bodyOf(p *string) string {
	if p == nil {
		return "(mẫu gốc)"
	}
	return *p
}

// Mỗi lần lưu thêm một bản, bản cuối là bản đang dùng; lưu trùng thì không thêm; xem một bản có nội dung bản ngay trước.
func TestTemplate_SaveAndHistory(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	if p := e.current(e.tenant, "a5"); p.Version != 0 || p.Body != nil || p.Copies != 1 {
		t.Fatalf("chưa lưu: %+v", p)
	}
	if c := e.mustSave("a5", "", 1, 0); c.ID != uuid.Nil || c.After.Version != 0 {
		t.Errorf("lưu mẫu gốc khi chưa có gì phải không thêm bản: %+v", c)
	}
	e.mustSave("a5", "<p>Một</p>", 1, 0)
	second := e.mustSave("a5", "<p>Hai</p>", 3, 1)
	if c := e.mustSave("a5", "<p>Hai</p>", 3, 2); c.ID != uuid.Nil || c.After.Version != 2 {
		t.Errorf("lưu trùng: %+v", c)
	}
	if p := e.current(e.tenant, "a5"); p.Version != 2 || bodyOf(p.Body) != "<p>Hai</p>" || p.Copies != 3 {
		t.Errorf("bản đang dùng: %+v", p)
	}
	e.exec(e.tenant, func(tx pgx.Tx) error {
		d, err := fulfillment.GetPrintTemplateVersion(t.Context(), tx, second.ID)
		if err == nil && (bodyOf(d.Body) != "<p>Hai</p>" || bodyOf(d.Previous) != "<p>Một</p>" || d.Copies != 3 || d.PreviousCopies != 1) {
			t.Errorf("so hai bản: %+v", d)
		}
		return err //nolint:wrapcheck // test
	})
}

// Mẫu sai, số bản in ngoài 1 đến 5: từ chối, không ghi gì.
func TestTemplate_RejectedNotSaved(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	for _, c := range []struct {
		body   string
		copies int16
		want   error
	}{
		{"<script>x</script>", 1, fulfillment.ErrTemplateUnsafe},
		{"{{tenn}}", 1, fulfillment.ErrTemplateKeyword},
		{"<p>a</p>", 0, fulfillment.ErrSettingOutOfRange},
		{"<p>a</p>", 6, fulfillment.ErrSettingOutOfRange},
	} {
		if _, err := e.save("a5", c.body, c.copies, 0); !errors.Is(err, c.want) {
			t.Errorf("%q %d bản: %v, mong %v", c.body, c.copies, err, c.want)
		}
	}
	if p := e.current(e.tenant, "a5"); p.Version != 0 {
		t.Errorf("mẫu bị từ chối mà vẫn ghi: %+v", p)
	}
}

// Lịch sử lọc theo loại, người, ngày; mới nhất trước.
func TestTemplate_HistoryFilter(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	e.mustSave("a5", "<p>Một</p>", 1, 0)
	e.mustSave("a5", "<p>Hai</p>", 1, 1)
	e.mustSave("tra", "<p>{{maPhieu}}</p>", 1, 0)
	now := time.Now()
	for name, c := range map[string]struct {
		f    fulfillment.PrintHistoryFilter
		want int
	}{
		"tất cả":        {fulfillment.PrintHistoryFilter{}, 3},
		"loại a5":       {fulfillment.PrintHistoryFilter{Kind: "a5"}, 2},
		"người tạo":     {fulfillment.PrintHistoryFilter{CreatedBy: e.user}, 3},
		"người khác":    {fulfillment.PrintHistoryFilter{CreatedBy: uuid.New()}, 0},
		"trong khoảng":  {fulfillment.PrintHistoryFilter{From: now.Add(-time.Hour), To: now.Add(time.Hour)}, 3},
		"trước khoảng":  {fulfillment.PrintHistoryFilter{To: now.Add(-time.Hour)}, 0},
		"sau khoảng":    {fulfillment.PrintHistoryFilter{From: now.Add(time.Hour)}, 0},
		"loại chưa sửa": {fulfillment.PrintHistoryFilter{Kind: "k80"}, 0},
	} {
		if got := e.history(e.tenant, c.f); len(got) != c.want {
			t.Errorf("lịch sử %s: %d dòng, mong %d", name, len(got), c.want)
		}
	}
	if h := e.history(e.tenant, fulfillment.PrintHistoryFilter{Kind: "a5"}); h[0].Version != 2 || h[1].Version != 1 || h[0].CreatedBy != e.user {
		t.Errorf("lịch sử phải mới nhất trước: %+v", h)
	}
}

// Quay về mẫu gốc là một bản mới có body NULL; bản cũ còn trong lịch sử.
func TestTemplate_BackToDefault(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	e.mustSave("nhan", "<p>Riêng</p>", 1, 0)
	back := e.mustSave("nhan", "", 1, 1)
	if p := e.current(e.tenant, "nhan"); p.Body != nil || p.Version != 2 {
		t.Errorf("sau khi về mẫu gốc: %+v", p)
	}
	e.exec(e.tenant, func(tx pgx.Tx) error {
		d, err := fulfillment.GetPrintTemplateVersion(t.Context(), tx, back.ID)
		if err == nil && (d.Body != nil || bodyOf(d.Previous) != "<p>Riêng</p>") {
			t.Errorf("bản về mẫu gốc: %+v", d)
		}
		return err //nolint:wrapcheck // test
	})
}

// Version lệch, và hai người cùng lưu từ một version: đúng một người được, người kia nhận ErrVersionConflict (không phải
// lỗi trùng khóa).
func TestTemplate_Conflict(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	e.mustSave("a4", "<p>Một</p>", 1, 0)
	for _, v := range []int32{0, 2} {
		if _, err := e.save("a4", "<p>Đè</p>", 1, v); !errors.Is(err, fulfillment.ErrVersionConflict) {
			t.Errorf("version %d: %v", v, err)
		}
	}
	// Người trước đã chèn version 2 nhưng chưa commit: người sau đọc thấy version 1, chèn thì chờ, rồi nhận 409.
	release := e.s.HoldLock(t, e.tenant, `INSERT INTO fulfillment.print_template_versions
		(tenant_id, kind, version, body, copies, created_by) VALUES ($1, 'a4', 2, '<p>Trước</p>', 1, $2)`, e.tenant, e.user)
	done := make(chan error, 1)
	go func() {
		_, err := e.save("a4", "<p>Sau</p>", 1, 1)
		done <- err
	}()
	select {
	case err := <-done:
		t.Errorf("người sau phải chờ người trước, có %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	release()
	if err := <-done; !errors.Is(err, fulfillment.ErrVersionConflict) {
		t.Errorf("người sau: %v, mong ErrVersionConflict", err)
	}
	if p := e.current(e.tenant, "a4"); p.Version != 2 || bodyOf(p.Body) != "<p>Trước</p>" {
		t.Errorf("người trước bị đè: %+v", p)
	}
}

// crm_app chỉ thêm và đọc: không sửa, không xóa được bản đã lưu.
func TestTemplate_AppendOnly(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	e.mustSave("a5", "<p>Một</p>", 1, 0)
	for _, q := range []string{
		"UPDATE fulfillment.print_template_versions SET body = '<p>Đè</p>'",
		"DELETE FROM fulfillment.print_template_versions",
	} {
		err := e.app(e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), q)
			return err //nolint:wrapcheck // test
		})
		wantCode(t, q, err, "42501")
	}
}

func TestTemplate_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	mine := e.mustSave("a5", "<p>Của A</p>", 2, 0)
	b := e.s.Tenant(t, "B")
	if p := e.current(b, "a5"); p.Version != 0 || p.Body != nil {
		t.Errorf("tenant B đọc được mẫu của A: %+v", p)
	}
	if h := e.history(b, fulfillment.PrintHistoryFilter{}); len(h) != 0 {
		t.Errorf("tenant B thấy lịch sử của A: %+v", h)
	}
	err := e.app(b, func(tx pgx.Tx) error {
		_, err := fulfillment.GetPrintTemplateVersion(t.Context(), tx, mine.ID)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, fulfillment.ErrPrintVersionNotFound) {
		t.Errorf("tenant B mở bản của A: %v", err)
	}
}

// TestPrintTemplate_HoadonKind (PR Q-5): mẫu "Hóa đơn bán lẻ" lưu được nguyên văn mẫu gốc của màn, đọc lại, có lịch sử;
// từ khóa lạ bị từ chối; tenant khác không thấy. CHECK của bảng nhận hoadon và vẫn chặn loại lạ.
func TestPrintTemplate_HoadonKind(t *testing.T) {
	t.Parallel()
	e := newPrintEnv(t)
	base := defaultBody(t, "hoadon")
	e.mustSave("hoadon", base, 1, 0)
	e.mustSave("hoadon", "<p>{{maHoaDon}} {{tong}}</p>", 2, 1)
	if p := e.current(e.tenant, "hoadon"); p.Version != 2 || p.Copies != 2 || bodyOf(p.Body) != "<p>{{maHoaDon}} {{tong}}</p>" {
		t.Errorf("bản đang dùng: %+v", p)
	}
	h := e.history(e.tenant, fulfillment.PrintHistoryFilter{Kind: "hoadon"})
	if len(h) != 2 || h[0].Version != 2 || h[1].Version != 1 {
		t.Fatalf("lịch sử: %+v", h)
	}
	e.exec(e.tenant, func(tx pgx.Tx) error {
		d, err := fulfillment.GetPrintTemplateVersion(t.Context(), tx, h[0].ID)
		if err == nil && bodyOf(d.Previous) != base {
			t.Errorf("bản trước: %q", bodyOf(d.Previous))
		}
		return err //nolint:wrapcheck // test
	})
	if _, err := e.save("hoadon", "<p>{{maDon}}</p>", 1, 2); !errors.Is(err, fulfillment.ErrTemplateKeyword) {
		t.Errorf("từ khóa của loại khác: %v, mong ErrTemplateKeyword", err)
	}
	b := e.s.Tenant(t, "B")
	if p := e.current(b, "hoadon"); p.Version != 0 || p.Body != nil {
		t.Errorf("tenant B đọc được mẫu của A: %+v", p)
	}
	if other := e.history(b, fulfillment.PrintHistoryFilter{Kind: "hoadon"}); len(other) != 0 {
		t.Errorf("tenant B thấy lịch sử của A: %+v", other)
	}
	err := e.app(e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO fulfillment.print_template_versions (tenant_id, kind, version, body, copies, created_by)
			VALUES ($1, 'bill', 1, NULL, 1, $2)`, e.tenant, e.user)
		return err //nolint:wrapcheck // test
	})
	wantCode(t, "loại phiếu lạ", err, "23514")
}
