// Package websites giữ các website bán hàng của shop (bảng platform.websites, WS-1): mỗi website có tên, tên miền, các
// khối màn Website mở cho nó, và đúng một website mặc định mỗi shop. Khóa dịch vụ, nội dung trang chủ, cài đặt của
// website gắn vào ID ở đây.
//
// Mọi hàm chạy trong transaction có ngữ cảnh tenant (tenancy.WithTenant): website của shop khác coi như không có. Đợt
// này chưa thêm, sửa, xóa website bằng API: crm_app chỉ đọc bảng.
package websites

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// ErrNotFound là lỗi khi shop không có website này (hay chưa có website mặc định).
var ErrNotFound = errors.New("websites: không có website này")

// Website mặc định của shop mới; cùng giá trị với migration 0852.
const (
	defaultCode   = "elimaz"
	defaultName   = "ELIMAZ"
	defaultDomain = "elimaz.com.vn"
)

// Website là một website bán hàng của shop. Blocks là các khối màn được mở, trong AllBlocks.
type Website struct {
	ID                 uuid.UUID
	Code, Name, Domain string
	Blocks             []string
	IsDefault          bool
	Version            int
}

// AllBlocks trả mọi khối màn một website có thể mở (cùng danh sách với CHECK của bảng).
func AllBlocks() []string {
	return []string{"banners", "looks", "carriers", "intake", "settings", "keys"}
}

// List trả mọi website của shop, website mặc định đứng đầu.
func List(ctx context.Context, tx pgx.Tx) ([]Website, error) {
	rows, err := store.New(tx).ListWebsites(ctx)
	if err != nil {
		return nil, fmt.Errorf("liệt kê website: %w", err)
	}
	out := make([]Website, 0, len(rows))
	for _, r := range rows {
		out = append(out, Website{
			ID: r.ID, Code: r.Code, Name: r.Name, Domain: r.Domain, Blocks: r.Blocks, IsDefault: r.IsDefault, Version: int(r.Version),
		})
	}
	return out, nil
}

// Get trả website id của shop; không có, hay của shop khác → ErrNotFound.
func Get(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Website, error) {
	return find(ctx, tx, func(w Website) bool { return w.ID == id })
}

// Default trả website mặc định của shop.
func Default(ctx context.Context, tx pgx.Tx) (Website, error) {
	return find(ctx, tx, func(w Website) bool { return w.IsDefault })
}

// Resolve trả website id, hay website mặc định khi id là uuid.Nil (bên gọi không nêu website).
func Resolve(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Website, error) {
	if id == uuid.Nil {
		return Default(ctx, tx)
	}
	return Get(ctx, tx, id)
}

// find lọc trên List: mỗi shop chỉ có vài website.
func find(ctx context.Context, tx pgx.Tx, match func(Website) bool) (Website, error) {
	all, err := List(ctx, tx)
	if err != nil {
		return Website{}, err
	}
	i := slices.IndexFunc(all, match)
	if i < 0 {
		return Website{}, ErrNotFound
	}
	return all[i], nil
}

// EnsureDefault tạo website mặc định cho shop tenant khi chưa có (chủ bảng, lúc tạo shop); chạy lại không đổi gì.
func EnsureDefault(ctx context.Context, tx pgx.Tx, tenant uuid.UUID) error {
	if err := store.New(tx).EnsureDefaultWebsite(ctx, store.EnsureDefaultWebsiteParams{
		TenantID: tenant, Code: defaultCode, Name: defaultName, Domain: defaultDomain, Blocks: AllBlocks(),
	}); err != nil {
		return fmt.Errorf("tạo website mặc định: %w", err)
	}
	return nil
}
