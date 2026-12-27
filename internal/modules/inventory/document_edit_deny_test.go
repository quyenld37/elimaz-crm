package inventory

import (
	"errors"
	"testing"

	"github.com/google/uuid"
)

// Không cần database: từng việc bị cấm chặn đúng phần sửa của nó và chỉ phần đó (PQ-2). Phiếu gốc: hai mã a × 10 giá
// 100.000đ, b × 5 không giá.
func TestEditDeny_CheckEdit(t *testing.T) {
	t.Parallel()
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	cost := func(v int64) *int64 { return &v }
	old := []DocumentLine{{VariantID: a, Quantity: 10, UnitCost: cost(100_000)}, {VariantID: b, Quantity: 5}}
	same := []DocumentLine{{VariantID: b, Quantity: 5, KeepCost: true}, {VariantID: a, Quantity: 10, UnitCost: cost(100_000)}}
	edit := func(party, note string, lines ...DocumentLine) DocumentEdit {
		return DocumentEdit{Party: party, Note: note, Lines: lines}
	}
	other, supplier := edit(PartyOther, "cũ", old...), edit(PartySupplier, "cũ", old...)
	for _, k := range []struct {
		name        string
		deny        EditDeny
		hasSupplier bool
		before, in  DocumentEdit
		want        bool // bị chặn
	}{
		{"không cấm gì", EditDeny{}, false, other, edit(PartySupplier, "mới", DocumentLine{VariantID: c, Quantity: 1}), false},
		{"cấm sửa phiếu nhà cung cấp, phiếu khác", EditDeny{Supplier: true}, false, other, edit(PartyOther, "cũ", same...), false},
		{"cấm sửa phiếu nhà cung cấp, phiếu nhà cung cấp", EditDeny{Supplier: true}, false, supplier, edit(PartySupplier, "cũ", same...), true},
		{"phiếu cũ có nhà cung cấp mà party khác", EditDeny{Supplier: true}, true, other, edit(PartyOther, "cũ", same...), true},
		{"cấm sửa phiếu khác, phiếu nhà cung cấp", EditDeny{Other: true}, false, supplier, edit(PartySupplier, "cũ", same...), false},
		{"cấm sửa phiếu khác, phiếu khác", EditDeny{Other: true}, false, other, edit(PartyOther, "cũ", same...), true},
		{"đổi sang nhà cung cấp mà thiếu khóa phiếu nhà cung cấp", EditDeny{Supplier: true}, false, other, edit(PartySupplier, "cũ", same...), true},
		{"đổi khỏi nhà cung cấp mà thiếu khóa phiếu khác", EditDeny{Other: true}, false, supplier, edit(PartyOther, "cũ", same...), true},
		{"thiếu khóa thêm phiếu nhà cung cấp, đổi sang nhà cung cấp", EditDeny{NewSupplier: true}, false, other, edit(PartySupplier, "cũ", same...), true},
		{"thiếu khóa thêm phiếu nhà cung cấp, đã là phiếu nhà cung cấp", EditDeny{NewSupplier: true}, false, supplier, edit(PartySupplier, "mới", same...), false},
		{"thiếu khóa thêm phiếu nhà cung cấp, đổi khỏi nhà cung cấp", EditDeny{NewSupplier: true}, false, supplier, edit(PartyOther, "cũ", same...), false},
		{"cấm ghi chú, giữ ghi chú", EditDeny{Note: true}, false, other, edit(PartyOther, "cũ", old[0]), false},
		{"cấm ghi chú, đổi ghi chú", EditDeny{Note: true}, false, other, edit(PartyOther, "mới", same...), true},
		{"cấm đổi dòng, gửi lại như cũ", EditDeny{Lines: true}, false, other, edit(PartyOther, "mới", same...), false},
		{"cấm đổi dòng, bỏ dòng", EditDeny{Lines: true}, false, other, edit(PartyOther, "cũ", old[0]), false},
		{"cấm đổi dòng, đổi số lượng", EditDeny{Lines: true}, false, other, edit(PartyOther, "cũ", old[0], DocumentLine{VariantID: b, Quantity: 6}), true},
		{"cấm đổi dòng, đổi giá", EditDeny{Lines: true}, false, other, edit(PartyOther, "cũ", DocumentLine{VariantID: a, Quantity: 10, UnitCost: cost(1)}, old[1]), true},
		{"cấm đổi dòng, bỏ giá", EditDeny{Lines: true}, false, other, edit(PartyOther, "cũ", DocumentLine{VariantID: a, Quantity: 10}, old[1]), true},
		{"cấm đổi dòng, thêm dòng", EditDeny{Lines: true}, false, other, edit(PartyOther, "cũ", old[0], old[1], DocumentLine{VariantID: c, Quantity: 1}), true},
		{"không xem được giá, gửi đúng giá", EditDeny{Lines: true, HiddenCost: true}, false, other, edit(PartyOther, "cũ", old[0], same[0]), true},
		{"không xem được giá mà được đổi dòng", EditDeny{HiddenCost: true}, false, other, edit(PartyOther, "cũ", old...), false},
		{"cấm bỏ dòng, đổi dòng", EditDeny{RemoveLines: true}, false, other, edit(PartyOther, "cũ", old[0], DocumentLine{VariantID: b, Quantity: 6}), false},
		{"cấm bỏ dòng, thay mã", EditDeny{RemoveLines: true}, false, other, edit(PartyOther, "cũ", old[0], DocumentLine{VariantID: c, Quantity: 5}), true},
	} {
		err := k.deny.checkEdit(KindImport, k.hasSupplier, k.before, k.in)
		if (err != nil) != k.want || (err != nil && !errors.Is(err, ErrEditForbidden)) {
			t.Errorf("%s: lỗi %v, mong bị chặn: %v", k.name, err, k.want)
		}
	}
}

func TestIsSupplierDocument(t *testing.T) {
	t.Parallel()
	for _, k := range []struct {
		kind, party string
		hasSupplier bool
		want        bool
	}{
		{KindImport, PartySupplier, false, true},
		{KindExport, PartySupplier, false, true},
		{KindImport, PartyOther, true, true},
		{KindImport, PartyOther, false, false},
		{KindExport, "", false, false},
		{KindAdjust, PartySupplier, false, false},
		{KindDamage, PartySupplier, true, false},
	} {
		if got := IsSupplierDocument(k.kind, k.party, k.hasSupplier); got != k.want {
			t.Errorf("%s, %q, có nhà cung cấp %v: %v, mong %v", k.kind, k.party, k.hasSupplier, got, k.want)
		}
	}
}
