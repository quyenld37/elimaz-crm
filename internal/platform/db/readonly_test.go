package db_test

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

// TxOptions.ReadOnly mở transaction READ ONLY thật: PostgreSQL từ chối câu ghi bằng 25006 (read_only_sql_transaction),
// RetryTx không chạy lại lỗi đó, không dòng nào được ghi; giới hạn thời gian, Settings vẫn đặt; transaction thường vẫn
// ghi được và kết nối không mang chế độ chỉ đọc sang transaction sau (một kết nối duy nhất trong pool).
func TestRetryTxReadOnlyRejectsWrites(t *testing.T) {
	d, ownerURL := openApp(t, db.PoolOptions{MaxConns: 1})
	probe(t, ownerURL)

	calls := 0
	o := db.TxAPIRead
	o.Settings = []db.Setting{{Name: "app.tenant_id", Value: "t-ro"}}
	err := d.RetryTx(t.Context(), o, func(tx pgx.Tx) error {
		calls++
		wantShow(t, tx, map[string]string{
			"transaction_read_only": "on", "transaction_isolation": "read committed",
			"lock_timeout": "1s", "statement_timeout": "5s", "app.tenant_id": "t-ro",
		})
		_, err := tx.Exec(t.Context(), "INSERT INTO probe.items VALUES (1)")
		return err //nolint:wrapcheck // test kiểm lỗi gốc
	})
	if !isReadOnlyViolation(err) {
		t.Fatalf("ghi trong tx chỉ đọc: lỗi = %v, muốn SQLSTATE 25006", err)
	}
	if errors.Is(err, db.ErrRetryLater) || calls != 1 {
		t.Fatalf("25006 bị chạy lại: calls = %d, err = %v", calls, err)
	}
	if n := countItems(t, d); n != 0 {
		t.Fatalf("tx chỉ đọc đã ghi %d dòng", n)
	}

	err = d.RetryTx(t.Context(), db.TxAPI, func(tx pgx.Tx) error {
		wantShow(t, tx, map[string]string{"transaction_read_only": "off"})
		_, err := tx.Exec(t.Context(), "INSERT INTO probe.items VALUES (2)")
		return err //nolint:wrapcheck // test kiểm lỗi gốc
	})
	if err != nil {
		t.Fatalf("TxAPI sau tx chỉ đọc không ghi được: %v", err)
	}
	if n := countItems(t, d); n != 1 {
		t.Fatalf("sau TxAPI có %d dòng, muốn 1", n)
	}
}

// Trong tx chỉ đọc UPDATE, DELETE và khóa dòng (SELECT … FOR UPDATE) cũng bị từ chối bằng 25006; bảng không đổi.
func TestRetryTxReadOnlyRejectsUpdateDeleteLock(t *testing.T) {
	d, ownerURL := openApp(t, db.PoolOptions{MaxConns: 1})
	probe(t, ownerURL)
	for _, verb := range []string{
		"UPDATE probe.lock_pair SET v = v + 1", "DELETE FROM probe.lock_pair", "SELECT 1 FROM probe.lock_pair FOR UPDATE",
	} {
		err := d.RetryTx(t.Context(), db.TxAPIRead, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), verb)
			return err //nolint:wrapcheck // test kiểm lỗi gốc
		})
		if !isReadOnlyViolation(err) {
			t.Errorf("%s trong tx chỉ đọc: lỗi = %v, muốn SQLSTATE 25006", verb, err)
		}
	}
	var n, sum int64
	if err := d.Pool.QueryRow(t.Context(), "SELECT count(*), coalesce(sum(v), 0) FROM probe.lock_pair").Scan(&n, &sum); err != nil {
		t.Fatal(err)
	}
	if n != 2 || sum != 0 {
		t.Fatalf("lock_pair sau tx chỉ đọc: %d dòng, tổng v %d; muốn 2, 0", n, sum)
	}
}

// isReadOnlyViolation: err mang SQLSTATE 25006 read_only_sql_transaction.
func isReadOnlyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "25006"
}

// ReadOnly không lấy từ DefaultTx của pool: pool có DefaultTx chỉ đọc vẫn mở transaction ghi được khi bên gọi không
// đặt ReadOnly (đường ghi không bị khóa ngầm); bên gọi đặt ReadOnly thì chỉ đọc dù DefaultTx là TxAPI.
func TestRetryTxReadOnlyNotInheritedFromPool(t *testing.T) {
	for _, c := range []struct {
		name     string
		pool, tx db.TxOptions
		want     string
	}{
		{"pool chỉ đọc, tx thường", db.TxAPIRead, db.TxOptions{}, "off"},
		{"pool thường, tx chỉ đọc", db.TxAPI, db.TxOptions{ReadOnly: true}, "on"},
	} {
		t.Run(c.name, func(t *testing.T) {
			d, _ := openApp(t, db.PoolOptions{MaxConns: 1, DefaultTx: c.pool})
			err := d.RetryTx(t.Context(), c.tx, func(tx pgx.Tx) error {
				if got := showIn(t, tx, "transaction_read_only"); got != c.want {
					t.Errorf("transaction_read_only = %q, muốn %q", got, c.want)
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}

// Đo (không phải tiêu chí đúng/sai, Task 400): một transaction TxAPI so với TxAPIRead chạy một SELECT. READ ONLY đi
// cùng câu BEGIN nên không thêm lượt đi về. Chạy: go test -run '^$' -bench RetryTxReadOnly ./internal/platform/db/
func BenchmarkRetryTxReadOnly(b *testing.B) {
	_, _, appURL := testkit.StartPostgres(b)
	d, err := db.Open(b.Context(), appURL, db.PoolOptions{MaxConns: 1})
	if err != nil {
		b.Fatal(err)
	}
	b.Cleanup(d.Pool.Close)
	for _, c := range []struct {
		name string
		o    db.TxOptions
	}{{"TxAPI", db.TxAPI}, {"TxAPIRead", db.TxAPIRead}} {
		b.Run(c.name, func(b *testing.B) {
			for b.Loop() {
				if err := d.RetryTx(b.Context(), c.o, func(tx pgx.Tx) error {
					var one int
					return tx.QueryRow(b.Context(), "SELECT 1").Scan(&one)
				}); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
