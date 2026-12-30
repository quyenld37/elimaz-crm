package invoice

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"
)

// Phần khách đã nhận của đơn giao một phần: trừ số lượng theo dòng đơn, tiền dòng theo tỷ lệ, dòng hết thì bỏ.
func TestDeliveredItems(t *testing.T) {
	t.Parallel()
	a, b := vid(1), vid(2)
	items := []orderItem{
		{ID: a, VariantID: a, Name: "A", Qty: 3, UnitPrice: 100_000, NetAmount: 250_000},
		{ID: b, VariantID: b, Name: "B", Qty: 1, UnitPrice: 50_000, NetAmount: 50_000},
	}
	type kept struct {
		id  uuid.UUID
		qty int32
		net int64
	}
	cases := []struct {
		name        string
		undelivered map[uuid.UUID]int32
		want        []kept
	}{
		{"giao đủ", nil, []kept{{a, 3, 250_000}, {b, 1, 50_000}}},
		{"không nhận 1 trong 3: phần lẻ ở lại phần đã nhận", map[uuid.UUID]int32{a: 1}, []kept{{a, 2, 166_667}, {b, 1, 50_000}}},
		{"không nhận 2 trong 3", map[uuid.UUID]int32{a: 2}, []kept{{a, 1, 83_334}, {b, 1, 50_000}}},
		{"không nhận cả dòng: bỏ dòng", map[uuid.UUID]int32{b: 1}, []kept{{a, 3, 250_000}}},
		{"không nhận gì cả", map[uuid.UUID]int32{a: 3, b: 1}, []kept{}},
		{"số không nhận quá số mua: coi như cả dòng", map[uuid.UUID]int32{a: 9}, []kept{{b, 1, 50_000}}},
		{"số âm, dòng lạ: bỏ qua", map[uuid.UUID]int32{a: -2, vid(9): 5}, []kept{{a, 3, 250_000}, {b, 1, 50_000}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			got := []kept{}
			for _, it := range deliveredItems(items, c.undelivered) {
				got = append(got, kept{it.ID, it.Qty, it.NetAmount})
			}
			if !slices.Equal(got, c.want) {
				t.Errorf("còn lại %v, muốn %v", got, c.want)
			}
		})
	}
	if items[0].Qty != 3 || items[0].NetAmount != 250_000 {
		t.Error("deliveredItems sửa dòng đơn của bên gọi")
	}
}

// Quy luật: với mọi đơn và mọi số không nhận, mỗi dòng còn lại có số lượng = số mua − số không nhận (> 0), tiền trong
// [0, tiền dòng], và tiền giữ lại cộng phần của số không nhận (chia tỷ lệ, làm tròn xuống) bằng đúng tiền dòng; dòng không
// còn chiếc nào thì vắng mặt; hóa đơn dựng từ phần còn lại vẫn có tổng dòng bằng tổng hóa đơn.
func TestDeliveredItems_KeepsTotals(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		o, s, _ := drawOrder(rt)
		undelivered := map[uuid.UUID]int32{}
		for i := range o.Items {
			o.Items[i].ID = o.Items[i].VariantID
			undelivered[o.Items[i].ID] = rapid.Int32Range(0, o.Items[i].Qty).Draw(rt, "miss")
		}
		got := deliveredItems(o.Items, undelivered)
		left := map[uuid.UUID]orderItem{}
		for _, it := range got {
			left[it.ID] = it
		}
		for _, it := range o.Items {
			miss := undelivered[it.ID]
			k, ok := left[it.ID]
			if miss == it.Qty {
				if ok {
					rt.Fatalf("dòng không còn chiếc nào vẫn có mặt: %+v", k)
				}
				continue
			}
			if !ok || k.Qty != it.Qty-miss || k.NetAmount < 0 || k.NetAmount > it.NetAmount ||
				k.NetAmount+mulDiv(it.NetAmount, int64(miss), int64(it.Qty)) != it.NetAmount {
				rt.Fatalf("dòng %+v không nhận %d: còn %+v", it, miss, k)
			}
		}
		o.Items = got
		if b := build(o, s, nil, nil); lineSum(b) != b.Total {
			rt.Fatalf("tổng dòng %d khác tổng hóa đơn %d", lineSum(b), b.Total)
		}
	})
}
