package promotion_test

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
)

// KM-4: chiến dịch theo danh mục cha phủ danh mục con, báo trùng, nơi áp.

// subCategory tạo danh mục cấp depth dưới parent.
func (e *env) subCategory(slug string, parent uuid.UUID, depth int) uuid.UUID {
	e.t.Helper()
	id := e.category(slug)
	e.setParent(id, &parent, depth)
	return id
}

func (e *env) setParent(id uuid.UUID, parent *uuid.UUID, depth int) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `UPDATE catalog.categories SET parent_id = $2, depth = $3 WHERE id = $1`, id, parent, depth)
		return err //nolint:wrapcheck // test
	})
}

func byCategories(name string, percent int, cats ...uuid.UUID) promotion.WebCampaignInput {
	in := campaignInput(name)
	in.Percent, in.Scope, in.TargetIDs = percent, promotion.ScopeCategories, cats
	return in
}

func (e *env) mustPreview(c promotion.WebCampaign) promotion.Preview {
	e.t.Helper()
	p, err := e.preview(c.ID, c.Revision)
	if err != nil {
		e.t.Fatalf("xem trước: %v", err)
	}
	return p
}

func (e *env) getCampaign(id uuid.UUID) promotion.WebCampaign {
	e.t.Helper()
	var c promotion.WebCampaign
	if err := e.app(func(tx pgx.Tx) (err error) {
		c, err = promotion.GetWebCampaign(e.t.Context(), tx, e.shop.Seller, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return c
}

// Xem trước ở danh mục cha đếm mẫu của cha, con, cháu, mỗi mẫu một lần dù chọn cả cha lẫn con; danh mục ngoài cây không
// tính. API nhân viên vẫn trả đúng mục đã chọn; số mẫu của danh mục cha lúc chọn đích cũng gồm danh mục con.
func TestPreview_ChildCategory(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	root := e.category("ao")
	child := e.subCategory("ao-so-mi", root, 2)
	grand := e.subCategory("ao-so-mi-lua", child, 3)
	other := e.category("vay")
	e.webProduct(root, 100000)
	e.webProduct(child, 100000, 200000)
	e.webProduct(grand, 100000)
	e.webProduct(other, 100000)
	e.webProduct(uuid.Nil, 100000)

	c := e.mustCampaign(byCategories("Áo", 20, root))
	if p := e.mustPreview(c); p.Models != 3 || p.Variants != 4 {
		t.Fatalf("danh mục cha: %+v, cần 3 mẫu 4 biến thể", p.PreviewCounts)
	}
	both := e.mustCampaign(byCategories("Áo và sơ mi", 20, root, child))
	if p := e.mustPreview(both); p.Models != 3 || p.Variants != 4 {
		t.Fatalf("chọn cả cha lẫn con: %+v, cần 3 mẫu 4 biến thể", p.PreviewCounts)
	}
	if p := e.mustPreview(e.mustCampaign(byCategories("Sơ mi", 20, child))); p.Models != 2 {
		t.Fatalf("danh mục con: %+v, cần 2 mẫu", p.PreviewCounts)
	}
	got := e.getCampaign(c.ID)
	if !slices.Equal(got.TargetIDs, []uuid.UUID{root}) || len(got.CoverIDs) != 3 || !slices.Contains(got.CoverIDs, grand) {
		t.Fatalf("đích %v, phạm vi %v", got.TargetIDs, got.CoverIDs)
	}
	e.checkModelCounts(map[uuid.UUID]int{root: 3, child: 2, grand: 1, other: 1})
	e.enable(c) // số lúc bật tính lại cũng gồm danh mục con
}

// checkModelCounts kiểm số mẫu của từng danh mục ở ô chọn đích và ở đích của chiến dịch đang sửa.
func (e *env) checkModelCounts(want map[uuid.UUID]int) {
	e.t.Helper()
	ids := make([]uuid.UUID, 0, len(want))
	for id := range want {
		ids = append(ids, id)
	}
	if err := e.app(func(tx pgx.Tx) error {
		list, _, err := promotion.ListCampaignTargets(e.t.Context(), tx, e.shop.Seller, "category", "", nil, 100)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		byIDs, err := promotion.CampaignTargetsByIDs(e.t.Context(), tx, e.shop.Seller, promotion.ScopeCategories, ids)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(list) != len(want) || len(byIDs) != len(want) {
			e.t.Fatalf("số danh mục: %d và %d, cần %d", len(list), len(byIDs), len(want))
		}
		for _, c := range append(list, byIDs...) {
			if *c.ModelCount != want[c.ID] {
				e.t.Fatalf("%s: %d mẫu, cần %d", c.Name, *c.ModelCount, want[c.ID])
			}
		}
		return nil
	}); err != nil {
		e.t.Fatal(err)
	}
}

// Báo trùng: chỉ đếm mẫu nằm trong chiến dịch khác đã bật và chồng giờ (kể cả đã hẹn giờ), mỗi mẫu một lần; nháp, khác
// giờ, và chính nó không tính. Số trùng đổi sau khi xem trước không làm bản xem trước mất hiệu lực.
func TestPreview_Overlap(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	root := e.category("ao")
	child := e.subCategory("ao-so-mi", root, 2)
	inChild, _ := e.webProduct(child, 100000, 200000)
	e.webProduct(root, 100000)
	e.webProduct(uuid.Nil, 100000)

	c := e.mustCampaign(campaignInput("Cả shop"))
	if p := e.mustPreview(c); p.Models != 3 || p.Overlap != 0 {
		t.Fatalf("chưa có chiến dịch khác: %+v", p)
	}
	e.mustCampaign(byCategories("Nháp", 10, root))
	far := campaignInput("Tháng sau")
	far.StartsAt, far.EndsAt = c.EndsAt, c.EndsAt.Add(24*time.Hour) // nối đuôi, không chồng
	e.enable(e.mustCampaign(far))
	if p := e.mustPreview(c); p.Overlap != 0 {
		t.Fatalf("nháp và khác giờ: trùng %d, cần 0", p.Overlap)
	}
	later := byCategories("Áo ngày mai", 10, root)
	later.StartsAt = time.Now().Add(24 * time.Hour)
	e.enable(e.mustCampaign(later))
	seen := e.mustPreview(c)
	if seen.Overlap != 2 {
		t.Fatalf("đã hẹn giờ, danh mục cha: trùng %d, cần 2", seen.Overlap)
	}
	one := campaignInput("Một mẫu")
	one.Scope, one.TargetIDs = promotion.ScopeProducts, []uuid.UUID{inChild}
	e.enable(e.mustCampaign(one))
	if p := e.mustPreview(c); p.Overlap != 2 {
		t.Fatalf("mẫu ở hai chiến dịch khác: trùng %d, cần 2", p.Overlap)
	}
	if _, err := e.setState(c.ID, c.Revision, promotion.StateEnabled, seen.PreviewCounts); err != nil {
		t.Fatalf("số trùng đổi không được chặn bật: %v", err)
	}
	if p := e.mustPreview(e.getCampaign(c.ID)); p.Overlap != 2 {
		t.Fatalf("chính nó đang bật: trùng %d, cần 2", p.Overlap)
	}
}

// Đổi danh mục của mẫu hay đổi cha của danh mục khi chiến dịch đang chạy thì giá đổi theo ngay; danh mục con đã lưu trữ
// không nằm trong phạm vi.
func TestCampaign_MovedCategory(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	root, other := e.category("ao"), e.category("vay")
	child := e.subCategory("ao-so-mi", root, 2)
	p, v := e.webProduct(child, 100000)
	on := e.enable(e.mustCampaign(byCategories("Áo", 30, root)))
	price := func(cat uuid.UUID) int64 {
		return e.active([]promotion.VariantRef{{VariantID: v[0], ProductID: p, CategoryID: cat, ListPrice: 100000}}, time.Now())[v[0]].UnitPrice
	}
	if got := price(child); got != 70000 {
		t.Fatalf("mẫu ở danh mục con: %d, cần 70000", got)
	}
	if got := price(other); got != 0 {
		t.Fatalf("mẫu chuyển sang danh mục khác: %d, cần không giảm", got)
	}
	e.setParent(child, &other, 2)
	if got := price(child); got != 0 {
		t.Fatalf("danh mục con chuyển sang cha khác: %d, cần không giảm", got)
	}
	e.setParent(child, &root, 2)
	if got := price(child); got != 70000 {
		t.Fatalf("danh mục con chuyển về: %d, cần 70000", got)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE catalog.categories SET status = 'archived' WHERE id = $1`, child)
		return err //nolint:wrapcheck // test
	})
	if got := e.getCampaign(on.ID); !slices.Equal(got.CoverIDs, []uuid.UUID{root}) {
		t.Fatalf("danh mục con đã lưu trữ: phạm vi %v, cần chỉ %v", got.CoverIDs, root)
	}
}

// Nơi áp: không gửi → chỉ website; gửi all_orders thì giữ qua đọc lại và qua bật; giá trị lạ → ErrInvalidInput.
func TestCampaign_AppliesToDefault(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.webProduct(uuid.Nil, 100000)
	c := e.mustCampaign(campaignInput("Mặc định"))
	if got := e.getCampaign(c.ID); c.AppliesTo != promotion.AppliesWeb || got.AppliesTo != promotion.AppliesWeb {
		t.Fatalf("mặc định: %q, đọc lại %q", c.AppliesTo, got.AppliesTo)
	}
	in := campaignInput("Cả đơn nhân viên")
	in.AppliesTo = promotion.AppliesAllOrders
	ch, err := e.save(c.ID, c.Revision, in)
	if err != nil || ch.Before.AppliesTo != promotion.AppliesWeb || ch.After.AppliesTo != promotion.AppliesAllOrders {
		t.Fatalf("lưu: %+v %v", ch, err)
	}
	if on := e.enable(*ch.After); on.AppliesTo != promotion.AppliesAllOrders || on.AuditFields()["appliesTo"] != promotion.AppliesAllOrders {
		t.Fatalf("sau khi bật: %+v", on)
	}
	in.AppliesTo = "facebook"
	_, err = e.createCampaign(in)
	wantErr(t, "nơi áp lạ", err, promotion.ErrInvalidInput)
}
