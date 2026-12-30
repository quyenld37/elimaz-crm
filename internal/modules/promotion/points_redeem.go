package promotion

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Tiêu điểm trong đơn (plan tich-diem-may-chu, TD-5). Module order gọi các hàm ở đây trong transaction ghi đơn, sau khi đã
// khóa (hay vừa chèn) đơn: ADR-46 đơn nhóm 7 → mã giảm giá, đợt flash sale rồi số dư điểm nhóm 10 → tồn nhóm 11.
// Dòng sổ có order_id lấy FOR KEY SHARE dòng đơn qua khóa ngoại, nên đường nào ghi điểm theo đơn cũng phải giữ đơn trước
// point_accounts; giữ số dư rồi mới chạm đơn là deadlock với các hàm ở đây.

// MaxRedeemPoints là số điểm nhiều nhất một đơn được gửi lên (PointsRedeemed của hợp đồng API).
const MaxRedeemPoints = 10_000_000

// RedeemInput đặt số điểm tiêu của đơn OrderID về đúng Points (0: bỏ tiêu điểm). GoodsAfterDiscounts là tiền hàng sau giảm
// dòng, chiết khấu và mã giảm giá. KeepDiscount khác 0: số điểm không đổi so với lần lưu trước, đơn giữ đúng tiền giảm đó
// dù cài đặt đã đổi, chỉ kiểm lại trần; bên gọi chỉ gọi khi tiền hàng giảm (thêm món thì không kiểm).
type RedeemInput struct {
	OrderID, CustomerID uuid.UUID
	Points              int
	GoodsAfterDiscounts int64
	KeepDiscount        int64
}

// SetOrderRedeem đặt số điểm tiêu của đơn về in.Points và trả tiền giảm. Tính lại từ sổ điểm rồi chỉ ghi phần chênh, nên
// gọi lại không trừ hai lần: thiếu thì trừ thêm (hồ sơ của đơn trước, rồi các hồ sơ cùng khách), thừa thì trả về đúng hồ sơ
// đã bị trừ, hồ sơ bị trừ sau cùng trả trước.
//
// Points > 0 phải qua luật tiêu điểm: chương trình bật (ErrPointsDisabled), đủ mức tối thiểu (ErrPointsBelowMin), tiền giảm
// không quá MaxRedeemPct% của GoodsAfterDiscounts (*PointsOverLimitError), khách đủ điểm (*PointsInsufficientError). Lỗi
// nào bên gọi cũng lùi cả transaction. Không khóa khách: đơn đã khóa trước (nhóm 7) nên không quay lại nhóm 5 được; khách
// được gộp đúng lúc này thì nhiều nhất là trừ theo nhóm hồ sơ vừa đọc.
func SetOrderRedeem(ctx context.Context, tx pgx.Tx, in RedeemInput) (int64, error) {
	if in.Points < 0 || in.Points > MaxRedeemPoints || in.GoodsAfterDiscounts < 0 || in.KeepDiscount < 0 {
		return 0, fmt.Errorf("số điểm tiêu: %w", ErrInvalidInput)
	}
	var discount int64
	if in.Points > 0 {
		s, _, err := GetLoyaltySettings(ctx, tx)
		if err != nil {
			return 0, err
		}
		if discount, err = s.redeemDiscount(in); err != nil {
			return 0, err
		}
	}
	rows, err := store.New(tx).OrderRedeemEntries(ctx, []uuid.UUID{in.OrderID})
	if err != nil {
		return 0, fmt.Errorf("đọc điểm đã tiêu của đơn: %w", err)
	}
	holds := redeemHolds(rows)
	diff := in.Points
	for _, h := range holds {
		diff -= h.points
	}
	switch {
	case diff > 0:
		root, err := customer.RootOf(ctx, tx, in.CustomerID)
		if err != nil {
			return 0, fmt.Errorf("khách tiêu điểm: %w", err)
		}
		members, err := groupFrom(ctx, tx, root, in.CustomerID)
		if err != nil {
			return 0, err
		}
		if _, err := debit(ctx, tx, members, pointMove{Kind: PointsRedeem, Points: diff, OrderID: in.OrderID}, false); err != nil {
			return 0, err
		}
	case diff < 0:
		if err := giveBack(ctx, tx, takeHolds(holds, -diff), ""); err != nil {
			return 0, err
		}
	}
	return discount, nil
}

// ReleaseOrderRedeem trả lại hết điểm các đơn orderIDs đã tiêu (hủy, xóa đơn, nháp hết hạn, hãng hoàn hàng), không xét luật
// hay công tắc chương trình. Đơn không tiêu điểm, đã trả rồi: không đổi gì. Nhận cả lô để khóa số dư của mọi khách một
// lần theo thứ tự (ADR-46). Tiền giảm trên đơn giữ nguyên. cause ghi ở dòng sổ: PointsCauseCancelled, PointsCauseCarrierReturn.
func ReleaseOrderRedeem(ctx context.Context, tx pgx.Tx, cause string, orderIDs ...uuid.UUID) error {
	if len(orderIDs) == 0 {
		return nil
	}
	rows, err := store.New(tx).OrderRedeemEntries(ctx, orderIDs)
	if err != nil {
		return fmt.Errorf("đọc điểm đã tiêu của các đơn: %w", err)
	}
	return giveBack(ctx, tx, redeemHolds(rows), cause)
}

// redeemDiscount kiểm luật tiêu điểm (trừ số dư) và trả tiền giảm của in.Points điểm.
func (s LoyaltySettings) redeemDiscount(in RedeemInput) (int64, error) {
	value := s.RedeemValue
	switch {
	case in.KeepDiscount > 0:
		value = in.KeepDiscount / int64(in.Points)
	case !s.Enabled:
		return 0, ErrPointsDisabled
	case in.Points < s.MinRedeem:
		return 0, ErrPointsBelowMin
	}
	if in.Points > s.pointsLimit(in.GoodsAfterDiscounts, value) {
		return 0, &PointsOverLimitError{MaxPoints: s.offerPoints(in.GoodsAfterDiscounts, in.Points-1)}
	}
	return int64(in.Points) * value, nil
}

// pointsLimit là số điểm nhiều nhất mà tiền giảm (value đồng một điểm) không quá MaxRedeemPct% của goods đồng tiền hàng.
func (s LoyaltySettings) pointsLimit(goods, value int64) int {
	if value <= 0 {
		return 0
	}
	return int(min(goods*int64(s.MaxRedeemPct)/100/value, MaxRedeemPoints)) // goods < 2^53, tỷ lệ ≤ 100: không tràn
}

// offerPoints là số điểm nhiều nhất, không quá most, mà đơn có goods đồng tiền hàng tiêu mới được theo cài đặt hiện hành; 0
// khi chương trình tắt hay số đó chưa tới MinRedeem.
func (s LoyaltySettings) offerPoints(goods int64, most int) int {
	n := min(most, s.pointsLimit(goods, s.RedeemValue))
	if !s.Enabled || n < s.MinRedeem {
		return 0
	}
	return n
}

// redeemHold là số điểm đơn orderID còn giữ của hồ sơ customerID.
type redeemHold struct {
	orderID, customerID uuid.UUID
	points              int
}

// redeemHolds cộng các dòng tiêu, trả của sổ (cũ trước) thành số điểm còn giữ theo đơn và hồ sơ, bị trừ sau cùng đứng đầu.
func redeemHolds(rows []store.OrderRedeemEntriesRow) []redeemHold {
	var out []redeemHold
	for _, r := range rows {
		h := redeemHold{orderID: r.OrderID, customerID: r.CustomerID, points: -int(r.Points)}
		i := slices.IndexFunc(out, func(x redeemHold) bool { return x.orderID == h.orderID && x.customerID == h.customerID })
		if i < 0 {
			out = append(out, h)
			continue
		}
		h.points += out[i].points
		if r.Kind == PointsRedeem { // vừa bị trừ thêm: thành lần trừ sau cùng
			out = append(slices.Delete(out, i, i+1), h)
		} else {
			out[i] = h
		}
	}
	out = slices.DeleteFunc(out, func(h redeemHold) bool { return h.points <= 0 })
	slices.Reverse(out)
	return out
}

// takeHolds lấy n điểm từ đầu holds.
func takeHolds(holds []redeemHold, n int) []redeemHold {
	var out []redeemHold
	for _, h := range holds {
		if n <= 0 {
			break
		}
		h.points = min(h.points, n)
		n -= h.points
		out = append(out, h)
	}
	return out
}

// giveBack trả các phần holds về đúng hồ sơ, mỗi phần một dòng redeem_release; khóa mọi số dư theo mã hồ sơ trước khi cộng,
// cùng thứ tự với debit. cause rỗng: người dùng sửa bớt điểm.
func giveBack(ctx context.Context, tx pgx.Tx, holds []redeemHold, cause string) error {
	if len(holds) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, len(holds))
	for i, h := range holds {
		ids[i] = h.customerID
	}
	if _, err := store.New(tx).LockPointAccounts(ctx, ids); err != nil {
		return fmt.Errorf("khóa số dư điểm: %w", err)
	}
	for _, h := range holds {
		if err := credit(ctx, tx, h.customerID, pointMove{
			Kind: PointsRedeemRelease, Points: h.points, OrderID: h.orderID, Cause: cause,
		}); err != nil {
			return err
		}
	}
	return nil
}

// OrderEarned là điểm khách được cộng nhờ đơn orderID, đã trừ phần trừ lại; 0 khi chưa cộng.
func OrderEarned(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) (int, error) {
	n, err := store.New(tx).OrderEarnedPoints(ctx, orderID)
	if err != nil {
		return 0, fmt.Errorf("đọc điểm được cộng của đơn: %w", err)
	}
	return int(n), nil
}

// PointsPreview là số để form lên đơn vẽ ô Tiêu điểm: Balance là điểm khách đang có, MaxPoints là số tối đa tiêu được cho đơn
// (0 khi chương trình tắt hay chưa tới mức tối thiểu), Value là giá một điểm, Earn là ước tính điểm được cộng khi giao
// thành công, LevelName rỗng khi khách chưa có hạng.
type PointsPreview struct {
	Enabled   bool
	Balance   int
	MaxPoints int
	Value     int64
	MinRedeem int
	Earn      int
	LevelName string
}

// PreviewPoints tính PointsPreview của khách customerID cho đơn có goods đồng tiền hàng sau các khoản giảm và định tiêu points
// điểm; chỉ đọc. Khách không có → customer.ErrNotFound. Lúc ghi đơn SetOrderRedeem kiểm lại.
func PreviewPoints(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, goods int64, points int) (PointsPreview, error) {
	s, _, err := GetLoyaltySettings(ctx, tx)
	if err != nil {
		return PointsPreview{}, err
	}
	out := PointsPreview{Enabled: s.Enabled, Value: s.RedeemValue, MinRedeem: s.MinRedeem}
	if out.Balance, err = Balance(ctx, tx, customerID); err != nil {
		return PointsPreview{}, err
	}
	level, err := customer.StoredLevel(ctx, tx, customerID)
	if err != nil {
		return PointsPreview{}, fmt.Errorf("hạng của khách: %w", err)
	}
	multiplier := 100
	if level != nil {
		out.LevelName, multiplier = level.Name, level.MultiplierPct
	}
	if !s.Enabled {
		return out, nil
	}
	out.MaxPoints = s.offerPoints(goods, out.Balance)
	if paid := goods - int64(points)*s.RedeemValue; paid > 0 && (points == 0 || !s.SkipRedeemed) {
		out.Earn = int(paid * int64(multiplier) / (s.EarnUnit * 100)) // paid < 2^53, hệ số ≤ 1000: không tràn
	}
	return out, nil
}
