package order_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
)

// "HVC hủy" (Task 593, QĐ-593-1): đơn chỉ thành cancelled qua hãng khi đang cancel_requested và hãng xác nhận hủy
// (OnShipmentCancelConfirmed) hay lệnh tạo vận đơn chết (DetachShipment) → CancelledViaCarrier true, giữ lý do của
// nhân viên. Hủy thẳng (không vận đơn), yêu cầu hủy chưa xong, hãng tự hủy vận đơn của đơn confirmed (đơn về
// confirmed, B1), hãng từ chối hủy → false.
func TestCancel_ViaCarrierFlag(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)

	direct, _, _ := e.confirmedDH01()
	e.mustCancel(direct)
	e.viaCarrierIs("hủy thẳng", direct.ID, order.StatusCancelled, false)

	viaConfirm, s1 := e.attachedDH01()
	if _, err := e.cancelAt(viaConfirm.ID, viaConfirm.Version, "", order.CancelWrongInfo, ""); err != nil {
		t.Fatal(err)
	}
	e.viaCarrierIs("yêu cầu hủy", viaConfirm.ID, order.StatusCancelRequested, false)
	if applied, err := e.carrierCancel(viaConfirm.ID, s1, true); err != nil || !applied {
		t.Fatalf("hãng xác nhận hủy: %v, %v", applied, err)
	}
	if d := e.viaCarrierIs("hãng xác nhận hủy", viaConfirm.ID, order.StatusCancelled, true); d.CancelReason == nil ||
		*d.CancelReason != order.CancelWrongInfo {
		t.Errorf("hãng xác nhận hủy: lý do %v; mong wrong_info (giữ lý do nhân viên)", d.CancelReason)
	}

	viaDetach, s2 := e.attachedDH01()
	e.mustCancel(viaDetach)
	if applied, err := e.detachBy(e.seller, viaDetach.ID, s2); err != nil || !applied {
		t.Fatalf("lệnh tạo vận đơn chết khi đang yêu cầu hủy: %v, %v", applied, err)
	}
	e.viaCarrierIs("gỡ vận đơn khi đang yêu cầu hủy", viaDetach.ID, order.StatusCancelled, true)

	carrierOnly, s3 := e.attachedDH01()
	if applied, err := e.carrierCancel(carrierOnly.ID, s3, true); err != nil || !applied {
		t.Fatalf("hãng tự hủy vận đơn: %v, %v", applied, err)
	}
	e.viaCarrierIs("hãng tự hủy vận đơn", carrierOnly.ID, order.StatusConfirmed, false)

	rejected, s4 := e.attachedDH01()
	e.mustCancel(rejected)
	if applied, err := e.carrierCancel(rejected.ID, s4, false); err != nil || !applied {
		t.Fatalf("hãng từ chối hủy: %v, %v", applied, err)
	}
	e.viaCarrierIs("hãng từ chối hủy", rejected.ID, order.StatusConfirmed, false)
}

// viaCarrierIs đọc chi tiết đơn id (order.GetDetail) và đòi trạng thái, cờ hủy qua hãng đúng như mong.
func (e *orderEnv) viaCarrierIs(step string, id uuid.UUID, status string, via bool) order.OrderDetail {
	e.t.Helper()
	var d order.OrderDetail
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		d, err = order.GetDetail(e.t.Context(), tx, e.seller, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	if d.Status != status || d.CancelledViaCarrier != via {
		e.t.Errorf("%s: %s, qua hãng %v; mong %s, %v", step, d.Status, d.CancelledViaCarrier, status, via)
	}
	return d
}
