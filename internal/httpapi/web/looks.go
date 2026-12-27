package web

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/content"
	"elimaz.com.vn/crm/internal/platform/cache"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries/webcatalog"
)

// Bộ phối cho website (kế hoạch M5, Task 454). Bộ đệm SpaceLooks 60 s, khóa mỗi website ("<mã website>_<phần>"): "home" (trang chủ) và "link" (mọi bộ
// mở được bằng link, trang /bo-phoi đọc từ đây). Hiện/ẩn đổi theo giờ, tồn, mẫu, ảnh mà không có sự kiện riêng;
// content.looks.changed làm mới sớm hơn (webcache).
const (
	looksTTL     = 60 * time.Second
	looksHomeKey = "home"
	looksLinkKey = "link"
	// looksAllKey: mọi bộ đã lưu (cả bộ đang ẩn, kèm hidden) cho trang /bo-phoi (Look, Task 678). Báo hiệu
	// content.looks.changed làm mới cả vùng SpaceLooks nên khóa này cũng được xóa.
	looksAllKey = "all"
)

// lookMode chọn danh sách bộ phối: trang chủ, trang link (chỉ bộ đang hiện), hay mọi bộ đã lưu (kèm lý do ẩn).
type lookMode int

const (
	lookHome lookMode = iota
	lookLink
	lookAll
)

// key là khóa đệm của danh sách này ở website site.
func (m lookMode) key(site uuid.UUID) string {
	part := looksAllKey
	switch m {
	case lookHome:
		part = looksHomeKey
	case lookLink:
		part = looksLinkKey
	case lookAll:
	}
	return site.String() + "_" + part
}

// lookWatched: lý do ẩn của bộ đang bật trang chủ mà website báo Telegram (watch.ts); bộ tắt, chưa tới giờ, hết giờ là
// ẩn có chủ ý.
func lookWatched() []string {
	return []string{content.HiddenProductMissing, content.LookHiddenSoldOut, content.LookHiddenPhotoMissing}
}

// HomeLooks trả bộ phối (home: trang chủ ≤ 6 kèm bộ trang chủ đang bị ẩn; không: mọi bộ mở được bằng link), có ETag;
// If-None-Match khớp → 304.
//
//nolint:ireturn // kiểu trả của operation do ogen sinh (gen.Handler)
func (c *Catalog) HomeLooks(ctx context.Context, tenant, site uuid.UUID, p gen.WebHomeLooksParams) (gen.WebHomeLooksRes, error) {
	mode := lookLink
	if p.Home {
		mode = lookHome
	}
	raw, err := c.lookList(ctx, tenant, site, mode)
	if err != nil {
		return nil, err
	}
	tag := etag(raw)
	if matches(p.IfNoneMatch, tag) {
		return &gen.WebHomeLooksNotModified{}, nil
	}
	var out gen.WebLookList
	if err := out.UnmarshalJSON(raw); err != nil {
		return nil, fmt.Errorf("đọc bộ phối trong bộ đệm: %w", err)
	}
	return &gen.WebLookListHeaders{ETag: gen.NewOptString(tag), Response: out}, nil
}

// Look trả bộ đã lưu theo link key (8 hex đầu của id, không phân biệt hoa thường); bộ đang ẩn trên trang link vẫn trả,
// kèm hidden là lý do (Task 678: website hiện "tạm hết" như nguồn cũ); không có, đã xóa → content.ErrLookNotFound (404).
//
//nolint:ireturn // kiểu trả của operation do ogen sinh (gen.Handler)
func (c *Catalog) Look(ctx context.Context, tenant, site uuid.UUID, p gen.WebLookParams) (gen.WebLookRes, error) {
	raw, err := c.lookList(ctx, tenant, site, lookAll)
	if err != nil {
		return nil, err
	}
	var all gen.WebLookList
	if err := all.UnmarshalJSON(raw); err != nil {
		return nil, fmt.Errorf("đọc bộ phối trong bộ đệm: %w", err)
	}
	key := strings.ToLower(p.LinkKey)
	i := slices.IndexFunc(all.Items, func(l gen.WebLook) bool { return l.LinkKey == key })
	if i < 0 {
		return nil, content.ErrLookNotFound
	}
	return &all.Items[i], nil
}

// lookList đọc bản JSON của WebLookList (theo mode) qua bộ đệm.
func (c *Catalog) lookList(ctx context.Context, tenant, site uuid.UUID, mode lookMode) ([]byte, error) {
	raw, _, err := c.rc.GetOrLoad(ctx, tenant, cache.SpaceLooks, mode.key(site), looksTTL, func(ctx context.Context) ([]byte, error) {
		var out gen.WebLookList
		now := c.clock()
		err := tenancy.WithTenant(ctx, c.db, tenant, func(tx pgx.Tx) error {
			var err error
			out, err = c.loadLooks(ctx, tx, site, now, mode)
			return err
		}, db.TxAPI)
		if err != nil {
			return nil, fmt.Errorf("đọc bộ phối cho website: %w", err)
		}
		return out.MarshalJSON()
	})
	if err != nil {
		return nil, err //nolint:wrapcheck // ReadCache đã bọc; ErrBusy giữ nguyên để đổi 503
	}
	return raw, nil
}

// loadLooks: lookHome → bộ hiện trên trang chủ ở now theo thứ tự, và bộ đang bật trang chủ mà bị ẩn vì lý do website
// báo; lookLink → mọi bộ hiện trên trang link (content.ForLink); lookAll → mọi bộ đã lưu, bộ ẩn trên trang link có
// hidden là lý do. Gán lại kết quả mỗi lần (RetryTx).
func (c *Catalog) loadLooks(ctx context.Context, tx pgx.Tx, site uuid.UUID, now time.Time, mode lookMode,
) (gen.WebLookList, error) {
	home := mode == lookHome
	set, err := content.GetLooks(ctx, tx, site)
	if err != nil {
		return gen.WebLookList{}, err //nolint:wrapcheck // content đã bọc
	}
	ref, err := LoadLookRefs(ctx, tx, set.Looks, c.view)
	if err != nil {
		return gen.WebLookList{}, err
	}
	out := gen.WebLookList{Items: []gen.WebLook{}, Hidden: []gen.WebLookHidden{}}
	for _, l := range set.Looks {
		probe := l
		if !home {
			probe = content.ForLink(l)
		}
		st := content.LookStatuses([]content.Look{probe}, ref, now)[0]
		if st.Shown {
			out.Items = append(out.Items, webLook(l, ref))
			continue
		}
		if mode == lookAll {
			w := webLook(l, ref)
			w.Hidden = gen.NewOptLookHidden(gen.LookHidden(st.Reason))
			out.Items = append(out.Items, w)
			continue
		}
		if home && l.OnHome && slices.Contains(lookWatched(), st.Reason) {
			h := gen.WebLookHidden{ID: l.ID, Name: l.Name, Reason: gen.LookHidden(st.Reason)}
			if st.ProductID != uuid.Nil {
				h.ProductId = gen.NewOptUUID(st.ProductID)
				if p, ok := ref.Products[st.ProductID]; ok {
					h.ProductName = gen.NewOptString(p.Name)
				}
			}
			out.Hidden = append(out.Hidden, h)
		}
	}
	return out, nil
}

// LoadLookRefs là content.LoadLookRefData kèm danh sách mẫu còn hàng (webcatalog.InStock; content không đọc view của
// inventory) — dùng chung cho website và màn nhân viên.
func LoadLookRefs(ctx context.Context, tx pgx.Tx, ls []content.Look, view catalog.ImageView) (content.LookRefData, error) {
	stock, err := webcatalog.InStock(ctx, tx, content.LookProductIDs(ls))
	if err != nil {
		return content.LookRefData{}, err //nolint:wrapcheck // webcatalog đã bọc
	}
	ref, err := content.LoadLookRefData(ctx, tx, ls, stock, view)
	if err != nil {
		return content.LookRefData{}, err //nolint:wrapcheck // content đã bọc
	}
	return ref, nil
}

// webLook dựng bộ của hợp đồng website (bộ đang hiện: ảnh đã xử lý có trong ref).
func webLook(l content.Look, ref content.LookRefData) gen.WebLook {
	title := l.Title
	if title == "" {
		title = content.LookAutoTitle(l, ref)
	}
	out := gen.WebLook{
		ID: l.ID, LinkKey: content.LookLinkKey(l.ID), Slug: content.LookSlug(l.Name), Name: l.Name, Title: title,
		OnHome: l.OnHome, CategoryIds: content.LookCategories(l, ref), Items: make([]gen.WebLookItem, 0, len(l.Items)),
		Photo: gen.WebLookPhoto{FileId: l.PhotoFileID, Alt: l.Name + ": " + title, Variants: []gen.WebImageVariant{}},
	}
	if l.Headline != "" {
		out.Headline = gen.NewOptString(l.Headline)
	}
	if l.Story != "" {
		out.Story = gen.NewOptString(l.Story)
	}
	if m := content.LookModelLine(l.ModelHeightCM, l.ModelSize); m != "" {
		out.Model = gen.NewOptString(m)
	}
	if l.StartsAt != nil {
		out.StartsAt = gen.NewOptDateTime(*l.StartsAt)
	}
	if l.EndsAt != nil {
		out.EndsAt = gen.NewOptDateTime(*l.EndsAt)
	}
	if im, ok := ref.PhotoOf(l); ok {
		out.Photo.Variants = ImageVariantsOut(im.Variants)
	}
	for _, it := range l.Items {
		out.Items = append(out.Items, gen.WebLookItem{ProductId: it.ProductID, Color: it.Color, X: it.X, Y: it.Y})
	}
	return out
}

// ImageVariantsOut đổi biến thể ảnh của catalog sang hợp đồng (chiều rộng, định dạng, đường dẫn).
func ImageVariantsOut(vs []catalog.ImageVariant) []gen.WebImageVariant {
	out := make([]gen.WebImageVariant, 0, len(vs))
	for _, v := range vs {
		out = append(out, gen.WebImageVariant{Width: int32(v.Width), Format: v.Format, URL: v.URL}) //nolint:gosec // G115: ≤ 10.000
	}
	return out
}
