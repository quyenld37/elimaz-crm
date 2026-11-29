package fulfillment

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Chấm bóng đơn nhân viên gửi tay sớm (đề xuất tự gửi 29/11/2026 mục 7; Task 599). Đơn nhân viên gửi trước khi hết
// thời gian giữ (hay trước khi việc nền kịp chấm) đã có vận đơn nên đường chấm thường (evaluate) không bao giờ thấy nó
// và báo cáo khớp/lệch thiếu đúng các đơn "nhân viên nhanh hơn hệ thống". Chỉ khi đang chạy bóng, việc nền chấm các đơn
// đó "như đang chờ gửi" (đơn confirmed, chưa vận đơn, hàng giữ đủ: hai dữ kiện đã đổi khi nhân viên gửi) và chỉ GHI
// kết luận bóng (shadow_sent hay review; LOẠI ghi excluded để không đọc lại), không xếp hàng lô, không gửi hãng.

const (
	// autoDispatchEarlyWindow: chỉ chấm đơn nhân viên gửi trong 48 giờ gần đây (bật bóng giữa chừng không quét lại
	// cả tuần đơn cũ, báo cáo không lẫn đơn từ trước khi chạy thử).
	autoDispatchEarlyWindow = 48 * time.Hour
	autoDispatchEarlyLimit  = 20
)

// asIfWaiting đổi dữ kiện của đơn đã gửi thành dữ kiện "đang chờ gửi" để bộ chấm không LOẠI vì đã có vận đơn.
func asIfWaiting(f DispatchFacts) DispatchFacts {
	f.Status, f.HasShipment, f.PendingReason = order.StatusConfirmed, false, ""
	f.StockHeld = new(true) // hàng giữ đã chuyển thành xuất kho khi gửi: không còn đo được, coi là đủ
	return f
}

// scoreEarly chấm bóng các đơn nhân viên đã gửi tay mà chưa có dòng trạng thái tự gửi.
func (r *adRun) scoreEarly(ctx context.Context) error {
	channels := enabledKeys(r.set.Channels)
	if len(channels) == 0 {
		return nil
	}
	var rows []store.AutoDispatchEarlyShippedRow
	if err := r.tx(ctx, func(tx pgx.Tx) (err error) {
		rows, err = store.New(tx).AutoDispatchEarlyShipped(ctx, store.AutoDispatchEarlyShippedParams{
			Channels: channels, Since: r.now.Add(-autoDispatchLookback), ShippedSince: r.now.Add(-autoDispatchEarlyWindow),
			RowLimit: autoDispatchEarlyLimit,
		})
		if err != nil {
			return fmt.Errorf("đọc đơn nhân viên gửi sớm: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	for _, e := range rows {
		c := store.AutoDispatchCandidatesRow{ID: e.ID, SellerID: e.SellerID, CreatedAt: e.CreatedAt, Version: e.Version}
		if err := r.evaluateOne(ctx, c, true); err != nil {
			r.sum.Failed++
		}
	}
	return nil
}
