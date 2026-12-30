package catalog

import (
	"testing"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/article"
)

// Không cần database: người thiếu catalog.status hay catalog.update gửi lại đúng giá trị đang lưu thì qua, đổi thì bị chặn
// (PQ-2); thiếu cả hai thì không sửa được gì.
func TestProductPatch_Forbidden(t *testing.T) {
	t.Parallel()
	mm := func(v int) *int { return &v }
	saved := func() Product {
		return Product{
			Name: "Váy hoa", Description: "Vải lụa", Status: StatusActive, Measure: MeasureMm{Length: mm(725)},
			Article: []article.Block{{Type: "paragraph", Text: "Mẫu mới"}},
		}
	}
	noFields, noStatus := ProductPatch{KeepFields: true}, ProductPatch{KeepStatus: true}
	for _, c := range []struct {
		name             string
		change           func(*Product)
		fields, statuses bool // bị chặn khi thiếu catalog.update, khi thiếu catalog.status
	}{
		{"không đổi gì", func(*Product) {}, false, false},
		{"trạng thái", func(p *Product) { p.Status = StatusDiscontinued }, false, true},
		{"tên", func(p *Product) { p.Name = "Váy xanh" }, true, false},
		{"mô tả", func(p *Product) { p.Description = "" }, true, false},
		{"số đo", func(p *Product) { p.Measure = MeasureMm{Length: mm(730)} }, true, false},
		{"bỏ số đo", func(p *Product) { p.Measure = MeasureMm{} }, true, false},
		{"đơn vị tính", func(p *Product) { p.Unit = "Bộ" }, true, false},
		{"bài viết", func(p *Product) { p.Article = nil }, true, false},
		{"tên và trạng thái", func(p *Product) { p.Name, p.Status = "Váy xanh", StatusDraft }, true, true},
	} {
		after := saved()
		c.change(&after)
		if got := noFields.forbidden(saved(), after); got != c.fields {
			t.Errorf("%s, thiếu catalog.update: chặn %v, mong %v", c.name, got, c.fields)
		}
		if got := noStatus.forbidden(saved(), after); got != c.statuses {
			t.Errorf("%s, thiếu catalog.status: chặn %v, mong %v", c.name, got, c.statuses)
		}
		if (ProductPatch{}).forbidden(saved(), after) {
			t.Errorf("%s: đủ khóa mà bị chặn", c.name)
		}
	}
	if !(ProductPatch{KeepStatus: true, KeepFields: true}).forbidden(saved(), saved()) {
		t.Error("thiếu cả hai khóa mà được ghi")
	}
	if noFields.forbidden(Product{}, Product{Article: []article.Block{}}) {
		t.Error("bài viết rỗng ở hai dạng bị tính là đổi")
	}
}
