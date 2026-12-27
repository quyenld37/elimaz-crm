package main

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// smallStagingArgs là một lần chạy nhỏ (đủ mọi nhóm đơn) để test nhanh.
func smallStagingArgs(extra ...string) []string {
	return append([]string{
		"--tenant-name", "ELIMAZ thử", "--products", "6", "--variants-per-product", "3", "--customers", "40",
		"--orders", "30", "--seed", "42",
	}, extra...)
}

func migrateCfg(env, appURL, ownerURL string) config.Config {
	return config.Config{
		Env: env, Role: config.RoleMigrate, DatabaseURL: appURL, DBMaxConns: 4,
		Migrate: &config.MigrateConfig{OwnerURL: ownerURL},
	}
}

// stagingEnv là một database thử đã migrate cùng cấu hình lệnh.
type stagingEnv struct {
	t     *testing.T
	cfg   config.Config
	owner *db.DB
}

func newStagingEnv(t *testing.T) *stagingEnv {
	t.Helper()
	_, ownerURL, appURL := testkit.StartPostgres(t)
	cfg := migrateCfg("staging", appURL, ownerURL)
	owner, err := openOwner(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(owner.Pool.Close)
	return &stagingEnv{t: t, cfg: cfg, owner: owner}
}

func (e *stagingEnv) run(args []string) (string, error) {
	e.t.Helper()
	var out bytes.Buffer
	err := runSeedStaging(e.t.Context(), e.cfg, args, &out, slog.New(slog.DiscardHandler))
	return out.String(), err
}

func (e *stagingEnv) tenant() uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	if err := e.owner.Pool.QueryRow(e.t.Context(), `SELECT id FROM platform.tenants WHERE name = 'ELIMAZ thử'`).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	return id
}

// in chạy fn bằng chủ bảng trong ngữ cảnh tenant.
func (e *stagingEnv) in(tenant uuid.UUID, fn func(ctx context.Context, tx pgx.Tx) error) {
	e.t.Helper()
	if err := tenancy.WithTenant(e.t.Context(), e.owner, tenant, func(tx pgx.Tx) error { return fn(e.t.Context(), tx) }); err != nil {
		e.t.Fatal(err)
	}
}

func (e *stagingEnv) strs(tenant uuid.UUID, q string) []string {
	e.t.Helper()
	var out []string
	e.in(tenant, func(ctx context.Context, tx pgx.Tx) error {
		rows, err := tx.Query(ctx, q)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		defer rows.Close()
		for rows.Next() {
			var s string
			if err := rows.Scan(&s); err != nil {
				return err //nolint:wrapcheck // test
			}
			out = append(out, s)
		}
		return rows.Err()
	})
	return out
}

func (e *stagingEnv) count(tenant uuid.UUID, q string) int {
	e.t.Helper()
	var n int
	e.in(tenant, func(ctx context.Context, tx pgx.Tx) error { return tx.QueryRow(ctx, q).Scan(&n) })
	return n
}

func TestSeedStaging_Refusals(t *testing.T) {
	t.Parallel()
	log := slog.New(slog.DiscardHandler)
	var out bytes.Buffer
	// Q21: production → mã 2 trước mọi việc (kể cả cờ sai, không cần database).
	err := runSeedStaging(t.Context(), config.Config{Env: "production"}, []string{"--bậy"}, &out, log)
	if code := seedStagingExit(err, &out); code != exitConfig || !errors.Is(err, errSeedStagingProduction) {
		t.Fatalf("production: thoát %d, %v", code, err)
	}
	for name, args := range map[string][]string{
		"cờ lạ":            {"--bậy"},
		"thừa đối số":      {"abc"},
		"sản phẩm 0":       {"--products", "0"},
		"biến thể 0":       {"--variants-per-product", "0"},
		"biến thể quá 8":   {"--variants-per-product", "9"},
		"khách quá dải":    {"--customers", "100001"},
		"đơn quá khách":    {"--customers", "5", "--orders", "6"},
		"tên tenant rỗng":  {"--tenant-name", " "},
		"sản phẩm quá 500": {"--products", "501"},
	} {
		err := runSeedStaging(t.Context(), migrateCfg("staging", "x", "y"), args, &out, log)
		if !errors.Is(err, errSeedStagingUsage) || seedStagingExit(err, &out) != exitConfig {
			t.Errorf("%s: mong errSeedStagingUsage (thoát 2), có %v", name, err)
		}
	}
	// Không phải vai trò migrate → thoát 2.
	err = runSeedStaging(t.Context(), config.Config{Env: "staging", Role: config.RoleAPI}, smallStagingArgs(), &out, log)
	if !errors.Is(err, errSeedRole) || seedStagingExit(err, &out) != exitConfig {
		t.Errorf("sai vai trò: %v", err)
	}
}

// Production không ghi gì: database có sẵn, chạy với CRM_ENV=production, 0 tenant mới, 0 sản phẩm.
func TestSeedStaging_ProductionWritesNothing(t *testing.T) {
	t.Parallel()
	e := newStagingEnv(t)
	e.cfg.Env = "production"
	_, err := e.run(smallStagingArgs())
	if !errors.Is(err, errSeedStagingProduction) {
		t.Fatalf("mong errSeedStagingProduction, có %v", err)
	}
	var n int
	if err := e.owner.Pool.QueryRow(t.Context(), `SELECT count(*) FROM platform.tenants`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("production không được ghi gì: %d tenant, %v", n, err)
	}
}

type stagingSnapshot struct {
	products, orders, stock []string
}

func (e *stagingEnv) snapshot(tenant uuid.UUID) stagingSnapshot {
	return stagingSnapshot{
		products: e.strs(tenant, `SELECT code FROM catalog.products ORDER BY code`),
		// Mã đơn ngẫu nhiên từ Task 693 (chủ shop 16/12): so trạng thái và tổng tiền, mã chỉ kiểm dạng ở checkOrderCodes.
		orders: e.strs(tenant, `SELECT status || ':' || grand_total FROM ord.orders ORDER BY status, grand_total`),
		stock: e.strs(tenant, `SELECT v.sku || ':' || b.on_hand || ':' || b.held FROM inventory.stock_balances b
			JOIN catalog.variants v ON v.id = b.variant_id ORDER BY v.sku`),
	}
}

// checkOrderCodes: mọi mã đơn dạng DH + 8 số và không trùng (Task 693).
func (e *stagingEnv) checkOrderCodes(tenant uuid.UUID) {
	e.t.Helper()
	if n := e.count(tenant, `SELECT count(*) FROM ord.orders WHERE code !~ '^DH[0-9]{8}$'`); n != 0 {
		e.t.Errorf("%d mã đơn không phải DH + 8 số", n)
	}
	if n := e.count(tenant, `SELECT count(*) - count(DISTINCT code) FROM ord.orders`); n != 0 {
		e.t.Errorf("%d mã đơn trùng", n)
	}
}

// Task 275: số lượng đúng cờ, SĐT toàn dải 09999, sổ tồn đạt, tổng sổ COD bằng 0, đơn đủ nhóm trạng thái, nhân viên
// mỗi vai trò, kho trống thứ hai; cùng --seed trên database trống thứ hai → cùng mã mẫu, cùng trạng thái và tổng tiền
// đơn, số lượng (mã đơn ngẫu nhiên từ Task 693: chỉ kiểm DH + 8 số, không trùng); chạy lại
// trên tenant đã có sản phẩm bị từ chối, không ghi thêm.
func TestSeedStaging_DataInvariantsAndDeterminism(t *testing.T) {
	t.Parallel()
	a, b := newStagingEnv(t), newStagingEnv(t)
	outA, err := a.run(smallStagingArgs())
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(outA, "@") || strings.Contains(outA, "09999") {
		t.Errorf("kết quả in ra không được chứa email, SĐT: %q", outA)
	}
	if _, err := b.run(smallStagingArgs()); err != nil {
		t.Fatal(err)
	}
	ta, tb := a.tenant(), b.tenant()
	sa, sb := a.snapshot(ta), b.snapshot(tb)
	if len(sa.products) != 6 || len(sa.orders) != 30 || len(sa.stock) != 18 {
		t.Fatalf("đếm: %d mẫu, %d đơn, %d dòng tồn; mong 6, 30, 18", len(sa.products), len(sa.orders), len(sa.stock))
	}
	if !slices.Equal(sa.products, sb.products) || !slices.Equal(sa.orders, sb.orders) || !slices.Equal(sa.stock, sb.stock) {
		t.Fatalf("cùng --seed phải cùng dữ liệu:\n%v\n%v", sa, sb)
	}
	a.checkOrderCodes(ta)
	a.checkCustomersAndLedger(ta)
	a.checkOrderGroups(ta)
	a.checkStaffAndWarehouse(ta)

	// Chạy lại: từ chối, không ghi thêm.
	_, err = a.run(smallStagingArgs())
	if !errors.Is(err, errSeedStagingNotEmpty) || seedStagingExit(err, &bytes.Buffer{}) != exitFail {
		t.Fatalf("chạy lại: mong errSeedStagingNotEmpty (thoát 1), có %v", err)
	}
	if again := a.snapshot(ta); !slices.Equal(again.orders, sa.orders) || !slices.Equal(again.products, sa.products) {
		t.Error("lần chạy bị từ chối vẫn ghi thêm")
	}
}

// checkCustomersAndLedger: đủ khách, mọi SĐT trong dải 09999, sổ tồn đạt, tổng sổ COD bằng 0.
func (e *stagingEnv) checkCustomersAndLedger(tenant uuid.UUID) {
	t := e.t
	t.Helper()
	if n := e.count(tenant, `SELECT count(*) FROM customer.customers`); n != 40 {
		t.Errorf("mong 40 khách, có %d", n)
	}
	if n := e.count(tenant, `SELECT count(*) FROM customer.customer_identities WHERE kind = 'phone' AND value NOT LIKE '+849999%'`); n != 0 {
		t.Errorf("%d SĐT ngoài dải 09999", n)
	}
	if n := e.count(tenant, `SELECT count(*) FROM ord.orders WHERE ship_phone <> '' AND ship_phone NOT LIKE '+849999%'`); n != 0 {
		t.Errorf("%d SĐT giao ngoài dải 09999", n)
	}
	e.in(tenant, func(ctx context.Context, tx pgx.Tx) error {
		run, err := inventory.Reconcile(ctx, tx, 0)
		if err != nil || !run.OK || run.Checked != 18 {
			t.Errorf("đối chiếu tồn: %+v, %v", run, err)
		}
		return nil
	})
	if n := e.count(tenant, `SELECT coalesce(sum(amount), 0) FROM cash.cod_ledger_entries`); n != 0 {
		t.Errorf("tổng sổ COD %d, mong 0", n)
	}
}

// checkOrderGroups: có đơn nháp, mới, đã chốt, đã đóng gói, đã hủy.
func (e *stagingEnv) checkOrderGroups(tenant uuid.UUID) {
	e.t.Helper()
	for _, q := range []string{
		`status = 'draft'`, `status = 'new'`, `status = 'confirmed' AND packing_status = 'none'`,
		`status = 'confirmed' AND packing_status = 'packed'`, `status = 'cancelled'`,
	} {
		if e.count(tenant, `SELECT count(*) FROM ord.orders WHERE `+q) == 0 {
			e.t.Errorf("không có đơn nào thuộc nhóm %s", q)
		}
	}
}

// checkStaffAndWarehouse: mỗi vai trò một nhân viên thử (miền .invalid); kho KHO2 có và trống.
func (e *stagingEnv) checkStaffAndWarehouse(tenant uuid.UUID) {
	t := e.t
	t.Helper()
	got := e.strs(tenant, `SELECT r.key FROM identity.staff_access a JOIN identity.roles r ON r.id = a.role_id
		JOIN identity.users u ON u.id = a.user_id WHERE u.email LIKE '%@thu.elimaz.invalid' GROUP BY r.key ORDER BY r.key`)
	if !slices.Equal(got, []string{"accounting", "director", "owner", "sales", "stock_keeper"}) {
		t.Errorf("vai trò của nhân viên thử: %v", got)
	}
	if n := e.count(tenant, `SELECT count(*) FROM inventory.warehouses WHERE code = 'KHO2'`); n != 1 {
		t.Errorf("mong 1 kho KHO2, có %d", n)
	}
	if n := e.count(tenant, `SELECT count(*) FROM inventory.stock_balances b JOIN inventory.warehouses w ON w.id = b.warehouse_id
		WHERE w.code = 'KHO2' AND (b.on_hand <> 0 OR b.held <> 0)`); n != 0 {
		t.Errorf("kho KHO2 phải trống, có %d dòng có tồn", n)
	}
}

// scenarioBlocks cắt tệp kịch bản thành các khối "## N. …" (bỏ phần đầu tệp); resultRows lấy các dòng "| N | …".
func scenarioBlocks(doc string) []string {
	var out []string
	for _, b := range strings.Split(doc, "\n## ")[1:] {
		if len(b) > 1 && b[0] >= '0' && b[0] <= '9' {
			out = append(out, b)
		}
	}
	return out
}

func resultRows(doc string) []string {
	var out []string
	for _, l := range strings.Split(doc, "\n") {
		if len(l) > 2 && l[0] == '|' && l[2] >= '0' && l[2] <= '9' {
			out = append(out, l)
		}
	}
	return out
}

// Hai tệp tài liệu của kịch bản T1: đủ 20 kịch bản đánh số 1…20, mỗi kịch bản có vai trò, mã ca, bước, kết quả mong đợi,
// ô Đạt/Không đạt, người chạy, ngày, ghi chú; bảng kết quả có đúng 20 dòng và mã ca khớp với tệp kịch bản.
func TestT1Docs_TwentyScenarios(t *testing.T) {
	t.Parallel()
	script, err := os.ReadFile("../../docs/khoi-dong/t1-kich-ban.md")
	if err != nil {
		t.Fatal(err)
	}
	results, err := os.ReadFile("../../docs/khoi-dong/t1-ket-qua.md")
	if err != nil {
		t.Fatal(err)
	}
	scenarios, rows := scenarioBlocks(string(script)), resultRows(string(results))
	if len(scenarios) != 20 || len(rows) != 20 {
		t.Fatalf("mong 20 kịch bản và 20 dòng kết quả, có %d và %d", len(scenarios), len(rows))
	}
	for i, b := range scenarios {
		n := strconv.Itoa(i + 1)
		if !strings.HasPrefix(b, n+". ") {
			t.Errorf("kịch bản %d không đánh số đúng", i+1)
		}
		for _, want := range []string{
			"**Vai trò chạy:**", "**Mã ca:**", "**Các bước bấm:**", "**Kết quả mong đợi:**",
			"☐ Đạt", "☐ Không đạt", "**Người chạy:**", "**Ngày:**", "**Ghi chú:**",
		} {
			if !strings.Contains(b, want) {
				t.Errorf("kịch bản %d thiếu %q", i+1, want)
			}
		}
		_, codes, _ := strings.Cut(b, "**Mã ca:** ")
		codes, _, _ = strings.Cut(codes, "\n")
		if !strings.Contains(rows[i], "| "+codes+" |") {
			t.Errorf("kịch bản %d: mã ca %q không khớp dòng kết quả %q", i+1, codes, rows[i])
		}
	}
}
