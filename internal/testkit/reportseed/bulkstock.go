package reportseed

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// BulkStock dựng tồn kho cỡ lớn cho phép đo hiệu năng (kế hoạch M6, Task 243): variants biến thể của người bán own (SKU
// AO-/QU- + số, mã vạch PF…), ledgerRows dòng sổ tồn "nhập" +1 ngăn on_hand chia đều cho các biến thể, rải đều từ from
// tới from + days ngày; số dư on_hand của kho mặc định bằng đúng tổng sổ; days ngày chụp tồn liên tiếp từ from (mỗi ngày
// một dòng stock_snapshot_days và mỗi biến thể một dòng stock_daily_snapshots, số liệu chụp là số sổ tính tới hết ngày
// đó). Chèn bằng INSERT … SELECT generate_series trong một transaction rồi ANALYZE. Trả kho mặc định. variants, days > 0
// và ledgerRows ≥ variants, nếu không test đỏ.
func (s *Seed) BulkStock(variants, ledgerRows, days int, from time.Time) uuid.UUID {
	s.t.Helper()
	if variants <= 0 || days <= 0 || ledgerRows < variants {
		s.t.Fatalf("reportseed: BulkStock(%d, %d, %d): cần variants, days > 0 và ledgerRows >= variants", variants, ledgerRows, days)
	}
	own, wh := s.Own(), s.defaultWarehouse()
	per := ledgerRows / variants
	start := from.In(vn).Format("2006-01-02")
	s.exec("dựng tồn cỡ lớn", func(ctx context.Context, tx pgx.Tx) error {
		return s.insertBulkStock(ctx, tx, own, wh, variants, per, days, start)
	})
	if _, err := s.owner.Pool.Exec(s.t.Context(), "ANALYZE catalog.variants, inventory.stock_balances, inventory.stock_ledger, reporting.stock_daily_snapshots"); err != nil {
		s.t.Fatalf("reportseed: ANALYZE tồn: %v", err)
	}
	return wh
}

// insertBulkStock chạy các câu dựng; sổ và bản chụp chèn theo lát (mỗi câu cỡ vài trăm nghìn dòng) vì mỗi câu của chủ bảng
// có hạn giờ riêng: dựng cỡ 2 triệu dòng sổ, 18 triệu dòng chụp trong một câu sẽ quá hạn.
func (s *Seed) insertBulkStock(ctx context.Context, tx pgx.Tx, own, wh uuid.UUID, variants, per, days int, start string) error {
	run := func(what, q string, args ...any) error {
		if _, err := tx.Exec(ctx, q, args...); err != nil {
			return fmt.Errorf("%s: %w", what, err)
		}
		return nil
	}
	// Quy mô đủ (50.000 biến thể, Task 244): câu biến thể qua trigger của catalog quá hạn giờ của chủ bảng (run
	// 46190798771); bỏ hạn giờ trong transaction dựng dữ liệu đo, chỉ cho transaction này.
	if err := run("bỏ hạn giờ", `SET LOCAL statement_timeout = 0`); err != nil {
		return err
	}
	if err := run("mẫu", `INSERT INTO catalog.products (tenant_id, seller_id, code, name, name_search, status)
		VALUES ($1, $2, 'PERF', 'Mẫu đo tải', 'mau do tai', 'active')`, s.tenant, own); err != nil {
		return err
	}
	if err := run("biến thể", `INSERT INTO catalog.variants (tenant_id, seller_id, product_id, sku, barcode, color, size, price)
		SELECT $1, $2, p.id, (CASE WHEN g % 2 = 0 THEN 'AO-' ELSE 'QU-' END) || lpad(g::text, 6, '0'), 'PF' || lpad(g::text, 8, '0'), 'Đen', 'S' || g, 100000
		FROM catalog.products p, generate_series(1, $3::int) g WHERE p.tenant_id = $1 AND p.code = 'PERF'`, s.tenant, own, variants); err != nil {
		return err
	}
	// Sổ có khóa ngoại tới số dư: số dư trước (on_hand = tổng sổ của biến thể).
	if err := run("số dư", `INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand)
		SELECT $1, v.id, $3, $2, $4::int FROM catalog.variants v WHERE v.tenant_id = $1 AND v.barcode LIKE 'PF%'`, s.tenant, own, wh, per); err != nil {
		return err
	}
	// Dòng sổ thứ j của mỗi biến thể lên vào ngày from + (j mod days), lúc 09:00 giờ VN; lát jStep giá trị j mỗi câu.
	jStep := max(1, 200_000/variants)
	for j0 := 0; j0 < per; j0 += jStep {
		if err := run("sổ tồn", `INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type, doc_id, step, actor_type, created_at)
			SELECT $1, v.id, $2, 'on_hand', 1, 'import', gen_random_uuid(), 'bulk', 'system',
				(($4::date + (j % $5::int))::timestamp + interval '9 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh'
			FROM (SELECT id FROM catalog.variants WHERE tenant_id = $1 AND barcode LIKE 'PF%') v,
				generate_series($3::int, $6::int) j`, s.tenant, wh, j0, start, days, min(j0+jStep, per)-1); err != nil {
			return err
		}
	}
	if err := run("ngày chụp", `INSERT INTO reporting.stock_snapshot_days (tenant_id, day, cutoff_at, row_count)
		SELECT $1, d::date, ((d::date + 1)::timestamp) AT TIME ZONE 'Asia/Ho_Chi_Minh', $3::int
		FROM generate_series($2::date, $2::date + ($4::int - 1), interval '1 day') d`, s.tenant, start, variants, days); err != nil {
		return err
	}
	// Bản chụp ngày thứ k: số dòng sổ của biến thể tính tới hết ngày đó (tăng đều tới số dư); mỗi ngày một câu.
	for k := range days {
		if err := run("bản chụp", `INSERT INTO reporting.stock_daily_snapshots (tenant_id, day, warehouse_id, variant_id, seller_id, on_hand, held, in_transit, damaged)
			SELECT $1, ($4::date + $5::int), $3, v.id, $2, ($6::int * ($5::int + 1)) / $7::int, 0, 0, 0
			FROM catalog.variants v WHERE v.tenant_id = $1 AND v.barcode LIKE 'PF%'`, s.tenant, own, wh, start, k, per, days); err != nil {
			return err
		}
	}
	return nil
}
