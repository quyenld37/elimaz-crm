package spx_test

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 628 — bảng "Ngoại lệ" của docs/carriers/spx.md: mỗi ô có một test qua máy giả spxtest.

// safeRetry kiểm err là lỗi "thất bại chung" của SPX: chưa gửi, gửi lại an toàn (SafeRetry), mã spx_<code>.
func safeRetry(t *testing.T, what string, err error, code string) {
	t.Helper()
	carrierErr(t, what, err, fulfillment.ClassNotSentRetry, code)
	if ce, ok := errors.AsType[*fulfillment.CarrierError](err); !ok || !ce.SafeRetry {
		t.Errorf("%s: SafeRetry = false, muốn true (%v)", what, err)
	}
}

// messageOf là CarrierError.Message của err ("" khi không phải lỗi hãng).
func messageOf(err error) string {
	if ce, ok := errors.AsType[*fulfillment.CarrierError](err); ok {
		return ce.Message
	}
	return ""
}

// errOf trả lỗi của một lời gọi adapter (bỏ giá trị).
func errOf[T any](_ T, err error) error { return err }

// notSafe kiểm err có lớp class, mã code và KHÔNG được gửi lại tự động (mã nói rõ sai dữ liệu, hay không rõ).
func notSafe(t *testing.T, what string, err error, class fulfillment.ErrorClass, code string) {
	t.Helper()
	carrierErr(t, what, err, class, code)
	if ce, ok := errors.AsType[*fulfillment.CarrierError](err); ok && ce.SafeRetry {
		t.Errorf("%s: SafeRetry = true, muốn false", what)
	}
}

// Hủy (1.4) ra 13001 CancelOrderFailedCode ("Cancel Order Failed.", không nói lý do — sự cố 01/12): tra 1.3 —
// còn chờ lấy (1001) → chưa gửi, gửi lại an toàn, kèm message của SPX đã che SĐT; lần sau hãng hủy được → CancelDone;
// 1.3 = 7001 → CancelDone; 1.3 = đã lấy (2001) → CancelRejectedPickedUp; 13001 mãi → mỗi lần vẫn chưa gửi (lõi tự giới
// hạn số lần); 13001 ở ret_code cả lô như trong fail_list; tra 1.3 lỗi → vẫn chưa gửi spx_13001 (không đoán); tra 1.3
// lỗi khóa → lỗi khóa (auth), không thử lại.
func TestCancelGenericFailure(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261201CAN001")
	e.srv.SetRet(carriertest.OpCancel, 13001, true)
	e.srv.SetMessage(carriertest.OpCancel, "Cancel Order Failed. goi 0912345678")
	e.srv.Times(carriertest.OpCancel, 1)
	searched := e.srv.Calls(spxtest.OpSearch)
	_, err := e.ad.Cancel(ctx(t), e.acc, tr)
	safeRetry(t, "13001 khi 1.3 = 1001", err, "spx_13001")
	if msg := messageOf(err); !strings.Contains(msg, "Cancel Order Failed.") || strings.Contains(msg, "0912345678") {
		t.Errorf("Message = %q, muốn có thông điệp SPX, không có SĐT", msg)
	}
	if e.srv.Calls(spxtest.OpSearch) != searched+1 {
		t.Error("13001 mà không tra 1.3")
	}
	if res, err := e.ad.Cancel(ctx(t), e.acc, tr); err != nil || res != fulfillment.CancelDone {
		t.Errorf("13001 rồi thành công: %q %v", res, err)
	}

	gone := mustShip(t, e, "E261201CAN002")
	e.srv.Push(gone, event("7001", time.Unix(1764464400, 0)))
	picked := mustShip(t, e, "E261201CAN003")
	e.srv.Push(picked, event("2001", time.Unix(1764464400, 0)))
	e.srv.SetRet(carriertest.OpCancel, 13001, true)
	if res, err := e.ad.Cancel(ctx(t), e.acc, gone); err != nil || res != fulfillment.CancelDone {
		t.Errorf("13001 mà 1.3 = 7001: %q %v, muốn done", res, err)
	}
	if res, err := e.ad.Cancel(ctx(t), e.acc, picked); err != nil || res != fulfillment.CancelRejectedPickedUp {
		t.Errorf("13001 mà 1.3 = 2001: %q %v, muốn rejected_picked_up", res, err)
	}

	stuck := mustShip(t, e, "E261201CAN004")
	for i := range 3 {
		_, err := e.ad.Cancel(ctx(t), e.acc, stuck)
		safeRetry(t, "13001 mãi lần "+strconv.Itoa(i+1), err, "spx_13001")
	}
	e.srv.SetRet(carriertest.OpCancel, 13001, false)
	_, err = e.ad.Cancel(ctx(t), e.acc, stuck)
	safeRetry(t, "13001 ở ret_code cả lô", err, "spx_13001")

	e.srv.SetRet(carriertest.OpCancel, 13001, true)
	e.srv.SetMode(spxtest.OpSearch, carriertest.ModeFailBeforeSend)
	_, err = e.ad.Cancel(ctx(t), e.acc, stuck)
	safeRetry(t, "13001 rồi tra 1.3 lỗi", err, "spx_13001")

	e.srv.SetMode(spxtest.OpSearch, carriertest.ModeAuthRevoked)
	_, err = e.ad.Cancel(ctx(t), e.acc, stuck)
	notSafe(t, "13001 rồi tra 1.3 lỗi khóa", err, fulfillment.ClassAuth, "spx_12052")
}

// Tạo (1.2) ra 13101 CreateOrderFailedCode: chưa gửi, gửi lại an toàn cùng order_id; lần sau thành công → một vận
// đơn. Hãng đã giữ đơn mà vẫn báo 13101 → lần gửi lại ra 13103 → tra 1.3 → đúng vận đơn đó (không tạo hai). 13101 ở
// ret_code cả lô như trong fail_list.
func TestCreateGenericFailure(t *testing.T) {
	e := newEnv(t)
	e.srv.SetRet(carriertest.OpCreate, 13101, true)
	e.srv.SetMessage(carriertest.OpCreate, "Create Order Failed.")
	e.srv.Times(carriertest.OpCreate, 1)
	_, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201CRE001"))
	safeRetry(t, "13101", err, "spx_13101")
	if messageOf(err) != "Create Order Failed." || e.srv.Has("E261201CRE001") {
		t.Errorf("13101: Message %q, đơn đã có = %v", messageOf(err), e.srv.Has("E261201CRE001"))
	}
	res, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201CRE001"))
	if err != nil || res.TrackingCode == "" {
		t.Fatalf("13101 rồi thành công: %+v %v", res, err)
	}

	e.srv.SetStoredFail(13101)
	e.srv.Times(carriertest.OpCreate, 1)
	_, err = e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201CRE002"))
	safeRetry(t, "13101 mà hãng đã giữ đơn", err, "spx_13101")
	if !e.srv.Has("E261201CRE002") {
		t.Fatal("máy giả chưa giữ đơn")
	}
	lk, err := e.ad.LookupByCode(ctx(t), e.acc, "E261201CRE002")
	if err != nil || !lk.Found {
		t.Fatalf("tra 1.3: %+v %v", lk, err)
	}
	creates := e.srv.Calls(carriertest.OpCreate)
	again, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201CRE002"))
	if err != nil || again.TrackingCode != lk.TrackingCode || e.srv.Calls(carriertest.OpCreate) != creates+1 {
		t.Errorf("13101 rồi 13103: %+v %v, muốn đúng vận đơn %s", again, err, lk.TrackingCode)
	}

	e.srv.SetRet(carriertest.OpCreate, 13101, false)
	_, err = e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201CRE003"))
	safeRetry(t, "13101 ở ret_code cả lô", err, "spx_13101")
}

// SPX thật báo trùng order_id bằng 13101 "order id duplicate" (02/01/2027), không phải 13103 như tài liệu → tra 1.3
// ngay như 13103, không gửi lại: thấy → đúng vận đơn cũ; không thấy → không rõ kèm câu cho người đọc. Cả ở fail_list
// lẫn ret_code của lô.
func TestCreateDuplicateAs13101(t *testing.T) {
	for _, inFail := range []bool{true, false} {
		e := newEnv(t)
		first, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E270102DUP001"))
		if err != nil {
			t.Fatal(err)
		}
		e.srv.SetRet(carriertest.OpCreate, 13101, inFail)
		e.srv.SetMessage(carriertest.OpCreate, "Order ID duplicate")
		again, err := e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E270102DUP001"))
		if err != nil || again.TrackingCode != first.TrackingCode {
			t.Errorf("fail_list %v: trùng mã = %+v %v, muốn %s", inFail, again, err, first.TrackingCode)
		}
		_, err = e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E270102DUP002"))
		notSafe(t, "trùng mã mà tra không thấy", err, fulfillment.ClassUnknownOutcome, "spx_13103_duplicate")
		if messageOf(err) == "" {
			t.Errorf("fail_list %v: trùng mã mà không có câu cho nhân viên", inFail)
		}
	}
}

// Mã của Guide "Error codes mapping": mã "thất bại chung" (chỉ "... Failed", "unexpected error", "try again") → chưa
// gửi, gửi lại an toàn; mã nói rõ sai dữ liệu (tham số, địa chỉ, quá cân, COD) → từ chối, không gửi lại.
func TestGenericCodes(t *testing.T) {
	e := newEnv(t)
	create := func(i int) error {
		return errOf(e.ad.CreateShipment(ctx(t), e.acc, createReq(e, "E261201GENC"+strconv.Itoa(i))))
	}
	for i, c := range []struct {
		ret    int
		inFail bool
		safe   bool
	}{
		{13101, true, true},
		{10049, true, true},
		{10020, true, true},
		{10044, true, true},
		{10045, true, true},
		{10052, true, true},
		{99004, false, false},
		{13051, true, false},
		{10001, true, false},
		{10003, true, false},
		{10019, true, false},
		{11001, false, false},
	} {
		e.srv.Reset()
		e.srv.SetRet(carriertest.OpCreate, c.ret, c.inFail)
		err := create(i)
		what := "1.2 mã " + strconv.Itoa(c.ret)
		switch {
		case c.safe:
			safeRetry(t, what, err, "")
		case c.ret == 99004:
			notSafe(t, what, err, fulfillment.ClassNotSentRetry, "spx_99004")
		default:
			notSafe(t, what, err, fulfillment.ClassRejected, "")
		}
	}

	e.srv.Reset()
	tr := mustShip(t, e, "E261201GEN002")
	e.srv.SetRet(spxtest.OpUpdate, 13401, false)
	_, err := e.ad.UpdateAddress(ctx(t), e.acc, tr, newAddress())
	safeRetry(t, "1.11 13401", err, "spx_13401")
	e.srv.SetRet(spxtest.OpUpdate, 13402, false)
	_, err = e.ad.UpdateAddress(ctx(t), e.acc, tr, newAddress())
	notSafe(t, "1.11 13402 không cho sửa", err, fulfillment.ClassRejected, "spx_13402")
	for _, c := range []struct {
		ret  int
		safe bool
	}{{13403, true}, {13407, true}, {13404, false}, {13405, false}, {13406, false}} {
		e.srv.SetRet(spxtest.OpConfirm, c.ret, false)
		_, err := e.ad.Redeliver(ctx(t), e.acc, tr, "")
		if c.safe {
			safeRetry(t, "1.12 mã chung", err, "")
		} else {
			notSafe(t, "1.12 mã rõ", err, fulfillment.ClassRejected, "")
		}
	}
	_, err = e.ad.Labels(ctx(t), e.acc, []string{tr, "SPXVN000000000009"}) // máy giả: mã lạ → fail_list 13201
	safeRetry(t, "1.5 13201", err, "spx_13201")
	e.srv.SetRet(spxtest.OpPickup, 13301, false)
	_, err = e.ad.CreateShipment(ctx(t), e.acc, func() fulfillment.CreateRequest {
		r := createReq(e, "E261201GEN003")
		r.Options.Pickup = true
		return r
	}())
	safeRetry(t, "1.1 13301 trước khi tạo", err, "spx_13301")
}

// failCase là một kiểu hỏng của bảng ngoại lệ: set đặt máy giả cho op; read, write là lớp lỗi muốn thấy với việc đọc
// (kiểm khóa, báo phí, tra, nhãn, ước tính, địa giới) và việc ghi (tạo, hủy, sửa, giao lại, hoàn); short: gọi với hạn
// ngắn (quá giờ).
type failCase struct {
	name        string
	set         func(s *spxtest.Server, op string)
	read, write fulfillment.ErrorClass
	short       bool
}

func failCases() []failCase {
	httpCase := func(status int) func(*spxtest.Server, string) {
		return func(s *spxtest.Server, op string) { s.SetHTTP(op, status) }
	}
	mode := func(m string) func(*spxtest.Server, string) {
		return func(s *spxtest.Server, op string) { s.SetMode(op, m) }
	}
	return []failCase{
		{"500", httpCase(http.StatusInternalServerError), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"502", httpCase(http.StatusBadGateway), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"504", httpCase(http.StatusGatewayTimeout), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"503", httpCase(http.StatusServiceUnavailable), fulfillment.ClassNotSentRetry, fulfillment.ClassNotSentRetry, false},
		{"401", httpCase(http.StatusUnauthorized), fulfillment.ClassAuth, fulfillment.ClassAuth, false},
		{"403", httpCase(http.StatusForbidden), fulfillment.ClassAuth, fulfillment.ClassAuth, false},
		{"429", mode(carriertest.ModeRateLimited), fulfillment.ClassRateLimited, fulfillment.ClassRateLimited, false},
		{"404", httpCase(http.StatusNotFound), fulfillment.ClassRejected, fulfillment.ClassRejected, false},
		{"thân không phải JSON", mode(spxtest.ModeBadJSON), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"thiếu data", mode(spxtest.ModeNoData), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"99001 cả lô", func(s *spxtest.Server, op string) { s.SetRet(op, 99001, false) }, fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, false},
		{"99004 cả lô", func(s *spxtest.Server, op string) { s.SetRet(op, 99004, false) }, fulfillment.ClassNotSentRetry, fulfillment.ClassNotSentRetry, false},
		{"mã lạ cả lô", func(s *spxtest.Server, op string) { s.SetRet(op, 19999, false) }, fulfillment.ClassRejected, fulfillment.ClassRejected, false},
		{"quá giờ", mode(carriertest.ModeTimeoutAfterSend), fulfillment.ClassNotSentRetry, fulfillment.ClassUnknownOutcome, true},
	}
}

// exceptionCall là một hàm adapter với thao tác của máy giả mà lỗi đặt vào; write: hàm đổi gì ở hãng.
type exceptionCall struct {
	name  string
	op    string
	write bool
	call  func(ctx context.Context, e *env, tracking string) error
}

func exceptionCalls() []exceptionCall {
	return []exceptionCall{
		{"CheckConnection 3.2", spxtest.OpVerify, false, func(c context.Context, e *env, _ string) error {
			return errOf(e.ad.CheckConnection(c, e.acc))
		}},
		{"Quote 2.1", carriertest.OpQuote, false, func(c context.Context, e *env, _ string) error {
			return errOf(e.ad.Quote(c, e.acc, hanoiToHCM(e)))
		}},
		{"LookupByCode 1.3", spxtest.OpSearch, false, func(c context.Context, e *env, _ string) error {
			return errOf(e.ad.LookupByCode(c, e.acc, "E261201EXC000"))
		}},
		{"Track 1.3", spxtest.OpSearch, false, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.Track(c, e.acc, tr, ""))
		}},
		{"GetStatus 1.3", spxtest.OpSearch, false, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.GetStatus(c, e.acc, tr))
		}},
		{"Labels 1.5", carriertest.OpLabels, false, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.Labels(c, e.acc, []string{tr}))
		}},
		{"EstimateAddressFee 2.3", spxtest.OpAddressFee, false, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.EstimateAddressFee(c, e.acc, tr, newAddress()))
		}},
		{"Locations 5.1", spxtest.OpAddress, false, func(c context.Context, e *env, _ string) error {
			return errOf(e.ad.Locations(c, e.acc, "province", ""))
		}},
		{"CreateShipment 1.2", carriertest.OpCreate, true, func(c context.Context, e *env, _ string) error {
			return errOf(e.ad.CreateShipment(c, e.acc, createReq(e, "E261201EXC001")))
		}},
		{"Cancel 1.4", carriertest.OpCancel, true, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.Cancel(c, e.acc, tr))
		}},
		{"UpdateAddress 1.11", spxtest.OpUpdate, true, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.UpdateAddress(c, e.acc, tr, newAddress()))
		}},
		{"Redeliver 1.12", spxtest.OpConfirm, true, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.Redeliver(c, e.acc, tr, ""))
		}},
		{"ReturnToSender 1.12", spxtest.OpConfirm, true, func(c context.Context, e *env, tr string) error {
			return errOf(e.ad.ReturnToSender(c, e.acc, tr))
		}},
	}
}

// Bảng ngoại lệ: mỗi hàm adapter × mỗi kiểu hỏng (HTTP 5xx, 503, 401/403, 429, 4xx khác, thân không phải JSON, thiếu
// data, lỗi nội bộ 99001, bận 99004, mã lạ, quá giờ) ra đúng lớp lỗi: việc đọc không bao giờ "không rõ" (gửi lại
// được), việc ghi hỏng sau khi gửi là "không rõ" (tra lại, không tự gửi lại); không lỗi nào lộ SĐT, địa chỉ, khóa.
func TestExceptionTable(t *testing.T) {
	e := newEnv(t)
	for _, c := range exceptionCalls() {
		for _, f := range failCases() {
			e.srv.Reset()
			tr := mustShip(t, e, "E261201EXC100")
			f.set(e.srv, c.op)
			cctx := ctx(t)
			cancel := func() {}
			if f.short {
				cctx, cancel = context.WithTimeout(t.Context(), 300*time.Millisecond)
			}
			err := c.call(cctx, e, tr)
			cancel()
			want := f.read
			if c.write {
				want = f.write
			}
			notSafe(t, c.name+" / "+f.name, err, want, "")
		}
	}
}

// 2.2 (phí thực tế) lỗi bất kỳ không làm hỏng lần tra hành trình: Track vẫn trả hành trình, phí chưa biết.
func TestFeeFailureKeepsTrack(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261201FEE001")
	e.srv.SetFee(tr, 25000)
	for _, f := range failCases() {
		if f.short {
			continue
		}
		f.set(e.srv, spxtest.OpFee)
		got, err := e.ad.Track(ctx(t), e.acc, tr, "")
		e.srv.SetMode(spxtest.OpFee, "")
		if err != nil || len(got.Events) == 0 || got.FeeActual != nil {
			t.Errorf("2.2 %s: %+v %v, muốn hành trình, không phí", f.name, got, err)
		}
	}
}
