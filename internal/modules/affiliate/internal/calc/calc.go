// Package calc là phần tính thuần của module CTV (Task 286): hoa hồng một dòng đơn, phần phải đảo khi khách trả hàng,
// chọn quy tắc hoa hồng, thuế khấu trừ và quyết định chi của một CTV. Không database, không đồng hồ.
//
// Khi nào không dùng: tính tiền đơn hàng (order/pricing).
package calc

import (
	"bytes"
	"errors"
	"math/bits"
	"time"

	"github.com/google/uuid"
)

// maxMoney là số tiền lớn nhất hợp đồng API nhận (2^53 − 1).
const maxMoney = 1<<53 - 1

const basisPoints = 10000

// ErrAmountOverflow báo số tiền âm, mẫu số sai hay kết quả vượt 2^53 − 1.
var ErrAmountOverflow = errors.New("affiliate: số tiền ngoài khoảng")

// MulDivRound là a × b / d làm tròn nửa lên tới đồng, tích 128 bit; a, b ≥ 0, d > 0.
func MulDivRound(a, b, d int64) (int64, error) {
	q, r, err := mulDiv(a, b, d)
	if err != nil {
		return 0, err
	}
	if r >= uint64(d)-r { //nolint:gosec // G115: d > 0 (mulDiv đã kiểm)
		q++
	}
	if q > maxMoney {
		return 0, ErrAmountOverflow
	}
	return int64(q), nil
}

func mulDiv(a, b, d int64) (q, r uint64, err error) {
	if a < 0 || b < 0 || d <= 0 {
		return 0, 0, ErrAmountOverflow
	}
	hi, lo := bits.Mul64(uint64(a), uint64(b))
	if hi >= uint64(d) {
		return 0, 0, ErrAmountOverflow
	}
	q, r = bits.Div64(hi, lo, uint64(d))
	if q > maxMoney {
		return 0, 0, ErrAmountOverflow
	}
	return q, r, nil
}

// Commission là hoa hồng của doanh thu eligible với tỷ lệ rateBP phần vạn, làm tròn nửa lên.
func Commission(eligible int64, rateBP int) (int64, error) {
	return MulDivRound(eligible, int64(rateBP), basisPoints)
}

// CumulativeReversal là tổng phải đảo khi khách đã trả returned trong quantity chiếc của dòng có hoa hồng amount. Tính
// lũy kế nên trả đủ thì đảo đúng bằng amount.
func CumulativeReversal(amount int64, returned, quantity int) (int64, error) {
	return MulDivRound(amount, int64(min(returned, quantity)), int64(quantity))
}

// Phạm vi của quy tắc, từ riêng tới chung.
const (
	ScopeAffiliate = "affiliate"
	ScopeProduct   = "product"
	ScopeTier      = "tier"
	ScopeDefault   = "default"
)

// Rule là một quy tắc đã duyệt.
type Rule struct {
	ID                                 uuid.UUID
	Scope                              string
	AffiliateID, ProductID, CategoryID *uuid.UUID
	Tier                               string
	RateBP                             int
	ValidFrom                          time.Time
	ValidTo                            *time.Time
}

// Target là dòng đơn cần chọn quy tắc.
type Target struct {
	AffiliateID, ProductID uuid.UUID
	CategoryID             *uuid.UUID
	Tier                   string
	At                     time.Time
}

// PickRule chọn quy tắc hiệu lực tại t.At (ValidFrom ≤ At < ValidTo): riêng CTV → sản phẩm/danh mục → nhóm → mặc định;
// trong cùng phạm vi, quy tắc hẹp hơn thắng (sản phẩm trước danh mục trước tất cả; có nhóm trước không nhóm), rồi quy
// tắc bắt đầu muộn hơn, rồi ID lớn hơn (kết quả luôn xác định).
func PickRule(rules []Rule, t Target) (Rule, bool) {
	var best Rule
	found := false
	for _, r := range rules {
		if r.matches(t) && (!found || r.beats(best)) {
			best, found = r, true
		}
	}
	return best, found
}

func (r Rule) matches(t Target) bool {
	return !t.At.Before(r.ValidFrom) && (r.ValidTo == nil || t.At.Before(*r.ValidTo)) &&
		(r.AffiliateID == nil || *r.AffiliateID == t.AffiliateID) &&
		(r.ProductID == nil || *r.ProductID == t.ProductID) &&
		(r.CategoryID == nil || (t.CategoryID != nil && *r.CategoryID == *t.CategoryID)) &&
		(r.Tier == "" || r.Tier == t.Tier)
}

// rank: số lớn hơn là hẹp hơn.
func (r Rule) rank() int {
	n := map[string]int{ScopeAffiliate: 30, ScopeProduct: 20, ScopeTier: 10}[r.Scope]
	if r.ProductID != nil {
		n += 4
	}
	if r.CategoryID != nil {
		n += 2
	}
	if r.Tier != "" {
		n++
	}
	return n
}

func (r Rule) beats(o Rule) bool {
	if a, b := r.rank(), o.rank(); a != b {
		return a > b
	}
	if !r.ValidFrom.Equal(o.ValidFrom) {
		return r.ValidFrom.After(o.ValidFrom)
	}
	return bytes.Compare(r.ID[:], o.ID[:]) > 0
}

// TaxPolicy là chính sách khấu trừ thuế khi chi: RateBP phần vạn trên cả khoản khi khoản từ Threshold đồng trở lên.
// ConfirmedAt rỗng: chưa được xác nhận với kế toán, chưa chi thật được.
type TaxPolicy struct {
	RateBP      int        `json:"rateBp"`
	Threshold   int64      `json:"threshold"`
	ConfirmedAt *time.Time `json:"confirmedAt"`
}

// Tax là thuế khấu trừ của khoản gross, làm tròn xuống; commitment: CTV có bản cam kết thu nhập → 0.
func Tax(gross int64, p TaxPolicy, commitment bool) (int64, error) {
	if commitment || gross < p.Threshold || gross <= 0 {
		return 0, nil
	}
	q, _, err := mulDiv(gross, int64(p.RateBP), basisPoints)
	return int64(q), err //nolint:gosec // G115: ≤ 2^53
}

// Lý do một CTV chưa có khoản chi trong kỳ.
const (
	CarryBelowThreshold  = "below_threshold"
	CarryNegativeBalance = "negative_balance"
	CarryZero            = "zero"
)

// CarryReason là lý do dồn sum sang kỳ sau; rỗng: đủ để chi.
func CarryReason(sum, threshold int64) string {
	switch {
	case sum < 0:
		return CarryNegativeBalance
	case sum == 0:
		return CarryZero
	case sum < threshold:
		return CarryBelowThreshold
	}
	return ""
}
