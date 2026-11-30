package fulfillment_test

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"testing"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// splitCarrier là adapter thử chỉ có SplitWebhook: trả sigs, hoặc err.
type splitCarrier struct {
	fulfillment.Unsupported
	sigs []fulfillment.WebhookSignal
	err  error
}

func (splitCarrier) Key() string { return "fake" }

func (c splitCarrier) SplitWebhook([]byte) ([]fulfillment.WebhookSignal, error) { return c.sigs, c.err }

const (
	rkA = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	rkB = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
)

// SplitSignals: mỗi tín hiệu → carrier.signal định tuyến carrier_account:<routeKey>, chống trùng routeKey:eventKey
// (hãng không cho khóa: sha256 của thân + chỉ số), OrderKey shipment:<mã CRM hoặc mã hãng>; thiếu cả hai mã → invalid.
func TestSplitSignals(t *testing.T) {
	t.Parallel()
	raw := []byte(`{"any":"body"}`)
	sum := sha256.Sum256(raw)
	h := hex.EncodeToString(sum[:])
	a := splitCarrier{sigs: []fulfillment.WebhookSignal{
		{EventKey: "e1", TrackingCode: "FK0001"},
		{EventKey: "e2", TrackingCode: "FK0002", ShipmentCode: "E261121AAAAAA"},
		{TrackingCode: "FK0003"},
		{EventKey: "e4"},
	}}
	res, err := fulfillment.SplitSignals(a, raw, rkA)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Events) != 3 || res.Skipped["invalid"] != 1 {
		t.Fatalf("Split = %d sự kiện, bỏ %v", len(res.Events), res.Skipped)
	}
	want := []struct {
		dedupe, order string
		sig           fulfillment.Signal
	}{
		{rkA + ":e1", "shipment:FK0001", fulfillment.Signal{RouteKey: rkA, EventKey: "e1", TrackingCode: "FK0001"}},
		{rkA + ":e2", "shipment:E261121AAAAAA", fulfillment.Signal{
			RouteKey: rkA, EventKey: "e2", TrackingCode: "FK0002", ShipmentCode: "E261121AAAAAA",
		}},
		{rkA + ":" + h + ":2", "shipment:FK0003", fulfillment.Signal{RouteKey: rkA, EventKey: h + ":2", TrackingCode: "FK0003"}},
	}
	for i, w := range want {
		e := res.Events[i]
		var sig fulfillment.Signal
		if err := json.Unmarshal(e.Payload, &sig); err != nil {
			t.Fatal(err)
		}
		if e.Type != fulfillment.SignalType || e.DedupeKey != w.dedupe || e.OrderKey != w.order ||
			e.Route != (webhooks.Route{Kind: fulfillment.RouteKindCarrierAccount, ExternalKey: rkA}) || sig != w.sig {
			t.Errorf("sự kiện %d = %+v, tín hiệu %+v; muốn %+v", i, e, sig, w)
		}
	}
	// Cùng thân ở tài khoản khác: khóa chống trùng khác (theo tài khoản hãng).
	other, err := fulfillment.SplitSignals(a, raw, rkB)
	if err != nil || other.Events[0].DedupeKey == res.Events[0].DedupeKey || other.Events[2].DedupeKey == res.Events[2].DedupeKey {
		t.Fatalf("tài khoản khác cùng khóa chống trùng: %+v %v", other.Events, err)
	}
}

// Gói không có routeKey (đường /hooks/<hãng> cũ) → ErrNoRouteKey; thân hãng không đọc được → lỗi.
func TestSplitSignals_Errors(t *testing.T) {
	t.Parallel()
	ok := splitCarrier{sigs: []fulfillment.WebhookSignal{{EventKey: "e1", TrackingCode: "FK1"}}}
	if _, err := fulfillment.SplitSignals(ok, []byte(`{}`), ""); !errors.Is(err, fulfillment.ErrNoRouteKey) {
		t.Fatalf("không routeKey = %v, muốn ErrNoRouteKey", err)
	}
	bad := splitCarrier{err: errors.New("thân hỏng")}
	if _, err := fulfillment.SplitSignals(bad, []byte(`x`), rkA); err == nil {
		t.Fatal("thân không đọc được mà không lỗi")
	}
}

// appCarrier là splitCarrier khai webhook theo ứng dụng (một URL /hooks/<hãng> cho cả app-id, như SPX).
type appCarrier struct{ splitCarrier }

func (appCarrier) AppWebhook() bool { return true }

// offCarrier hiện thực AppWebhookAdapter nhưng trả false: coi như không khai.
type offCarrier struct{ splitCarrier }

func (offCarrier) AppWebhook() bool { return false }

// SplitAppSignals (Task 619): hãng khai webhook theo ứng dụng và có khóa tuyến được chỉ → tách y như SplitSignals với
// khóa đó (cùng Route, DedupeKey, payload); khai mà chưa chỉ khóa → ErrNoAppRoute; không khai (không hiện thực, hoặc
// trả false) → ErrNoRouteKey như cũ.
func TestSplitAppSignals(t *testing.T) {
	t.Parallel()
	raw := []byte(`{"any":"body"}`)
	sigs := []fulfillment.WebhookSignal{{EventKey: "e1", TrackingCode: "SPX1"}, {EventKey: "e2"}}
	app := appCarrier{splitCarrier{sigs: sigs}}
	got, err := fulfillment.SplitAppSignals(app, raw, rkA)
	if err != nil {
		t.Fatal(err)
	}
	want, err := fulfillment.SplitSignals(app, raw, rkA)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Events) != 1 || got.Skipped["invalid"] != 1 || got.Events[0].DedupeKey != want.Events[0].DedupeKey ||
		got.Events[0].Route != want.Events[0].Route || string(got.Events[0].Payload) != string(want.Events[0].Payload) {
		t.Fatalf("SplitAppSignals = %+v, muốn như SplitSignals %+v", got, want)
	}
	if _, err := fulfillment.SplitAppSignals(app, raw, ""); !errors.Is(err, fulfillment.ErrNoAppRoute) {
		t.Fatalf("khai mà chưa chỉ khóa = %v, muốn ErrNoAppRoute", err)
	}
	for name, a := range map[string]fulfillment.CarrierAdapter{
		"không hiện thực": splitCarrier{sigs: sigs}, "trả false": offCarrier{splitCarrier{sigs: sigs}},
	} {
		if _, err := fulfillment.SplitAppSignals(a, raw, rkA); !errors.Is(err, fulfillment.ErrNoRouteKey) {
			t.Errorf("%s: = %v, muốn ErrNoRouteKey", name, err)
		}
	}
	if !fulfillment.IsAppWebhook(app) || fulfillment.IsAppWebhook(offCarrier{}) || fulfillment.IsAppWebhook(splitCarrier{}) {
		t.Fatal("IsAppWebhook sai")
	}
}

// Task 622 (620): tín hiệu có Skip (SPX 4.2, 4.3) không thành sự kiện, đếm vào Skipped; tín hiệu có phiếu mang ticket
// trong payload, tín hiệu thường thì không.
func TestSplitSignals_SkipAndTicket(t *testing.T) {
	t.Parallel()
	a := splitCarrier{sigs: []fulfillment.WebhookSignal{
		{Skip: "order_create_progress"},
		{EventKey: "e1", TrackingCode: "FK1"},
		{EventKey: "e2", TrackingCode: "FK2", Ticket: fulfillment.CarrierTicket{ID: "ET1", Status: "2", PreRTS: true}},
	}}
	res, err := fulfillment.SplitSignals(a, []byte(`{}`), rkA)
	if err != nil || len(res.Events) != 2 || res.Skipped["order_create_progress"] != 1 {
		t.Fatalf("Split = %+v %v", res, err)
	}
	var s1, s2 fulfillment.Signal
	if json.Unmarshal(res.Events[0].Payload, &s1) != nil || json.Unmarshal(res.Events[1].Payload, &s2) != nil {
		t.Fatal("payload không đọc được")
	}
	if s1.Ticket != nil || s2.Ticket == nil || *s2.Ticket != (fulfillment.CarrierTicket{ID: "ET1", Status: "2", PreRTS: true}) {
		t.Fatalf("ticket = %+v, %+v", s1.Ticket, s2.Ticket)
	}
}
