package promotion

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// Tình trạng của mã giảm giá tính lúc đọc (Task 576, rà UI 29/11): nhãn lọc của màn Mã giảm giá. Định nghĩa một lần
// trong queries/promotion/manage.sql (CouponStateCounts và điều kiện state của ListCoupons).
const (
	CouponStateRunning      = "running"        // bật, trong [valid_from, valid_to), còn lượt
	CouponStateUpcoming     = "upcoming"       // bật, chưa tới valid_from
	CouponStateNearlyUsedUp = "nearly_used_up" // đang chạy, còn dưới 10% lượt (nằm trong running)
	CouponStateEnded        = "ended"          // bật, hết hạn hay hết lượt
	CouponStateDisabled     = "disabled"       // đã tắt
)

// CouponStates trả mọi tình trạng theo thứ tự nhãn lọc; mỗi lần gọi một slice mới.
func CouponStates() []string {
	return []string{CouponStateRunning, CouponStateUpcoming, CouponStateNearlyUsedUp, CouponStateEnded, CouponStateDisabled}
}

// CouponCounts là số mã của tenant theo tình trạng; Disabled + Upcoming + Running + Ended = Total, NearlyUsedUp ⊂
// Running.
type CouponCounts struct {
	Total, Running, Upcoming, NearlyUsedUp, Ended, Disabled int
}

// CountCoupons đếm mã theo tình trạng tại mốc now (tx của tenancy.WithTenant; mọi mã của shop như ListCoupons).
func CountCoupons(ctx context.Context, tx pgx.Tx, now time.Time) (CouponCounts, error) {
	r, err := store.New(tx).CouponStateCounts(ctx, now)
	if err != nil {
		return CouponCounts{}, fmt.Errorf("đếm mã giảm giá: %w", err)
	}
	return CouponCounts{
		Total: int(r.Total), Running: int(r.Running), Upcoming: int(r.Upcoming), NearlyUsedUp: int(r.NearlyUsedUp),
		Ended: int(r.Ended), Disabled: int(r.Disabled),
	}, nil
}

// RedemptionOrders trả đơn của mọi lượt dùng còn hiệu lực của các mã couponIDs, theo mã (mã không có lượt: không có
// khóa). Doanh số mang về (Task 576) do bên gọi cộng tiền của các đơn này (promotion không đọc đơn).
func RedemptionOrders(ctx context.Context, tx pgx.Tx, couponIDs []uuid.UUID) (map[uuid.UUID][]uuid.UUID, error) {
	out := make(map[uuid.UUID][]uuid.UUID, len(couponIDs))
	if len(couponIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).ActiveRedemptionOrders(ctx, couponIDs)
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của lượt dùng mã: %w", err)
	}
	for _, r := range rows {
		out[r.CouponID] = append(out[r.CouponID], r.OrderID)
	}
	return out, nil
}

// FlashSaleCounts là số đợt flash sale của tenant theo trạng thái (Task 637); Draft + Scheduled + Open + Closed = Total.
type FlashSaleCounts struct{ Total, Draft, Scheduled, Open, Closed int }

// CountFlashSales đếm đợt theo trạng thái (tx của tenancy.WithTenant).
func CountFlashSales(ctx context.Context, tx pgx.Tx) (FlashSaleCounts, error) {
	r, err := store.New(tx).FlashSaleStatusCounts(ctx)
	if err != nil {
		return FlashSaleCounts{}, fmt.Errorf("đếm đợt flash sale: %w", err)
	}
	return FlashSaleCounts{
		Total: int(r.Total), Draft: int(r.Draft), Scheduled: int(r.Scheduled), Open: int(r.Open), Closed: int(r.Closed),
	}, nil
}

// WebCampaignCounts là số chiến dịch giảm giá web (chưa xóa) của một người bán theo trạng thái hiển thị tại một mốc
// (Task 637); Draft + Paused + Scheduled + Active + Ended = Total.
type WebCampaignCounts struct{ Total, Draft, Paused, Scheduled, Active, Ended int }

// CountWebCampaigns đếm chiến dịch của người bán seller theo trạng thái hiển thị tại now, như CampaignStatus.
func CountWebCampaigns(ctx context.Context, tx pgx.Tx, seller uuid.UUID, now time.Time) (WebCampaignCounts, error) {
	r, err := store.New(tx).WebCampaignStatusCounts(ctx, store.WebCampaignStatusCountsParams{SellerID: seller, Now: now})
	if err != nil {
		return WebCampaignCounts{}, fmt.Errorf("đếm chiến dịch giảm giá: %w", err)
	}
	return WebCampaignCounts{
		Total: int(r.Total), Draft: int(r.Draft), Paused: int(r.Paused), Scheduled: int(r.Scheduled),
		Active: int(r.Active), Ended: int(r.Ended),
	}, nil
}
