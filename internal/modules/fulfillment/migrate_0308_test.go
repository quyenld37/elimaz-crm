package fulfillment_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// Pha thu hẹp M3 (0308, Q-32): tài khoản hãng còn sót giá trị cũ disabled trước 0308 được đổi sang paused (cùng luật
// với 0300), rồi CHECK không còn nhận disabled; giá trị khác giữ nguyên.
func TestMigrate0308_ContractDisabled(t *testing.T) {
	t.Parallel()
	_, ownerURL, _ := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0308")
	owner := testkit.OpenDB(t, ownerURL)
	var shop *shiptest.Shop
	ids := map[string]uuid.UUID{}
	tenant := uuid.Nil
	row := owner.Pool.QueryRow(t.Context(), "INSERT INTO platform.tenants (name) VALUES ('0308') RETURNING id")
	if err := row.Scan(&tenant); err != nil {
		t.Fatal(err)
	}
	testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
		shop = shiptest.NewShop(t, tx, tenant)
		for i, st := range []string{"disabled", "active", "revoked"} {
			var id uuid.UUID
			if err := tx.QueryRow(t.Context(), `INSERT INTO fulfillment.carrier_accounts
				(tenant_id, seller_id, carrier_key, name, external_account_ref, warehouse_id, status)
				VALUES ($1, $2, 'fake', $3, $3, $4, $5) RETURNING id`,
				tenant, shop.Seller, "acc-"+string(rune('a'+i)), shop.Warehouse, st).Scan(&id); err != nil {
				return err //nolint:wrapcheck // test
			}
			ids[st] = id
		}
		return nil
	})
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0308 khi còn dòng disabled: %v", err)
	}
	want := map[string]string{"disabled": "paused", "active": "active", "revoked": "revoked"}
	testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
		for before, id := range ids {
			var got string
			if err := tx.QueryRow(t.Context(), "SELECT status FROM fulfillment.carrier_accounts WHERE id = $1", id).
				Scan(&got); err != nil {
				return err //nolint:wrapcheck // test
			}
			if got != want[before] {
				t.Errorf("tài khoản %s sau 0308 = %s, muốn %s", before, got, want[before])
			}
		}
		sp, err := tx.Begin(t.Context()) // điểm lưu: câu lỗi không làm hỏng transaction ngoài
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		defer func() { _ = sp.Rollback(t.Context()) }()
		_, err = sp.Exec(t.Context(), "UPDATE fulfillment.carrier_accounts SET status = 'disabled' WHERE id = $1",
			ids["active"])
		var pe *pgconn.PgError
		if !errors.As(err, &pe) || pe.Code != "23514" {
			t.Errorf("ghi disabled sau 0308: lỗi = %v, muốn vi phạm CHECK 23514", err)
		}
		return nil
	})
	testkit.CheckSchemaRulesClean(t, owner)
}
