package spx

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// trackingBody là thân các API lô theo mã SPX (1.4, 1.5, 2.2).
type trackingBody struct {
	user
	TrackingNos []string `json:"tracking_no_list"`
}

type cancelData struct {
	TrackingNos []string   `json:"tracking_no_list"`
	FailList    []failItem `json:"fail_list"`
}

// Cancel hủy vận đơn trackingCode bằng 1.4 batch_cancel_order: mã có trong data.tracking_no_list → CancelDone (status
// 7001 về sau vài giây, môi trường thử 30/11). fail_list 13002 ("Only those orders with processing or pending
// pickup/dropoff status can be cancelled": đã lấy, hay đã hủy) → tra 1.3 để biết đơn đang ở đâu (cancelOutcome).
// 13001 "Cancel Order Failed." (fail_list hay ret_code cả lô; không nói lý do, Task 628) → tra 1.3 (afterCancelFailed).
// fail_list mã khác theo classifyFail (9900x → không rõ). Lỗi sau khi gửi (quá giờ, 5xx, thân hỏng) → không rõ: lệnh
// hủy in_doubt, lõi tra lại, không tự gửi lại. Trả lời không nhắc tới mã → không rõ.
func (a *Adapter) Cancel(ctx context.Context, acc fulfillment.Account, trackingCode string) (fulfillment.CancelResult, error) {
	if trackingCode == "" {
		return "", fmt.Errorf("hủy vận đơn SPX: %w", rejected(codeNoTracking, "thiếu mã vận đơn SPX"))
	}
	u, err := userOf(acc)
	if err != nil {
		return "", fmt.Errorf("hủy vận đơn SPX: %w", err)
	}
	var d cancelData
	err = a.call(ctx, kindCancel, "/open/api/v1/order/batch_cancel_order", trackingBody{user: u, TrackingNos: []string{trackingCode}}, &d)
	switch {
	case err != nil && errorCode(err) == code(retCancelFailed):
		return a.afterCancelFailed(ctx, u, trackingCode, err)
	case err != nil:
		return "", fmt.Errorf("hủy vận đơn SPX: %w", err)
	case slices.Contains(d.TrackingNos, trackingCode):
		return fulfillment.CancelDone, nil
	}
	f, ok := failOf(d.FailList, trackingCode)
	switch {
	case !ok:
		return "", fmt.Errorf("hủy vận đơn SPX: %w", afterSend(kindCancel, codeBadReply))
	case f.RetCode == retUnableCancel:
		return a.cancelOutcome(ctx, u, trackingCode)
	case f.RetCode == retCancelFailed:
		return a.afterCancelFailed(ctx, u, trackingCode, classifyFail(kindCancel, f))
	}
	return "", fmt.Errorf("hủy vận đơn SPX: %w", classifyFail(kindCancel, f))
}

// afterCancelFailed đọc trạng thái thật (1.3) sau 13001 (failed: lỗi "thất bại chung" của lần hủy): 7001 → đã hủy
// (CancelDone); trạng thái đã rời shop (mã chuẩn đã biết khác chờ lấy: đang giao, đã giao, hoàn, hỏng, mất) →
// CancelRejectedPickedUp; tra lỗi khóa (auth) → lỗi đó; còn lại (1001 chờ lấy, 5001, 3001, mã lạ) hay tra lỗi khác →
// failed (chưa gửi, gửi lại an toàn: lần hủy sau ra 13002 → tra lại nếu hãng đã hủy). Không đoán từ thông điệp.
func (a *Adapter) afterCancelFailed(ctx context.Context, u user, trackingCode string, failed error,
) (fulfillment.CancelResult, error) {
	o, err := a.search(ctx, u, trackingCode, "")
	if ce, ok := errors.AsType[*fulfillment.CarrierError](err); ok && ce.Class == fulfillment.ClassAuth {
		return "", fmt.Errorf("tra vận đơn SPX sau 13001: %w", err) // khóa hỏng: báo đúng lỗi khóa, không thử lại
	}
	if err != nil {
		return "", fmt.Errorf("hủy vận đơn SPX: %w", failed)
	}
	if o.StatusCode == statusCancelled {
		return fulfillment.CancelDone, nil
	}
	if canon, ok := a.MapCanonical(o.StatusCode); ok && canon != fulfillment.CanonAwaitingPickup {
		return fulfillment.CancelRejectedPickedUp, nil
	}
	return "", fmt.Errorf("hủy vận đơn SPX: %w", failed)
}

// cancelOutcome đọc trạng thái hiện tại (1.3) sau 13002: 7001 → đã hủy (CancelDone, hủy lần hai); 1001 Pending Pickup
// hay 5001 Pickup Failed (hàng chưa rời shop, hãng đang xử lý yêu cầu hủy trước) → CancelPending (lõi ghi lệnh tra
// trạng thái); mã khác (đã lấy, đang giao, đã giao, hoàn, mã lạ) → CancelRejectedPickedUp. Tra lỗi → lỗi của lần tra
// (việc đọc: chưa gửi / auth / rate_limited), lệnh hủy gửi lại sau.
func (a *Adapter) cancelOutcome(ctx context.Context, u user, trackingCode string) (fulfillment.CancelResult, error) {
	o, err := a.search(ctx, u, trackingCode, "")
	if err != nil {
		return "", fmt.Errorf("tra vận đơn SPX sau khi hủy bị từ chối: %w", err)
	}
	switch o.StatusCode {
	case statusCancelled:
		return fulfillment.CancelDone, nil
	case statusPending, statusPickupFailed:
		return fulfillment.CancelPending, nil
	}
	return fulfillment.CancelRejectedPickedUp, nil
}

// failOf trả dòng fail_list của mã SPX t (hay dòng duy nhất khi hãng không ghi tracking_no).
func failOf(fs []failItem, t string) (failItem, bool) {
	return failBy(fs, t, func(f failItem) string { return f.TrackingNo })
}
