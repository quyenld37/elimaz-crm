package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// recomputeCostsCommand là lệnh vận hành `crm recompute-variant-costs` (KHO-2; RUNBOOK mục "Giá vốn của hàng đã nhập từ
// trước"): dựng lại Giá vốn từ sổ cho mọi mã đã có phiếu nhập ghi sổ, ở mọi tenant.
const recomputeCostsCommand = "recompute-variant-costs"

// costBatch là số mã dựng lại trong một transaction: khóa tồn của từng ấy mã, nên giữ nhỏ để không chặn bán hàng lâu.
const costBatch = 50

// isRecomputeCostsCommand: đúng một đối số là tên lệnh.
func isRecomputeCostsCommand(args []string) bool {
	return len(args) == 1 && args[0] == recomputeCostsCommand
}

// recomputeVariantCosts dựng lại Giá vốn theo lô batch mã, mỗi lô một transaction, và trả số mã đã xong. Dừng ở lỗi đầu
// tiên (lô đã xong giữ nguyên); chạy lại cho cùng kết quả.
func recomputeVariantCosts(ctx context.Context, d *db.DB, batch int32) (int, error) {
	tenants, err := tenancy.ListTenantIDs(ctx, d)
	if err != nil {
		return 0, err //nolint:wrapcheck // đã bọc trong tenancy
	}
	done := 0
	for _, tenantID := range tenants {
		for after := uuid.Nil; ; {
			var ids []uuid.UUID
			err := tenancy.WithTenant(ctx, d, tenantID, func(tx pgx.Tx) error {
				var err error
				ids, err = inventory.Writer{}.RecomputeCostsAfter(ctx, tx, after, batch)
				return err //nolint:wrapcheck // lỗi của inventory đã bọc
			})
			if err != nil {
				return done, fmt.Errorf("dựng lại giá vốn ở tenant %s: %w", tenantID, err)
			}
			if len(ids) == 0 {
				break
			}
			done += len(ids)
			after = ids[len(ids)-1]
		}
	}
	return done, nil
}

// runRecomputeCosts dựng lại Giá vốn và in số mã đã xong.
func runRecomputeCosts(ctx context.Context, cfg config.Config, stdout io.Writer, logger *slog.Logger) error {
	return runCounted(ctx, cfg, stdout, logger, "đã tính lại giá vốn của %d mã\n", func(ctx context.Context, d *db.DB) (int, error) {
		return recomputeVariantCosts(ctx, d, costBatch)
	})
}
