package main

import (
	"bytes"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/testkit"
)

// importStock ghi sổ ở kho của shop một phiếu nhập qty cái mã v giá unit (nil: dòng không giá).
func importStock(t *testing.T, s *testkit.Staff, tenant uuid.UUID, shop *invtest.Shop, v uuid.UUID, qty int32, unit *int64) {
	t.Helper()
	w := inventory.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	a := inventory.Actor{Type: inventory.ActorSystem}
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		d, err := inventory.CreateDocument(t.Context(), tx, inventory.DocumentInput{WarehouseID: shop.Warehouse, Kind: inventory.KindImport}, a)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		d, err = inventory.ReplaceLines(t.Context(), tx, d.ID, d.Version, []inventory.DocumentLine{{VariantID: v, Quantity: qty, UnitCost: unit}})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = w.PostDocument(t.Context(), tx, d.ID, d.Version, a)
		return err //nolint:wrapcheck // test
	})
}

// costRows là mọi dòng Giá vốn của tenant theo mã: Giá vốn và ctid (đổi khi dòng bị ghi lại).
func costRows(t *testing.T, s *testkit.Staff, tenant uuid.UUID) map[string]string {
	t.Helper()
	out := map[string]string{}
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT coalesce(jsonb_object_agg(variant_id, coalesce(avg_cost::text, 'trống') || ' ' ||
			ctid::text), '{}') FROM inventory.variant_costs`).Scan(&out)
	})
	return out
}

// seedOldImports dựng một tenant có hàng đã nhập từ trước KHO-2 (chưa mã nào có dòng Giá vốn): một mã nhập hai lần có
// giá, một mã nhập không giá, một mã có tồn mà chưa có phiếu nhập. Trả Giá vốn mong đợi theo mã.
func seedOldImports(t *testing.T, s *testkit.Staff, tenant uuid.UUID) map[string]string {
	t.Helper()
	var shop *invtest.Shop
	var sold, bare uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		shop = invtest.NewShop(t, tx, tenant)
		sold, bare = shop.Variant(t, tx, shop.Seller, 500_000, 0), shop.Variant(t, tx, shop.Seller, 500_000, 0)
		shop.Variant(t, tx, shop.Seller, 500_000, 3)
		return nil
	})
	importStock(t, s, tenant, shop, sold, 10, new(int64(100_000)))
	importStock(t, s, tenant, shop, sold, 10, new(int64(200_000)))
	importStock(t, s, tenant, shop, bare, 5, nil)
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "DELETE FROM inventory.variant_costs")
		return err //nolint:wrapcheck // test
	})
	return map[string]string{sold.String(): "150000", bare.String(): "trống"}
}

// KHO-2: hàng đã nhập từ trước khi có Giá vốn → `crm recompute-variant-costs` dựng đủ ở mọi tenant; chạy lần hai cho cùng
// kết quả, không ghi lại dòng nào. Mã chưa có phiếu nhập không có dòng.
func TestRecomputeVariantCosts(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	want := map[uuid.UUID]map[string]string{a: seedOldImports(t, s, a), b: seedOldImports(t, s, b)}
	getenv := recomputeEnvVars(s.App.Pool.Config().ConnString())
	recompute := func(name string) map[uuid.UUID]map[string]string {
		t.Helper()
		var out, errOut bytes.Buffer
		if code := run(t.Context(), []string{recomputeCostsCommand}, getenv, &out, &errOut); code != exitOK {
			t.Fatalf("%s: mã thoát %d, stderr %s", name, code, errOut.String())
		}
		if !strings.Contains(out.String(), "đã tính lại giá vốn của 4 mã") {
			t.Errorf("%s: kết quả %q, mong 4 mã", name, out.String())
		}
		return map[uuid.UUID]map[string]string{a: costRows(t, s, a), b: costRows(t, s, b)}
	}

	first := recompute("lần đầu")
	for tenant, costs := range want {
		if len(first[tenant]) != len(costs) {
			t.Errorf("tenant %s: %v, mong đúng %d mã", tenant, first[tenant], len(costs))
		}
		for v, cost := range costs {
			if !strings.HasPrefix(first[tenant][v], cost+" ") {
				t.Errorf("mã %s: %q, mong %s", v, first[tenant][v], cost)
			}
		}
	}
	if second := recompute("lần hai"); !reflect.DeepEqual(second, first) {
		t.Errorf("chạy lần hai đổi dòng:\n%v\n%v", first, second)
	}
	// Lô một mã vẫn đi hết mọi mã.
	if n, err := recomputeVariantCosts(t.Context(), s.App, 1); err != nil || n != 4 {
		t.Errorf("lô một mã: %d mã, %v; mong 4", n, err)
	}
}
