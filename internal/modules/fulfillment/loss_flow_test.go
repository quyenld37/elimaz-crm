package fulfillment_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Ghi hàng mất, hỏng (docs/plan/hang-mat-hong.md). Đơn D1: vA ×1 (on_hand 5), vB ×2 (on_hand 10), COD 630.000.

func (e *applyEnv) tryLoss(id uuid.UUID, out fulfillment.LossOutcome) (fulfillment.ShipmentView, error) {
	var v fulfillment.ShipmentView
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.RecordLoss(e.t.Context(), tx, id, out, order.Actor{TenantID: e.tenant, UserID: e.actor.UserID})
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func (e *applyEnv) recordLoss(id uuid.UUID, out fulfillment.LossOutcome) fulfillment.ShipmentView {
	e.t.Helper()
	v, err := e.tryLoss(id, out)
	if err != nil {
		e.t.Fatalf("ghi mất/hỏng %s: %v", out, err)
	}
	return v
}

// returnedCount cho consumer chỉ số khách nghe order.returned của đơn o rồi đọc số đơn hoàn của khách.
func (e *applyEnv) returnedCount(o order.Order) int {
	e.t.Helper()
	e.mustHandle(customer.StatsConsumer{W: customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}},
		e.lastOrderEvent(o.ID, order.TopicOrderReturned))
	var st customer.Stats
	if err := e.app(func(tx pgx.Tx) (err error) {
		st, err = customer.StatsFor(e.t.Context(), tx, o.CustomerID)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return st.ReturnedCount
}

// carrierReturn đọc phiếu hoàn của hãng của vận đơn id.
func (e *applyEnv) carrierReturn(id uuid.UUID) order.Return {
	e.t.Helper()
	var r order.Return
	if err := e.app(func(tx pgx.Tx) (err error) {
		r, err = order.CarrierReturnFor(e.t.Context(), tx, e.seller, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return r
}

// receiveDamaged: kho nhận phiếu hoàn của vận đơn id, mọi món của đơn D1 đều hỏng.
func (e *applyEnv) receiveDamaged(o order.Order, id, vA, vB uuid.UUID) {
	e.t.Helper()
	e.receiveQty(e.carrierReturn(id), order.ReceiveQtyLine{OrderItemID: itemOf(o, vA), Damaged: 1},
		order.ReceiveQtyLine{OrderItemID: itemOf(o, vB), Damaged: 2})
}

// lossResolved: việc lost_or_damaged đã đóng với resolution, người đóng là nhân viên (byStaff) hay hệ thống.
func (e *applyEnv) lossResolved(id uuid.UUID, resolution string, byStaff bool) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1 AND kind = 'lost_or_damaged'
		AND status = 'resolved' AND resolution = $2 AND (resolved_by IS NOT NULL) = $3`, id, resolution, byStaff); n != 1 {
		e.t.Fatalf("việc mất/hỏng đóng %q (nhân viên %v): %d, muốn 1", resolution, byStaff, n)
	}
}

// Hãng báo mất hay hỏng ở mọi trạng thái chưa khép, nhân viên ghi "không về kho" → mọi món thất lạc, trừ tồn, không giữ
// hàng nữa; đơn Đã hoàn; vận đơn Đã hoàn sau consumer; không sinh việc thiếu món, khách không bị tính đơn hoàn.
func TestRecordLoss_Lost(t *testing.T) {
	t.Parallel()
	pick := ev("p", fulfillment.CanonPickedUp, 8, 0)
	for _, c := range []struct {
		name   string
		before []fulfillment.CarrierEvent
		report fulfillment.Canonical
	}{
		{"chờ lấy hàng, mất", nil, fulfillment.CanonLost},
		{"đang giao, mất", []fulfillment.CarrierEvent{pick}, fulfillment.CanonLost},
		{"đang giao, hỏng", []fulfillment.CarrierEvent{pick}, fulfillment.CanonDamaged},
		{
			"giao lỗi, mất",
			[]fulfillment.CarrierEvent{pick, ev("f", fulfillment.CanonDeliveryFailed, 9, 0)},
			fulfillment.CanonLost,
		},
		{
			"đang hoàn, mất",
			[]fulfillment.CarrierEvent{pick, ev("r", fulfillment.CanonReturning, 9, 0)},
			fulfillment.CanonLost,
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e, o, vA, vB, s := newD1Shipment(t)
			e.apply(s.ID, append(c.before, ev("l", c.report, 10, 0))...)
			if r := e.view(s.ID).Loss; r == nil || r.Kind != string(c.report) || r.ReportedAt.IsZero() {
				t.Fatalf("báo mất/hỏng trên vận đơn: %+v", r)
			}

			v := e.recordLoss(s.ID, fulfillment.LossLost)
			if v.Loss != nil || v.NeedsReview || v.Status != string(fulfillment.StatusReturning) {
				t.Fatalf("vận đơn sau ghi: %s cần xem %v %+v", v.Status, v.NeedsReview, v.Loss)
			}
			e.lossResolved(s.ID, "staff_lost", true)
			e.orderIs(o.ID, order.StatusReturned)
			e.stockAll(map[uuid.UUID][3]int32{vA: {4, 0, 0}, vB: {8, 0, 0}})

			e.mustHandle(e.returnConsumer(), e.lastOrderEvent(o.ID, order.TopicOrderReturned))
			e.shipmentIs(s.ID, fulfillment.StatusReturned)
			if e.openAnomalies(s.ID, "missing_items") != 0 || e.view(s.ID).NeedsReview {
				t.Fatal("ghi mất rồi mà vẫn mở việc thiếu món")
			}
			if n := e.returnedCount(o); n != 0 {
				t.Fatalf("số đơn hoàn của khách %d, muốn 0", n)
			}
			// Bấm lần nữa: việc đã đóng, không đổi gì.
			if _, err := e.tryLoss(s.ID, fulfillment.LossLost); !errors.Is(err, fulfillment.ErrLossNotAllowed) {
				t.Fatalf("ghi lần hai: %v", err)
			}
			e.stockAll(map[uuid.UUID][3]int32{vA: {4, 0, 0}, vB: {8, 0, 0}})
		})
	}
}

// Tiền thu hộ: đang giao còn phải thu 630.000; ghi mất → hết phải thu, hãng không giữ đồng nào.
func TestRecordLoss_COD(t *testing.T) {
	t.Parallel()
	e, _, _, _, s := newD1Shipment(t)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("l", fulfillment.CanonLost, 9, 0))
	e.recordLoss(s.ID, fulfillment.LossLost)
	e.ledgerIgnoresReturnFee(s.ID)
}

// Có về kho: đơn giữ Đã xác nhận, vận đơn Đang hoàn, tồn chưa đổi; kho nhận 1 hỏng, 1 thiếu như thường (có việc thiếu món
// để đòi hãng); khách vẫn không bị tính đơn hoàn. Đang hoàn sẵn thì chỉ đóng việc.
func TestRecordLoss_ComesBack(t *testing.T) {
	t.Parallel()
	for name, returning := range map[string]bool{"đang giao": false, "đang hoàn": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e, o, vA, vB, s := newD1Shipment(t)
			e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0))
			if returning {
				e.apply(s.ID, ev("r", fulfillment.CanonReturning, 9, 0))
			}
			e.apply(s.ID, ev("l", fulfillment.CanonDamaged, 10, 0))
			if v := e.recordLoss(s.ID, fulfillment.LossReturning); v.Status != string(fulfillment.StatusReturning) ||
				v.NeedsReview {
				t.Fatalf("vận đơn: %s cần xem %v", v.Status, v.NeedsReview)
			}
			e.lossResolved(s.ID, "staff_returning", true)
			e.orderIs(o.ID, order.StatusConfirmed)
			e.stockAll(map[uuid.UUID][3]int32{vA: {5, 0, 1}, vB: {10, 0, 2}})

			e.receiveQty(e.carrierReturn(s.ID), order.ReceiveQtyLine{OrderItemID: itemOf(o, vA), Sellable: 1},
				order.ReceiveQtyLine{OrderItemID: itemOf(o, vB), Damaged: 1, Missing: 1})
			e.mustHandle(e.returnConsumer(), e.lastOrderEvent(o.ID, order.TopicOrderReturned))
			e.stockAll(map[uuid.UUID][3]int32{vA: {5, 0, 0}, vB: {9, 0, 0}})
			if e.openAnomalies(s.ID, "missing_items") != 1 {
				t.Fatal("hàng về thiếu mà không có việc thiếu món")
			}
			if n := e.returnedCount(o); n != 0 {
				t.Fatalf("số đơn hoàn của khách %d, muốn 0", n)
			}
		})
	}
}

// Từ chối, không đổi gì: hãng chưa báo mất; kết quả lạ; không có vận đơn; đơn đã giao.
func TestRecordLoss_Rejects(t *testing.T) {
	t.Parallel()
	e, o, vA, vB, s := newD1Shipment(t)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0))
	if _, err := e.tryLoss(s.ID, fulfillment.LossLost); !errors.Is(err, fulfillment.ErrLossNotAllowed) {
		t.Errorf("hãng chưa báo mất: %v", err)
	}
	if _, err := e.tryLoss(uuid.New(), fulfillment.LossLost); !errors.Is(err, fulfillment.ErrNotFound) {
		t.Errorf("không có vận đơn: %v", err)
	}
	if _, err := e.tryLoss(s.ID, "la"); !errors.Is(err, fulfillment.ErrShipInvalid) {
		t.Errorf("kết quả lạ: %v", err)
	}
	e.orderIs(o.ID, order.StatusConfirmed)
	e.shipmentIs(s.ID, fulfillment.StatusShipping)
	e.stockAll(map[uuid.UUID][3]int32{vA: {5, 0, 1}, vB: {10, 0, 2}})

	// Giao xong rồi hãng mới báo mất: việc mở, nhưng đơn đã khép nên chỉ đóng việc, không ghi mất được.
	e.apply(s.ID, ev("d", fulfillment.CanonDelivered, 9, 0), ev("l", fulfillment.CanonLost, 10, 0))
	if e.openAnomalies(s.ID, "lost_or_damaged") != 1 {
		t.Fatal("không có việc mất/hỏng")
	}
	if _, err := e.tryLoss(s.ID, fulfillment.LossLost); !errors.Is(err, fulfillment.ErrLossNotAllowed) {
		t.Errorf("đơn đã giao: %v", err)
	}
	e.orderIs(o.ID, order.StatusDelivered)
}

// Hãng tự báo tiếp sau tin mất/hỏng: đang hoàn → việc tự đóng, đơn tính là lỗi hãng; đã giao → việc tự đóng.
func TestLossReport_CarrierGoesOn(t *testing.T) {
	t.Parallel()
	e, o, vA, vB, s := newD1Shipment(t)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("l", fulfillment.CanonDamaged, 9, 0),
		ev("r", fulfillment.CanonReturning, 10, 0))
	e.lossResolved(s.ID, "carrier_returning", false)
	e.receiveDamaged(o, s.ID, vA, vB)
	if n := e.returnedCount(o); n != 0 {
		t.Errorf("số đơn hoàn của khách %d, muốn 0", n)
	}

	// Đang hoàn rồi mới báo hỏng, kho nhận hàng khi chưa ai ghi kết quả: vẫn là lỗi hãng.
	e1, o1, vA1, vB1, s1 := newD1Shipment(t)
	e1.apply(s1.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("r", fulfillment.CanonReturning, 9, 0),
		ev("l", fulfillment.CanonDamaged, 10, 0))
	e1.receiveDamaged(o1, s1.ID, vA1, vB1)
	if n := e1.returnedCount(o1); n != 0 {
		t.Errorf("báo hỏng khi đang hoàn: số đơn hoàn của khách %d, muốn 0", n)
	}

	e2, _, _, _, s2 := newD1Shipment(t)
	e2.apply(s2.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("l", fulfillment.CanonLost, 9, 0),
		ev("d", fulfillment.CanonDelivered, 10, 0))
	e2.lossResolved(s2.ID, "delivered", false)
}

// Đang chờ hủy mà hãng báo mất: ghi mất xong đơn không còn chờ hủy, việc hủy tay cũng đóng. Hãng báo đã lấy hàng khi đang
// chờ hủy: việc hủy tay tự đóng (không thì không nút nào đóng được).
func TestRecordLoss_CancelRequested(t *testing.T) {
	t.Parallel()
	e, o, vA, vB, s := newD1Shipment(t)
	e.cancelRequested(o, s.ID)
	e.addAnomaly(s.ID, "manual_cancel")
	e.apply(s.ID, ev("l", fulfillment.CanonLost, 9, 0))
	if v := e.recordLoss(s.ID, fulfillment.LossLost); v.NeedsReview {
		t.Fatal("còn việc cần xem")
	}
	e.orderIs(o.ID, order.StatusReturned)
	e.stockAll(map[uuid.UUID][3]int32{vA: {4, 0, 0}, vB: {8, 0, 0}})

	e2, o2, _, _, s2 := newD1Shipment(t)
	e2.cancelRequested(o2, s2.ID)
	e2.addAnomaly(s2.ID, "manual_cancel")
	e2.apply(s2.ID, ev("p", fulfillment.CanonPickedUp, 9, 0))
	e2.shipmentIs(s2.ID, fulfillment.StatusShipping)
	if e2.openAnomalies(s2.ID, "manual_cancel") != 0 {
		t.Fatal("hãng đã lấy hàng mà việc hủy tay còn mở")
	}

	e3, o3, _, _, s3 := newD1Shipment(t)
	e3.cancelRequested(o3, s3.ID)
	e3.addAnomaly(s3.ID, "manual_cancel")
	e3.apply(s3.ID, ev("d", fulfillment.CanonDelivered, 9, 0))
	e3.shipmentIs(s3.ID, fulfillment.StatusDelivered)
	if e3.openAnomalies(s3.ID, "manual_cancel") != 0 {
		t.Fatal("hãng đã giao mà việc hủy tay còn mở")
	}
}

// Hai người cùng bấm: đúng một lần được ghi, tồn trừ một lần.
func TestRecordLoss_Concurrent(t *testing.T) {
	t.Parallel()
	e, _, vA, vB, s := newD1Shipment(t)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("l", fulfillment.CanonLost, 9, 0))
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.tryLoss(s.ID, fulfillment.LossLost) })
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) {
		t.Fatalf("hai người cùng bấm: %v | %v", errs[0], errs[1])
	}
	e.stockAll(map[uuid.UUID][3]int32{vA: {4, 0, 0}, vB: {8, 0, 0}})
}

// Đóng tay việc mất, hỏng không giả được lần ghi mất hàng: hai cách xử lý của RecordLoss bị từ chối, chữ khác thì đóng được.
func TestResolveAnomaly_LossReserved(t *testing.T) {
	t.Parallel()
	e, _, _, _, s := newD1Shipment(t)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("l", fulfillment.CanonLost, 9, 0))
	for _, c := range []struct {
		res  string
		want error
	}{
		{"staff_lost", fulfillment.ErrShipInvalid},
		{" staff_returning ", fulfillment.ErrShipInvalid},
		{"SPX nhận đền", nil},
	} {
		if err := e.app(func(tx pgx.Tx) error {
			var id uuid.UUID
			if err := tx.QueryRow(t.Context(), `SELECT id FROM fulfillment.shipment_anomalies
				WHERE shipment_id = $1 AND kind = 'lost_or_damaged'`, s.ID).Scan(&id); err != nil {
				return err //nolint:wrapcheck // test
			}
			_, err := e.svc.ResolveAnomaly(t.Context(), tx, id, fulfillment.AnomalyResolveInput{
				Resolution: c.res, Authorize: func(uuid.UUID) error { return nil },
			}, fulfillment.Actor{TenantID: e.tenant, UserID: e.actor.UserID})
			return err //nolint:wrapcheck // test
		}); !errors.Is(err, c.want) {
			t.Errorf("%q: %v, muốn %v", c.res, err, c.want)
		}
	}
}
