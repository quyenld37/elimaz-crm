package fulfillment_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
)

// Task 630 (SPX, chủ shop 01/12): hãng không có API cho "khách hủy khi hàng đang đi" (Capabilities.ReturnByMessage) →
// yêu cầu hoàn KHÔNG gọi hãng: vận đơn "Chờ hoàn" (to_message) + việc Cần xem return_message nhắc nhân viên nhắn nhóm
// chung với hãng; "Đã nhắn" ghi người, lúc (messaged). Hàng về theo luồng hoàn có sẵn (returning → returned_to_shop →
// kho nhận → đơn "Hoàn"). Hãng vẫn giao thành công sau yêu cầu hoàn → Cần xem delivered_after_return. Phiếu 4.5 đang
// mở (carrier_ticket) → giữ 1.12 (lệnh command.shipment.return) như Task 622. Phí hoàn hãng báo không vào sổ COD.

const chatReason = "Khách đổi ý, không nhận"

// messageCarrier: hãng giả hoàn qua nhắn nhóm (ReturnByMessage) và vẫn có API 1.12 (ReturnModeDone) như SPX.
func messageCarrier(e *shipEnv) {
	e.carrier.SetReturnMode(fake.ReturnModeDone)
	e.carrier.SetReturnByMessage(true)
	e.useCommands(append(e.cmds, fulfillment.NewReturnCommand(e.svc)))
}

func (e *shipEnv) requestReturnWhy(id uuid.UUID, reason string) (fulfillment.ShipmentView, error) {
	var v fulfillment.ShipmentView
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.RequestReturn(e.t.Context(), tx, id, reason, nil, e.orderActor())
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func (e *shipEnv) markMessaged(id uuid.UUID) (fulfillment.ShipmentView, error) {
	var v fulfillment.ShipmentView
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.MarkReturnMessaged(e.t.Context(), tx, id, nil, e.orderActor())
		return err //nolint:wrapcheck // test
	})
	return v, err
}

// pickedUpByMessage: đơn D1, hãng nhắn nhóm, hãng đã lấy hàng (vận đơn shipping).
func pickedUpByMessage(t *testing.T) (*applyEnv, order.Order, uuid.UUID, uuid.UUID, fulfillment.Shipment) {
	t.Helper()
	e, o, vA, vB, s := newD1Shipment(t)
	messageCarrier(e.shipEnv)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0))
	return e, o, vA, vB, s
}

// chatRequested: pickedUpByMessage rồi nhân viên yêu cầu hoàn (lý do reason) → Chờ hoàn.
func chatRequested(t *testing.T, reason string) (*applyEnv, order.Order, uuid.UUID, uuid.UUID, fulfillment.Shipment) {
	t.Helper()
	e, o, vA, vB, s := pickedUpByMessage(t)
	if _, err := e.requestReturnWhy(s.ID, reason); err != nil {
		t.Fatal(err)
	}
	return e, o, vA, vB, s
}

// resolvedAs: việc Cần xem kind của vận đơn id đã đóng với cách xử lý resolution (đếm).
func (e *shipEnv) resolvedAs(id uuid.UUID, kind, resolution string) int {
	e.t.Helper()
	return e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1 AND kind = $2
		AND status = 'resolved' AND resolution = $3`, id, kind, resolution)
}

// Chờ hoàn → Đã nhắn → hãng báo đang hoàn (6001) → đã hoàn (6003) → kho nhận → đơn "Hoàn", tồn về đủ; không gọi hãng,
// không lệnh hoàn. Phí hoàn hãng báo (2.2) chỉ lưu: sổ COD của vận đơn về 0, không bút toán phí.
func TestReturnByMessage_Flow(t *testing.T) {
	t.Parallel()
	e, o, vA, vB, s := pickedUpByMessage(t)
	if v := e.shipEnv.view(s.ID); !v.ReturnRequestable || !v.ReturnByMessage || v.ReturnRequest != "" {
		t.Fatalf("trước yêu cầu: requestable %v byMessage %v %q", v.ReturnRequestable, v.ReturnByMessage, v.ReturnRequest)
	}
	v, err := e.requestReturnWhy(s.ID, chatReason)
	if err != nil || v.ReturnRequest != "to_message" || v.ReturnReason != chatReason || v.ReturnRequestable ||
		v.ReturnMessagedAt != nil {
		t.Fatalf("yêu cầu hoàn nhắn nhóm: %q %q requestable %v at %v, %v", v.ReturnRequest, v.ReturnReason,
			v.ReturnRequestable, v.ReturnMessagedAt, err)
	}
	e.drain()
	if e.returnJobs(s.ID) != 0 || e.carrier.Calls("return") != 0 {
		t.Fatalf("hãng nhắn nhóm mà có lệnh %d, gọi hãng %d", e.returnJobs(s.ID), e.carrier.Calls("return"))
	}
	if e.openAnomalies(s.ID, "return_message") != 1 {
		t.Fatal("không có việc nhắc nhắn nhóm hãng")
	}
	if _, err := e.requestReturnWhy(s.ID, ""); !errors.Is(err, fulfillment.ErrReturnRequested) {
		t.Fatalf("yêu cầu lần hai: %v, muốn ErrReturnRequested", err)
	}
	e.orderIs(o.ID, order.StatusConfirmed)

	m, err := e.markMessaged(s.ID)
	if err != nil || m.ReturnRequest != "messaged" || m.ReturnMessagedAt == nil || m.ReturnMessagedBy == nil ||
		*m.ReturnMessagedBy != e.actor.UserID {
		t.Fatalf("đã nhắn: %q at %v by %v, %v", m.ReturnRequest, m.ReturnMessagedAt, m.ReturnMessagedBy, err)
	}
	if e.openAnomalies(s.ID, "return_message") != 0 || e.resolvedAs(s.ID, "return_message", "messaged") != 1 {
		t.Fatal("bấm Đã nhắn mà việc nhắc chưa đóng")
	}
	again, err := e.markMessaged(s.ID)
	if err != nil || again.ReturnMessagedAt == nil || !again.ReturnMessagedAt.Equal(*m.ReturnMessagedAt) {
		t.Fatalf("bấm Đã nhắn lần hai đổi mốc: %v → %v, %v", m.ReturnMessagedAt, again.ReturnMessagedAt, err)
	}

	e.apply(s.ID, ev("r", fulfillment.CanonReturning, 12, 0))
	e.returningIs(o, s, vA, vB)
	in := e.input(s.ID, ev("h", fulfillment.CanonReturnedToShop, 18, 0))
	fee := int64(32000)
	in.Tracking.ReturnFeeActual = &fee
	if _, err := e.tryApply(in); err != nil {
		t.Fatal(err)
	}
	if got := e.shipEnv.view(s.ID); got.ReturnFeeActual == nil || *got.ReturnFeeActual != fee {
		t.Fatalf("phí hoàn hãng báo không lưu để tra: %v", got.ReturnFeeActual)
	}
	var r order.Return
	if err := e.app(func(tx pgx.Tx) (err error) {
		r, err = order.CarrierReturnFor(t.Context(), tx, e.seller, s.ID)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	e.receiveQty(r, order.ReceiveQtyLine{OrderItemID: itemOfOrder(t, o, vA), Sellable: 1},
		order.ReceiveQtyLine{OrderItemID: itemOfOrder(t, o, vB), Sellable: 2})
	e.orderIs(o.ID, order.StatusReturned)
	e.stockAll(map[uuid.UUID][3]int32{vA: {5, 0, 0}, vB: {10, 0, 0}})
	e.ledgerIgnoresReturnFee(s.ID)
}

// ledgerIgnoresReturnFee: giao mọi shipment.status_changed của vận đơn id cho consumer cash → sổ COD về 0 (vận đơn hoàn
// không thu), không bút toán phí (phí hoàn hãng báo không bị trừ, không tạo khoản lệch đối soát; QĐ-630-3).
func (e *applyEnv) ledgerIgnoresReturnFee(id uuid.UUID) {
	e.t.Helper()
	var evs []events.StoredEvent
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(e.t.Context(), `SELECT id, tenant_id, seq, payload FROM platform.domain_events
			WHERE aggregate_type = 'shipment' AND aggregate_id = $1 AND topic = $2 ORDER BY seq`,
			id.String(), fulfillment.TopicShipmentStatusChanged)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		defer rows.Close()
		for rows.Next() {
			ev := events.StoredEvent{
				AggregateType: "shipment", AggregateID: id.String(),
				Topic: fulfillment.TopicShipmentStatusChanged,
			}
			if err := rows.Scan(&ev.ID, &ev.TenantID, &ev.Seq, &ev.Payload); err != nil {
				return err //nolint:wrapcheck // test
			}
			evs = append(evs, ev)
		}
		return rows.Err()
	})
	if len(evs) == 0 {
		e.t.Fatal("không có shipment.status_changed")
	}
	for _, ev := range evs {
		e.mustHandle(cash.Consumer{}, ev)
	}
	b := readAs(e.shipEnv, func(ctx context.Context, tx pgx.Tx) (cash.Balances, error) {
		return cash.BalancesFor(ctx, tx, id)
	})
	if b != (cash.Balances{}) {
		e.t.Fatalf("sổ COD vận đơn hoàn: %+v, muốn mọi số dư 0", b)
	}
	if n := e.count(`SELECT count(*) FROM cash.cod_transfers WHERE shipment_id = $1 AND kind IN ('fee', 'adjustment')`,
		id); n != 0 {
		e.t.Fatalf("bút toán phí/điều chỉnh = %d, muốn 0", n)
	}
}

// Không bấm "Đã nhắn" mà hãng đã báo đang hoàn → việc nhắc tự đóng (carrier_returning).
func TestReturnByMessage_ReturningClosesReminder(t *testing.T) {
	t.Parallel()
	e, _, _, _, s := chatRequested(t, "")
	e.apply(s.ID, ev("r", fulfillment.CanonReturning, 12, 0))
	if e.openAnomalies(s.ID, "return_message") != 0 || e.resolvedAs(s.ID, "return_message", "carrier_returning") != 1 {
		t.Fatal("hãng đang hoàn mà việc nhắc nhắn nhóm còn mở")
	}
	if _, err := e.markMessaged(s.ID); !errors.Is(err, fulfillment.ErrReturnNotAllowed) {
		t.Fatalf("Đã nhắn khi vận đơn đang hoàn: %v, muốn ErrReturnNotAllowed", err)
	}
}

// Hãng vẫn giao thành công dù đã yêu cầu hoàn (nhắn nhóm, hay 1.12 đã nhận) → Cần xem delivered_after_return; đơn theo
// hãng ("Đã giao").
func TestReturnByMessage_DeliveredAfterRequest(t *testing.T) {
	t.Parallel()
	t.Run("nhắn nhóm", func(t *testing.T) {
		t.Parallel()
		e, o, _, _, s := chatRequested(t, chatReason)
		e.apply(s.ID, ev("d", fulfillment.CanonDelivered, 15, 0))
		e.orderIs(o.ID, order.StatusDelivered)
		if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1
			AND kind = 'delivered_after_return' AND status = 'open' AND detail->>'request' = 'to_message'`, s.ID); n != 1 {
			t.Fatalf("Cần xem delivered_after_return = %d, muốn 1", n)
		}
		if e.openAnomalies(s.ID, "return_message") != 0 || e.resolvedAs(s.ID, "return_message", "delivered") != 1 {
			t.Fatal("đã giao mà việc nhắc nhắn nhóm còn mở")
		}
		if !e.view(s.ID).NeedsReview {
			t.Fatal("vận đơn không cần xem")
		}
	})
	t.Run("nhắn nhóm, nhân viên ghi giao một phần", func(t *testing.T) {
		t.Parallel()
		e, o, vA, vB, s := chatRequested(t, "")
		if _, err := e.recordPartial(s.ID, td09Collected, td09Lines(o, vA, vB)...); err != nil {
			t.Fatalf("ghi giao một phần: %v", err)
		}
		if e.openAnomalies(s.ID, "delivered_after_return") != 1 || e.openAnomalies(s.ID, "return_message") != 0 ||
			e.resolvedAs(s.ID, "return_message", "delivered") != 1 {
			t.Fatalf("giao một phần sau yêu cầu hoàn: delivered_after_return %d, nhắc %d",
				e.openAnomalies(s.ID, "delivered_after_return"), e.openAnomalies(s.ID, "return_message"))
		}
	})
	t.Run("1.12 đã nhận", func(t *testing.T) {
		t.Parallel()
		e, _, _, _, s := newD1Shipment(t)
		e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0))
		// Hãng đã nhận yêu cầu 1.12 (luồng lệnh có test riêng ở return_request_flow_test.go): dựng bằng chủ bảng.
		e.ownerExec(`UPDATE fulfillment.shipments SET return_request = 'accepted', return_requested_at = now()
			WHERE id = $1`, s.ID)
		e.apply(s.ID, ev("d", fulfillment.CanonDelivered, 15, 0))
		if n := e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies WHERE shipment_id = $1
			AND kind = 'delivered_after_return' AND status = 'open' AND detail->>'request' = 'accepted'`, s.ID); n != 1 {
			t.Fatalf("Cần xem delivered_after_return = %d, muốn 1", n)
		}
	})
}

// Giao bình thường (không yêu cầu hoàn) → không có việc delivered_after_return.
func TestReturnByMessage_DeliveredWithoutRequest(t *testing.T) {
	t.Parallel()
	e, _, _, _, s := newD1Shipment(t)
	messageCarrier(e.shipEnv)
	e.apply(s.ID, ev("p", fulfillment.CanonPickedUp, 8, 0), ev("d", fulfillment.CanonDelivered, 15, 0))
	if e.openAnomalies(s.ID, "delivered_after_return") != 0 {
		t.Fatal("giao bình thường mà có Cần xem delivered_after_return")
	}
}

// Phiếu 4.5 đang mở (Cần xem carrier_ticket): hãng nhắn nhóm vẫn dùng 1.12 như Task 622 (pending, một lệnh, hãng nhận).
func TestReturnByMessage_OpenTicketUsesAPI(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	messageCarrier(e)
	_, s := e.pickedUp()
	e.ownerExec(`INSERT INTO fulfillment.shipment_anomalies (tenant_id, shipment_id, kind, detail)
		VALUES ($1, $2, 'carrier_ticket', '{}')`, e.tenant, s.ID)
	if v := e.view(s.ID); v.ReturnByMessage || !v.ReturnRequestable {
		t.Fatalf("phiếu đang mở: returnByMessage %v (muốn false: yêu cầu đi 1.12), requestable %v", v.ReturnByMessage,
			v.ReturnRequestable)
	}
	v, err := e.requestReturnWhy(s.ID, chatReason)
	if err != nil || v.ReturnRequest != "pending" || e.returnJobs(s.ID) != 1 {
		t.Fatalf("có phiếu đang xem: %q, lệnh %d, %v", v.ReturnRequest, e.returnJobs(s.ID), err)
	}
	e.drain()
	if got := e.view(s.ID); got.ReturnRequest != "accepted" || e.carrier.Calls("return") != 1 ||
		e.openAnomalies(s.ID, "return_message") != 0 {
		t.Fatalf("1.12: %q, gọi %d", got.ReturnRequest, e.carrier.Calls("return"))
	}
	if _, err := e.markMessaged(s.ID); !errors.Is(err, fulfillment.ErrReturnNotAllowed) {
		t.Fatalf("Đã nhắn khi yêu cầu qua API: %v, muốn ErrReturnNotAllowed", err)
	}
}

// Hủy đơn từ màn đơn khi vận đơn đang đi: hãng nhắn nhóm → Chờ hoàn + việc nhắc (không cancel_conflict, không gọi hãng);
// giao lại sự kiện → không đổi gì. Hãng khác → cancel_conflict như cũ, không yêu cầu hoàn.
func TestReturnByMessage_OrderCancel(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	messageCarrier(e)
	o, s := e.pickedUp()
	e.cancelOrder(o)
	v := e.view(s.ID)
	if v.ReturnRequest != "to_message" || e.openAnomalies(s.ID, "return_message") != 1 ||
		e.openAnomalies(s.ID, "cancel_conflict") != 0 || e.returnJobs(s.ID) != 0 {
		t.Fatalf("hủy đơn khi đang đi: %q, nhắc %d, conflict %d", v.ReturnRequest,
			e.openAnomalies(s.ID, "return_message"), e.openAnomalies(s.ID, "cancel_conflict"))
	}
	e.expectOrder(o.ID, order.StatusCancelRequested, &s.ID)
	if err := e.deliverCancelRequested(o.ID); err != nil {
		t.Fatalf("giao lại sự kiện: %v", err)
	}
	if e.openAnomalies(s.ID, "return_message") != 1 || e.count(`SELECT count(*) FROM fulfillment.shipment_anomalies
		WHERE shipment_id = $1 AND kind = 'return_message'`, s.ID) != 1 {
		t.Fatal("giao lại sự kiện mở việc nhắc thứ hai")
	}

	e2 := newReturnEnv(t, fake.ReturnModeDone)
	o2, s2 := e2.pickedUp()
	e2.cancelOrder(o2)
	if v := e2.view(s2.ID); v.ReturnRequest != "" || e2.openAnomalies(s2.ID, "cancel_conflict") != 1 ||
		e2.returnJobs(s2.ID) != 0 {
		t.Fatalf("hãng khác: %q, conflict %d, lệnh %d", v.ReturnRequest, e2.openAnomalies(s2.ID, "cancel_conflict"),
			e2.returnJobs(s2.ID))
	}
}

// "Đã nhắn" chỉ khi đang Chờ hoàn (nhắn nhóm); lý do quá 200 ký tự → ErrShipInvalid.
func TestReturnByMessage_Refusals(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	messageCarrier(e)
	_, s := e.pickedUp()
	if _, err := e.markMessaged(s.ID); !errors.Is(err, fulfillment.ErrReturnNotAllowed) {
		t.Fatalf("Đã nhắn khi chưa yêu cầu: %v", err)
	}
	long := make([]rune, 201)
	for i := range long {
		long[i] = 'a'
	}
	if _, err := e.requestReturnWhy(s.ID, string(long)); !errors.Is(err, fulfillment.ErrShipInvalid) {
		t.Fatalf("lý do 201 ký tự: %v, muốn ErrShipInvalid", err)
	}
}
