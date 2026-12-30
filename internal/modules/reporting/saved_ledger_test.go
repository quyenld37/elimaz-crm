package reporting_test

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// ledgerPerms là quyền của người xem sổ: khóa báo cáo Doanh thu và phạm vi bán hàng.
func ledgerPerms() []string { return []string{"report.sales.read", "report.revenue.read"} }

// s2bInput là sổ S2b (GTGT 1%) của ngày kịch bản chín đơn.
func s2bInput() reporting.SaveLedgerInput {
	return reporting.SaveLedgerInput{
		Kind:     reporting.LedgerS2b,
		Params:   reporting.LedgerReportParams{PeriodParams: reporting.PeriodParams{From: runDay, To: runDay}, VatRate: new(100)},
		Industry: "Phân phối, cung cấp hàng hóa",
	}
}

// inTenant chạy fn bằng crm_app trong ngữ cảnh tenant của u.
func (e *runsEnv) inTenant(t *testing.T, u identity.AuthUser, fn func(tx pgx.Tx) error) error {
	t.Helper()
	return tenancy.WithTenant(t.Context(), e.st.App, u.TenantID, fn) //nolint:wrapcheck // test
}

func (e *runsEnv) saveLedger(t *testing.T, u identity.AuthUser, in reporting.SaveLedgerInput) (reporting.SavedLedger, error) {
	t.Helper()
	var out reporting.SavedLedger
	err := e.inTenant(t, u, func(tx pgx.Tx) error {
		var err error
		out, err = reporting.SaveLedger(t.Context(), tx, u, in, time.Date(2026, 12, 30, 3, 0, 0, 0, time.UTC))
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *runsEnv) mustSaveLedger(t *testing.T, u identity.AuthUser, in reporting.SaveLedgerInput) reporting.SavedLedger {
	t.Helper()
	out, err := e.saveLedger(t, u, in)
	if err != nil {
		t.Fatalf("lưu sổ %s: %v", in.Kind, err)
	}
	return out
}

func (e *runsEnv) getLedger(t *testing.T, u identity.AuthUser, id uuid.UUID) (reporting.SavedLedger, error) {
	t.Helper()
	var out reporting.SavedLedger
	err := e.inTenant(t, u, func(tx pgx.Tx) error {
		var err error
		out, err = reporting.GetSavedLedger(t.Context(), tx, u, id)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *runsEnv) listLedgers(t *testing.T, u identity.AuthUser) []uuid.UUID {
	t.Helper()
	var ids []uuid.UUID
	if err := e.inTenant(t, u, func(tx pgx.Tx) error {
		ids = nil
		list, err := reporting.ListSavedLedgers(t.Context(), tx, u)
		for _, s := range list {
			if s.Ledger != nil {
				t.Errorf("danh sách kèm các dòng của sổ %s", s.ID)
			}
			ids = append(ids, s.ID)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("liệt kê sổ đã lưu: %v", err)
	}
	return ids
}

// freshLedger tính sổ ngay lúc gọi trong phạm vi của u, cùng bộ lọc với in.
func (e *runsEnv) freshLedger(t *testing.T, u identity.AuthUser, in reporting.SaveLedgerInput) reporting.Ledger {
	t.Helper()
	var out reporting.Ledger
	if err := e.inTenant(t, u, func(tx pgx.Tx) error {
		seller, err := reporting.OwnSeller(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		period, err := in.Params.Period()
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = reporting.SalesLedger(t.Context(), tx, reporting.ScopeFor(u, seller), reporting.LedgerParams{
			Period: period, Channels: in.Params.Channels, VatRate: in.Params.VatRate, PitRate: in.Params.PitRate,
		})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("tính sổ: %v", err)
	}
	return out
}

func sameJSON(t *testing.T, name string, got, want any) {
	t.Helper()
	g, _ := json.Marshal(got)
	w, _ := json.Marshal(want)
	if string(g) != string(w) {
		t.Errorf("%s:\n%s\nmong:\n%s", name, g, w)
	}
}

// Lưu rồi mở: các dòng và Tổng đúng bằng sổ máy chủ tính lúc lưu (hai đơn đã giao của kịch bản), kèm bộ lọc, người lưu, giờ
// lưu; danh sách có sổ, mới nhất trước, không kèm các dòng. Kỳ không có chứng từ vẫn lưu được (0 dòng).
func TestSavedLedger_SaveAndGet(t *testing.T) {
	t.Parallel()
	e := newRunsEnv(t)
	u := e.user(t, "ketoan@elimaz.test", ledgerPerms(), "all", "")
	want := e.freshLedger(t, u, s2bInput())
	if len(want.Rows) != 2 || want.Total.Vat == 0 {
		t.Fatalf("kịch bản: sổ %d dòng, thuế %d; mong 2 dòng có thuế", len(want.Rows), want.Total.Vat)
	}
	saved := e.mustSaveLedger(t, u, s2bInput())
	if saved.RowCount != 2 || saved.Total != want.Total || saved.SavedBy != u.UserID || saved.Kind != reporting.LedgerS2b ||
		saved.Industry != s2bInput().Industry || saved.Period.FromDay != runDay || saved.Period.ToDay != runDay ||
		saved.VatRate == nil || *saved.VatRate != 100 || saved.PitRate != nil || saved.Ledger != nil {
		t.Errorf("câu trả lời lúc lưu: %+v", saved)
	}
	got, err := e.getLedger(t, u, saved.ID)
	if err != nil || got.Ledger == nil {
		t.Fatalf("mở sổ: %+v, %v", got, err)
	}
	sameJSON(t, "các dòng đã lưu", *got.Ledger, want)
	if got.Total != want.Total || got.RowCount != 2 || got.Period.FromDay != runDay || got.VatRate == nil || *got.VatRate != 100 ||
		got.PitRate != nil || !got.SavedAt.Equal(saved.SavedAt) || got.Kind != reporting.LedgerS2b {
		t.Errorf("sổ mở ra: %+v", got)
	}

	empty := reporting.SaveLedgerInput{
		Kind:   reporting.LedgerS1a,
		Params: reporting.LedgerReportParams{PeriodParams: reporting.PeriodParams{From: "2026-01-01", To: "2026-01-31"}, Channels: []string{"web"}},
	}
	none := e.mustSaveLedger(t, u, empty)
	if none.RowCount != 0 || none.Total != (reporting.LedgerTotal{}) || none.VatRate != nil {
		t.Errorf("sổ kỳ rỗng: %+v", none)
	}
	if got, err := e.getLedger(t, u, none.ID); err != nil || got.Ledger == nil || len(got.Ledger.Rows) != 0 ||
		len(got.Channels) != 1 || got.Channels[0] != "web" || got.Period.ToDay != "2026-01-31" {
		t.Errorf("mở sổ kỳ rỗng: %+v, %v", got, err)
	}
	// Hai sổ cùng giờ lưu: mã mới hơn đứng trước.
	if ids := e.listLedgers(t, u); len(ids) != 2 || ids[0] != none.ID || ids[1] != saved.ID {
		t.Errorf("danh sách: %v, mong [%s %s]", ids, none.ID, saved.ID)
	}
}

// Sổ đã lưu giữ nguyên số: crm_app không sửa, không xóa được dòng nào (42501).
func TestSavedLedger_AppendOnly(t *testing.T) {
	t.Parallel()
	e := newRunsEnv(t)
	u := e.user(t, "ketoan@elimaz.test", ledgerPerms(), "all", "")
	e.mustSaveLedger(t, u, s2bInput())
	for _, q := range []string{
		"UPDATE reporting.saved_ledgers SET total_amount = 0",
		"UPDATE reporting.saved_ledgers SET result = '{}'",
		"DELETE FROM reporting.saved_ledgers",
	} {
		err := e.inTenant(t, u, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), q)
			return err //nolint:wrapcheck // test
		})
		if pg, ok := errors.AsType[*pgconn.PgError](err); !ok || pg.Code != "42501" {
			t.Errorf("%s: %v, mong lỗi quyền 42501", q, err)
		}
	}
}

// Ai xem: người lưu; người xem được mọi Page thấy sổ của người khác; người chỉ có một Page không thấy sổ của người khác
// (ErrSavedLedgerNotFound, danh sách rỗng) nhưng thấy sổ mình lưu, và sổ đó chỉ gồm đơn của Page mình; tenant khác không thấy.
func TestSavedLedger_Visibility(t *testing.T) {
	t.Parallel()
	e := newRunsEnv(t)
	owner := e.user(t, "ketoan@elimaz.test", ledgerPerms(), "all", "")
	other := e.user(t, "chu@elimaz.test", ledgerPerms(), "all", "")
	paged := e.user(t, "page1@elimaz.test", ledgerPerms(), "page", e.sc.P1.String())
	noSales := e.user(t, "khoa@elimaz.test", []string{"report.revenue.read"}, "all", "")
	full := e.mustSaveLedger(t, owner, s2bInput())
	part := e.mustSaveLedger(t, paged, s2bInput())
	if part.RowCount >= full.RowCount || part.Total.Amount >= full.Total.Amount {
		t.Errorf("sổ của người một Page %d dòng %d đồng, cả shop %d dòng %d đồng: phải ít hơn", part.RowCount, part.Total.Amount,
			full.RowCount, full.Total.Amount)
	}
	foreign := owner
	foreign.TenantID = e.st.Tenant(t, "b")
	for _, c := range []struct {
		name string
		u    identity.AuthUser
		id   uuid.UUID
		ok   bool
	}{
		{"người lưu", owner, full.ID, true},
		{"người khác xem mọi Page", other, full.ID, true},
		{"người một Page mở sổ cả shop", paged, full.ID, false},
		{"người một Page mở sổ của mình", paged, part.ID, true},
		{"người xem mọi Page mở sổ một Page", owner, part.ID, true},
		{"không có phạm vi bán hàng", noSales, full.ID, false},
		{"tenant khác", foreign, full.ID, false},
		{"mã lạ", owner, uuid.New(), false},
	} {
		got, err := e.getLedger(t, c.u, c.id)
		if c.ok && (err != nil || got.ID != c.id) || !c.ok && !errors.Is(err, reporting.ErrSavedLedgerNotFound) {
			t.Errorf("%s: %s, %v", c.name, got.ID, err)
		}
	}
	for name, c := range map[string]struct {
		u    identity.AuthUser
		want int
	}{"người lưu": {owner, 2}, "người khác xem mọi Page": {other, 2}, "người một Page": {paged, 1}, "không phạm vi": {noSales, 0}, "tenant khác": {foreign, 0}} {
		if ids := e.listLedgers(t, c.u); len(ids) != c.want {
			t.Errorf("danh sách của %s: %d sổ, mong %d", name, len(ids), c.want)
		}
	}
	if _, err := e.saveLedger(t, noSales, s2bInput()); !errors.Is(err, reporting.ErrForbidden) {
		t.Errorf("lưu khi không có phạm vi bán hàng: %v, mong ErrForbidden", err)
	}
}
