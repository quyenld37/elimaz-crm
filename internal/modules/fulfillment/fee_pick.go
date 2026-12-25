package fulfillment

import (
	"bytes"
	"cmp"
	"context"
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

// Trần số dòng món và số lượng mỗi dòng của một lần hỏi phí, như lúc tạo đơn.
const (
	maxFeeLines = 100
	maxFeeQty   = 10000
)

// FeeInput là đơn cần tìm mức phí. Subtotal là tiền hàng sau giảm từng dòng, trước giảm cả đơn và mã giảm giá. Day chỉ
// xét ngày lịch theo múi giờ của chính nó: bên gọi đưa ngày Việt Nam (FeeDay).
type FeeInput struct {
	Subtotal               int64
	Quantity, WeightGrams  int
	ProvinceCode, WardCode string
	Day                    time.Time
}

// FeePick là mức phí gợi ý. HasRules = false: shop chưa có dòng nào. HasRules = true mà RuleID nil: có dòng nhưng không
// dòng nào hợp đơn, phí 0.
type FeePick struct {
	RuleID   *uuid.UUID
	RuleName string
	Fee      int64
	HasRules bool
}

// FeeDay là ngày Việt Nam của thời điểm now, cho FeeInput.Day.
func FeeDay(now time.Time) time.Time { return now.In(vietnam) }

// PickFee chọn mức phí cho đơn in: dòng đang bật, trong hạn (tính cả hai ngày), thỏa mọi loại điều kiện đã nhập: giá trị,
// số lượng, khối lượng (cận Từ, Đến tính cả), địa chỉ (matchesAddress). Số ưu tiên nhỏ đứng trước; bằng nhau thì dòng tạo sau, trùng cả giờ tạo thì mã lớn hơn. Hàm thuần, kết quả
// không phụ thuộc thứ tự rules.
func PickFee(rules []FeeRule, in FeeInput) FeePick {
	var best *FeeRule
	for i := range rules {
		if r := &rules[i]; r.matches(in) && (best == nil || compareFeeRules(r, best) < 0) {
			best = r
		}
	}
	if best == nil {
		return FeePick{HasRules: len(rules) > 0}
	}
	id := best.ID
	return FeePick{RuleID: &id, RuleName: best.Name, Fee: best.Fee, HasRules: true}
}

// compareFeeRules < 0 khi a được chọn trước b (cùng thứ tự với câu ListFeeRules).
func compareFeeRules(a, b *FeeRule) int {
	return cmp.Or(
		cmp.Compare(a.Priority, b.Priority),
		b.CreatedAt.Compare(a.CreatedAt),
		bytes.Compare(b.ID[:], a.ID[:]),
	)
}

func (r *FeeRule) matches(in FeeInput) bool {
	day := civilDay(in.Day)
	return r.Active && civilDay(r.StartsOn) <= day && (r.EndsOn == nil || day <= civilDay(*r.EndsOn)) &&
		within(in.Subtotal, r.ValueFrom, r.ValueTo) &&
		within(int64(in.Quantity), r.QtyFrom, r.QtyTo) &&
		within(int64(in.WeightGrams), r.WeightFrom, r.WeightTo) &&
		r.matchesAddress(in.ProvinceCode, in.WardCode)
}

// matchesAddress: tỉnh và xã là một điều kiện "địa chỉ", mỗi mục là cả một tỉnh hoặc một xã; khớp một mục là đủ. Không có
// mục nào thì không đặt điều kiện.
func (r *FeeRule) matchesAddress(province, ward string) bool {
	return len(r.ProvinceCodes)+len(r.WardCodes) == 0 ||
		slices.Contains(r.ProvinceCodes, province) || slices.Contains(r.WardCodes, ward)
}

// within: from ≤ v ≤ to; cận nil là không giới hạn.
func within[T int32 | int64](v int64, from, to *T) bool {
	return (from == nil || int64(*from) <= v) && (to == nil || v <= int64(*to))
}

// civilDay đổi t thành số yyyymmdd theo múi giờ của t, để so ngày lịch.
func civilDay(t time.Time) int {
	y, m, d := t.Date()
	return y*10000 + int(m)*100 + d
}

// FeeLine là một món của đơn đang lên.
type FeeLine struct {
	VariantID uuid.UUID
	Qty       int32
}

// FeeRequest là đơn đang lên cần gợi ý phí; ProvinceCode, WardCode rỗng khi chưa chọn địa chỉ.
type FeeRequest struct {
	Lines                  []FeeLine
	Subtotal               int64
	ProvinceCode, WardCode string
}

// FeeTotals cộng số lượng và khối lượng (gam) của lines. grams có mọi biến thể tìm thấy trong shop, giá trị ≤ 0 là chưa
// nhập cân nặng và lấy defaultGrams. Biến thể không có trong grams → ErrVariantNotFound; số dòng, số lượng ngoài khoảng →
// ErrFeeLinesInvalid. Các trần giữ tổng dưới 2^53, không tràn.
func FeeTotals(lines []FeeLine, grams map[uuid.UUID]int, defaultGrams int) (qty, weight int, err error) {
	if len(lines) == 0 || len(lines) > maxFeeLines {
		return 0, 0, fmt.Errorf("%w: %d dòng", ErrFeeLinesInvalid, len(lines))
	}
	for i, l := range lines {
		if l.Qty < 1 || l.Qty > maxFeeQty {
			return 0, 0, fmt.Errorf("%w: dòng %d", ErrFeeLinesInvalid, i+1)
		}
		g, ok := grams[l.VariantID]
		if !ok {
			return 0, 0, fmt.Errorf("%w: dòng %d", ErrVariantNotFound, i+1)
		}
		if g <= 0 {
			g = defaultGrams
		}
		qty += int(l.Qty)
		weight += int(l.Qty) * min(g, math.MaxInt32)
	}
	return qty, weight, nil
}

// PickShippingFee gợi ý phí ship cho đơn đang lên của người bán sellerID trong tx (chỉ đọc): cân nặng lấy từ biến thể
// (catalog.variants_v), chưa nhập thì lấy DefaultWeightGramsPerItem của cài đặt vận chuyển; ngày là ngày Việt Nam của now.
// Lỗi như FeeTotals; biến thể của người bán khác tính là không có.
func PickShippingFee(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, in FeeRequest, now time.Time) (FeePick, error) {
	ids := make([]uuid.UUID, len(in.Lines))
	for i, l := range in.Lines {
		ids[i] = l.VariantID
	}
	rows, err := store.New(tx).VariantWeights(ctx, store.VariantWeightsParams{SellerID: sellerID, VariantIds: ids})
	if err != nil {
		return FeePick{}, fmt.Errorf("đọc cân nặng biến thể: %w", err)
	}
	grams := make(map[uuid.UUID]int, len(rows))
	for _, r := range rows {
		grams[r.VariantID] = int(r.WeightGrams.Int32) // NULL → 0: chưa nhập
	}
	st, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return FeePick{}, err
	}
	qty, weight, err := FeeTotals(in.Lines, grams, st.DefaultWeightGramsPerItem)
	if err != nil {
		return FeePick{}, err
	}
	rules, err := ListFeeRules(ctx, tx)
	if err != nil {
		return FeePick{}, err
	}
	return PickFee(rules, FeeInput{
		Subtotal: in.Subtotal, Quantity: qty, WeightGrams: weight, ProvinceCode: in.ProvinceCode, WardCode: in.WardCode,
		Day: FeeDay(now),
	}), nil
}
