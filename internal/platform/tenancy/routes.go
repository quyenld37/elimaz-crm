package tenancy

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/internal/store"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Resolve tìm tenant của khóa ngoài (kind: fb_page, staff_email, carrier_account, selftest) trong
// platform.tenant_routes. Khóa không có: uuid.Nil, false, nil. Đọc ngoài ngữ cảnh tenant (bảng không RLS).
func Resolve(ctx context.Context, d *db.DB, kind, externalKey string) (uuid.UUID, bool, error) {
	return resolve(ctx, store.New(d.Pool), kind, externalKey)
}

// ResolveTx như Resolve nhưng đọc trên tx của bên gọi: handler việc nền đang giữ transaction dùng hàm này để không
// lấy thêm một kết nối từ pool cho mỗi lần tìm (ngân sách kết nối, ADR-42).
func ResolveTx(ctx context.Context, tx pgx.Tx, kind, externalKey string) (uuid.UUID, bool, error) {
	return resolve(ctx, store.New(tx), kind, externalKey)
}

func resolve(ctx context.Context, q *store.Queries, kind, externalKey string) (uuid.UUID, bool, error) {
	id, err := q.ResolveTenantRoute(ctx, store.ResolveTenantRouteParams{Kind: kind, ExternalKey: externalKey})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("tìm tenant theo %s: %w", kind, err)
	}
	return id, true, nil
}

// RouteOwners trả tenant của từng khóa trong keys (cùng loại kind) có tuyến, đọc trên tx của bên gọi (một câu, bảng
// không RLS); khóa chưa có tuyến không có trong map. keys rỗng → map rỗng, không truy vấn.
func RouteOwners(ctx context.Context, tx pgx.Tx, kind string, keys []string) (map[string]uuid.UUID, error) {
	out := make(map[string]uuid.UUID, len(keys))
	if len(keys) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).ListTenantRouteOwners(ctx, store.ListTenantRouteOwnersParams{Kind: kind, ExternalKeys: keys})
	if err != nil {
		return nil, fmt.Errorf("tìm tenant của các khóa %s: %w", kind, err)
	}
	for _, r := range rows {
		out[r.ExternalKey] = r.TenantID
	}
	return out, nil
}

// ListTenantIDs trả mã mọi tenant, tăng dần (việc định kỳ tạo một việc cho từng tenant, ADR-29).
func ListTenantIDs(ctx context.Context, d *db.DB) ([]uuid.UUID, error) {
	ids, err := store.New(d.Pool).ListTenantIDs(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách tenant: %w", err)
	}
	return ids, nil
}

// ErrRouteConflict báo khóa ngoài đã trỏ tới một tenant khác (AddRoute không ghi đè).
var ErrRouteConflict = errors.New("tenancy: khóa định tuyến đã thuộc tenant khác")

// SeedTenant (lệnh crm seed-dev, chủ bảng) trả tenant cũ nhất có tên name, chưa có thì tạo;
// shop luôn có website mặc định (websites.EnsureDefault). Chạy lại không tạo thêm.
func SeedTenant(ctx context.Context, owner *db.DB, name string) (uuid.UUID, error) {
	var id uuid.UUID
	err := owner.RetryTx(ctx, db.TxOptions{}, func(tx pgx.Tx) error {
		q := store.New(tx)
		found, err := q.FindTenantByName(ctx, name)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("tìm tenant: %w", err)
		}
		if err != nil {
			t, err := q.CreateTenant(ctx, name)
			if err != nil {
				return fmt.Errorf("tạo tenant: %w", err)
			}
			found = t.ID
		}
		id = found
		if err := SetTenant(ctx, tx, id); err != nil {
			return err
		}
		return websites.EnsureDefault(ctx, tx, id) //nolint:wrapcheck // websites đã bọc
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("seed tenant: %w", err)
	}
	return id, nil
}

// AddRoute (chủ bảng; crm_app chỉ đọc platform.tenant_routes) thêm định tuyến kind/externalKey → tenantID. Đã có
// dòng trỏ đúng tenant thì không làm gì; trỏ tenant khác thì ErrRouteConflict (không ghi đè).
func AddRoute(ctx context.Context, owner *db.DB, kind, externalKey string, tenantID uuid.UUID) error {
	got, err := store.New(owner.Pool).AddTenantRoute(ctx, store.AddTenantRouteParams{Kind: kind, ExternalKey: externalKey, TenantID: tenantID})
	if err != nil {
		return fmt.Errorf("thêm định tuyến %s: %w", kind, err)
	}
	if got != tenantID {
		return fmt.Errorf("%w: %s", ErrRouteConflict, kind)
	}
	return nil
}
