package spx_test

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// VC05 (1.3 + 2.2): Track theo tracking_no_list trả mọi bước của routes (mã thô, Canonical, thời điểm Unix giây → UTC,
// khóa spx:<mã>:<status_code>:<RFC 3339>, SubStatus = tên trạng thái), bước 3001 giữ unknown; message của bước chỉ
// lấy tên kho, không chép câu, tên, SĐT; phí thực tế từ 2.2 actual_shipping_fee (số lẻ làm tròn).
func TestTrack(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130TRK001")
	t1, t2 := time.Unix(1764464400, 0), time.Unix(1764468000, 0)
	hub := event("2001", t1)
	hub.Station, hub.Heading = "HN2 SOC", true
	e.srv.Push(tr, hub)
	e.srv.Push(tr, event("3001", t2))
	e.srv.SetFee(tr, 32400.4)
	got, err := e.ad.Track(ctx(t), e.acc, tr, "E261130TRK001")
	if err != nil {
		t.Fatal(err)
	}
	want := []fulfillment.CarrierEvent{
		{Key: "spx:" + tr + ":1001:2025-11-30T00:00:00Z", RawStatus: "1001", Canonical: fulfillment.CanonAwaitingPickup, SubStatus: "Status 1001", OccurredAt: time.Unix(1764460800, 0).UTC()},
		{Key: "spx:" + tr + ":2001:2025-11-30T01:00:00Z", RawStatus: "2001", Canonical: fulfillment.CanonInTransit, SubStatus: "Status 2001", OccurredAt: t1.UTC(), Station: "HN2 SOC", Heading: true},
		{Key: "spx:" + tr + ":3001:2025-11-30T02:00:00Z", RawStatus: "3001", Canonical: fulfillment.CanonUnknown, SubStatus: "Status 3001", OccurredAt: t2.UTC()},
	}
	if want := (fulfillment.SortCodes{Sort: "104125", Return: "Test RR pickup"}); got.Sort != want {
		t.Errorf("mã chia của 1.3 = %+v, muốn %+v", got.Sort, want)
	}
	if got.TrackingCode != tr || len(got.Events) != len(want) {
		t.Fatalf("Track = %+v", got)
	}
	for i, w := range want {
		if g := got.Events[i]; g != w || g.OccurredAt.Location() != time.UTC {
			t.Errorf("sự kiện %d = %+v, muốn %+v", i, g, w)
		}
	}
	if got.FeeActual == nil || *got.FeeActual != 32400 || got.CODCollected != nil {
		t.Errorf("phí thực tế = %v, COD đã thu = %v; muốn 32400, nil", got.FeeActual, got.CODCollected)
	}
	if s := fmt.Sprintf("%+v", got); strings.Contains(s, "0912345678") || strings.Contains(s, "Nguyễn") || strings.Contains(s, "Khách") {
		t.Errorf("Track lộ dữ liệu cá nhân: %s", s)
	}
	var body struct {
		Trackings []string `json:"tracking_no_list"`
		OrderIDs  []string `json:"order_id_list"`
	}
	reqs := e.srv.Requests(spxtest.OpSearch)
	if err := json.Unmarshal(reqs[len(reqs)-1].Body, &body); err != nil || len(body.Trackings) != 1 || body.Trackings[0] != tr || len(body.OrderIDs) != 0 {
		t.Errorf("thân 1.3 = %+v %v", body, err)
	}
	if fees := e.srv.Requests(spxtest.OpFee); len(fees) != 1 || !strings.Contains(string(fees[0].Body), tr) {
		t.Errorf("2.2 = %d lần", len(fees))
	}
}

// Track khi chưa có mã SPX: tra theo order_id_list = mã vận đơn CRM. Đơn mới tạo (1001) hay đã hủy (7001): không gọi
// 2.2 (tài liệu: chưa có phí), FeeActual nil. Phí 0 → nil. 2.2 lỗi → hành trình vẫn trả, FeeActual nil. Mã lạ →
// fail_list 13251 → chưa gửi (tài liệu: ngay sau khi tạo có thể tạm trả 13251). Hai mã rỗng → từ chối, không gọi mạng.
func TestTrackEdges(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130TRK002")
	got, err := e.ad.Track(ctx(t), e.acc, "", "E261130TRK002")
	if err != nil || got.TrackingCode != tr || len(got.Events) != 1 || got.FeeActual != nil {
		t.Fatalf("Track theo mã CRM = %+v %v", got, err)
	}
	if !strings.Contains(string(e.srv.Requests(spxtest.OpSearch)[0].Body), `"order_id_list":["E261130TRK002"]`) {
		t.Errorf("thân 1.3 = %s", e.srv.Requests(spxtest.OpSearch)[0].Body)
	}
	if n := e.srv.Calls(spxtest.OpFee); n != 0 {
		t.Errorf("1001: gọi 2.2 %d lần, muốn 0", n)
	}
	if _, err := e.ad.Cancel(ctx(t), e.acc, tr); err != nil {
		t.Fatal(err)
	}
	if got, err = e.ad.Track(ctx(t), e.acc, tr, ""); err != nil || got.FeeActual != nil || e.srv.Calls(spxtest.OpFee) != 0 {
		t.Errorf("7001: %+v %v, 2.2 %d lần", got, err, e.srv.Calls(spxtest.OpFee))
	}

	moving := mustShip(t, e, "E261130TRK003")
	e.srv.Push(moving, event("2006", time.Unix(1764464400, 0)))
	if got, err = e.ad.Track(ctx(t), e.acc, moving, ""); err != nil || got.FeeActual != nil {
		t.Errorf("phí 0: %v %v, muốn nil", got.FeeActual, err)
	}
	e.srv.SetFee(moving, 27000)
	e.srv.SetMode(spxtest.OpFee, carriertest.ModeAuthRevoked)
	if got, err = e.ad.Track(ctx(t), e.acc, moving, ""); err != nil || got.FeeActual != nil || len(got.Events) != 2 {
		t.Errorf("2.2 lỗi: %+v %v, muốn hành trình, phí nil", got, err)
	}
	e.srv.SetMode(spxtest.OpFee, carriertest.ModeOK)

	_, err = e.ad.Track(ctx(t), e.acc, "SPXVN000000000001", "")
	carrierErr(t, "mã lạ", err, fulfillment.ClassNotSentRetry, "spx_13251")
	n := e.srv.Calls(spxtest.OpSearch)
	_, err = e.ad.Track(ctx(t), e.acc, "", "")
	carrierErr(t, "hai mã rỗng", err, fulfillment.ClassRejected, "spx_no_tracking")
	if e.srv.Calls(spxtest.OpSearch) != n {
		t.Error("hai mã rỗng vẫn gọi 1.3")
	}
	e.srv.SetMode(carriertest.OpTrack, carriertest.ModeRateLimited)
	_, err = e.ad.Track(ctx(t), e.acc, tr, "")
	carrierErr(t, "1.3 429", err, fulfillment.ClassRateLimited, "http_429")
}

// GetStatus (B10, VC17): status_code hiện tại của 1.3, thời điểm = bước mới nhất có cùng mã, khóa trùng khóa của
// sự kiện đó trong Track (lõi chống trùng giữa hai đường).
func TestGetStatus(t *testing.T) {
	e := newEnv(t)
	tr := mustShip(t, e, "E261130TRK004")
	at := time.Unix(1764471600, 0)
	e.srv.Push(tr, event("4001", at))
	st, err := e.ad.GetStatus(ctx(t), e.acc, tr)
	if err != nil || st.RawStatus != "4001" || !st.OccurredAt.Equal(at) || st.EventKey != "spx:"+tr+":4001:2025-11-30T03:00:00Z" {
		t.Fatalf("GetStatus = %+v %v", st, err)
	}
	tk, err := e.ad.Track(ctx(t), e.acc, tr, "")
	if err != nil || tk.Events[len(tk.Events)-1].Key != st.EventKey {
		t.Errorf("khóa GetStatus %q khác khóa Track %+v %v", st.EventKey, tk.Events, err)
	}
	_, err = e.ad.GetStatus(ctx(t), e.acc, "")
	carrierErr(t, "mã rỗng", err, fulfillment.ClassRejected, "spx_no_tracking")
}
