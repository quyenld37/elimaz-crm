package spx

import (
	"context"
	"encoding/json"
	"fmt"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Giao lại (Task 618) bằng 1.12 Confirm Order (/open/api/v1/order/confirm_order): operation 2 = re-attempt.
// operation 1 = return (hoàn về) chưa có chỗ dùng trong lõi (việc sau "Khách hủy — yêu cầu hoàn",
// docs/carriers/spx.md). Tài liệu không nói 1.12 gọi được ở trạng thái nào: adapter không chặn trước theo trạng thái,
// SPX trả kết quả (bảng mã lỗi: 13404 "this order dont have reviewing status ticket", 13406…).

// opReattempt là operation "2: re-attempt" của 1.12.
const opReattempt = 2

// operation_result của 1.12: 1 success, 2 failed.
const (
	opSuccess = "1"
	opFailed  = "2"
)

type confirmBody struct {
	user
	TrackingNo string `json:"tracking_no"`
	Operation  int    `json:"operation"`
}

type confirmData struct {
	Result json.Number `json:"operation_result"`
}

// Redeliver yêu cầu SPX giao lại vận đơn trackingCode (1.12 operation 2). 1.12 không có trường ghi chú nên note
// không được gửi. operation_result 1 → UpdateDone; 2 → UpdateRejected; giá trị khác → không rõ (in_doubt). Lỗi:
// 13403–13406 → từ chối; 13407 (lỗi nội bộ, thử lại) → chưa gửi; quá giờ sau khi gửi → không rõ.
func (a *Adapter) Redeliver(ctx context.Context, acc fulfillment.Account, trackingCode, _ string) (fulfillment.UpdateResult, error) {
	u, err := userOf(acc)
	if err != nil {
		return "", fmt.Errorf("giao lại SPX: %w", err)
	}
	var d confirmData
	body := confirmBody{user: u, TrackingNo: trackingCode, Operation: opReattempt}
	if err := a.call(ctx, kindWrite, "/open/api/v1/order/confirm_order", body, &d); err != nil {
		return "", fmt.Errorf("giao lại SPX: %w", err)
	}
	switch d.Result.String() {
	case opSuccess:
		return fulfillment.UpdateDone, nil
	case opFailed:
		return fulfillment.UpdateRejected, nil
	}
	return "", fmt.Errorf("giao lại SPX: %w", afterSend(kindWrite, codeBadReply))
}
