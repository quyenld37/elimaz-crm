package spx_test

import (
	"encoding/json"
	"strconv"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 622 B2 (1.12 operation 1 = return): thân đúng 4 trường của tài liệu (user_id, user_secret, tracking_no,
// operation = 1); operation_result 1 → UpdateDone, 2 → UpdateRejected; mã lỗi 13404–13406 → từ chối kèm mã SPX, 13403 (mã chung, Task 628) → chưa gửi,
// 13407 → chưa gửi; quá giờ sau khi gửi → không rõ; không chặn trước theo trạng thái (gọi được cả khi đang giao).
func TestReturnToSender(t *testing.T) {
	e := newEnv(t)
	tracking := created(t, e, "E261130RET001")
	e.srv.Push(tracking, event("2001", time.Unix(1764464400, 0)))
	res, err := e.ad.ReturnToSender(ctx(t), e.acc, tracking)
	if err != nil || res != fulfillment.UpdateDone {
		t.Fatalf("ReturnToSender = %q %v", res, err)
	}
	var b map[string]any
	reqs := e.srv.Requests(spxtest.OpConfirm)
	if err := json.Unmarshal(reqs[len(reqs)-1].Body, &b); err != nil {
		t.Fatal(err)
	}
	if b["tracking_no"] != tracking || b["operation"] != 1.0 || b["user_secret"] != testUserSecret || len(b) != 4 {
		t.Errorf("thân 1.12 = %v", b)
	}
	e.srv.SetMode(spxtest.OpConfirm, spxtest.ModeOpFailed)
	if res, err := e.ad.ReturnToSender(ctx(t), e.acc, tracking); err != nil || res != fulfillment.UpdateRejected {
		t.Errorf("operation_result 2: %q %v", res, err)
	}
	for _, c := range []struct {
		ret   int
		class fulfillment.ErrorClass
	}{{13403, fulfillment.ClassNotSentRetry}, {13405, fulfillment.ClassRejected}, {13407, fulfillment.ClassNotSentRetry}} { // Task 628: 13403 là mã chung
		e.srv.SetRet(spxtest.OpConfirm, c.ret, false)
		_, err := e.ad.ReturnToSender(ctx(t), e.acc, tracking)
		carrierErr(t, "1.12 hoàn mã lỗi", err, c.class, "spx_"+strconv.Itoa(c.ret))
	}
	e.srv.SetMode(spxtest.OpConfirm, carriertest.ModeTimeoutAfterSend)
	_, err = e.ad.ReturnToSender(ctx(t), e.acc, tracking)
	carrierErr(t, "quá giờ 1.12 hoàn", err, fulfillment.ClassUnknownOutcome, "")
	if !e.ad.Capabilities().ReturnToSender {
		t.Error("Capabilities().ReturnToSender = false, muốn true (1.12 operation 1)")
	}
	if !e.ad.Capabilities().ReturnByMessage { // Task 630: khách hủy khi đang đi → nhắn nhóm chung với SPX
		t.Error("Capabilities().ReturnByMessage = false, muốn true")
	}
}

// Task 622 B2: phí hoàn = fee_info.return_shipping_fee của 2.2 (làm tròn về đồng như phí thực tế); 0 → nil (chưa
// tính, tài liệu 4.6: phí hoàn chỉ có khi hàng đã hoàn), phí đi vẫn đọc như cũ.
func TestTrackReturnFee(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130RET002")
	e.srv.Push(tr, event("6001", time.Unix(1764464400, 0)))
	e.srv.SetFee(tr, 30000)
	got, err := e.ad.Track(ctx(t), e.acc, tr, "")
	if err != nil || got.FeeActual == nil || *got.FeeActual != 30000 || got.ReturnFeeActual != nil {
		t.Fatalf("chưa có phí hoàn: %+v %v", got, err)
	}
	e.srv.Push(tr, event("6003", time.Unix(1764468000, 0)))
	e.srv.SetReturnFee(tr, 15000.6)
	got, err = e.ad.Track(ctx(t), e.acc, tr, "")
	if err != nil || got.ReturnFeeActual == nil || *got.ReturnFeeActual != 15001 || *got.FeeActual != 30000 {
		t.Errorf("phí hoàn = %v phí đi = %v %v; muốn 15001, 30000", got.ReturnFeeActual, got.FeeActual, err)
	}
}
