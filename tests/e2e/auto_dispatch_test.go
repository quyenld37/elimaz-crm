package e2e

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Tự gửi hãng trên stack đủ M3 (đề xuất tự gửi 29/11/2026 mục 5 "Kèm test luồng", Task 586 = G): việc nền tự gửi của
// fulfillment (Task 582, 584) chạy trên ba vai trò thật, hãng giả thật và worker thật nhận lệnh tạo vận đơn. Đồng hồ
// của module là m3Wiring.clock; đơn tạo bằng API rồi đặt kênh web và created_at lùi so với chính đồng hồ đó. Đủ ca của
// từng luật và từng nhánh nằm ở test gói fulfillment (auto_dispatch_*_test.go, chạy trong ci-task); ở đây là các đường
// chạy trọn, nhất là chỗ cần worker và hãng thật.

// adZone là giờ Việt Nam; adAt là giờ h:m ngày 30/11/2026 (thứ Hai, trong khung giờ làm 08:00–20:00).
var adZone = time.FixedZone("ICT", 7*3600) //nolint:gochecknoglobals // múi giờ cố định của test

func adAt(h, m int) time.Time { return time.Date(2026, 11, 30, h, m, 0, 0, adZone) }

// adOrder là đơn đã tạo: mã, version lúc tạo.
type adOrder struct {
	id      uuid.UUID
	version int64
}

type autoRun struct {
	*orderRun
	v      uuid.UUID
	cmd    *fulfillment.AutoDispatchCommand
	set    fulfillment.AutoDispatchSettings
	setVer int64
	phones int
}

// newAutoRun dựng stack M3 với mẫu có qty hàng, hãng giả là tài khoản mặc định của kho, đồng hồ 10:05 ngày adAt và
// cài đặt tự gửi BẬT, gửi thật (không chạy bóng), hãng giả được phép tự gửi (ghi thẳng, bỏ qua Validate chỉ cho
// viettelpost: e2e dùng hãng giả).
func newAutoRun(t *testing.T, code string, qty int) *autoRun {
	t.Helper()
	r := newM3Run(t)
	a := &autoRun{orderRun: r, v: r.productWithStock(code, qty), cmd: fulfillment.NewAutoDispatchCommand(r.s.m3.ful.Service)}
	a.setNow(adAt(10, 5))
	a.sql(`UPDATE fulfillment.carrier_accounts SET is_default_for_warehouse = true, status = 'active' WHERE id = $1`,
		r.s.shop.Account)
	s := fulfillment.DefaultAutoDispatchSettings()
	s.Enabled, s.Shadow = true, false
	s.Carriers = map[string]bool{"viettelpost": true, fake.CarrierKey: true}
	a.save(s)
	return a
}

func (a *autoRun) setNow(t time.Time) { a.s.m3.clock.Set(t) }

func (a *autoRun) now() time.Time { return a.s.m3.clock.Now() }

// sql chạy một câu ghi bằng chủ bảng trong ngữ cảnh tenant (dựng dữ liệu).
func (a *autoRun) sql(q string, args ...any) {
	a.t.Helper()
	a.inTenant(func(tx pgx.Tx) error {
		_, err := tx.Exec(a.t.Context(), q, args...)
		return err //nolint:wrapcheck // test
	})
}

func (a *autoRun) save(s fulfillment.AutoDispatchSettings) {
	a.t.Helper()
	a.inApp(func(tx pgx.Tx) error {
		return settings.Put(a.t.Context(), tx, fulfillment.AutoDispatchKey, a.setVer, s, "")
	})
	a.setVer++
	a.set = s
}

// order lên đơn web của qty cái, SĐT riêng (mỗi đơn một số, tránh K6), tạo cách đồng hồ hiện tại age (âm = đã tạo từ
// trước).
func (a *autoRun) order(qty int, age time.Duration) adOrder {
	a.t.Helper()
	a.phones++
	req := orderReq(a.v, qty, 30000)
	addr, _ := req["shipAddress"].(map[string]any)
	addr["phone"] = fmt.Sprintf("09010%05d", a.phones)
	o := a.mustCall(http.MethodPost, "/api/v1/orders", req, http.StatusCreated)
	id, err := uuid.Parse(str(o["id"]))
	if err != nil {
		a.t.Fatal(err)
	}
	ver, _ := o["version"].(float64)
	a.sql(`UPDATE ord.orders SET channel = 'web', created_at = $2 WHERE id = $1`, id, a.now().Add(age).UTC())
	return adOrder{id: id, version: int64(ver)}
}

// run chạy một lượt tự gửi (đòi không có đơn lỗi).
func (a *autoRun) run() fulfillment.AutoDispatchSummary {
	a.t.Helper()
	sum, err := a.cmd.Run(a.t.Context(), a.s.tenant)
	if err != nil {
		a.t.Fatal(err)
	}
	if sum.Failed != 0 {
		a.t.Fatalf("lượt có đơn lỗi: %+v", sum)
	}
	return sum
}

func (a *autoRun) record(id uuid.UUID) (fulfillment.AutoDispatchRecord, error) {
	var rec fulfillment.AutoDispatchRecord
	var err error
	a.inApp(func(tx pgx.Tx) error {
		rec, err = fulfillment.ReadAutoDispatch(a.t.Context(), tx, a.s.shop.Seller, id)
		return nil
	})
	if err != nil {
		return rec, fmt.Errorf("đọc trạng thái tự gửi: %w", err)
	}
	return rec, nil
}

func (a *autoRun) stateIs(id uuid.UUID, state, reason string) fulfillment.AutoDispatchRecord {
	a.t.Helper()
	rec, err := a.record(id)
	if err != nil {
		a.t.Fatalf("đọc trạng thái tự gửi: %v", err)
	}
	if rec.State != state || rec.Reason != reason {
		a.t.Fatalf("trạng thái %s/%s, muốn %s/%s", rec.State, rec.Reason, state, reason)
	}
	return rec
}

func (a *autoRun) noRecord(id uuid.UUID) {
	a.t.Helper()
	if _, err := a.record(id); !errors.Is(err, fulfillment.ErrNotFound) {
		a.t.Fatalf("đơn chưa được chấm mà có trạng thái tự gửi: %v", err)
	}
}

func (a *autoRun) decisions(id uuid.UUID) []fulfillment.AutoDispatchDecisionRow {
	a.t.Helper()
	var out []fulfillment.AutoDispatchDecisionRow
	a.inApp(func(tx pgx.Tx) (err error) {
		out, err = fulfillment.ListAutoDispatchDecisions(a.t.Context(), tx, a.s.shop.Seller, id)
		return err //nolint:wrapcheck // test
	})
	return out
}

// stages trả (bước:kết quả) của nhật ký quyết định theo thứ tự ghi.
func (a *autoRun) stages(id uuid.UUID) []string {
	a.t.Helper()
	out := []string{}
	for _, d := range a.decisions(id) {
		out = append(out, d.Stage+":"+d.Outcome)
	}
	return out
}

// blocked: dòng nhật ký d có luật code mức CHẶN.
func blocked(d fulfillment.AutoDispatchDecisionRow, code string) bool {
	for _, r := range d.Results {
		if r.Code == code {
			return r.Status == fulfillment.RuleStatusBlock
		}
	}
	return false
}

func (a *autoRun) shipments(ids ...uuid.UUID) int {
	a.t.Helper()
	return a.count(`SELECT count(*) FROM fulfillment.shipments WHERE order_id = ANY($1)`, ids)
}

func (a *autoRun) createJobs() int {
	a.t.Helper()
	return a.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1`, fulfillment.CreateCommandKind().Name)
}

func (a *autoRun) orderStatus(id uuid.UUID) string {
	a.t.Helper()
	return str(a.mustCall(http.MethodGet, "/api/v1/orders/"+id.String(), nil, http.StatusOK)["status"])
}

func (a *autoRun) breaker() fulfillment.BreakerState {
	a.t.Helper()
	var bs []fulfillment.BreakerState
	a.inApp(func(tx pgx.Tx) (err error) {
		bs, err = fulfillment.ReadAutoDispatchBreakers(a.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	for _, b := range bs {
		if b.CarrierKey == fake.CarrierKey {
			return b
		}
	}
	return fulfillment.BreakerState{CarrierKey: fake.CarrierKey}
}

// sentShipment trả mã vận đơn của đơn đã gửi.
func (a *autoRun) sentShipment(id uuid.UUID) string {
	a.t.Helper()
	rec, err := a.record(id)
	if err != nil || rec.ShipmentID == nil {
		a.t.Fatalf("đơn chưa có vận đơn tự gửi: %v", err)
	}
	return rec.ShipmentID.String()
}

// Đơn sạch tự đi: hết giữ → chấm sạch, vào hàng; lô sau gửi (xác nhận đơn, giữ hàng, một lệnh tạo vận đơn có sẵn) →
// worker thật tạo vận đơn ở hãng giả → lượt theo dõi do lịch (worker chạy lệnh fulfillment.auto_dispatch) đưa đơn tới
// done. Hãng giả giữ đúng một kiện; nhật ký đủ bốn bước.
func TestAutoDispatch_CleanOrderGoes(t *testing.T) {
	a := newAutoRun(t, "ADCLEAN", 5)
	o := a.order(1, -50*time.Minute)
	if sum := a.run(); sum.Queued != 1 || sum.Sent != 0 {
		t.Fatalf("lượt chấm: %+v", sum)
	}
	a.stateIs(o.id, fulfillment.AutoDispatchQueued, "")
	if n := a.shipments(o.id); n != 0 {
		t.Fatalf("chưa tới lô mà đã có %d vận đơn", n)
	}

	a.setNow(adAt(10, 31))
	if sum := a.run(); sum.Sent != 1 {
		t.Fatalf("lượt lô: %+v", sum)
	}
	a.stateIs(o.id, fulfillment.AutoDispatchSent, "")
	tracking := a.awaitingTracking(a.sentShipment(o.id))
	if tracking == "" || a.fakeParcels() != 1 {
		t.Fatalf("mã hãng %q, %d kiện ở hãng giả, muốn 1", tracking, a.fakeParcels())
	}
	if st := a.orderStatus(o.id); st != "confirmed" {
		t.Fatalf("đơn sau khi tự gửi = %s, muốn confirmed", st)
	}
	a.stockIs(a.v, stock{onHand: 5, held: 1, available: 4})

	a.setNow(adAt(10, 32))
	a.s.runSchedule(fulfillment.AutoDispatchScheduleName, adAt(10, 32))
	waitFor(t, 2*stepBudget, "lịch tự gửi đưa đơn tới done", func() bool {
		rec, err := a.record(o.id)
		return err == nil && rec.State == fulfillment.AutoDispatchDone
	})
	if got, want := a.stages(o.id), []string{"evaluate:dispatch", "recheck:dispatch", "send:sent", "send:done"}; !slices.Equal(got, want) {
		t.Fatalf("nhật ký %v, muốn %v", got, want)
	}
	if n, c := a.shipments(o.id), a.createJobs(); n != 1 || c != 1 || a.fakeParcels() != 1 {
		t.Fatalf("%d vận đơn, %d lệnh tạo, %d kiện, muốn 1 1 1", n, c, a.fakeParcels())
	}
	a.noDeadJobs()
}

// Mỗi nhóm luật chặn một đơn (K7 SĐT sai, D1 COD vượt ngưỡng, D3 ghi chú, A1 địa chỉ thiếu, H1 hàng giữ bị nhả giữa
// lúc chờ lô): đơn vào "Cần duyệt" kèm đúng mã luật, hãng giả không nhận kiện nào; đơn sạch đi cùng lô bình thường.
func TestAutoDispatch_EachRuleGroupBlocks(t *testing.T) {
	a := newAutoRun(t, "ADRULES", 40)
	clean := a.order(1, -50*time.Minute)
	k7 := a.order(1, -50*time.Minute)
	a.sql(`UPDATE ord.orders SET ship_address = jsonb_set(ship_address, '{phone}', '"12345"') WHERE id = $1`, k7.id)
	d1 := a.order(6, -50*time.Minute) // 6 × 250.000 + 30.000 = 1.530.000 > 1.500.000 (và 6 món > 5: D2 cùng chặn)
	d3 := a.order(1, -50*time.Minute)
	a.sql(`UPDATE ord.orders SET carrier_note = 'gọi trước khi giao' WHERE id = $1`, d3.id)
	a1 := a.order(1, -50*time.Minute)
	a.sql(`UPDATE ord.orders SET address_complete = false WHERE id = $1`, a1.id)
	h1 := a.order(1, -50*time.Minute)

	if sum := a.run(); sum.Queued != 2 || sum.Review != 4 {
		t.Fatalf("lượt chấm: %+v, muốn 2 vào hàng, 4 cần duyệt", sum)
	}
	for _, c := range []struct {
		name string
		o    adOrder
		code string
	}{{"K7", k7, "K7"}, {"D1", d1, "D1"}, {"D3", d3, "D3"}, {"A1", a1, "A1"}} {
		a.stateIs(c.o.id, fulfillment.AutoDispatchReview, "")
		d := a.decisions(c.o.id)
		if len(d) != 1 || d[0].Outcome != fulfillment.OutcomeReview || !blocked(d[0], c.code) {
			t.Fatalf("%s: nhật ký %+v, muốn một dòng review có luật %s chặn", c.name, d, c.code)
		}
	}
	a.stateIs(clean.id, fulfillment.AutoDispatchQueued, "")
	a.stateIs(h1.id, fulfillment.AutoDispatchQueued, "")

	a.sql(`UPDATE inventory.stock_reservations SET state = 'released', release_reason = 'test'
		WHERE order_item_id = ANY (SELECT id FROM ord.order_items WHERE order_id = $1)`, h1.id)
	a.setNow(adAt(10, 31))
	if sum := a.run(); sum.Sent != 1 || sum.Review != 1 {
		t.Fatalf("lượt lô: %+v, muốn gửi 1, cần duyệt 1 (H1)", sum)
	}
	a.stateIs(clean.id, fulfillment.AutoDispatchSent, "")
	a.stateIs(h1.id, fulfillment.AutoDispatchReview, "")
	if d := a.decisions(h1.id); len(d) != 2 || d[1].Stage != "recheck" || !blocked(d[1], "H1") {
		t.Fatalf("H1: nhật ký %+v, muốn bước kiểm lại chặn bởi H1", d)
	}
	a.awaitingTracking(a.sentShipment(clean.id))
	if n := a.shipments(k7.id, d1.id, d3.id, a1.id, h1.id); n != 0 {
		t.Fatalf("đơn bị chặn có %d vận đơn", n)
	}
	if n := a.fakeParcels(); n != 1 {
		t.Fatalf("hãng giả có %d kiện, muốn 1 (chỉ đơn sạch)", n)
	}
}

// Khách hủy đơn trong thời gian giữ → không bao giờ được chấm; nhân viên hủy hay sửa đơn khi đơn đang trong lô →
// kiểm lại thấy đơn đổi (stale), bỏ khỏi lô; đơn sửa được chấm lại theo version mới rồi mới đi; hãng giả chỉ nhận đơn
// đó. Hàng của đơn hủy được nhả.
func TestAutoDispatch_CancelAndEditWhileWaiting(t *testing.T) {
	a := newAutoRun(t, "ADCHANGE", 10)
	holding := a.order(1, -20*time.Minute)
	cancelIn := a.order(1, -50*time.Minute)
	edited := a.order(1, -50*time.Minute)
	a.cancel(holding)
	if sum := a.run(); sum.Queued != 2 {
		t.Fatalf("lượt chấm: %+v, muốn 2 vào hàng", sum)
	}
	a.noRecord(holding.id)

	a.cancel(cancelIn)
	a.sql(`UPDATE ord.orders SET version = version + 1 WHERE id = $1`, edited.id)
	a.setNow(adAt(10, 31))
	if sum := a.run(); sum.Stale != 2 || sum.Sent != 0 {
		t.Fatalf("lượt kiểm lại: %+v, muốn 2 stale, không gửi", sum)
	}
	a.stateIs(cancelIn.id, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
	a.stateIs(edited.id, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
	if n := a.shipments(holding.id, cancelIn.id, edited.id); n != 0 || a.fakeParcels() != 0 {
		t.Fatalf("%d vận đơn, %d kiện: đơn đổi không được gửi", n, a.fakeParcels())
	}

	a.setNow(adAt(10, 32))
	if sum := a.run(); sum.Queued != 1 {
		t.Fatalf("chấm lại: %+v, muốn 1 (đơn sửa), đơn hủy không còn là ứng viên", sum)
	}
	rec := a.stateIs(edited.id, fulfillment.AutoDispatchQueued, "")
	if rec.DecidedVersion != edited.version+1 {
		t.Fatalf("chấm lại theo version %d, muốn %d", rec.DecidedVersion, edited.version+1)
	}
	a.setNow(adAt(11, 1))
	if sum := a.run(); sum.Sent != 1 {
		t.Fatalf("lô sau: %+v", sum)
	}
	a.awaitingTracking(a.sentShipment(edited.id))
	if n := a.fakeParcels(); n != 1 {
		t.Fatalf("hãng giả có %d kiện, muốn 1", n)
	}
	a.stockIs(a.v, stock{onHand: 10, held: 1, available: 9}) // hai đơn hủy đã nhả hàng
	a.noDeadJobs()
}

// cancel hủy đơn qua API bằng version hiện tại của đơn.
func (a *autoRun) cancel(o adOrder) {
	a.t.Helper()
	cur := a.mustCall(http.MethodGet, "/api/v1/orders/"+o.id.String(), nil, http.StatusOK)
	a.mustCall(http.MethodPost, "/api/v1/orders/"+o.id.String()+"/cancel",
		map[string]any{"version": cur["version"], "reason": "customer_changed_mind"}, http.StatusOK)
}

// Hai lô cùng chạy trên một đơn tới hạn (bốn lượt song song, như hai worker): đúng một vận đơn, một lệnh tạo, một kiện
// ở hãng giả, một dòng "send:sent" trong nhật ký.
func TestAutoDispatch_ParallelBatches(t *testing.T) {
	a := newAutoRun(t, "ADPARA", 5)
	o := a.order(1, -50*time.Minute)
	a.run()
	a.setNow(adAt(10, 31))
	const n = 4
	sums := make([]fulfillment.AutoDispatchSummary, n)
	errs := make([]error, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { sums[i], errs[i] = a.cmd.Run(t.Context(), a.s.tenant) })
	}
	wg.Wait()
	sent := 0
	for i := range n {
		if errs[i] != nil || sums[i].Failed != 0 {
			t.Fatalf("lượt %d: %v %+v", i, errs[i], sums[i])
		}
		sent += sums[i].Sent
	}
	if sent != 1 {
		t.Fatalf("%d lượt báo đã gửi, muốn đúng 1", sent)
	}
	a.awaitingTracking(a.sentShipment(o.id))
	if ship, jobs, parcels := a.shipments(o.id), a.createJobs(), a.fakeParcels(); ship != 1 || jobs != 1 || parcels != 1 {
		t.Fatalf("%d vận đơn, %d lệnh tạo, %d kiện, muốn 1 1 1", ship, jobs, parcels)
	}
	// Lượt theo dõi của chính các lượt song song có thể đã ghi send:done; bước gửi chỉ đúng một lần.
	st := a.stages(o.id)
	sends := 0
	for _, s := range st {
		if s == "send:sent" {
			sends++
		}
	}
	if len(st) < 3 || !slices.Equal(st[:3], []string{"evaluate:dispatch", "recheck:dispatch", "send:sent"}) || sends != 1 {
		t.Fatalf("nhật ký %v, muốn evaluate, recheck, đúng một send:sent", st)
	}
	a.noDeadJobs()
}

// Cầu dao theo hãng: hãng lỗi trước khi tạo (ba đơn không nhận được) → ba lỗi liên tiếp mở cầu dao 10 phút; đơn mới
// đứng chờ, không vào "Cần duyệt" (chưa được chấm); hết 10 phút một lượt thử được qua (báo phí ok → cầu dao đóng), đơn
// đi tiếp tới done khi hãng khỏe lại. Lệnh cảnh báo cầu dao không có handler trong stack e2e (cmd/crm nối), nên không
// đòi noDeadJobs.
func TestAutoDispatch_BreakerOpensAndRecovers(t *testing.T) {
	a := newAutoRun(t, "ADBREAK", 10)
	failing := []adOrder{a.order(1, -50*time.Minute), a.order(1, -50*time.Minute), a.order(1, -50*time.Minute)}
	a.run()
	a.fakeMode("fail_before_create")
	a.setNow(adAt(10, 31))
	if sum := a.run(); sum.Sent != 3 {
		t.Fatalf("lô lỗi: %+v, muốn gửi 3", sum)
	}
	// Mỗi lượt theo dõi thấy vận đơn "hãng chắc chưa nhận" thì gửi lại một lần rồi chuyển Cần duyệt, mỗi lần là một lỗi
	// của hãng; lượt chạy tới khi cầu dao mở (worker thật chạy lệnh tạo nên chờ theo sự kiện, đồng hồ nhích 2 giây/lượt).
	clock := adAt(10, 32)
	var b fulfillment.BreakerState
	waitFor(t, 40*time.Second, "cầu dao hãng giả mở", func() bool {
		a.setNow(clock)
		clock = clock.Add(2 * time.Second)
		if _, err := a.cmd.Run(t.Context(), a.s.tenant); err != nil {
			t.Fatal(err)
		}
		b = a.breaker()
		return b.Failures >= fulfillment.BreakerThreshold && b.OpenUntil != nil
	})
	// Tiếp tục theo dõi tới khi cả ba đơn hết đường gửi lại (Cần duyệt carrier_not_sent): từ đó không còn lượt nào ghi
	// thêm lỗi hay thành công vào cầu dao, nên mốc OpenUntil đọc sau đó là mốc cuối.
	waitFor(t, 40*time.Second, "ba đơn lỗi sang Cần duyệt", func() bool {
		a.setNow(clock)
		clock = clock.Add(2 * time.Second)
		if _, err := a.cmd.Run(t.Context(), a.s.tenant); err != nil {
			t.Fatal(err)
		}
		for _, o := range failing {
			if rec, err := a.record(o.id); err != nil || rec.State != fulfillment.AutoDispatchReview {
				return false
			}
		}
		return true
	})
	a.fakeMode("ok")
	b = a.breaker()
	if b.Failures < fulfillment.BreakerThreshold || b.OpenUntil == nil {
		t.Fatalf("cầu dao sau khi các đơn lỗi hết đường: %+v", b)
	}

	waiting := a.order(1, -50*time.Minute)
	a.setNow(b.OpenUntil.Add(-time.Minute))
	a.run()
	a.noRecord(waiting.id) // cầu dao đang mở: đơn đứng chờ, chưa chấm

	a.setNow(b.OpenUntil.Add(time.Minute))
	if sum := a.run(); sum.Queued != 1 {
		t.Fatalf("nửa mở: %+v, muốn 1 đơn vào hàng (lượt thử báo phí)", sum)
	}
	a.stateIs(waiting.id, fulfillment.AutoDispatchQueued, "")
	if b = a.breaker(); b.Failures != 0 || b.OpenUntil != nil {
		t.Fatalf("hãng trả lời được mà cầu dao chưa đóng: %+v", b)
	}
	next, ok := fulfillment.NextBatchAfter(a.set, a.now())
	if !ok {
		t.Fatal("cài đặt không có lô")
	}
	a.setNow(next.Add(time.Second))
	if sum := a.run(); sum.Sent != 1 {
		t.Fatalf("lô sau cầu dao: %+v", sum)
	}
	a.awaitingTracking(a.sentShipment(waiting.id))
	a.setNow(next.Add(2 * time.Second))
	a.run()
	a.stateIs(waiting.id, fulfillment.AutoDispatchDone, "")
}

// in_doubt: hãng nhận lệnh tạo rồi treo → lệnh tạo in_doubt, đơn vẫn "sent", KHÔNG gửi lại (một vận đơn, một lệnh tạo,
// một kiện ở hãng giả). Hãng khỏe lại, tra theo mã CRM (commands.ResolveInDoubt) nhận vận đơn có mã hãng; lượt theo
// dõi tiếp theo đưa đơn tới done; vẫn một kiện.
func TestAutoDispatch_InDoubtIsLookedUpNotResent(t *testing.T) {
	a := newAutoRun(t, "ADDOUBT", 5)
	o := a.order(1, -50*time.Minute)
	a.run()
	a.fakeMode("timeout_after_create")
	a.setNow(adAt(10, 31))
	if sum := a.run(); sum.Sent != 1 {
		t.Fatalf("lô: %+v", sum)
	}
	waitFor(t, commandBudget, "lệnh tạo in_doubt", func() bool {
		return a.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1 AND status = 'in_doubt'`,
			fulfillment.CreateCommandKind().Name) == 1
	})
	a.setNow(adAt(10, 32))
	a.run()
	rec := a.stateIs(o.id, fulfillment.AutoDispatchSent, fulfillment.AutoDispatchReasonInDoubt)
	if rec.Resent {
		t.Fatal("in_doubt không được gửi lại")
	}
	if ship, jobs, parcels := a.shipments(o.id), a.createJobs(), a.fakeParcels(); ship != 1 || jobs != 1 || parcels != 1 {
		t.Fatalf("%d vận đơn, %d lệnh tạo, %d kiện, muốn 1 1 1", ship, jobs, parcels)
	}

	a.fakeMode("ok")
	done, requeued, still, err := commands.ResolveInDoubt(t.Context(), a.s.app, a.s.cmds, 10)
	if err != nil || done != 1 || requeued != 0 || still != 0 {
		t.Fatalf("ResolveInDoubt = %d %d %d %v, muốn 1 0 0", done, requeued, still, err)
	}
	a.awaitingTracking(a.sentShipment(o.id))
	a.setNow(adAt(10, 33))
	if sum := a.run(); sum.Followed != 1 {
		t.Fatalf("lượt theo dõi: %+v", sum)
	}
	a.stateIs(o.id, fulfillment.AutoDispatchDone, "")
	if ship, jobs, parcels := a.shipments(o.id), a.createJobs(), a.fakeParcels(); ship != 1 || jobs != 1 || parcels != 1 {
		t.Fatalf("sau tra lại: %d vận đơn, %d lệnh tạo, %d kiện, muốn 1 1 1", ship, jobs, parcels)
	}
	a.noDeadJobs()
}
