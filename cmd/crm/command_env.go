package main

import (
	"context"
	"fmt"
	"log/slog"
	"slices"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// commandEnv là môi trường của một lệnh vận hành một lần trên một tenant: pool nhỏ (crm_app, RLS vẫn áp), kho tệp
// (khi cần), hub và các module đủ consumer như tiến trình thật. Bên gọi đóng DB.Pool.
type commandEnv struct {
	DB    *db.DB
	Store files.FileStore
	Hub   realtime.Bus
	Mods  modules
}

// openCommandEnv mở môi trường cho tenant: kiểm tenant có trong CRM (errImportTenant), dựng kho tệp khi withStore
// (bên gọi đã kiểm cấu hình S3), nối hub và module. Lỗi thì pool đã đóng.
func openCommandEnv(ctx context.Context, cfg config.Config, tenant uuid.UUID, withStore bool, logger *slog.Logger) (*commandEnv, error) {
	d, err := openCommandDB(ctx, cfg)
	if err != nil {
		return nil, err
	}
	env, err := buildCommandEnv(ctx, cfg, d, tenant, withStore, logger)
	if err != nil {
		d.Pool.Close()
		return nil, err
	}
	return env, nil
}

func buildCommandEnv(ctx context.Context, cfg config.Config, d *db.DB, tenant uuid.UUID, withStore bool, logger *slog.Logger) (*commandEnv, error) {
	tenants, err := tenancy.ListTenantIDs(ctx, d)
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách tenant: %w", err)
	}
	if !slices.Contains(tenants, tenant) {
		return nil, fmt.Errorf("%s: %w", tenant, errImportTenant)
	}
	var store files.FileStore
	if withStore {
		if store, err = files.NewS3Store(s3Config(cfg)); err != nil {
			return nil, fmt.Errorf("dựng kho tệp: %w", err)
		}
	}
	hub := realtime.NewPGHub(realtime.PGHubOptions{URL: cfg.DatabaseURL, Logger: logger})
	mods, err := newModules(cfg, d, hub, metrics.NewRegistry(), store, logger)
	if err != nil {
		return nil, err
	}
	return &commandEnv{DB: d, Store: store, Hub: hub, Mods: mods}, nil
}
