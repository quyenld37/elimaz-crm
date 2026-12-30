package testkit

import (
	"io/fs"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/migrations"
)

// MigrateBefore chạy bằng goose (như db.Migrate) mọi migration có tên nhỏ hơn before (ví dụ "0201") trên database
// ownerURL, để test dựng dữ liệu ở trạng thái của mốc trước rồi chạy db.Migrate thật (test mở rộng bảng của mốc trước).
//
// Khi nào không dùng: test thường dùng OpenStaff hay CreateDatabase rồi db.Migrate (đủ mọi migration).
func MigrateBefore(t testing.TB, ownerURL, before string) {
	t.Helper()
	ctx := t.Context()
	cc, err := pgx.ParseConfig(ownerURL)
	if err != nil {
		t.Fatal(err)
	}
	cc.DefaultQueryExecMode = pgx.QueryExecModeExec
	conn, err := pgx.ConnectConfig(ctx, cc)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS platform"); err != nil {
		t.Fatal(err)
	}
	_ = conn.Close(ctx)

	old := fstest.MapFS{}
	entries, err := fs.ReadDir(migrations.FS, ".")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".sql") && e.Name() < before {
			b, err := fs.ReadFile(migrations.FS, e.Name())
			if err != nil {
				t.Fatal(err)
			}
			old[e.Name()] = &fstest.MapFile{Data: b}
		}
	}
	sqlDB := stdlib.OpenDB(*cc)
	defer func() { _ = sqlDB.Close() }()
	p, err := goose.NewProvider(goose.DialectPostgres, sqlDB, old,
		goose.WithTableName("platform.goose_db_version"), goose.WithDisableGlobalRegistry(true),
		goose.WithAllowOutofOrder(true))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Up(ctx); err != nil {
		t.Fatalf("migrate tới trước %s: %v", before, err)
	}
}

// SeedOnOldSchema chạy seed trên database đang ở mốc cũ (sau MigrateBefore): mã order hiện tại đọc những cột mà mốc cũ
// chưa có. Hàm thêm tạm các cột đó, chạy seed, rồi trả schema về như cũ để db.Migrate thật chạy trên đúng mốc cũ:
//   - ord.orders deleted_at (0803), website_id (0866), points_redeemed, points_discount (0889): thêm rồi bỏ cột;
//   - catalog.variants_v.staff_sellable (0806): cất view cũ sang tên khác, dựng view tạm đọc từ nó, xong thì đổi tên lại
//     (view cũ giữ nguyên quyền và các view, hàm phụ thuộc). Ở mốc cũ mọi mẫu bán được đều là Đang bán, nên hai cột bằng nhau.
//   - inventory.stock_reservations.allow_negative (0819): thêm rồi bỏ cột, kèm quyền INSERT cột cho crm_app;
//   - fulfillment.shipments last_carrier_error (0749), sort_code, zone_code, return_sort_code (0853): thêm rồi bỏ cột.
//
// Khi nào không dùng: test dựng dữ liệu cũ bằng INSERT thẳng (không gọi mã order) thì không cần.
func SeedOnOldSchema(t testing.TB, owner *db.DB, seed func()) {
	t.Helper()
	exec := func(what string, stmts ...string) {
		t.Helper()
		for _, q := range stmts {
			if _, err := owner.Pool.Exec(t.Context(), q); err != nil {
				t.Fatalf("%s: %v", what, err)
			}
		}
	}
	exec("thêm tạm cột của bản mới",
		`ALTER TABLE ord.orders ADD COLUMN deleted_at timestamptz NULL, ADD COLUMN website_id uuid NULL,
			ADD COLUMN points_redeemed int NOT NULL DEFAULT 0, ADD COLUMN points_discount bigint NOT NULL DEFAULT 0`,
		"ALTER TABLE inventory.stock_reservations ADD COLUMN allow_negative boolean NOT NULL DEFAULT false",
		"GRANT INSERT (allow_negative) ON inventory.stock_reservations TO crm_app",
		`ALTER TABLE IF EXISTS fulfillment.shipments ADD COLUMN sort_code text NOT NULL DEFAULT '',
			ADD COLUMN zone_code text NOT NULL DEFAULT '', ADD COLUMN return_sort_code text NOT NULL DEFAULT '',
			ADD COLUMN last_carrier_error text`,
		"ALTER VIEW catalog.variants_v RENAME TO variants_v_cu",
		`CREATE VIEW catalog.variants_v WITH (security_invoker = true) AS
			SELECT o.*, o.sellable AS staff_sellable FROM catalog.variants_v_cu AS o`,
		"GRANT SELECT ON catalog.variants_v TO crm_app")
	seed()
	exec("trả schema về mốc cũ",
		"DROP VIEW catalog.variants_v",
		"ALTER VIEW catalog.variants_v_cu RENAME TO variants_v",
		`ALTER TABLE IF EXISTS fulfillment.shipments DROP COLUMN sort_code, DROP COLUMN zone_code,
			DROP COLUMN return_sort_code, DROP COLUMN last_carrier_error`,
		"ALTER TABLE inventory.stock_reservations DROP COLUMN allow_negative",
		`ALTER TABLE ord.orders DROP COLUMN deleted_at, DROP COLUMN website_id, DROP COLUMN points_redeemed,
			DROP COLUMN points_discount`)
}

// OpenDB mở pool tới url (owner hay crm_app của database thử), đóng khi test xong; lỗi làm test dừng.
func OpenDB(t testing.TB, url string) *db.DB {
	t.Helper()
	d, err := db.Open(t.Context(), url, db.PoolOptions{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Pool.Close)
	return d
}

// InTenant chạy fn trong tenancy.WithTenant của tenant trên d; lỗi làm test dừng.
func InTenant(t testing.TB, d *db.DB, tenant uuid.UUID, fn func(tx pgx.Tx) error) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), d, tenant, fn); err != nil {
		t.Fatal(err)
	}
}
