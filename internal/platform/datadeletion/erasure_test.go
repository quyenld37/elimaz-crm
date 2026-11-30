package datadeletion_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/datadeletion"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// WithErasure bật cờ app.erasure trong lúc chạy fn rồi tắt; EraseEach bỏ khách ok=false, gọi audit với tenant của tx
// cho khách ok, dừng ở lỗi; ngoài tenant thì TenantOf lỗi.
func TestErasureHelpers(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	flag := func(tx pgx.Tx) string {
		var v string
		if err := tx.QueryRow(t.Context(), `SELECT coalesce(current_setting('app.erasure', true), '')`).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	a, b := uuid.New(), uuid.New()
	if err := tenancy.WithTenant(t.Context(), s.App, tenant, func(tx pgx.Tx) error {
		var inside string
		if err := datadeletion.WithErasure(t.Context(), tx, func() error { inside = flag(tx); return nil }); err != nil {
			return err //nolint:wrapcheck // test
		}
		if inside != "on" || flag(tx) != "" {
			t.Errorf("cờ trong %q, sau %q", inside, flag(tx))
		}
		var got []datadeletion.CustomerErasure
		audit := func(_ context.Context, _ pgx.Tx, e datadeletion.CustomerErasure) error {
			got = append(got, e)
			return nil
		}
		n, err := datadeletion.EraseEach(t.Context(), tx, []uuid.UUID{a, b}, "test", audit,
			func(id uuid.UUID) (map[string]int64, bool, error) { return map[string]int64{"x": 1}, id == b, nil })
		if err != nil || n != 1 || len(got) != 1 || got[0].CustomerID != b || got[0].TenantID != tenant || got[0].Area != "test" {
			t.Errorf("EraseEach = %d, %v, %+v", n, err, got)
		}
		boom := errors.New("hỏng")
		if _, err := datadeletion.EraseEach(t.Context(), tx, []uuid.UUID{a}, "test", nil,
			func(uuid.UUID) (map[string]int64, bool, error) { return nil, false, boom }); !errors.Is(err, boom) {
			t.Errorf("lỗi của erase: %v", err)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	err := pgx.BeginFunc(t.Context(), s.App.Pool, func(tx pgx.Tx) error {
		_, err := datadeletion.TenantOf(t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	if err == nil {
		t.Errorf("ngoài tenant mà TenantOf không lỗi")
	}
}
