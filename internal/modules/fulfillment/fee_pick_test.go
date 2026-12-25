package fulfillment_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// feeDay là ngày thử (theo lịch, giờ Việt Nam).
func feeDay(d int) time.Time { return time.Date(2026, 12, d, 0, 0, 0, 0, time.UTC) }

// feeRule: dòng đang bật từ 01/12, không điều kiện, phí 30.000đ, ưu tiên 10; edit sửa tiếp.
func feeRule(name string, edit func(*fulfillment.FeeRule)) fulfillment.FeeRule {
	r := fulfillment.FeeRule{ID: uuid.New(), Version: 1, CreatedAt: feeDay(1)}
	r.FeeRuleInput = fulfillment.FeeRuleInput{Name: name, Priority: 10, Active: true, StartsOn: feeDay(1), Fee: 30000}
	if edit != nil {
		edit(&r)
	}
	return r
}

func TestPickFee(t *testing.T) {
	t.Parallel()
	type rule = fulfillment.FeeRule
	freeFrom500 := feeRule("Miễn phí từ 500k", func(r *rule) { r.Priority, r.Fee, r.ValueFrom = 1, 0, ptr(int64(500000)) })
	flat := feeRule("Đồng giá", nil)
	in := fulfillment.FeeInput{Subtotal: 200000, Quantity: 2, WeightGrams: 600, ProvinceCode: "01", WardCode: "00004", Day: feeDay(25)}
	with := func(edit func(*fulfillment.FeeInput)) fulfillment.FeeInput { v := in; edit(&v); return v }
	one := func(edit func(*rule)) []rule { return []rule{feeRule("A", edit)} }
	for _, c := range []struct {
		name  string
		rules []rule
		in    fulfillment.FeeInput
		want  string // tên dòng được chọn; rỗng: không dòng nào
		fee   int64
	}{
		{"499.999đ chưa miễn phí", []rule{freeFrom500, flat}, with(func(i *fulfillment.FeeInput) { i.Subtotal = 499999 }), "Đồng giá", 30000},
		{"500.000đ miễn phí", []rule{freeFrom500, flat}, with(func(i *fulfillment.FeeInput) { i.Subtotal = 500000 }), "Miễn phí từ 500k", 0},
		{"số ưu tiên nhỏ đứng trước", []rule{feeRule("30", func(r *rule) { r.Priority = 30 }), feeRule("2", func(r *rule) { r.Priority, r.Fee = 2, 15000 })}, in, "2", 15000},
		{"hết hạn hôm qua", one(func(r *rule) { r.EndsOn = ptr(feeDay(24)) }), in, "", 0},
		{"hết hạn hôm nay còn dùng", one(func(r *rule) { r.EndsOn = ptr(feeDay(25)) }), in, "A", 30000},
		{"bắt đầu hôm nay", one(func(r *rule) { r.StartsOn = feeDay(25) }), in, "A", 30000},
		{"bắt đầu ngày mai", one(func(r *rule) { r.StartsOn = feeDay(26) }), in, "", 0},
		{"đang tắt", one(func(r *rule) { r.Active = false }), in, "", 0},
		{"tỉnh không khớp", one(func(r *rule) { r.ProvinceCodes = []string{"79"} }), in, "", 0},
		{"một trong nhiều tỉnh khớp", one(func(r *rule) { r.ProvinceCodes = []string{"79", "01"} }), in, "A", 30000},
		{"xã khớp", one(func(r *rule) { r.WardCodes = []string{"00004"} }), in, "A", 30000},
		{"xã không khớp", one(func(r *rule) { r.WardCodes = []string{"00008"} }), in, "", 0},
		{"tỉnh không khớp nhưng xã khớp", one(func(r *rule) { r.ProvinceCodes, r.WardCodes = []string{"79"}, []string{"00004"} }), in, "A", 30000},
		{"tỉnh khớp, xã của tỉnh khác", one(func(r *rule) { r.ProvinceCodes, r.WardCodes = []string{"01"}, []string{"26734"} }), in, "A", 30000},
		{"cả tỉnh và xã không khớp", one(func(r *rule) { r.ProvinceCodes, r.WardCodes = []string{"79"}, []string{"26734"} }), in, "", 0},
		{"có điều kiện tỉnh mà chưa chọn tỉnh", one(func(r *rule) { r.ProvinceCodes = []string{"01"} }), with(func(i *fulfillment.FeeInput) { i.ProvinceCode = "" }), "", 0},
		{"giá trị đúng cận Đến", one(func(r *rule) { r.ValueTo = ptr(int64(200000)) }), in, "A", 30000},
		{"giá trị quá cận Đến", one(func(r *rule) { r.ValueTo = ptr(int64(199999)) }), in, "", 0},
		{"số lượng đúng hai cận", one(func(r *rule) { r.QtyFrom, r.QtyTo = ptr(int32(2)), ptr(int32(2)) }), in, "A", 30000},
		{"số lượng quá cận", one(func(r *rule) { r.QtyTo = ptr(int32(1)) }), in, "", 0},
		{"khối lượng đúng hai cận", one(func(r *rule) { r.WeightFrom, r.WeightTo = ptr(int32(600)), ptr(int32(600)) }), in, "A", 30000},
		{"khối lượng chưa tới", one(func(r *rule) { r.WeightFrom = ptr(int32(601)) }), in, "", 0},
	} {
		got := fulfillment.PickFee(c.rules, c.in)
		if got.RuleName != c.want || got.Fee != c.fee || !got.HasRules || (got.RuleID != nil) != (c.want != "") {
			t.Errorf("%s: có %+v, mong dòng %q phí %d", c.name, got, c.want, c.fee)
		}
	}
	if got := fulfillment.PickFee(nil, in); got.HasRules || got.RuleID != nil || got.Fee != 0 {
		t.Errorf("chưa có dòng nào: %+v", got)
	}
}

// Bằng ưu tiên: dòng tạo sau thắng; trùng cả giờ tạo thì mã lớn hơn thắng. Mọi thứ tự đầu vào ra cùng một dòng.
func TestPickFee_TieIsStable(t *testing.T) {
	t.Parallel()
	id := func(b byte) uuid.UUID { return uuid.UUID{0: b} }
	mk := func(name string, b byte, created time.Time, fee int64) fulfillment.FeeRule {
		return feeRule(name, func(r *fulfillment.FeeRule) { r.ID, r.CreatedAt, r.Fee = id(b), created, fee })
	}
	in := fulfillment.FeeInput{Subtotal: 1, Quantity: 1, WeightGrams: 1, Day: feeDay(25)}
	old, late := mk("cũ", 9, feeDay(2), 10000), mk("mới", 1, feeDay(3), 20000)
	sameSmall, sameBig := mk("trùng giờ, mã nhỏ", 1, feeDay(4), 30000), mk("trùng giờ, mã lớn", 2, feeDay(4), 40000)
	for _, c := range []struct {
		rules []fulfillment.FeeRule
		want  string
	}{
		{[]fulfillment.FeeRule{old, late}, "mới"},
		{[]fulfillment.FeeRule{old, sameSmall, late, sameBig}, "trùng giờ, mã lớn"},
	} {
		for range len(c.rules) {
			c.rules = append(c.rules[1:len(c.rules):len(c.rules)], c.rules[0])
			back := slices.Clone(c.rules)
			slices.Reverse(back)
			for _, rs := range [][]fulfillment.FeeRule{c.rules, back} {
				if got := fulfillment.PickFee(rs, in); got.RuleName != c.want {
					t.Errorf("mong %q, có %q", c.want, got.RuleName)
				}
			}
		}
	}
}

// Dòng phải thỏa mọi điều kiện đã nhập: sai đúng một điều kiện là không lấy.
func TestPickFee_AllConditions(t *testing.T) {
	t.Parallel()
	rules := []fulfillment.FeeRule{feeRule("đủ", func(r *fulfillment.FeeRule) {
		r.ValueFrom, r.ValueTo = ptr(int64(100000)), ptr(int64(300000))
		r.QtyFrom, r.QtyTo = ptr(int32(2)), ptr(int32(3))
		r.WeightFrom, r.WeightTo = ptr(int32(500)), ptr(int32(700))
		r.ProvinceCodes, r.WardCodes = []string{"01"}, []string{"00004"}
	})}
	good := fulfillment.FeeInput{Subtotal: 200000, Quantity: 2, WeightGrams: 600, ProvinceCode: "01", WardCode: "00004", Day: feeDay(25)}
	if got := fulfillment.PickFee(rules, good); got.RuleName != "đủ" {
		t.Fatalf("đúng hết mà không lấy: %+v", got)
	}
	for name, edit := range map[string]func(*fulfillment.FeeInput){
		"giá trị":    func(i *fulfillment.FeeInput) { i.Subtotal = 99999 },
		"số lượng":   func(i *fulfillment.FeeInput) { i.Quantity = 4 },
		"khối lượng": func(i *fulfillment.FeeInput) { i.WeightGrams = 701 },
		"địa chỉ":    func(i *fulfillment.FeeInput) { i.ProvinceCode, i.WardCode = "79", "26734" },
		"ngày":       func(i *fulfillment.FeeInput) { i.Day = feeDay(1).AddDate(0, 0, -1) },
	} {
		in := good
		edit(&in)
		if got := fulfillment.PickFee(rules, in); got.RuleID != nil || got.Fee != 0 || !got.HasRules {
			t.Errorf("sai %s mà vẫn lấy: %+v", name, got)
		}
	}
}

// Ngày so theo giờ Việt Nam: 23:59 ngày 24 và 00:00 ngày 25 (17:00 UTC ngày 24) là hai ngày khác nhau.
func TestPickFee_VietnamDay(t *testing.T) {
	t.Parallel()
	rules := []fulfillment.FeeRule{feeRule("từ 25", func(r *fulfillment.FeeRule) { r.StartsOn, r.EndsOn = feeDay(25), ptr(feeDay(25)) })}
	for at, want := range map[string]bool{
		"2026-12-24T16:59:59Z": false, "2026-12-24T17:00:00Z": true, "2026-12-25T16:59:59Z": true, "2026-12-25T17:00:00Z": false,
	} {
		now, err := time.Parse(time.RFC3339, at)
		if err != nil {
			t.Fatal(err)
		}
		if got := fulfillment.PickFee(rules, fulfillment.FeeInput{Day: fulfillment.FeeDay(now)}); (got.RuleID != nil) != want {
			t.Errorf("%s: %+v, mong lấy %v", at, got, want)
		}
	}
}

// Cộng số lượng, khối lượng: món chưa có cân nặng lấy mặc định; số lớn nhất hợp lệ không tràn; ngoài khoảng, món lạ → lỗi.
func TestFeeTotals(t *testing.T) {
	t.Parallel()
	a, b := uuid.New(), uuid.New()
	line := func(id uuid.UUID, qty int32) fulfillment.FeeLine { return fulfillment.FeeLine{VariantID: id, Qty: qty} }
	grams := map[uuid.UUID]int{a: 450, b: 0} // b: có trong shop, chưa nhập cân nặng
	if q, w, err := fulfillment.FeeTotals([]fulfillment.FeeLine{line(a, 2), line(b, 3), line(a, 1)}, grams, 300); err != nil || q != 6 || w != 3*450+3*300 {
		t.Errorf("cộng: %d món, %d g, %v", q, w, err)
	}
	full := slices.Repeat([]fulfillment.FeeLine{line(b, 10000)}, 100)
	if q, w, err := fulfillment.FeeTotals(full, grams, 1<<31-1); err != nil || q != 1000000 || w != 1000000*(1<<31-1) {
		t.Errorf("số lớn nhất: %d món, %d g, %v", q, w, err)
	}
	for name, lines := range map[string][]fulfillment.FeeLine{
		"không món": nil, "101 dòng": append(slices.Clone(full), line(b, 1)), "số lượng 0": {line(a, 0)},
		"số lượng âm": {line(a, -1)}, "số lượng 10001": {line(a, 10001)},
	} {
		if _, _, err := fulfillment.FeeTotals(lines, grams, 300); !errors.Is(err, fulfillment.ErrFeeLinesInvalid) {
			t.Errorf("%s: mong ErrFeeLinesInvalid, có %v", name, err)
		}
	}
	if _, _, err := fulfillment.FeeTotals([]fulfillment.FeeLine{line(a, 1), line(uuid.New(), 1)}, grams, 300); !errors.Is(err, fulfillment.ErrVariantNotFound) {
		t.Errorf("món lạ: %v", err)
	}
}
