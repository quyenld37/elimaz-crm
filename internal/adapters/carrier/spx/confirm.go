package spx

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Giao lại (Task 618) và hoàn hàng (Task 622, luồng "Khách hủy — yêu cầu hoàn") bằng 1.12 Confirm Order
// (/open/api/v1/order/confirm_order): operation 2 = re-attempt, 1 = return. Tài liệu không nói 1.12 gọi được ở trạng thái nào: adapter không chặn trước theo trạng thái,
// SPX trả kết quả (bảng mã lỗi: 13404 "this order dont have reviewing status ticket", 13406…).

// operation của 1.12: "1: return; 2: re-attempt".
const (
	opReturn    = 1
	opReattempt = 2
)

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
// không được gửi. Kết quả và lỗi như confirm.
func (a *Adapter) Redeliver(ctx context.Context, acc fulfillment.Account, trackingCode, _ string) (fulfillment.UpdateResult, error) {
	return a.confirm(ctx, acc, trackingCode, opReattempt, "giao lại SPX")
}

// ReturnToSender yêu cầu SPX hoàn vận đơn trackingCode về shop (1.12 operation 1, Task 622). Không chặn trước theo
// trạng thái (tài liệu không nói): SPX trả operation_result hay mã lỗi. Kết quả và lỗi như confirm.
func (a *Adapter) ReturnToSender(ctx context.Context, acc fulfillment.Account, trackingCode string) (fulfillment.UpdateResult, error) {
	return a.confirm(ctx, acc, trackingCode, opReturn, "hoàn hàng SPX")
}

// confirm gọi 1.12 với operation op (lỗi bọc bằng việc what; mã rỗng → từ chối trước mạng): operation_result 1 → UpdateDone; 2 → UpdateRejected; giá trị khác → không rõ
// (in_doubt). Lỗi: 13404–13406 → từ chối; 13403, 13407 (mã chung, Task 628) → chưa gửi, gửi lại an toàn; quá giờ sau
// khi gửi → không rõ.
func (a *Adapter) confirm(ctx context.Context, acc fulfillment.Account, trackingCode string, op int, what string,
) (fulfillment.UpdateResult, error) {
	if strings.TrimSpace(trackingCode) == "" { // tracking_no "Y"
		return "", fmt.Errorf("%s: %w", what, rejected(codeNoTracking, "thiếu mã vận đơn SPX"))
	}
	u, err := userOf(acc)
	if err != nil {
		return "", fmt.Errorf("%s: %w", what, err)
	}
	var d confirmData
	body := confirmBody{user: u, TrackingNo: trackingCode, Operation: op}
	if err := a.call(ctx, kindWrite, "/open/api/v1/order/confirm_order", body, &d); err != nil {
		return "", fmt.Errorf("%s: %w", what, err)
	}
	switch d.Result.String() {
	case opSuccess:
		return fulfillment.UpdateDone, nil
	case opFailed:
		return fulfillment.UpdateRejected, nil
	}
	return "", fmt.Errorf("%s: %w", what, afterSend(kindWrite, codeBadReply))
}
