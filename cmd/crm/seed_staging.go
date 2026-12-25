package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"strings"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// `crm seed-staging …` dựng dữ liệu giả cho bản thử và 20 kịch bản T1 (kế hoạch M7, Task M7-30 = 275): sản phẩm, tồn,
// khách, đơn, nhân viên mỗi vai trò, kho trống thứ hai. Mọi dữ liệu ghi qua public API của module (catalog, inventory,
// customer, order, identity) nên sổ tồn, giữ hàng, tổng đơn giữ đúng bất biến. Cùng --seed trên database trống → cùng
// mã mẫu, mã đơn, số lượng. Không bao giờ chạy trên production (Q21): kiểm trước mọi việc.

const seedStagingCommand = "seed-staging"

// Mặc định của cờ (ví dụ của kế hoạch) và trần của từng cờ.
const (
	stagingDefaultProducts  = 200
	stagingDefaultVariants  = 4
	stagingDefaultCustomers = 2000
	stagingDefaultOrders    = 300
	stagingDefaultSeed      = 42
	stagingMaxProducts      = 500
	stagingMaxVariants      = 8
	stagingMaxCustomers     = 100_000 // dải SĐT 09999xxxxx
	// stagingEmailDomain là miền của nhân viên thử: .invalid không bao giờ gửi được thư thật.
	stagingEmailDomain = "thu.elimaz.invalid"
	// stagingSecondWarehouse là kho trống thứ hai để diễn tập mở sổ (kịch bản 18); cũng là dấu "đã seed".
	stagingSecondWarehouse = "KHO2"
)

var (
	// errSeedStagingProduction: lệnh không bao giờ chạy trên production (Q21), kiểm trước mọi việc.
	errSeedStagingProduction = errors.New("lệnh seed-staging chỉ chạy trên dev, test, staging")
	errSeedStagingUsage      = errors.New("cách gọi: `CRM_ROLE=migrate crm seed-staging [--tenant-name <tên>] [--products N] " +
		"[--variants-per-product N] [--customers N] [--orders N] [--seed N]` (đơn ≤ khách ≤ 100000, mẫu ≤ 500, biến thể ≤ 8)")
	// errSeedStagingNotEmpty: tenant đã seed (có kho trống thứ hai); không chạy lại để khỏi nhân đôi dữ liệu.
	errSeedStagingNotEmpty = errors.New("tenant đã có dữ liệu seed-staging; dùng database trống")
)

// stagingOptions là cờ đã kiểm của lệnh.
type stagingOptions struct {
	tenantName                            string
	products, variants, customers, orders int
	seed                                  int64
}

func isSeedStagingCommand(args []string) bool { return len(args) >= 1 && args[0] == seedStagingCommand }

func parseStagingFlags(args []string) (stagingOptions, error) {
	fs := flag.NewFlagSet(seedStagingCommand, flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	var o stagingOptions
	fs.StringVar(&o.tenantName, "tenant-name", "ELIMAZ thử", "tên tenant")
	fs.IntVar(&o.products, "products", stagingDefaultProducts, "số mẫu sản phẩm")
	fs.IntVar(&o.variants, "variants-per-product", stagingDefaultVariants, "số biến thể mỗi mẫu")
	fs.IntVar(&o.customers, "customers", stagingDefaultCustomers, "số khách")
	fs.IntVar(&o.orders, "orders", stagingDefaultOrders, "số đơn")
	fs.Int64Var(&o.seed, "seed", stagingDefaultSeed, "hạt giống (cùng hạt giống, cùng dữ liệu)")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 {
		return stagingOptions{}, errSeedStagingUsage
	}
	o.tenantName = strings.TrimSpace(o.tenantName)
	switch {
	case o.tenantName == "",
		o.products < 1 || o.products > stagingMaxProducts,
		o.variants < 1 || o.variants > stagingMaxVariants,
		o.customers < 1 || o.customers > stagingMaxCustomers,
		o.orders < 0 || o.orders > o.customers:
		return stagingOptions{}, errSeedStagingUsage
	}
	return o, nil
}

// runSeedStaging chặn production trước mọi việc (kể cả đọc cờ), đọc cờ, đòi vai trò migrate (chủ bảng), rồi dựng dữ liệu
// theo từng nhóm (tenant, nhân viên, mẫu, tồn, khách, đơn), mỗi nhóm vài transaction ngắn. In số đếm (không email, SĐT).
func runSeedStaging(ctx context.Context, cfg config.Config, args []string, stdout io.Writer, logger *slog.Logger) error {
	if cfg.Env == "production" {
		return errSeedStagingProduction
	}
	o, err := parseStagingFlags(args)
	if err != nil {
		return err
	}
	if cfg.Role != config.RoleMigrate || cfg.Migrate == nil {
		return errSeedRole
	}
	owner, err := openOwner(ctx, cfg)
	if err != nil {
		return err
	}
	defer owner.Pool.Close()
	mods, hub, err := seedModules(cfg, owner, logger)
	if err != nil {
		return err
	}
	tenantID, err := tenancy.SeedTenant(ctx, owner, o.tenantName)
	if err != nil {
		return err //nolint:wrapcheck // tenancy đã bọc
	}
	s := &stagingSeeder{o: o, owner: owner, tenant: tenantID, events: mods.Events, queue: queue.NewQueue(), bus: hub}
	if err := s.base(ctx); err != nil {
		return err
	}
	if err := s.staff(ctx); err != nil {
		return err
	}
	if err := s.products(ctx); err != nil {
		return err
	}
	if err := s.customers(ctx); err != nil {
		return err
	}
	if err := s.orders(ctx); err != nil {
		return err
	}
	_, _ = fmt.Fprintf(stdout, "seed-staging: tenant %s; mẫu %d; biến thể %d; khách %d; đơn %d; nhân viên %d; kho trống %s\n",
		tenantID, o.products, o.products*o.variants, o.customers, o.orders, len(stagingRoles()), stagingSecondWarehouse)
	logger.Info("seed-staging xong", slog.String("tenant_id", tenantID.String()), slog.Int64("seed", o.seed))
	return nil
}

// seedStagingExit in lỗi ra stderr và trả mã thoát: production, sai cách gọi, sai vai trò → exitConfig (2, Q21); khác →
// exitFail.
func seedStagingExit(err error, stderr io.Writer) int {
	return seedCommandExit(seedStagingCommand, err, stderr, errSeedStagingProduction, errSeedStagingUsage, errSeedRole)
}

// stagingRoles là năm nhân viên thử, mỗi người một nhóm quyền: email <local>@thu.elimaz.invalid (chủ: chu@…).
type stagingRole struct{ key, local, name string }

func stagingRoles() []stagingRole {
	return []stagingRole{
		{identity.RoleKeyOwner, "chu", "Chủ (thử)"},
		{"director", "manager", "Quản lý (thử)"},
		{"sales", "sale", "Bán hàng (thử)"},
		{"stock_keeper", "warehouse", "Kho (thử)"},
		{"accounting", "accountant", "Kế toán (thử)"},
	}
}
