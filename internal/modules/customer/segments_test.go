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

// stats đặt chỉ số của gốc c: số đơn được đếm, đã giao, đơn gần nhất cách at daysAgo ngày (order 0 → NULL).
func (e *segmentEnv) stats(c uuid.UUID, orders, delivered int, daysAgo int) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		var last *time.Time
		if orders > 0 {
			v := e.at.AddDate(0, 0, -daysAgo)
			last = &v
		}
		_, err := tx.Exec(e.t.Context(), `UPDATE customer.customers SET order_count = $2, delivered_count = $3,
			last_order_at = $4 WHERE id = $1`, c, orders, delivered, last)
		return err //nolint:wrapcheck // test
	})
}

// orderAt dời created_at của đơn id về at − daysAgo ngày.
func (e *segmentEnv) orderAt(id uuid.UUID, daysAgo int) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), "UPDATE ord.orders SET created_at = $2 WHERE id = $1", id, e.at.AddDate(0, 0, -daysAgo))
		return err //nolint:wrapcheck // test
	})
}

func (e *segmentEnv) counts() customer.SegmentCounts {
	e.t.Helper()
	var c customer.SegmentCounts
	e.app(func(tx pgx.Tx) (err error) {
		c, err = customer.CountSegments(e.t.Context(), tx, e.at, customer.DefaultSegmentThresholds())
		return err //nolint:wrapcheck // test
	})
	return c
}

// checkList: List cùng segment trả đúng các khách ids.
func (e *segmentEnv) checkList(segment string, ids map[uuid.UUID]bool) {
	e.t.Helper()
	rows := e.list(segment)
	if len(rows) != len(ids) {
		e.t.Errorf("List(%s) có %d dòng, muốn %d", segment, len(rows), len(ids))
	}
	for id := range ids {
		if !rows[id] {
			e.t.Errorf("List(%s) thiếu %s", segment, id)
		}
	}
}

func (e *segmentEnv) list(segment string) map[uuid.UUID]bool {
	e.t.Helper()
	out := map[uuid.UUID]bool{}
	e.app(func(tx pgx.Tx) error {
		hits, _, err := customer.List(e.t.Context(), tx, customer.ListFilter{Segment: segment, Now: e.at, Limit: 100})
		for _, h := range hits {
			out[h.RootID] = true
		}
		return err //nolint:wrapcheck // test
	})
	return out
}

// seed dựng khách ở ranh giới của từng nhóm; trả khách mong đợi của từng nhóm, một nhãn (gốc + con + Lần đầu) và một
// nhãn chưa ai mang. Tenant B có một khách tiềm năng (không lẫn vào số của A).
func (e *segmentEnv) seed() (want map[string]map[uuid.UUID]bool, tag, emptyTag uuid.UUID) {
	e.t.Helper()
	// Khách quen: 3 đơn giao xong (biên), 2 đơn thì không.
	reg3, reg2 := e.newCustomer("Quen 3"), e.newCustomer("Quen 2")
	e.stats(reg3, 3, 3, 40)
	e.stats(reg2, 2, 2, 40)
	// Lâu chưa mua: đơn gần nhất 91 ngày trước (có), 90 ngày trước đúng mốc (không: < at − 90 ngày mới là lâu).
	lap91, lap90 := e.newCustomer("Lâu 91"), e.newCustomer("Lâu 90")
	e.stats(lap91, 1, 1, 91)
	e.stats(lap90, 1, 1, 90)
	// Tiềm năng: chưa đơn.
	prospect := e.newCustomer("Tiềm năng")
	// Mua lần đầu: một đơn 5 ngày trước (có); thêm một đơn 40 ngày trước (không); chỉ đơn đã hủy 40 ngày trước (có);
	// hồ sơ con của nhóm có đơn 40 ngày trước (gốc không phải mua lần đầu).
	first := e.newCustomer("Lần đầu")
	e.orderAt(e.delivered(first, 100000).ID, 5)
	e.stats(first, 1, 1, 5)
	again := e.newCustomer("Mua lại")
	e.orderAt(e.delivered(again, 100000).ID, 5)
	e.orderAt(e.delivered(again, 100000).ID, 40)
	e.stats(again, 2, 2, 5)
	cancelledOld := e.newCustomer("Hủy cũ")
	e.orderAt(e.cancelled(cancelledOld, 100000).ID, 40)
	e.orderAt(e.delivered(cancelledOld, 100000).ID, 5)
	e.stats(cancelledOld, 1, 1, 5)
	root, child := e.newCustomer("Gốc"), e.newCustomer("Con")
	e.orderAt(e.delivered(root, 100000).ID, 5)
	e.orderAt(e.delivered(child, 100000).ID, 40)
	e.stats(root, 2, 2, 5)
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), "UPDATE customer.customers SET root_id = $1, order_count = 0, delivered_count = 0, last_order_at = NULL WHERE id = $2", root, child); err != nil {
			return err //nolint:wrapcheck // test
		}
		for _, p := range []*uuid.UUID{&tag, &emptyTag} {
			if err := tx.QueryRow(e.t.Context(), `INSERT INTO customer.customer_tags (tenant_id, name, color)
				VALUES (current_setting('app.tenant_id')::uuid, $1, 'red') RETURNING id`, uuid.NewString()).Scan(p); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		// Nhãn trên cả gốc và hồ sơ con của cùng nhóm: một khách gốc; thêm Lần đầu.
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
			SELECT current_setting('app.tenant_id')::uuid, c, $1, 'staff' FROM unnest($2::uuid[]) AS c`,
			tag, []uuid.UUID{root, child, first})
		return err //nolint:wrapcheck // test
	})
	// Tenant khác: một khách tiềm năng, không vào số của tenant A.
	other := e.staff.Tenant(e.t, "B")
	e.staff.Exec(e.t, other, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search)
			VALUES (current_setting('app.tenant_id')::uuid, 'Khách B', 'khach b')`)
		return err //nolint:wrapcheck // test
	})

	want = map[string]map[uuid.UUID]bool{
		customer.SegmentRegular:       {reg3: true},
		customer.SegmentLapsed:        {lap91: true},
		customer.SegmentProspect:      {prospect: true},
		customer.SegmentFirstPurchase: {first: true, cancelledOld: true},
	}
	return want, tag, emptyTag
}

// Nhóm khách dựng sẵn (Task 576, HV19): ranh giới của từng ngưỡng mặc định, mua lần đầu xét cả nhóm sau gộp và bỏ đơn
// đã hủy, nhãn đếm theo gốc; số đếm bằng đúng số dòng của List cùng segment; tenant khác không lẫn vào.
func TestCustomerSegments(t *testing.T) {
	t.Parallel()
	e := newSegmentEnv(t)
	want, tag, emptyTag := e.seed()
	got := e.counts()
	if got.Total != 9 {
		t.Errorf("tổng khách gốc %d, muốn 9 (hồ sơ con không tính, tenant khác không lẫn)", got.Total)
	}
	cells := map[string]int{
		customer.SegmentRegular: got.Regular, customer.SegmentLapsed: got.Lapsed, customer.SegmentProspect: got.Prospect,
		customer.SegmentFirstPurchase: got.FirstPurchase,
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
		t.Errorf("nhãn có gốc + con + Lần đầu: %d (có dòng %v), muốn 2", n, ok)
	}
	if n, ok := tags[emptyTag]; !ok || n != 0 {
		t.Errorf("nhãn chưa ai mang: %d (có dòng %v), muốn 0", n, ok)
	}
	e.app(func(tx pgx.Tx) error {
		_, _, err := customer.List(t.Context(), tx, customer.ListFilter{Segment: "vip", Now: e.at})
		if !errors.Is(err, customer.ErrInvalidInput) {
			t.Errorf("nhóm lạ: %v", err)
		}
		return nil
	})
}
