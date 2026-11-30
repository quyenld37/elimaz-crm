package httpapi

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
)

// Task 608: các helper đọc của lớp HTTP (đường của route GET) mở transaction READ ONLY thật: transaction_read_only = on,
// app.tenant_id của người gọi vẫn đặt, câu ghi bị PostgreSQL từ chối bằng 25006 và không dòng nào được ghi.
func TestReadHelpersRunReadOnly(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	tenant := staff.Tenant(t, "shop-ro")
	staff.Exec(t, tenant, func(tx pgx.Tx) error {
		_, err := catalog.EnsureDefaultSeller(t.Context(), tx, tenant)
		return err //nolint:wrapcheck // test
	})
	h := &handler{d: Deps{DB: staff.App}}
	u := identity.AuthUser{TenantID: tenant, UserID: uuid.New(), Kind: identity.KindStaff}
	ctx := context.WithValue(t.Context(), authUserKey{}, u)

	check := func(t *testing.T, tx pgx.Tx) error {
		t.Helper()
		var ro, gotTenant string
		if err := tx.QueryRow(ctx, "SELECT current_setting('transaction_read_only'), current_setting('app.tenant_id')").
			Scan(&ro, &gotTenant); err != nil {
			return err //nolint:wrapcheck // test
		}
		if ro != "on" || gotTenant != tenant.String() {
			t.Errorf("transaction_read_only = %q, app.tenant_id = %q; muốn on, %s", ro, gotTenant, tenant)
		}
		_, err := tx.Exec(ctx, `INSERT INTO catalog.tags (tenant_id, code, name) VALUES ($1, 'ghi-tx-doc', 'ghi-trong-tx-doc')`, tenant)
		return err //nolint:wrapcheck // test kiểm lỗi gốc
	}
	for _, c := range []struct {
		name string
		run  func(t *testing.T) error
	}{
		{"catalogRead", func(t *testing.T) error {
			return h.catalogRead(ctx, func(tx pgx.Tx) error { return check(t, tx) })
		}},
		{"inventoryRead", func(t *testing.T) error {
			return h.inventoryRead(ctx, func(tx pgx.Tx, _ identity.AuthUser) error { return check(t, tx) })
		}},
		{"readAsDefaultSeller", func(t *testing.T) error {
			return h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, _ uuid.UUID) error { return check(t, tx) })
		}},
		{"sellerRead", func(t *testing.T) error {
			return h.sellerRead(ctx, func(tx pgx.Tx, _ uuid.UUID) error { return check(t, tx) })
		}},
		{"campaignRead", func(t *testing.T) error {
			return h.campaignRead(ctx, func(tx pgx.Tx, _ uuid.UUID) error { return check(t, tx) })
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			err := c.run(t)
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) || pgErr.Code != "25006" {
				t.Fatalf("ghi trong %s: lỗi = %v, muốn SQLSTATE 25006", c.name, err)
			}
		})
	}
	if n := staff.CountIn(t, tenant, "SELECT count(*) FROM catalog.tags WHERE name = 'ghi-trong-tx-doc'"); n != 0 {
		t.Fatalf("tx chỉ đọc đã ghi %d thẻ", n)
	}
}
