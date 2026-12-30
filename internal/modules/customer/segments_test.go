package customer_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// segmentEnv: khách có chỉ số đặt thẳng (như consumer customer_stats đã tính) và đơn thật (qua module order) dời
// created_at về mốc cố định, để thử ranh giới của từng nhóm với một đồng hồ duy nhất (now của test).
type segmentEnv struct {
	*statsEnv
	at time.Time
}

func newSegmentEnv(t *testing.T) *segmentEnv {
	t.Helper()
	return &segmentEnv{statsEnv: newStatsEnv(t), at: time.Date(2026, 11, 29, 3, 0, 0, 0, time.UTC)}
}

// stats đặt chỉ số của gốc c: số đơn được đếm, đã giao, đơn gần nhất cách at daysAgo ngày (order 0 → NULL); đã chi 0.
func (e *segmentEnv) stats(c uuid.UUID, orders, delivered int, daysAgo int) {
	e.t.Helper()
	e.statsSpent(c, orders, delivered, daysAgo, 0)
}

// statsSpent như stats, kèm tổng đã chi (đồng).
func (e *segmentEnv) statsSpent(c uuid.UUID, orders, delivered int, daysAgo int, spent int64) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		var last *time.Time
		if orders > 0 {
			v := e.at.AddDate(0, 0, -daysAgo)
			last = &v
		}
		_, err := tx.Exec(e.t.Context(), `UPDATE customer.customers SET order_count = $2, delivered_count = $3,
			last_order_at = $4, total_spent = $5 WHERE id = $1`, c, orders, delivered, last, spent)
		return err //nolint:wrapcheck // test
	})
}

func (e *segmentEnv) counts() customer.SegmentCounts {
	return e.countsWith(customer.DefaultSegmentThresholds())
}

func (e *segmentEnv) countsWith(th customer.SegmentThresholds) customer.SegmentCounts {
	e.t.Helper()
	var c customer.SegmentCounts
	e.app(func(tx pgx.Tx) (err error) {
		c, err = customer.CountSegments(e.t.Context(), tx, e.at, th, nil)
		return err //nolint:wrapcheck // test
	})
	return c
}

// checkList: List cùng segment trả đúng các khách ids.
func (e *segmentEnv) checkList(segment string, ids map[uuid.UUID]bool) {
	e.t.Helper()
	rows := e.listWith(segment, customer.SegmentThresholds{})
	if len(rows) != len(ids) {
		e.t.Errorf("List(%s) có %d dòng, muốn %d", segment, len(rows), len(ids))
	}
	for id := range ids {
		if !rows[id] {
			e.t.Errorf("List(%s) thiếu %s", segment, id)
		}
	}
}

func (e *segmentEnv) listWith(segment string, th customer.SegmentThresholds) map[uuid.UUID]bool {
	e.t.Helper()
	out := map[uuid.UUID]bool{}
	e.app(func(tx pgx.Tx) error {
		hits, _, err := customer.List(e.t.Context(), tx, customer.ListFilter{Segment: segment, Thresholds: th, Now: e.at, Limit: 100})
		for _, h := range hits {
			out[h.RootID] = true
		}
		return err //nolint:wrapcheck // test
	})
	return out
}

// seed dựng khách ở ranh giới của từng nhóm (QĐ-573-1, ưu tiên prospect > lapsed > big_spender > frequent > common);
// trả khách mong đợi của từng nhóm, một nhãn (gốc + con + khách Mua nhiều + khách đã xóa) và một nhãn chưa ai mang.
// Tenant B có một khách tiềm năng, tenant A có một khách đã xóa mềm (không vào số của A).
func (e *segmentEnv) seed() (want map[string]map[uuid.UUID]bool, tag, emptyTag uuid.UUID) {
	e.t.Helper()
	// Mua thường xuyên: 3 đơn giao xong (biên); 2 đơn thì là Phổ thông.
	freq3, freq2 := e.newCustomer("Thường xuyên 3"), e.newCustomer("Thường xuyên 2")
	e.stats(freq3, 3, 3, 40)
	e.stats(freq2, 2, 2, 40)
	// Lâu không mua: đơn gần nhất 91 ngày trước (có), 90 ngày trước đúng mốc (không: Phổ thông). Khách lâu không mua
	// vẫn chi nhiều và giao nhiều: nhóm Lâu không mua được ưu tiên.
	lap91, lap90 := e.newCustomer("Lâu 91"), e.newCustomer("Lâu 90")
	e.statsSpent(lap91, 5, 5, 91, 20_000_000)
	e.stats(lap90, 1, 1, 90)
	// Mua nhiều: đã chi đúng 5.000.000 (biên, có), 4.999.999 (không); khách chi nhiều và giao 4 đơn là Mua nhiều
	// (ưu tiên hơn Mua thường xuyên).
	big5, big4, bigFreq := e.newCustomer("Nhiều 5tr"), e.newCustomer("Nhiều 4,99tr"), e.newCustomer("Nhiều và đều")
	e.statsSpent(big5, 1, 1, 10, 5_000_000)
	e.statsSpent(big4, 1, 1, 10, 4_999_999)
	e.statsSpent(bigFreq, 4, 4, 10, 9_000_000)
	// Tiềm năng: chưa đơn; gốc có hồ sơ con (chỉ số chỉ đúng ở gốc, con không tính).
	prospect := e.newCustomer("Tiềm năng")
	root, child := e.newCustomer("Gốc"), e.newCustomer("Con")
	// Khách đã xóa mềm: không vào số đếm, không vào danh sách.
	gone := e.newCustomer("Đã xóa")
	e.stats(gone, 4, 4, 10)
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), "UPDATE customer.customers SET root_id = $1 WHERE id = $2", root, child); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := tx.Exec(e.t.Context(), "UPDATE customer.customers SET deleted_at = $2 WHERE id = $1", gone, e.at); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, p := range []*uuid.UUID{&tag, &emptyTag} {
			if err := tx.QueryRow(e.t.Context(), `INSERT INTO customer.customer_tags (tenant_id, name, color)
				VALUES (current_setting('app.tenant_id')::uuid, $1, 'red') RETURNING id`, uuid.NewString()).Scan(p); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
			SELECT current_setting('app.tenant_id')::uuid, c, $1, 'staff' FROM unnest($2::uuid[]) AS c`,
			tag, []uuid.UUID{root, child, big5, gone})
		return err //nolint:wrapcheck // test
	})
	other := e.staff.Tenant(e.t, "B")
	e.staff.Exec(e.t, other, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search)
			VALUES (current_setting('app.tenant_id')::uuid, 'Khách B', 'khach b')`)
		return err //nolint:wrapcheck // test
	})

	want = map[string]map[uuid.UUID]bool{
		customer.SegmentFrequent:   {freq3: true},
		customer.SegmentLapsed:     {lap91: true},
		customer.SegmentBigSpender: {big5: true, bigFreq: true},
		customer.SegmentProspect:   {prospect: true, root: true},
		customer.SegmentCommon:     {freq2: true, lap90: true, big4: true},
	}
	return want, tag, emptyTag
}

// Nhóm khách dựng sẵn (Task 576, 573, HV19): ranh giới của từng ngưỡng mặc định, mỗi khách đúng một nhóm theo thứ tự ưu
// tiên, năm nhóm cộng bằng tổng, số đếm bằng đúng số dòng của List cùng segment, khách đã xóa mềm và tenant khác không
// lẫn vào, nhãn đếm theo gốc còn sống.
func TestCustomerSegments(t *testing.T) {
	t.Parallel()
	e := newSegmentEnv(t)
	want, tag, emptyTag := e.seed()
	got := e.counts()
	if got.Total != 9 {
		t.Errorf("tổng khách gốc %d, muốn 9 (hồ sơ con, khách đã xóa, tenant khác không tính)", got.Total)
	}
	if sum := got.Common + got.Lapsed + got.Frequent + got.BigSpender + got.Prospect; sum != got.Total {
		t.Errorf("năm nhóm cộng %d, tổng %d", sum, got.Total)
	}
	cells := map[string]int{
		customer.SegmentCommon: got.Common, customer.SegmentLapsed: got.Lapsed, customer.SegmentFrequent: got.Frequent,
		customer.SegmentBigSpender: got.BigSpender, customer.SegmentProspect: got.Prospect,
	}
	for seg, ids := range want {
		if cells[seg] != len(ids) {
			t.Errorf("số %s = %d, muốn %d", seg, cells[seg], len(ids))
		}
		e.checkList(seg, ids)
	}
	tags := map[uuid.UUID]int{}
	for _, tc := range got.Tags {
		tags[tc.TagID] = tc.Count
	}
	if n, ok := tags[tag]; !ok || n != 2 {
		t.Errorf("nhãn có gốc + con + Mua nhiều (+ khách đã xóa): %d (có dòng %v), muốn 2", n, ok)
	}
	if n, ok := tags[emptyTag]; !ok || n != 0 {
		t.Errorf("nhãn chưa ai mang: %d (có dòng %v), muốn 0", n, ok)
	}
	e.app(func(tx pgx.Tx) error {
		for _, bad := range []string{"vip", "regular", "first_purchase"} {
			_, _, err := customer.List(t.Context(), tx, customer.ListFilter{Segment: bad, Now: e.at})
			if !errors.Is(err, customer.ErrInvalidInput) {
				t.Errorf("nhóm lạ %q: %v", bad, err)
			}
		}
		return nil
	})
}

// Ngưỡng tùy chỉnh đổi cả số đếm lẫn danh sách (cùng một định nghĩa): hạ "mua thường xuyên" xuống 2 đơn, nâng "mua nhiều"
// lên 6.000.000, rút "lâu không mua" còn 30 ngày.
func TestCustomerSegmentsCustomThresholds(t *testing.T) {
	t.Parallel()
	e := newSegmentEnv(t)
	e.seed()
	th := customer.SegmentThresholds{FrequentMinDelivered: 2, BigSpendMin: 6_000_000, LapsedDays: 30}
	got := e.countsWith(th)
	// Lâu (đơn gần nhất > 30 ngày): lap91, lap90, freq3, freq2 = 4. Còn lại đã mua: big5, big4, bigFreq. Mua nhiều ≥ 6tr:
	// bigFreq = 1. Mua thường xuyên ≥ 2 đơn giao: không ai (big5, big4 có 1 đơn) = 0. Phổ thông: big5, big4 = 2. Tiềm năng: 2.
	cells := map[string]int{
		customer.SegmentLapsed: got.Lapsed, customer.SegmentBigSpender: got.BigSpender, customer.SegmentFrequent: got.Frequent,
		customer.SegmentCommon: got.Common, customer.SegmentProspect: got.Prospect,
	}
	for seg, n := range map[string]int{
		customer.SegmentLapsed: 4, customer.SegmentBigSpender: 1, customer.SegmentFrequent: 0, customer.SegmentCommon: 2,
		customer.SegmentProspect: 2,
	} {
		if cells[seg] != n {
			t.Errorf("ngưỡng mới: số %s = %d, muốn %d", seg, cells[seg], n)
		}
		if rows := len(e.listWith(seg, th)); rows != cells[seg] {
			t.Errorf("ngưỡng mới: List(%s) %d dòng, số đếm %d", seg, rows, cells[seg])
		}
	}
}

// Ngưỡng nhóm khách (Task 573): chưa lưu → mặc định version 0; lưu đúng version; version cũ; sai khoảng và biên.
func TestSegmentSettings(t *testing.T) {
	t.Parallel()
	e := newSegmentEnv(t)
	ctx := t.Context()
	e.app(func(tx pgx.Tx) error {
		th, v, err := customer.LoadSegmentSettings(ctx, tx)
		if err != nil || v != 0 || th != customer.DefaultSegmentThresholds() {
			t.Errorf("mặc định: %v, version %d, lỗi %v", th, v, err)
		}
		return nil
	})
	next := customer.SegmentThresholds{FrequentMinDelivered: 4, BigSpendMin: 8_000_000, LapsedDays: 120}
	e.app(func(tx pgx.Tx) error {
		v, err := customer.SaveSegmentSettings(ctx, tx, next, 0, uuid.Nil)
		if err != nil || v != 1 {
			t.Errorf("lưu lần đầu: version %d, lỗi %v", v, err)
		}
		return nil
	})
	e.app(func(tx pgx.Tx) error {
		th, v, err := customer.LoadSegmentSettings(ctx, tx)
		if err != nil || v != 1 || th != next {
			t.Errorf("đọc lại: %v, version %d, lỗi %v", th, v, err)
		}
		if _, err := customer.SaveSegmentSettings(ctx, tx, next, 0, uuid.Nil); !errors.Is(err, customer.ErrVersionConflict) {
			t.Errorf("version cũ: %v", err)
		}
		return nil
	})
	for field, bad := range map[string]customer.SegmentThresholds{
		"frequentMinDelivered": {FrequentMinDelivered: 0, BigSpendMin: 1, LapsedDays: 1},
		"bigSpendMin":          {FrequentMinDelivered: 1, BigSpendMin: 1_000_000_000_001, LapsedDays: 1},
		"lapsedDays":           {FrequentMinDelivered: 1, BigSpendMin: 1, LapsedDays: 3651},
	} {
		err := bad.Validate()
		var oor *customer.SettingOutOfRangeError
		if !errors.Is(err, customer.ErrSettingOutOfRange) || !errors.As(err, &oor) || oor.Field != field {
			t.Errorf("ngưỡng sai %s: %v", field, err)
		}
	}
	for name, ok := range map[string]customer.SegmentThresholds{
		"biên dưới": {FrequentMinDelivered: 1, BigSpendMin: 1, LapsedDays: 1},
		"biên trên": {FrequentMinDelivered: 1000, BigSpendMin: 1_000_000_000_000, LapsedDays: 3650},
	} {
		if err := ok.Validate(); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}
