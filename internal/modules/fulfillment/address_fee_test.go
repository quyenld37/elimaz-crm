package fulfillment_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Xem trước phí đổi địa chỉ (Task 624, SPX 2.3): RequestAddressFee ghi dòng pending + lệnh command.shipment.address_fee;
// lệnh gọi EstimateAddressFee ngoài transaction rồi ghi ok kèm hai số phí hay error kèm mã. Vận đơn, đơn không đổi.

// newAddressFeeEnv: shipEnv có lệnh xem trước phí trong worker, hãng giả ước tính theo chế độ mode.
func newAddressFeeEnv(t *testing.T, mode string) *shipEnv {
	t.Helper()
	e := newShipEnv(t)
	e.carrier.SetAddressFeeMode(mode)
	e.useCommands(append(e.cmds, fulfillment.NewAddressFeeCommand(e.svc)))
	return e
}

func (e *shipEnv) requestFee(id uuid.UUID, in fulfillment.AddressFeeInput) (fulfillment.AddressFeeEstimate, error) {
	var v fulfillment.AddressFeeEstimate
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.RequestAddressFee(e.t.Context(), tx, id, in, e.orderActor())
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func (e *shipEnv) feeOf(shipmentID, id uuid.UUID) (fulfillment.AddressFeeEstimate, error) {
	var v fulfillment.AddressFeeEstimate
	err := e.app(func(tx pgx.Tx) (err error) {
		v, err = fulfillment.AddressFeeEstimateOf(e.t.Context(), tx, shipmentID, id)
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func hcmWard() fulfillment.AddressFeeInput {
	return fulfillment.AddressFeeInput{ProvinceCode: "79", WardCode: "26734"}
}

// Hãng ước tính được: vận đơn chờ lấy có cờ AddressFeePreview; yêu cầu → pending + một lệnh; chạy lệnh → ok với đúng
// hai số phí, hãng nhận đúng tỉnh/phường; vận đơn không đổi (version, trạng thái); đọc bằng vận đơn khác → ErrNotFound;
// Authorize từ chối → trả nguyên lỗi, không ghi; thiếu phường → ErrAddressUnmapped.
func TestAddressFee_Flow(t *testing.T) {
	t.Parallel()
	e := newAddressFeeEnv(t, fake.AddressFeeModeOK)
	_, _, s := e.shipped(1)
	before := e.view(s.ID)
	if !before.AddressFeePreview {
		t.Fatalf("vận đơn %s của hãng ước tính được phải có AddressFeePreview", before.Status)
	}
	est, err := e.requestFee(s.ID, hcmWard())
	if err != nil || est.Status != "pending" || est.ID == uuid.Nil {
		t.Fatalf("RequestAddressFee = %+v %v", est, err)
	}
	if n := e.count("SELECT count(*) FROM platform.jobs WHERE kind = $1 AND dedupe_key = $2",
		fulfillment.AddressFeeKind().Name, "addrfee:"+est.ID.String()); n != 1 {
		t.Fatalf("lệnh xem trước phí = %d, muốn 1", n)
	}
	e.drain()
	got, err := e.feeOf(s.ID, est.ID)
	if err != nil || got.Status != "ok" || got.ShippingFee == nil || *got.ShippingFee != fake.AddressFeeShipping ||
		got.AdjustmentFee == nil || *got.AdjustmentFee != fake.AddressFeeAdjust || got.ErrorCode != "" {
		t.Fatalf("kết quả = %+v %v", got, err)
	}
	if calls := e.carrier.AddressFeeCalls(); len(calls) != 1 || calls[0].ProvinceCode != "79" || calls[0].WardCode != "26734" {
		t.Fatalf("hãng nhận %+v", calls)
	}
	if after := e.view(s.ID); after.Version != before.Version || after.Status != before.Status {
		t.Fatalf("xem trước phí đổi vận đơn: %d/%s → %d/%s", before.Version, before.Status, after.Version, after.Status)
	}
	if _, err := e.feeOf(uuid.New(), est.ID); !errors.Is(err, fulfillment.ErrNotFound) {
		t.Fatalf("đọc bằng vận đơn khác: %v, muốn ErrNotFound", err)
	}
	errScope := errors.New("ngoài phạm vi")
	deny := hcmWard()
	deny.Authorize = func(uuid.UUID) error { return errScope }
	if _, err := e.requestFee(s.ID, deny); !errors.Is(err, errScope) {
		t.Fatalf("Authorize từ chối: %v", err)
	}
	if _, err := e.requestFee(s.ID, fulfillment.AddressFeeInput{ProvinceCode: "79"}); !errors.Is(err, fulfillment.ErrAddressUnmapped) {
		t.Fatalf("thiếu phường: %v, muốn ErrAddressUnmapped", err)
	}
	if n := e.count("SELECT count(*) FROM fulfillment.address_fee_estimates WHERE shipment_id = $1", s.ID); n != 1 {
		t.Fatalf("dòng ước tính = %d, muốn 1 (lần bị từ chối không ghi)", n)
	}
}

// Hãng không ước tính qua API → không có cờ, yêu cầu → ErrAddressFeeNotAvailable, không ghi; hãng thôi ước tính khi lệnh
// chưa chạy → error not_available, không gọi hãng.
func TestAddressFee_NotAvailable(t *testing.T) {
	t.Parallel()
	e := newAddressFeeEnv(t, "")
	_, _, s := e.shipped(1)
	if e.view(s.ID).AddressFeePreview {
		t.Fatal("hãng không ước tính mà vẫn có AddressFeePreview")
	}
	if _, err := e.requestFee(s.ID, hcmWard()); !errors.Is(err, fulfillment.ErrAddressFeeNotAvailable) {
		t.Fatalf("hãng không ước tính: %v", err)
	}
	if _, err := e.requestFee(uuid.New(), hcmWard()); !errors.Is(err, fulfillment.ErrNotFound) {
		t.Fatalf("vận đơn lạ: %v", err)
	}
	e.carrier.SetAddressFeeMode(fake.AddressFeeModeOK)
	est, err := e.requestFee(s.ID, hcmWard())
	if err != nil {
		t.Fatal(err)
	}
	e.carrier.SetAddressFeeMode("")
	e.drain()
	if got, err := e.feeOf(s.ID, est.ID); err != nil || got.Status != "error" || got.ErrorCode != "not_available" {
		t.Fatalf("hãng thôi ước tính: %+v %v", got, err)
	}
	if n := len(e.carrier.AddressFeeCalls()); n != 0 {
		t.Fatalf("gọi hãng %d lần, muốn 0", n)
	}
}

// Lỗi của hãng → error kèm mã (từ chối: mã hãng; không rõ: carrier_unknown), gọi hãng đúng một lần (xem trước không
// in_doubt, không tự gửi lại).
func TestAddressFee_Errors(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ mode, code string }{
		{fake.AddressFeeModeRejected, "fake_location"},
		{fake.AddressFeeModeTimeout, "carrier_unknown"},
	} {
		t.Run(c.mode, func(t *testing.T) {
			e := newAddressFeeEnv(t, c.mode)
			_, _, s := e.shipped(1)
			est, err := e.requestFee(s.ID, hcmWard())
			if err != nil {
				t.Fatal(err)
			}
			e.drain()
			e.resolveInDoubt()
			e.drain()
			got, err := e.feeOf(s.ID, est.ID)
			if err != nil || got.Status != "error" || got.ErrorCode != c.code || got.ShippingFee != nil {
				t.Fatalf("kết quả = %+v %v, muốn error %s", got, err, c.code)
			}
			if n := len(e.carrier.AddressFeeCalls()); n != 1 {
				t.Fatalf("gọi hãng %d lần, muốn 1", n)
			}
		})
	}
}

// Lệnh kết thúc không qua done (dead, expired) khi dòng còn pending → error timeout; in_doubt (Lookup not_sent, chạy lại)
// không đổi gì; dòng đã có kết quả thì OnDone không đổi gì.
func TestAddressFee_Terminal(t *testing.T) {
	t.Parallel()
	e := newAddressFeeEnv(t, fake.AddressFeeModeOK)
	_, _, s := e.shipped(1)
	est, err := e.requestFee(s.ID, hcmWard())
	if err != nil {
		t.Fatal(err)
	}
	cmd := fulfillment.NewAddressFeeCommand(e.svc)
	payload, _ := json.Marshal(map[string]any{"estimateId": est.ID, "shipmentId": s.ID})
	j := queue.Job{ID: uuid.New(), TenantID: &e.shop.Tenant, Payload: payload}
	if err := e.app(func(tx pgx.Tx) error { return cmd.OnTerminal(e.t.Context(), j, queue.StatusInDoubt, tx) }); err != nil {
		t.Fatal(err)
	}
	if got, _ := e.feeOf(s.ID, est.ID); got.Status != "pending" {
		t.Fatalf("in_doubt (sẽ chạy lại) không được ghi kết quả: %+v", got)
	}
	if err := e.app(func(tx pgx.Tx) error { return cmd.OnTerminal(e.t.Context(), j, queue.StatusExpired, tx) }); err != nil {
		t.Fatal(err)
	}
	got, err := e.feeOf(s.ID, est.ID)
	if err != nil || got.Status != "error" || got.ErrorCode != "timeout" {
		t.Fatalf("hết hạn: %+v %v", got, err)
	}
	ok := json.RawMessage(`{"status":"ok","shippingFee":1,"adjustmentFee":2}`)
	if err := e.app(func(tx pgx.Tx) error { return cmd.OnDone(e.t.Context(), j, ok, tx) }); err != nil {
		t.Fatal(err)
	}
	if got, _ := e.feeOf(s.ID, est.ID); got.Status != "error" || got.ErrorCode != "timeout" {
		t.Fatalf("ghi lần hai đổi kết quả: %+v", got)
	}
}
