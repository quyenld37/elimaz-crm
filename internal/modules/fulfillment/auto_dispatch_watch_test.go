package fulfillment_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// breaker đọc cầu dao của hãng key (chưa có dòng: trạng thái rỗng).
func (a *autoEnv) breaker(key string) fulfillment.BreakerState {
	a.t.Helper()
	for _, b := range readAs(a.shipEnv, fulfillment.ReadAutoDispatchBreakers) {
		if b.CarrierKey == key {
			return b
		}
	}
	return fulfillment.BreakerState{CarrierKey: key}
}

// alerts đọc mọi lệnh cảnh báo tự gửi đã ghi (theo lúc ghi của database).
func (a *autoEnv) alerts() []fulfillment.AutoDispatchAlert {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) ([]fulfillment.AutoDispatchAlert, error) {
		rows, err := tx.Query(ctx, `SELECT payload FROM platform.jobs WHERE kind = $1 ORDER BY created_at, id`,
			fulfillment.AutoDispatchAlertKind().Name)
		if err != nil {
			return nil, err //nolint:wrapcheck // test
		}
		defer rows.Close()
		out := []fulfillment.AutoDispatchAlert{}
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				return nil, err //nolint:wrapcheck // test
			}
			var p fulfillment.AutoDispatchAlert
			if err := json.Unmarshal(raw, &p); err != nil {
				return nil, err //nolint:wrapcheck // test
			}
			out = append(out, p)
		}
		return out, rows.Err()
	})
}

func (a *autoEnv) alertKinds() []string {
	a.t.Helper()
	out := []string{}
	for _, p := range a.alerts() {
		out = append(out, p.Kind)
	}
	slices.Sort(out)
	return out
}

// stagesSetIs so tập (bước, kết quả) của nhật ký, không so thứ tự: nhật ký xếp theo decided_at (đồng hồ của database),
// máy test chung có lúc lùi vài trăm ms (testkit.DrainDue) nên hai lượt ghi sát nhau có thể đảo.
func (a *autoEnv) stagesSetIs(id uuid.UUID, want ...string) {
	a.t.Helper()
	got := a.stages(id)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		a.t.Fatalf("nhật ký %v, muốn %v", got, want)
	}
}

func (a *autoEnv) statesAre(ids []uuid.UUID, state, reason string) {
	a.t.Helper()
	for _, id := range ids {
		a.stateIs(id, state, reason)
	}
}

func (a *autoEnv) quoteCalls() int {
	a.quote.mu.Lock()
	defer a.quote.mu.Unlock()
	return a.quote.calls
}

func (a *autoEnv) notRecorded(id uuid.UUID) {
	a.t.Helper()
	if _, err := a.record(id); !errors.Is(err, fulfillment.ErrNotFound) {
		a.t.Fatalf("đơn phải chưa được chấm: %v", err)
	}
}

// Cầu dao ở bước chấm (báo phí): hãng quá hạn → 2 đơn đầu Cần duyệt (thiếu dữ liệu), lỗi thứ 3 mở cầu dao: đơn đó và
// đơn sau đứng chờ (không chấm, không gọi hãng), một cảnh báo "mở". Hết 10 phút: thử một đơn; thử lỗi → mở lại, không
// báo lại, không đơn nào thêm vào Cần duyệt. Thử được → đóng, báo "hoạt động lại", đơn chờ được chấm tiếp.
func TestAutoDispatchBreakerQuote(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.quote.set(0, &fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: "timeout"})
	ids := make([]uuid.UUID, 4)
	for i := range ids {
		ids[i] = a.webOrder("090200000"+string(rune('1'+i)), a.now().Add(time.Duration(-54+i)*time.Minute)).ID
	}
	if sum := a.run(); sum.Review != 2 || sum.Paused != 2 || sum.Queued != 0 {
		t.Fatalf("lượt 1: %+v", sum)
	}
	a.stateIs(ids[0], fulfillment.AutoDispatchReview, "")
	a.stateIs(ids[1], fulfillment.AutoDispatchReview, "")
	a.notRecorded(ids[2])
	a.notRecorded(ids[3])
	b := a.breaker(fake.Key)
	if b.Failures != 3 || b.OpenUntil == nil || !b.OpenUntil.Equal(vnAt(10, 15).UTC()) || b.LastFailure != "timeout" {
		t.Fatalf("cầu dao: %+v", b)
	}
	if got := a.alerts(); len(got) != 1 || got[0].Kind != fulfillment.BreakerEventOpened || got[0].Carrier != fake.Key ||
		got[0].Code != "timeout" {
		t.Fatalf("cảnh báo mở: %+v", got)
	}
	// Câu xem cầu dao của RUNBOOK ("Tự gửi hãng: cảnh báo, nút tắt") chạy được bằng crm_app trong ngữ cảnh shop.
	runbook := readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (int, error) {
		var n int
		err := tx.QueryRow(ctx, `SELECT failures FROM (SELECT carrier_key, failures, open_until, probe_at, last_failure
			FROM fulfillment.auto_dispatch_breakers) b WHERE carrier_key = $1`, fake.Key).Scan(&n)
		return n, err //nolint:wrapcheck // test
	})
	if runbook != 3 {
		t.Fatalf("câu RUNBOOK: %d", runbook)
	}
	calls := a.quoteCalls()

	a.setNow(vnAt(10, 10))
	if sum := a.run(); sum.Paused != 2 || a.quoteCalls() != calls {
		t.Fatalf("đang mở phải không gọi hãng: %+v, %d lần gọi", sum, a.quoteCalls()-calls)
	}

	a.setNow(vnAt(10, 16)) // nửa mở, hãng vẫn lỗi
	if sum := a.run(); sum.Paused != 2 || sum.Review != 0 || a.quoteCalls() != calls+1 {
		t.Fatalf("thử lỗi: %+v, %d lần gọi", sum, a.quoteCalls()-calls)
	}
	a.notRecorded(ids[2])
	if b = a.breaker(fake.Key); !b.OpenUntil.Equal(vnAt(10, 26).UTC()) || b.ProbeAt != nil {
		t.Fatalf("thử lỗi phải mở lại 10 phút: %+v", b)
	}
	if k := a.alertKinds(); len(k) != 1 {
		t.Fatalf("mở lại không báo lần nữa: %v", k)
	}

	a.quote.set(30000, nil)
	a.setNow(vnAt(10, 27))
	if sum := a.run(); sum.Queued != 2 || sum.Paused != 0 {
		t.Fatalf("thử được: %+v", sum)
	}
	if b = a.breaker(fake.Key); b.Failures != 0 || b.OpenUntil != nil {
		t.Fatalf("thử được phải đóng: %+v", b)
	}
	if k := a.alertKinds(); !slices.Equal(k, []string{fulfillment.BreakerEventRecovered, fulfillment.BreakerEventOpened}) {
		t.Fatalf("cảnh báo: %v", k)
	}
}

// sendQueued đưa n đơn web mới (tạo trước 50 phút) qua chấm lúc 10:05 và lô 10:30 (gửi bằng Ship lúc 10:31).
func (a *autoEnv) sendQueued(phones ...string) []uuid.UUID {
	a.t.Helper()
	a.setNow(vnAt(10, 5))
	ids := []uuid.UUID{}
	for _, p := range phones {
		ids = append(ids, a.webOrder(p, a.now().Add(-50*time.Minute)).ID)
	}
	a.run()
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Sent != len(phones) {
		a.t.Fatalf("gửi %d đơn: %+v", len(phones), sum)
	}
	return ids
}

// Cầu dao ở bước gửi: hãng chắc chưa nhận 3 vận đơn liền (bước theo dõi, gửi lại) → mở; hãng vẫn lỗi khi gửi lại →
// mở tiếp; đơn của lô đứng chờ trong lô (không Ship). Nửa mở: đúng một đơn được gửi thử, đơn khác vẫn chờ. Hãng nhận
// lại → đóng, đơn còn lại đi tiếp.
func TestAutoDispatchBreakerShip(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.carrier.SetMode(fake.ModeFailBeforeCreate)
	waiting := []uuid.UUID{ // tạo 09:41: hết giữ 10:26, vào hàng ở lượt 10:31 (sau mốc 10:30)
		a.webOrder("0902000014", vnAt(9, 41)).ID,
		a.webOrder("0902000015", vnAt(9, 41)).ID,
	}
	failed := a.sendQueued("0902000011", "0902000012", "0902000013")
	a.statesAre(waiting, fulfillment.AutoDispatchQueued, "")
	a.drain()
	if sum := a.run(); sum.Followed != 3 {
		t.Fatalf("theo dõi: %+v", sum)
	}
	for _, id := range failed {
		if r := a.stateIs(id, fulfillment.AutoDispatchSent, ""); !r.Resent {
			t.Fatal("hãng chưa nhận: gửi lại một lần")
		}
	}
	b := a.breaker(fake.Key)
	if b.Failures != 3 || b.OpenUntil == nil || !b.OpenUntil.Equal(vnAt(10, 41).UTC()) || b.LastFailure != "carrier_not_sent" {
		t.Fatalf("cầu dao: %+v", b)
	}

	a.drain() // gửi lại vẫn lỗi
	a.setNow(vnAt(10, 58))
	if sum := a.run(); sum.Followed != 3 {
		t.Fatalf("theo dõi lần hai: %+v", sum)
	}
	a.statesAre(failed, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonCarrierNotSent)
	if b = a.breaker(fake.Key); b.Failures != 6 || !b.OpenUntil.Equal(vnAt(11, 8).UTC()) {
		t.Fatalf("lỗi khi đang nửa mở phải mở tiếp: %+v", b)
	}

	a.setNow(vnAt(11, 1)) // lô 11:00, cầu dao đang mở
	if sum := a.run(); sum.Paused != 2 || sum.Sent != 0 {
		t.Fatalf("đang mở: %+v", sum)
	}
	a.statesAre(waiting, fulfillment.AutoDispatchQueued, "")

	a.setNow(vnAt(11, 9)) // nửa mở: một đơn gửi thử
	if sum := a.run(); sum.Sent != 1 || sum.Paused != 1 {
		t.Fatalf("thử một đơn: %+v", sum)
	}
	a.stateIs(waiting[0], fulfillment.AutoDispatchSent, "")
	a.stateIs(waiting[1], fulfillment.AutoDispatchQueued, "")

	a.carrier.SetMode(fake.ModeOK)
	a.drain()
	a.setNow(vnAt(11, 10))
	if sum := a.run(); sum.Sent != 1 || sum.Followed != 1 {
		t.Fatalf("hãng nhận lại: %+v", sum)
	}
	if b = a.breaker(fake.Key); b.Failures != 0 || b.OpenUntil != nil {
		t.Fatalf("phải đóng: %+v", b)
	}
	if k := a.alertKinds(); !slices.Equal(k, []string{fulfillment.BreakerEventRecovered, fulfillment.BreakerEventOpened}) {
		t.Fatalf("cảnh báo: %v", k)
	}
}

// Vận đơn "không rõ hãng đã tạo chưa" đếm vào cầu dao đúng một lần (reason in_doubt, đơn vẫn sent, không gửi lại).
func TestAutoDispatchBreakerInDoubt(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.carrier.SetMode(fake.ModeTimeoutAfterCreate)
	id := a.sendQueued("0902000021")[0]
	a.drain()
	a.setNow(vnAt(10, 32))
	if sum := a.run(); sum.Followed != 1 {
		t.Fatalf("theo dõi: %+v", sum)
	}
	a.stateIs(id, fulfillment.AutoDispatchSent, fulfillment.AutoDispatchReasonInDoubt)
	a.setNow(vnAt(10, 33))
	a.run()
	if b := a.breaker(fake.Key); b.Failures != 1 || b.LastFailure != "in_doubt" {
		t.Fatalf("đếm một lần: %+v", b)
	}
	a.stagesSetIs(id, "evaluate:dispatch", "recheck:dispatch", "send:sent", "send:in_doubt")
	if n := a.shipmentCount(id); n != 1 {
		t.Fatalf("không gửi lại: %d vận đơn", n)
	}
}

// Nút tắt theo hãng, theo kênh (khóa có trong cài đặt mà tắt): đơn đứng chờ, không LOẠI, không gọi hãng; bật lại thì
// đi tiếp. Hãng không có trong cài đặt → LOẠI như cũ.
func TestAutoDispatchPause(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0902000031", a.now().Add(-50*time.Minute))
	s := a.setting
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: false}
	a.save(s)
	if sum := a.run(); sum.Paused != 1 || sum.Excluded != 0 || a.quoteCalls() != 0 {
		t.Fatalf("tắt hãng: %+v", sum)
	}
	a.notRecorded(o.ID)

	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: true}
	a.save(s)
	if sum := a.run(); sum.Queued != 1 {
		t.Fatalf("bật lại hãng: %+v", sum)
	}

	s.Channels = map[string]bool{"web": false}
	a.save(s)
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Paused != 1 || sum.Sent != 0 {
		t.Fatalf("tắt kênh trong lô: %+v", sum)
	}
	a.stateIs(o.ID, fulfillment.AutoDispatchQueued, "")
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: false}
	s.Channels = map[string]bool{"web": true}
	a.save(s)
	if sum := a.run(); sum.Paused != 1 || sum.Sent != 0 {
		t.Fatalf("tắt hãng trong lô: %+v", sum)
	}
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: true}
	a.save(s)
	if sum := a.run(); sum.Sent != 1 {
		t.Fatalf("bật lại: %+v", sum)
	}

	other := a.webOrder("0902000032", a.now().Add(-50*time.Minute))
	s.Carriers = map[string]bool{"viettelpost": true}
	a.save(s)
	if sum := a.run(); sum.Excluded != 1 || sum.Paused != 0 {
		t.Fatalf("hãng không có trong cài đặt: %+v", sum)
	}
	a.stateIs(other.ID, fulfillment.AutoDispatchExcluded, "")
}

// Nút tắt ở bước theo dõi: vận đơn hãng chắc chưa nhận không được gửi lại khi kênh hay hãng đang tắt; bật lại → gửi lại.
func TestAutoDispatchPauseResend(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	a.carrier.SetMode(fake.ModeFailBeforeCreate)
	id := a.sendQueued("0902000033")[0]
	a.drain()
	s := a.setting
	for _, off := range []func(){
		func() { s.Channels = map[string]bool{"web": false} },
		func() {
			s.Channels, s.Carriers = map[string]bool{"web": true}, map[string]bool{"viettelpost": true, fake.Key: false}
		},
	} {
		off()
		a.save(s)
		if sum := a.run(); sum.Paused != 1 || sum.Followed != 0 {
			t.Fatalf("tắt: %+v", sum)
		}
		if r := a.stateIs(id, fulfillment.AutoDispatchSent, ""); r.Resent || a.createJobs() != 1 {
			t.Fatalf("không được gửi lại khi tắt: %+v, %d lệnh tạo", r, a.createJobs())
		}
	}
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: true}
	a.save(s)
	if sum := a.run(); sum.Followed != 1 {
		t.Fatalf("bật lại: %+v", sum)
	}
	if r := a.stateIs(id, fulfillment.AutoDispatchSent, ""); !r.Resent || a.createJobs() != 2 {
		t.Fatalf("bật lại phải gửi lại: %+v, %d lệnh tạo", r, a.createJobs())
	}
}

// Đơn gặp lỗi lạ (dữ liệu đơn hỏng) ở bước chấm hay trong lô: đơn khác vẫn đi; lỗi lần thứ 3 thì đơn được tách sang
// Cần duyệt (auto_failed), không còn bị đếm lỗi ở lượt sau; cảnh báo đơn rơi nêu số đơn đã tách.
func TestAutoDispatchSeparate(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	broken := a.webOrder("0902000041", a.now().Add(-51*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET ship_address = '{"name": 1}' WHERE id = $1`, broken.ID)
	clean := a.webOrder("0902000042", a.now().Add(-50*time.Minute))
	for i := range 3 {
		a.setNow(vnAt(10, 5+i))
		sum := a.runRaw()
		if sum.Failed != 1 || (i == 0 && sum.Queued != 1) || (sum.Separated == 1) != (i == 2) {
			t.Fatalf("lượt %d: %+v", i+1, sum)
		}
	}
	a.stateIs(broken.ID, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonAutoFailed)
	a.stagesAre(broken.ID, "evaluate:review")
	a.setNow(vnAt(10, 8))
	if sum := a.runRaw(); sum.Failed != 0 {
		t.Fatalf("đơn đã tách không bị đếm lỗi nữa: %+v", sum)
	}

	a.ownerExec(`UPDATE ord.orders SET ship_address = '{"name": 1}' WHERE id = $1`, clean.ID)
	for i := range 3 {
		a.setNow(vnAt(10, 31+i))
		if sum := a.runRaw(); sum.Failed != 1 || sum.Sent != 0 || (sum.Separated == 1) != (i == 2) {
			t.Fatalf("lô, lượt %d: %+v", i+1, sum)
		}
	}
	r := a.stateIs(clean.ID, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonAutoFailed)
	if r.QueuedAt == nil {
		t.Fatalf("giữ mốc vào hàng: %+v", r)
	}
	a.stagesSetIs(clean.ID, "evaluate:dispatch", "recheck:review")
	var dropped *fulfillment.AutoDispatchAlert
	for _, p := range a.alerts() {
		if p.Kind == fulfillment.AutoDispatchAlertDropped {
			dropped = &p
		}
	}
	if dropped == nil || dropped.Separated < 1 {
		t.Fatalf("cảnh báo đơn rơi phải nêu đơn đã tách: %+v", a.alerts())
	}
}

// Đơn rơi: chờ lô quá 60 phút kể từ lô lẽ ra đã nhận nó (không tính đơn vào hàng sau lô cuối, chờ sáng mai), đã gửi
// hãng quá 60 phút chưa có mã; một cảnh báo mỗi giờ; tắt hãng (đơn cố ý chờ) thì không tính đơn chờ lô.
func TestAutoDispatchDropped(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	pending := a.sendQueued("0902000051")[0] // không chạy lệnh tạo: vận đơn còn đang tạo, chưa có mã
	late := a.webOrder("0902000052", vnAt(9, 41))
	evening := a.webOrder("0902000053", vnAt(9, 41))
	a.setNow(vnAt(10, 32))
	if sum := a.run(); sum.Queued != 2 || sum.Dropped != 0 {
		t.Fatalf("vào hàng: %+v", sum)
	}
	a.ownerExec(`UPDATE fulfillment.auto_dispatch_orders SET queued_at = $2 WHERE order_id = $1`, late.ID, vnAt(18, 0).UTC())
	a.ownerExec(`UPDATE fulfillment.auto_dispatch_orders SET queued_at = $2 WHERE order_id = $1`, evening.ID, vnAt(19, 50).UTC())

	a.setNow(vnAt(20, 30)) // ngoài giờ làm: không lô
	if sum := a.run(); sum.Dropped != 2 {
		t.Fatalf("đơn rơi: %+v", sum)
	}
	got := a.alerts()
	if len(got) != 1 || got[0].Kind != fulfillment.AutoDispatchAlertDropped || got[0].Queued != 1 || got[0].NoTracking != 1 {
		t.Fatalf("cảnh báo: %+v", got)
	}
	a.setNow(vnAt(20, 40))
	a.run()
	if n := len(a.alerts()); n != 1 {
		t.Fatalf("một cảnh báo mỗi giờ: %d", n)
	}

	s := a.setting
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: false}
	a.save(s)
	a.setNow(vnAt(21, 31))
	if sum := a.run(); sum.Dropped != 1 {
		t.Fatalf("tắt hãng: chỉ còn đơn đã gửi chưa có mã: %+v", sum)
	}
	if got = a.alerts(); len(got) != 2 || got[1].Queued != 0 || got[1].NoTracking != 1 {
		t.Fatalf("cảnh báo giờ sau: %+v", got)
	}
	a.stateIs(pending, fulfillment.AutoDispatchSent, "")
}

// Tỷ lệ Cần duyệt bất thường: > 40% số lần chấm trong 2 giờ, từ 10 lần chấm; một cảnh báo mỗi 2 giờ.
func TestAutoDispatchReviewRate(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.staff.SeedAdminUnits(t)
	phone := 0
	add := func(n int, noted bool) {
		t.Helper()
		for range n {
			phone++
			o := a.webOrder(fmt.Sprintf("0903%06d", phone), a.now().Add(-50*time.Minute))
			if noted {
				a.ownerExec(`UPDATE ord.orders SET carrier_note = 'gọi trước' WHERE id = $1`, o.ID)
			}
		}
	}
	add(3, true)
	if sum := a.run(); sum.Review != 3 || len(a.alerts()) != 0 {
		t.Fatalf("3/3 nhưng chưa đủ 10 lần chấm: %+v %v", sum, a.alertKinds())
	}
	add(7, false)
	if a.run(); len(a.alerts()) != 0 {
		t.Fatalf("3/10 = 30%%: %v", a.alertKinds())
	}
	add(1, true)
	if a.run(); len(a.alerts()) != 0 {
		t.Fatalf("4/11 = 36%%: %v", a.alertKinds())
	}
	add(1, true)
	a.run()
	got := a.alerts()
	if len(got) != 1 || got[0].Kind != fulfillment.AutoDispatchAlertReviewRate || got[0].Review != 5 || got[0].Total != 12 {
		t.Fatalf("5/12 = 42%%: %+v", got)
	}
	add(1, true)
	a.setNow(vnAt(11, 50))
	if a.run(); len(a.alerts()) != 1 {
		t.Fatalf("cùng khung 2 giờ chỉ một cảnh báo: %v", a.alertKinds())
	}
}

// Đối soát 07:00: đơn tự gửi thật trong 24 giờ tới 07:00 → khớp / chưa có mã / vận đơn hủy / đơn không còn mang vận
// đơn / hãng chưa cập nhật; một cảnh báo mỗi ngày; trước 07:00 hay không có đơn gửi thì không báo.
func TestAutoDispatchReconcile(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	reconcile := func(at time.Time) commands.Outcome {
		t.Helper()
		a.setNow(at)
		out, err := a.reconcile.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &a.tenant})
		if err != nil || out.Status != commands.StatusDone {
			t.Fatalf("đối soát: %+v %v", out, err)
		}
		return out
	}
	reconcile(vnAt(7, 5))
	if n := len(a.alerts()); n != 0 {
		t.Fatalf("chưa gửi đơn nào thì không báo: %d", n)
	}

	send := func(phone, mode string, drain bool) uuid.UUID {
		t.Helper()
		id := a.sendQueued(phone)[0]
		if drain {
			a.carrier.SetMode(mode)
			a.drain()
		}
		return id
	}
	matched := send("0902000061", fake.ModeOK, true)
	cancelled := send("0902000062", fake.ModeReject, true)
	replaced := send("0902000063", fake.ModeOK, true)
	stale := send("0902000064", fake.ModeOK, true)
	noTracking := send("0902000065", "", false)
	a.run()
	a.stateIs(cancelled, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonCarrierRejected)
	a.stateIs(matched, fulfillment.AutoDispatchDone, "")
	a.stateIs(noTracking, fulfillment.AutoDispatchSent, "")
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer_changed_mind' WHERE id = $1`, replaced)
	a.ownerExec(`UPDATE fulfillment.shipments SET last_carrier_event_at = NULL, last_synced_at = $2 WHERE order_id = $1`,
		matched, vnAt(23, 0).UTC())
	a.ownerExec(`UPDATE fulfillment.shipments SET last_carrier_event_at = NULL, last_synced_at = $2 WHERE order_id = $1`,
		stale, vnAt(10, 40).UTC())
	a.ownerExec(`UPDATE fulfillment.shipments SET last_carrier_event_at = NULL, last_synced_at = $2 WHERE order_id = $1`,
		replaced, vnAt(23, 0).UTC())

	next := vnAt(0, 0).AddDate(0, 0, 1)
	reconcile(next.Add(6*time.Hour + 59*time.Minute))
	if n := len(a.alerts()); n != 0 {
		t.Fatalf("trước 07:00 không báo: %d", n)
	}
	out := reconcile(next.Add(7*time.Hour + 5*time.Minute))
	got := a.alerts()
	want := fulfillment.AutoDispatchReconcile{
		Day: "2026-12-01", Sent: 5, Matched: 1, NoTracking: 1, Cancelled: 1, Replaced: 1, NotSynced: 1,
	}
	if len(got) != 1 || got[0].Kind != fulfillment.AutoDispatchAlertReconcile || got[0].Reconcile == nil || *got[0].Reconcile != want {
		t.Fatalf("đối soát: %+v (kết quả lệnh %s)", got, out.Result)
	}
	reconcile(next.Add(8*time.Hour + 5*time.Minute))
	if n := len(a.alerts()); n != 1 {
		t.Fatalf("một cảnh báo đối soát mỗi ngày: %d", n)
	}
}

type recordNotifier struct {
	keys, texts []string
	err         error
}

func (n *recordNotifier) Notify(_ context.Context, key, _, text string) error {
	if n.err != nil {
		return n.err
	}
	n.keys, n.texts = append(n.keys, key), append(n.texts, text)
	return nil
}

// Lệnh cảnh báo: gửi văn bản theo key của lệnh; không có gì để báo → done không gửi; thiếu Alerter → rejected; Telegram
// lỗi → not_sent (tự gửi lại); payload hỏng → rejected.
func TestAutoDispatchAlertCommand(t *testing.T) {
	t.Parallel()
	tenant := uuid.New()
	job := func(p any) queue.Job {
		raw, _ := json.Marshal(p)
		return queue.Job{ID: uuid.New(), TenantID: &tenant, Payload: raw}
	}
	n := &recordNotifier{}
	cmd := fulfillment.NewAutoDispatchAlertCommand(n, nil)
	if cmd.Kind().Name != fulfillment.AutoDispatchAlertKind().Name {
		t.Fatal("loại lệnh")
	}
	ok := fulfillment.AutoDispatchAlert{Key: "auto-dispatch:dropped:x", Kind: fulfillment.AutoDispatchAlertDropped, Queued: 1}
	if out, err := cmd.Execute(t.Context(), job(ok)); err != nil || out.Status != commands.StatusDone ||
		len(n.keys) != 1 || n.keys[0] != ok.Key || n.texts[0] == "" {
		t.Fatalf("gửi: %+v %v %v", out, err, n.keys)
	}
	empty := fulfillment.AutoDispatchAlert{Key: "auto-dispatch:dropped:y", Kind: fulfillment.AutoDispatchAlertDropped}
	if out, _ := cmd.Execute(t.Context(), job(empty)); out.Status != commands.StatusDone || len(n.keys) != 1 {
		t.Fatalf("không có gì để báo: %+v", out)
	}
	for _, bad := range []queue.Job{
		job(fulfillment.AutoDispatchAlert{Kind: fulfillment.AutoDispatchAlertDropped, Queued: 1}),
		{ID: uuid.New(), TenantID: &tenant, Payload: []byte("{")},
		{ID: uuid.New(), Payload: job(ok).Payload},
	} {
		if out, _ := cmd.Execute(t.Context(), bad); out.Status != commands.StatusRejected {
			t.Fatalf("payload hỏng: %+v", out)
		}
	}
	if out, _ := fulfillment.NewAutoDispatchAlertCommand(nil, nil).Execute(t.Context(), job(ok)); out.Status != commands.StatusRejected {
		t.Fatalf("thiếu Alerter: %+v", out)
	}
	failing := fulfillment.NewAutoDispatchAlertCommand(&recordNotifier{err: errors.New("telegram")}, nil)
	if out, _ := failing.Execute(t.Context(), job(ok)); out.Status != commands.StatusNotSent {
		t.Fatalf("Telegram lỗi: %+v", out)
	}
}

// Nối: lịch đối soát theo tenant (3.600 s) và lệnh của nó cùng điều kiện với lịch tự gửi; lệnh không tenant → rejected.
func TestAutoDispatchReconcileWiring(t *testing.T) {
	t.Parallel()
	rejectsNoTenant(t, scheduledCommand(t, wiredModule(t, newShipEnv(t)), fulfillment.AutoDispatchReconcileScheduleName, time.Hour))
}
