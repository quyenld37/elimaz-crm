package httpapi

import (
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

const draftQuotes = "/api/v1/shipping-quotes"

// seenQuoteCarrier là hãng giả ghi lại đầu vào báo phí gần nhất.
type seenQuoteCarrier struct {
	apiQuoteCarrier
	mu   sync.Mutex
	last fulfillment.QuoteInput
}

func (c *seenQuoteCarrier) Quote(_ context.Context, _ fulfillment.Account, in fulfillment.QuoteInput) ([]fulfillment.QuoteResult, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.last = in
	return c.results, c.err
}

func (c *seenQuoteCarrier) input() fulfillment.QuoteInput {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.last
}

// newDraftQuoteServer: qa báo hai phí, qb lỗi; shipAll có fulfillment.quote mọi kho, shipW2 chỉ ở kho khác.
func newDraftQuoteServer(t *testing.T) (*orderAPIEnv, http.Handler, *seenQuoteCarrier) {
	t.Helper()
	e := newOrderAPIEnv(t)
	tenant := e.shop.Tenant
	a := &seenQuoteCarrier{apiQuoteCarrier: apiQuoteCarrier{key: "qa", results: []fulfillment.QuoteResult{
		{Service: "EXP", Total: 41000}, {Service: "STD", ServiceName: "Tiêu chuẩn", Total: 28000, ExpectedDays: 3},
	}}}
	reg, err := fulfillment.NewRegistry(a, apiQuoteCarrier{key: "qb", err: fulfillment.ErrRejected})
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"qa", "qb"} {
		in := fulfillment.SeedAccountInput{SellerID: e.shop.Seller, WarehouseID: e.shop.Warehouse, CarrierKey: k, Name: "Hãng " + k, ExternalAccountRef: k + "-1"}
		e.staff.Exec(t, tenant, func(tx pgx.Tx) error {
			_, err := fulfillment.EnsureCarrierAccount(t.Context(), tx, in)
			return err //nolint:wrapcheck // test
		})
	}
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, shipAll, "active"), []string{"fulfillment.quote"}, "all", "")
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, shipW2, "active"), []string{"fulfillment.quote"}, "warehouse", uuid.NewString())
	d := testServerDeps(t, e.staff, e.keys, 0)
	d.Fulfillment = fulfillment.New(fulfillment.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Bus: &realtimetest.RecordingBus{}, Events: events.NewRegistry(), Carriers: reg,
	}).Service
	return e, NewServer(d), a
}

// Báo phí đơn chưa lưu: hãng nhận đủ kích thước, COD, khai giá và chỉ mã tỉnh, xã của nơi nhận; dòng ok theo phí tăng dần,
// không quoteId; hãng lỗi ra dòng error không phí; không ghi dòng báo phí, không ghi việc nền.
func TestDraftQuotes_NoPersonalData(t *testing.T) {
	t.Parallel()
	e, srv, carrier := newDraftQuoteServer(t)
	const body = `{"provinceCode":"01","wardCode":"00070","weightGrams":500,"lengthCm":40,"widthCm":30,"heightCm":20,"codAmount":250000,"declaredValue":220000}`
	rec := serveAs(srv, e.keys, http.MethodPost, draftQuotes, shipAll, "", body)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST %d %s", rec.Code, rec.Body.String())
	}
	items, _ := decodeJSON(t, rec)["items"].([]any)
	want := [][3]any{{"ok", float64(28000), nil}, {"ok", float64(41000), nil}, {"error", nil, "rejected"}}
	if len(items) != len(want) {
		t.Fatalf("items = %v", items)
	}
	for i, w := range want {
		it, _ := items[i].(map[string]any)
		if it["status"] != w[0] || it["feeTotal"] != w[1] || it["errorCode"] != w[2] || it["quoteId"] != nil {
			t.Errorf("dòng %d = %v, muốn %v, không quoteId", i, it, w)
		}
	}
	in := carrier.input()
	if in.To != (fulfillment.Address{ProvinceCode: "01", WardCode: "00070"}) || in.COD != 250000 ||
		in.Parcel != (fulfillment.Parcel{WeightGrams: 500, LengthCm: 40, WidthCm: 30, HeightCm: 20, DeclaredValue: 220000, ItemCount: 1}) {
		t.Errorf("hãng nhận nơi nhận %v, COD %d, kiện %+v", in.To, in.COD, in.Parcel)
	}
	if n := e.count(`SELECT count(*) FROM fulfillment.shipping_quotes`) + e.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1`,
		fulfillment.QuoteKindName); n != 0 {
		t.Errorf("báo phí nháp ghi %d dòng", n)
	}
	named := strings.Replace(body, `"wardCode"`, `"phone":"0912345678","wardCode"`, 1)
	if rec := serveAs(srv, e.keys, http.MethodPost, draftQuotes, shipAll, "", named); rec.Code != http.StatusBadRequest {
		t.Errorf("thân có SĐT = %d, muốn 400", rec.Code)
	}
	if rec := serveAs(srv, e.keys, http.MethodPost, draftQuotes, shipW2, "", body); rec.Code != http.StatusForbidden {
		t.Errorf("quyền ở kho khác = %d, muốn 403", rec.Code)
	}
}

// Không gửi cân nặng: cân mặc định 300 g × số món.
func TestDraftQuotes_DefaultWeight(t *testing.T) {
	t.Parallel()
	e, srv, carrier := newDraftQuoteServer(t)
	mustOK(t, "báo phí", serveAs(srv, e.keys, http.MethodPost, draftQuotes, shipAll, "",
		`{"provinceCode":"01","wardCode":"00070","codAmount":0,"itemCount":3}`), http.StatusOK)
	if w := carrier.input().Parcel.WeightGrams; w != 900 {
		t.Errorf("cân = %d, muốn 900", w)
	}
}

// Lựa chọn gửi hãng gửi kèm lúc tạo, sửa đơn được getOrder trả lại đúng bộ; sửa thay cả bộ mà không đổi version đơn khi đơn
// không đổi gì khác; sửa không gửi thì giữ nguyên; đơn chưa nhập thì vắng trường.
func TestShippingDraft_Remembered(t *testing.T) {
	t.Parallel()
	e := newOrderConfirmEnv(t)
	v := e.variant(e.shop.Seller, 250000, 9)
	get := func(id any) map[string]any {
		return decodeJSON(t, serveAs(e.srv, e.keys, http.MethodGet, fmt.Sprintf("/api/v1/orders/%v", id), orderClerk, "", ""))
	}
	if d := get(e.mustCreate("d0", orderBody(30000, line(v, 1)))["id"])["shippingDraft"]; d != nil {
		t.Fatalf("đơn chưa nhập có %v", d)
	}
	account := uuid.NewString()
	with := func(body, draft string) string { return strings.Replace(body, "{", `{"shippingDraft":`+draft+",", 1) }
	id := e.mustCreate("d1", with(orderBody(30000, line(v, 1)), `{"carrierAccountId":"`+account+
		`","service":"1","weightGrams":700,"lengthCm":30,"widthCm":20,"heightCm":10,"declaredValue":0,"feeOnRefuse":30000,"partialDelivery":true}`))["id"]
	o := get(id)
	want := map[string]any{
		"carrierAccountId": account, "service": "1", "weightGrams": 700.0, "lengthCm": 30.0, "widthCm": 20.0, "heightCm": 10.0,
		"declaredValue": 0.0, "feeOnRefuse": 30000.0, "partialDelivery": true,
	}
	if d, _ := o["shippingDraft"].(map[string]any); !maps.Equal(d, want) {
		t.Fatalf("nhớ lúc tạo = %v, muốn %v", d, want)
	}
	patch := func(key, body string) {
		t.Helper()
		mustOK(t, "sửa đơn", e.patchOrder(confirmSale, key, id, body), http.StatusOK)
	}
	patch("p1", fmt.Sprintf(`{"version":%v,"shippingDraft":{"weightGrams":900,"partialDelivery":false}}`, o["version"]))
	after := get(id)
	d, _ := after["shippingDraft"].(map[string]any)
	if after["version"] != o["version"] || !maps.Equal(d, map[string]any{"weightGrams": 900.0, "partialDelivery": false}) {
		t.Fatalf("thay cả bộ = %v, version %v → %v", d, o["version"], after["version"])
	}
	patch("p2", fmt.Sprintf(`{"version":%v,"carrierNote":"Gọi trước"}`, o["version"]))
	if d2, _ := get(id)["shippingDraft"].(map[string]any); !slices.Equal(slices.Sorted(maps.Keys(d2)), slices.Sorted(maps.Keys(d))) {
		t.Fatalf("sửa ô khác làm mất lựa chọn: %v", d2)
	}
}
