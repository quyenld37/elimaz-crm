package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// recomputeAllCommand là lệnh vận hành `crm recompute-all-customer-stats` (KH-1; RUNBOOK mục "Ngày mua của khách cũ"):
// tính lại chỉ số và áp quy tắc nhãn cho mọi khách gốc của mọi tenant, chạy sau khi triển khai migration 0809.
const recomputeAllCommand = "recompute-all-customer-stats"

// recomputeBatch là số mã khách đọc mỗi lượt (chỉ đọc mã; mỗi khách vẫn một transaction riêng).
const recomputeBatch = 500

// isRecomputeAllCommand: đúng một đối số là tên lệnh.
func isRecomputeAllCommand(args []string) bool {
	return len(args) == 1 && args[0] == recomputeAllCommand
}

// recomputeAllCustomerStats làm recomputeRoot cho từng khách gốc, mỗi khách một transaction, và trả số khách đã xong.
// Dừng ở lỗi đầu tiên (khách đã xong giữ nguyên); chạy lại cho cùng kết quả. Không báo hiệu customer.changed: hàng
// nghìn khách một lúc, màn đọc lại khi mở.
func recomputeAllCustomerStats(ctx context.Context, d *db.DB, now time.Time) (int, error) {
	tenants, err := tenancy.ListTenantIDs(ctx, d)
	if err != nil {
		return 0, err //nolint:wrapcheck // đã bọc trong tenancy
	}
	w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	done := 0
	for _, tenantID := range tenants {
		after := uuid.Nil
		for {
			var ids []uuid.UUID
			err := tenancy.WithTenant(ctx, d, tenantID, func(tx pgx.Tx) error {
				var err error
				ids, err = customer.RootIDsAfter(ctx, tx, after, recomputeBatch)
				return err //nolint:wrapcheck // lỗi của customer đã bọc
			})
			if err != nil {
				return done, fmt.Errorf("đọc khách của tenant %s: %w", tenantID, err)
			}
			if len(ids) == 0 {
				break
			}
			for _, id := range ids {
				err := tenancy.WithTenant(ctx, d, tenantID, func(tx pgx.Tx) error {
					return recomputeRoot(ctx, tx, w, id, now)
				})
				if err != nil {
					return done, fmt.Errorf("tính lại khách %s ở tenant %s: %w", id, tenantID, err)
				}
				done++
			}
			after = ids[len(ids)-1]
		}
	}
	return done, nil
}

// runRecomputeAll tính lại mọi khách và in số khách đã xong; không in dữ liệu cá nhân.
func runRecomputeAll(ctx context.Context, cfg config.Config, stdout io.Writer, logger *slog.Logger) error {
	return runCounted(ctx, cfg, stdout, logger, "đã tính lại %d khách\n", func(ctx context.Context, d *db.DB) (int, error) {
		return recomputeAllCustomerStats(ctx, d, time.Now())
	})
}

// runCounted mở pool bằng DATABASE_URL (crm_app, RLS vẫn áp), chạy work và in số việc đã xong theo format, kể cả khi work
// dừng vì lỗi.
func runCounted(ctx context.Context, cfg config.Config, stdout io.Writer, logger *slog.Logger, format string,
	work func(ctx context.Context, d *db.DB) (int, error),
) error {
	d, err := openCommandDB(ctx, cfg)
	if err != nil {
		return err
	}
	defer d.Pool.Close()
	done, err := work(ctx, d)
	_, _ = fmt.Fprintf(stdout, format, done)
	if err != nil {
		return err
	}
	logger.Info("lệnh tính lại đã xong", slog.Int("done", done))
	return nil
}
