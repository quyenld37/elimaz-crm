package spx_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// mustShip tạo một vận đơn mã code trên máy chủ giả, trả mã SPX.
func mustShip(t *testing.T, e *env, code string) string {
	t.Helper()
	res, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, code))
	if err != nil || res.TrackingCode == "" {
		t.Fatalf("tạo %s: %+v %v", code, res, err)
	}
	return res.TrackingCode
}

func event(raw string, at time.Time) fulfillment.CarrierEvent {
	return fulfillment.CarrierEvent{RawStatus: raw, OccurredAt: at}
}

// VC11/VC12 (1.4 batch_cancel_order): đơn chờ lấy → tracking_no_list có mã → CancelDone, thân gửi user và đúng mã;
// hủy lần hai → 13002 → tra 1.3 thấy 7001 → CancelDone (không coi là từ chối); đơn đã lấy (2001) → 13002 → tra 1.3 →
// CancelRejectedPickedUp; 13002 mà 1.3 còn 1001 hay 5001 (chưa lấy, hãng đang xử lý) → CancelPending; 13002 mà tra 1.3
// lỗi → lỗi của lần tra (lớp của nó), không đoán.
func TestCancel(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130CAN001")
	res, err := e.ad.Cancel(ctx(t), e.acc, tr)
	if err != nil || res != fulfillment.CancelDone {
		t.Fatalf("hủy đơn chờ lấy = %q %v", res, err)
	}
	var body struct {
		UserID     json.Number `json:"user_id"`
		UserSecret string      `json:"user_secret"`
		List       []string    `json:"tracking_no_list"`
	}
	if err := json.Unmarshal(e.srv.Requests(carriertest.OpCancel)[0].Body, &body); err != nil ||
		body.UserID != "277447632848309" || body.UserSecret != testUserSecret || len(body.List) != 1 || body.List[0] != tr {
		t.Errorf("thân 1.4 = %+v %v", body, err)
	}
	res, err = e.ad.Cancel(ctx(t), e.acc, tr)
	if err != nil || res != fulfillment.CancelDone {
		t.Errorf("hủy lần hai (13002, 1.3 = 7001) = %q %v, muốn done", res, err)
	}

	picked := mustShip(t, e, "E261130CAN002")
	e.srv.Push(picked, event("2001", time.Unix(1764464400, 0)))
	res, err = e.ad.Cancel(ctx(t), e.acc, picked)
	if err != nil || res != fulfillment.CancelRejectedPickedUp {
		t.Errorf("hủy đơn đã lấy = %q %v, muốn rejected_picked_up", res, err)
	}

	for _, raw := range []string{"1001", "5001"} {
		pending := mustShip(t, e, "E261130CAN1"+raw)
		e.srv.Push(pending, event(raw, time.Unix(1764464400, 0)))
		e.srv.SetRet(carriertest.OpCancel, 13002, true)
		res, err = e.ad.Cancel(ctx(t), e.acc, pending)
		e.srv.SetMode(carriertest.OpCancel, carriertest.ModeOK)
		if err != nil || res != fulfillment.CancelPending {
			t.Errorf("13002 khi 1.3 = %s: %q %v, muốn pending", raw, res, err)
		}
	}

	other := mustShip(t, e, "E261130CAN003")
	e.srv.Push(other, event("2001", time.Unix(1764464400, 0)))
	e.srv.SetMode(carriertest.OpTrack, carriertest.ModeAuthRevoked)
	_, err = e.ad.Cancel(ctx(t), e.acc, other)
	e.srv.SetMode(carriertest.OpTrack, carriertest.ModeOK)
	carrierErr(t, "13002 rồi tra 1.3 lỗi khóa", err, fulfillment.ClassAuth, "spx_12052")
}

// Lớp lỗi của hủy (hủy đổi trạng thái ở hãng): fail_list 13001 → chưa gửi (Task 628, chi tiết ở exceptions_test.go); 9900x trong fail_list → không rõ; quá giờ sau
// khi gửi → không rõ (in_doubt, không gửi lại); 99004 cả lô, 429 → chưa gửi / rate_limited; mã rỗng → rejected, không
// gọi mạng.
func TestCancelErrors(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130CAN010")
	for _, c := range []struct {
		name  string
		set   func()
		class fulfillment.ErrorClass
		code  string
	}{
		{"13001 (Task 628: tra 1.3 còn chờ lấy → chưa gửi, gửi lại an toàn)", func() { e.srv.SetRet(carriertest.OpCancel, 13001, true) }, fulfillment.ClassNotSentRetry, "spx_13001"},
		{"99001 fail_list", func() { e.srv.SetRet(carriertest.OpCancel, 99001, true) }, fulfillment.ClassUnknownOutcome, "spx_99001"},
		{"99004 cả lô", func() { e.srv.SetRet(carriertest.OpCancel, 99004, false) }, fulfillment.ClassNotSentRetry, "spx_99004"},
		{"1002 trùng", func() { e.srv.SetRet(carriertest.OpCancel, 1002, false) }, fulfillment.ClassUnknownOutcome, "spx_1002"},
		{"429", func() { e.srv.SetMode(carriertest.OpCancel, carriertest.ModeRateLimited) }, fulfillment.ClassRateLimited, "http_429"},
		{"503", func() { e.srv.SetMode(carriertest.OpCancel, carriertest.ModeFailBeforeSend) }, fulfillment.ClassNotSentRetry, "http_503"},
	} {
		c.set()
		_, err := e.ad.Cancel(ctx(t), e.acc, tr)
		e.srv.SetMode(carriertest.OpCancel, carriertest.ModeOK)
		carrierErr(t, c.name, err, c.class, c.code)
	}
	e.srv.SetMode(carriertest.OpCancel, carriertest.ModeTimeoutAfterSend)
	short, cancel := context.WithTimeout(t.Context(), 300*time.Millisecond)
	_, err := e.ad.Cancel(short, e.acc, tr)
	cancel()
	e.srv.SetMode(carriertest.OpCancel, carriertest.ModeOK)
	carrierErr(t, "quá giờ sau khi gửi hủy", err, fulfillment.ClassUnknownOutcome, "transport")

	n := e.srv.Calls(carriertest.OpCancel)
	_, err = e.ad.Cancel(ctx(t), e.acc, "")
	carrierErr(t, "mã rỗng", err, fulfillment.ClassRejected, "spx_no_tracking")
	if e.srv.Calls(carriertest.OpCancel) != n {
		t.Error("mã rỗng vẫn gọi 1.4")
	}
	_, err = e.ad.Cancel(ctx(t), fulfillment.Account{}, tr)
	carrierErr(t, "thiếu khóa tài khoản", err, fulfillment.ClassAuth, "spx_no_credentials")
}
