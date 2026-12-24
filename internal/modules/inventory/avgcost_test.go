package inventory_test

import (
	"maps"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/testkit"
)

// AverageCosts (SP-2): chỉ biến thể đã có Giá vốn có khóa (0 đồng vẫn có khóa; NULL hay chưa có dòng thì không); danh
// sách rỗng → map rỗng; tenant khác không đọc được, kể cả qua view.
func TestAverageCosts(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	a, b := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	vs := a.variants(4) // có giá, 0 đồng, NULL, chưa có dòng
	if err := a.app(func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost)
			VALUES ($1, $2, 150000), ($1, $3, 0), ($1, $4, NULL)`, a.tenant, vs[0], vs[1], vs[2])
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	read := func(e *invEnv, ids []uuid.UUID) (map[uuid.UUID]int64, int) {
		t.Helper()
		var got map[uuid.UUID]int64
		var rows int
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			if got, err = inventory.AverageCosts(t.Context(), tx, ids); err != nil {
				return err //nolint:wrapcheck // test
			}
			return tx.QueryRow(t.Context(), "SELECT count(*) FROM inventory.variant_costs_v").Scan(&rows)
		}); err != nil {
			t.Fatal(err)
		}
		return got, rows
	}
	if got, rows := read(a, vs); !maps.Equal(got, map[uuid.UUID]int64{vs[0]: 150000, vs[1]: 0}) || rows != 3 {
		t.Errorf("giá vốn = %v (view %d dòng), mong 150000 và 0 (view 3 dòng)", got, rows)
	}
	if got, _ := read(a, nil); len(got) != 0 {
		t.Errorf("danh sách rỗng: %v", got)
	}
	if got, rows := read(b, vs); len(got) != 0 || rows != 0 {
		t.Errorf("tenant B đọc được giá vốn của A: %v (view %d dòng)", got, rows)
	}
}

// Quyền và ràng buộc của inventory.variant_costs (0808): crm_app sửa được số nhưng không xóa, không đổi biến thể của
// dòng (42501); số âm bị CHECK chặn (23514); biến thể của tenant khác bị khóa ngoại ghép chặn (23503); ghi dòng mang
// tenant khác bị RLS chặn (42501).
func TestVariantCosts_Guards(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	a, b := newInvEnvOn(t, staff, "A"), newInvEnvOn(t, staff, "B")
	v, other := a.variants(2), b.variants(1)[0]
	const insert = "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, $3)"
	for _, c := range []struct {
		name, code, q string
		args          []any
	}{
		{"chèn", "", insert, []any{a.tenant, v[0], 100000}},
		{"sửa số", "", "UPDATE inventory.variant_costs SET avg_cost = 120000, updated_at = now() WHERE variant_id = $1", []any{v[0]}},
		{"xóa", "42501", "DELETE FROM inventory.variant_costs WHERE variant_id = $1", []any{v[0]}},
		{"đổi biến thể", "42501", "UPDATE inventory.variant_costs SET variant_id = $1", []any{v[1]}},
		{"số âm", "23514", insert, []any{a.tenant, v[1], -1}},
		{"biến thể của B", "23503", insert, []any{a.tenant, other, 1}},
		{"dòng của tenant B", "42501", insert, []any{b.tenant, other, 1}},
	} {
		err := a.app(func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), c.q, c.args...)
			return err //nolint:wrapcheck // test
		})
		if (c.code == "" && err != nil) || pgCode(err) != c.code {
			t.Errorf("%s: mong mã %q, có %v", c.name, c.code, err)
		}
	}
	if n := a.count("SELECT count(*) FROM inventory.variant_costs WHERE variant_id = $1 AND avg_cost = 120000", v[0]); n != 1 {
		t.Errorf("giá vốn sau khi sửa: %d dòng 120000, mong 1", n)
	}
}
