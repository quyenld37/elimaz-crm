package fulfillment_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
)

// Task 628 — hãng báo "thất bại chung" (SPX 13001, 13101, 13401…; CarrierError.SafeRetry): lệnh ghi tự thử lại có giãn
// cách, tối đa 4 lần chạy, rồi mới ra Cần xem; thông điệp hãng hiện trong Cần xem; hãng hủy thật thì Cần xem tự đóng.

// genericErr là lỗi "thất bại chung" mà adapter SPX trả (chưa gửi, gửi lại an toàn, kèm thông điệp đã che).
func genericErr(code, msg string) error {
	return &fulfillment.CarrierError{
		Class: fulfillment.ClassNotSentRetry, Code: code, Err: fulfillment.ErrNotSent, SafeRetry: true, Message: msg,
	}
}

// genericErrs là n lỗi genericErr giống nhau.
func genericErrs(n int, code, msg string) []error {
	errs := make([]error, n)
	for i := range errs {
		errs[i] = genericErr(code, msg)
	}
	return errs
}

// jobByKey là trạng thái và số lần chạy của lệnh mang khóa key (mẫu LIKE: "return:<id>:%").
func (e *shipEnv) jobByKey(key string) (status string, attempts int) {
	e.t.Helper()
	for _, s := range []string{"pending", "running", "done", "dead", "in_doubt", "expired"} {
		if n := e.count("SELECT count(*) FROM platform.jobs WHERE dedupe_key LIKE $1 AND status = $2", key, s); n == 1 {
			return s, e.count("SELECT attempts FROM platform.jobs WHERE dedupe_key LIKE $1", key)
		}
	}
	e.t.Fatalf("không có lệnh %s", key)
	return "", 0
}

// createKey là khóa lệnh tạo lần gửi đầu của vận đơn id; addressKey là khóa lệnh sửa địa chỉ của yêu cầu id.
func (*shipEnv) createKey(id uuid.UUID) string { return "create:" + id.String() + ":1" }

func (*shipEnv) addressKey(id uuid.UUID) string { return "address:" + id.String() }

// retryDue cho lệnh pending mang khóa key tới hạn ngay rồi chạy worker; trả trạng thái sau đó.
func (e *shipEnv) retryDue(key string) string {
	e.t.Helper()
	e.ownerExec("UPDATE platform.jobs SET run_at = now() - interval '1 second' WHERE dedupe_key LIKE $1 AND status = 'pending'", key)
	e.drain()
	st, _ := e.jobByKey(key)
	return st
}

// reviewLabel là label của việc Cần xem loại kind của vận đơn id ("" khi không có).
func (e *shipEnv) reviewLabel(id uuid.UUID, kind string) string {
	e.t.Helper()
	page := e.review(newListsModule(e, time.Now), fulfillment.ReviewFilter{AllWarehouses: true})
	for _, it := range page.Items {
		if it.ShipmentID == id && it.Kind == kind {
			return it.Label
		}
	}
	return ""
}

// Hủy: 13001 một lần → lệnh hẹn lại (không dead, không Cần xem), lần sau hãng hủy → vận đơn cancelled; gọi hãng 2 lần.
func TestCarrierRetry_CancelGenericThenDone(t *testing.T) {
	t.Parallel()
	e := newCancelEnv(t)
	_, _, s := e.shipped(1)
	e.carrier.PushFail("cancel", genericErr("spx_13001", "Cancel Order Failed."))
	if _, err := e.cancelShipment(s.ID, false); err != nil {
		t.Fatal(err)
	}
	e.drain()
	key := "cancel:" + s.ID.String()
	if st, n := e.jobByKey(key); st != "pending" || n != 1 || e.openAnomalies(s.ID, "manual_cancel") != 0 {
		t.Fatalf("sau 13001: lệnh %s lần %d, manual_cancel %d", st, n, e.openAnomalies(s.ID, "manual_cancel"))
	}
	if st := e.retryDue(key); st != "done" {
		t.Fatalf("lần hai: lệnh %s", st)
	}
	e.expectView(s.ID, "cancelled", "replace")
	if e.carrier.Calls("cancel") != 2 {
		t.Fatalf("gọi hủy %d lần, muốn 2", e.carrier.Calls("cancel"))
	}
}

// Hủy: 13001 mãi → đúng 4 lần chạy (5 s, 30 s, 2 phút giữa các lần) rồi dead, việc manual_cancel mở, Cần xem hiện
// thông điệp của hãng kèm mã. Sau đó hãng hủy thật (tra trạng thái ra cancelled) → vận đơn cancelled, manual_cancel tự
// đóng (resolution carrier_cancelled), needs_review về false.
func TestCarrierRetry_CancelGenericExhaustedThenCarrierCancels(t *testing.T) {
	t.Parallel()
	e := newCancelEnv(t)
	_, _, s := e.shipped(1)
	e.carrier.PushFail("cancel", genericErrs(10, "spx_13001", "Cancel Order Failed.")...)
	if _, err := e.cancelShipment(s.ID, false); err != nil {
		t.Fatal(err)
	}
	e.drain()
	key := "cancel:" + s.ID.String()
	st := ""
	for range 6 {
		if st = e.retryDue(key); st != "pending" {
			break
		}
	}
	if _, n := e.jobByKey(key); st != "dead" || n != 4 || e.carrier.Calls("cancel") != 4 {
		t.Fatalf("lệnh %s sau %d lần, gọi hãng %d lần; muốn dead sau 4", st, n, e.carrier.Calls("cancel"))
	}
	if e.openAnomalies(s.ID, "manual_cancel") != 1 || !e.view(s.ID).NeedsReview {
		t.Fatal("hết lượt mà không có việc manual_cancel")
	}
	if l := e.reviewLabel(s.ID, "manual_cancel"); !strings.Contains(l, "spx_13001") || !strings.Contains(l, "Cancel Order Failed.") {
		t.Fatalf("Cần xem không hiện thông điệp hãng: %q", l)
	}

	e.carrier.Advance(s.TrackingCode, fake.RawCancelled)
	e.syncNow(s.ID)
	v := e.expectView(s.ID, "cancelled", "replace")
	if e.openAnomalies(s.ID, "manual_cancel") != 0 || v.NeedsReview {
		t.Fatalf("hãng đã hủy mà Cần xem còn mở: manual_cancel %d, needsReview %v", e.openAnomalies(s.ID, "manual_cancel"), v.NeedsReview)
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1 AND kind = 'manual_cancel'
		AND resolution = 'carrier_cancelled' AND resolved_by IS NULL`, s.ID); n != 1 {
		t.Fatalf("việc tự đóng không ghi cách xử lý carrier_cancelled: %d", n)
	}
}

// Tạo: 13101 một lần → hẹn lại, lần sau tạo được (đúng một kiện); 13101 mãi → 4 lần chạy rồi in_doubt (không rõ: tra
// lại theo mã, hãng có thể đã giữ đơn), vận đơn không bị coi là "chưa tạo".
func TestCarrierRetry_CreateGeneric(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	e.carrier.PushFail("create", genericErr("spx_13101", "Create Order Failed."))
	o, _ := e.order(1)
	s := e.mustCreateShipment(o.ID)
	e.drain()
	key := e.createKey(s.ID)
	if st, n := e.jobByKey(key); st != "pending" || n != 1 {
		t.Fatalf("sau 13101: lệnh %s lần %d", st, n)
	}
	if st := e.retryDue(key); st != "done" || e.shipment(s.ID).TrackingCode == "" || e.carrier.Parcels() != 1 {
		t.Fatalf("lần hai: lệnh %s, mã %q, %d kiện", st, e.shipment(s.ID).TrackingCode, e.carrier.Parcels())
	}

	e.carrier.PushFail("create", genericErrs(10, "spx_13101", "Create Order Failed.")...)
	o2, _ := e.order(1)
	s2 := e.mustCreateShipment(o2.ID)
	e.drain()
	key2 := e.createKey(s2.ID)
	st := ""
	for range 6 {
		if st = e.retryDue(key2); st != "pending" {
			break
		}
	}
	if _, n := e.jobByKey(key2); st != "in_doubt" || n != 4 {
		t.Fatalf("13101 mãi: lệnh %s sau %d lần, muốn in_doubt sau 4", st, n)
	}
	if v := e.view(s2.ID); v.Status != "creating" || v.CreateState != "unknown" || !v.NeedsReview {
		t.Fatalf("vận đơn = %s %s cần xem %v, muốn creating unknown", v.Status, v.CreateState, v.NeedsReview)
	}
	if l := e.reviewLabel(s2.ID, "in_doubt_create"); !strings.Contains(l, "Create Order Failed.") {
		t.Fatalf("Cần xem không hiện thông điệp hãng: %q", l)
	}
}

// Tạo: 13101 rồi lần gửi lại chưa tới hãng (503) hay bị từ chối → in_doubt, vận đơn không rõ: lần đầu hãng có thể đã giữ
// đơn nên không được kết luận chưa gửi (nhân viên sửa rồi gửi mã mới là thành hai vận đơn) hay hủy vận đơn.
func TestCarrierRetry_CreateGenericThenRefusedIsInDoubt(t *testing.T) {
	t.Parallel()
	for name, second := range map[string]error{
		"chưa gửi": &fulfillment.CarrierError{Class: fulfillment.ClassNotSentRetry, Code: "http_503", Err: fulfillment.ErrNotSent},
		"từ chối":  &fulfillment.CarrierError{Class: fulfillment.ClassRejected, Code: "spx_13102", Err: fulfillment.ErrRejected},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newShipEnv(t)
			e.carrier.PushFail("create", genericErr("spx_13101", "Create Order Failed."), second)
			o, _ := e.order(1)
			s := e.mustCreateShipment(o.ID)
			e.drain()
			if st := e.retryDue(e.createKey(s.ID)); st != "in_doubt" {
				t.Fatalf("lần hai: lệnh %s, muốn in_doubt", st)
			}
			if v := e.view(s.ID); v.Status != "creating" || v.CreateState != "unknown" {
				t.Fatalf("vận đơn = %s %s, muốn creating unknown", v.Status, v.CreateState)
			}
		})
	}
}

// Sửa địa chỉ: 13401 → hẹn lại; lần gửi lại hãng "không" — lỗi từ chối hay KẾT QUẢ "không sửa" (UpdateRejected) →
// không rõ (in_doubt), không ghi là hãng từ chối (lần trước có thể đã sửa dù báo lỗi); gọi hãng đúng 2 lần. Lỗi chưa
// gửi thường (không SafeRetry) vẫn dead ngay như cũ.
func TestCarrierRetry_UpdateRefusedAfterRetryIsInDoubt(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name string
		mode string
		errs []error
	}{
		{"lỗi từ chối", fake.UpdateModeDone, []error{genericErr("spx_13401", "Update Order Failed."), fulfillment.ErrRejected}},
		{"kết quả không sửa", fake.UpdateModeRejected, []error{genericErr("spx_13401", "Update Order Failed.")}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e, _ := newAddressEnv(t, c.mode)
			_, _, s := e.shipped(1)
			e.carrier.PushFail("update_address", c.errs...)
			req := e.mustRequestAddress(s.ID)
			e.drain()
			key := e.addressKey(req.ID)
			if st, n := e.jobByKey(key); st != "pending" || n != 1 {
				t.Fatalf("sau 13401: lệnh %s lần %d", st, n)
			}
			if st := e.retryDue(key); st != "in_doubt" || e.carrier.Calls("update_address") != 2 {
				t.Fatalf("lần gửi lại bị \"không\": lệnh %s, gọi %d, muốn in_doubt sau 2", st, e.carrier.Calls("update_address"))
			}
		})
	}
	t.Run("chưa gửi thường", func(t *testing.T) {
		t.Parallel()
		e, _ := newAddressEnv(t, fake.UpdateModeDone)
		_, _, s := e.shipped(1)
		e.carrier.PushFail("update_address", fulfillment.ErrNotSent)
		req := e.mustRequestAddress(s.ID)
		e.drain()
		if st, n := e.jobByKey(e.addressKey(req.ID)); st != "dead" || n != 1 {
			t.Fatalf("chưa gửi thường: lệnh %s lần %d, muốn dead ngay", st, n)
		}
	})
}

// Hoàn (1.12): 13403 một lần rồi hãng nhận → accepted, gọi 2 lần; 13403 rồi lần gửi lại hãng trả "không hoàn"
// (UpdateRejected) hay lỗi từ chối → không rõ (in_doubt), không ghi "hãng từ chối"; 13403 mãi → 4 lần chạy rồi failed
// (Cần xem return_request_failed) kèm thông điệp hãng.
func TestCarrierRetry_ReturnGeneric(t *testing.T) {
	t.Parallel()
	e := newReturnEnv(t, fake.ReturnModeDone)
	_, s := e.pickedUp()
	e.carrier.PushFail("return", genericErr("spx_13403", "Sorry, confirm order failed."))
	if _, err := e.requestReturn(s.ID); err != nil {
		t.Fatal(err)
	}
	e.drain()
	key := "return:" + s.ID.String() + ":%"
	if st, n := e.jobByKey(key); st != "pending" || n != 1 {
		t.Fatalf("sau 13403: lệnh %s lần %d", st, n)
	}
	if st := e.retryDue(key); st != "done" || e.view(s.ID).ReturnRequest != "accepted" || e.carrier.Calls("return") != 2 {
		t.Fatalf("lần hai: lệnh %s, yêu cầu %q, gọi %d", st, e.view(s.ID).ReturnRequest, e.carrier.Calls("return"))
	}

	for _, c := range []struct {
		name string
		mode string
		errs []error
	}{
		{"kết quả không hoàn", fake.ReturnModeRejected, []error{genericErr("spx_13403", "")}},
		{"lỗi từ chối", fake.ReturnModeDone, []error{genericErr("spx_13403", ""), fulfillment.ErrRejected}},
	} {
		e.carrier.SetReturnMode(c.mode)
		_, s := e.pickedUp()
		e.carrier.PushFail("return", c.errs...)
		if _, err := e.requestReturn(s.ID); err != nil {
			t.Fatal(err)
		}
		e.drain()
		if st := e.retryDue("return:" + s.ID.String() + ":%"); st != "in_doubt" {
			t.Fatalf("%s ở lần gửi lại: lệnh %s, muốn in_doubt", c.name, st)
		}
	}

	e.carrier.SetReturnMode(fake.ReturnModeDone)
	_, s3 := e.pickedUp()
	e.carrier.PushFail("return", genericErrs(10, "spx_13403", "Sorry, confirm order failed.")...)
	if _, err := e.requestReturn(s3.ID); err != nil {
		t.Fatal(err)
	}
	e.drain()
	key3 := "return:" + s3.ID.String() + ":%"
	st := ""
	for range 6 {
		if st = e.retryDue(key3); st != "pending" {
			break
		}
	}
	if _, n := e.jobByKey(key3); st != "done" || n != 4 || e.view(s3.ID).ReturnRequest != "failed" {
		t.Fatalf("13403 mãi: lệnh %s sau %d lần, yêu cầu %q; muốn done failed sau 4", st, n, e.view(s3.ID).ReturnRequest)
	}
	if l := e.reviewLabel(s3.ID, "return_request_failed"); !strings.Contains(l, "spx_13403") {
		t.Fatalf("Cần xem không hiện lỗi hãng: %q", l)
	}
}
