package websites_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/websites"
	"elimaz.com.vn/crm/internal/testkit"
)

const insertSite = `INSERT INTO platform.websites (tenant_id, code, name, domain, blocks, is_default)
	VALUES ($1, $2, 'Web', 'web.test', $3, $4)`

func wantCode(t *testing.T, what string, err error, code string) {
	t.Helper()
	pe, ok := errors.AsType[*pgconn.PgError](err)
	if !ok || pe.Code != code {
		t.Errorf("%s: mong SQLSTATE %s, có %v", what, code, err)
	}
}

// Đúng một website mặc định mỗi shop: EnsureDefault chạy lại không thêm; website mặc định thứ hai, khối lạ, mã sai dạng bị
// database chặn; website phụ thì được, đứng sau website mặc định. crm_app chỉ đọc.
func TestWebsites_OneDefault(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	owner := func(fn func(pgx.Tx) error) error { return tenancy.WithTenant(t.Context(), s.Owner, tenant, fn) }
	insert := func(code string, blocks []string, isDefault bool) error {
		return owner(func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), insertSite, tenant, code, blocks, isDefault)
			return err //nolint:wrapcheck // test
		})
	}
	if err := owner(func(tx pgx.Tx) error { return websites.EnsureDefault(t.Context(), tx, tenant) }); err != nil {
		t.Fatal(err)
	}
	wantCode(t, "mặc định thứ hai", insert("khac", []string{}, true), "23505")
	wantCode(t, "khối lạ", insert("khac", []string{"la"}, false), "23514")
	wantCode(t, "mã sai dạng", insert("Có Dấu", []string{}, false), "23514")
	if err := insert("phu", []string{"banners"}, false); err != nil {
		t.Fatal(err)
	}
	testkit.InTenant(t, s.App, tenant, func(tx pgx.Tx) error {
		all, err := websites.List(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(all) != 2 || !all[0].IsDefault || all[1].IsDefault || all[1].Code != "phu" ||
			!slices.Equal(all[0].Blocks, websites.AllBlocks()) {
			t.Errorf("danh sách website sai: %+v", all)
		}
		def, err := websites.Resolve(t.Context(), tx, uuid.Nil)
		if err != nil || def.ID != all[0].ID {
			t.Errorf("không nêu website phải ra website mặc định: %+v %v", def, err)
		}
		got, err := websites.Resolve(t.Context(), tx, all[1].ID)
		if err != nil || got.Code != "phu" {
			t.Errorf("nêu website phải ra đúng website đó: %+v %v", got, err)
		}
		return nil
	})
	err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), insertSite, tenant, "app", []string{}, false)
		return err //nolint:wrapcheck // test
	})
	wantCode(t, "crm_app chèn website", err, "42501")
}

// Website của shop khác coi như không có, cả khi biết đúng mã.
func TestWebsites_OtherTenant(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	var siteA uuid.UUID
	testkit.InTenant(t, s.App, a, func(tx pgx.Tx) error {
		w, err := websites.Default(t.Context(), tx)
		siteA = w.ID
		return err //nolint:wrapcheck // test
	})
	testkit.InTenant(t, s.App, b, func(tx pgx.Tx) error {
		if _, err := websites.Get(t.Context(), tx, siteA); !errors.Is(err, websites.ErrNotFound) {
			t.Errorf("website của shop khác: mong ErrNotFound, có %v", err)
		}
		all, err := websites.List(t.Context(), tx)
		if len(all) != 1 || all[0].ID == siteA {
			t.Errorf("shop B chỉ thấy website của mình: %+v", all)
		}
		return err //nolint:wrapcheck // test
	})
}
