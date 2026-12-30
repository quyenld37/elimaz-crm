package queries_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// cancelSeed thêm vào countSeed (đã có một đơn hủy, lý do rỗng) các đơn hủy theo từng loại (có kiểu hủy đã lưu và không,
// migration 0801) và một đơn đang yêu cầu hủy;
// trả mã đơn theo loại mong đợi.
func (c *countSeed) cancelSeed(t *testing.T) map[orderview.CancelKind][]uuid.UUID {
	t.Helper()
	item := []reportseed.Item{{Variant: c.dress, Qty: 1, Price: 100000}}
	add := func(to, kind, reason string, via bool) uuid.UUID {
		id := c.seed.Order(reportseed.OrderSpec{Items: item, History: []reportseed.Step{
			{To: "new", At: c.at}, {To: to, At: c.at.Add(1)},
		}})
		c.staff.Exec(t, c.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(),
				`UPDATE ord.orders SET cancel_reason = NULLIF($2, ''), cancelled_via_carrier = $3, cancel_kind = NULLIF($4, '')
				 WHERE id = $1`, id, reason, via, kind)
			return err //nolint:wrapcheck // test
		})
		return id
	}
	var legacy uuid.UUID
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM ord.orders_v WHERE status = 'cancelled' AND seller_id = $1", c.own).Scan(&legacy)
	})
	out := map[orderview.CancelKind][]uuid.UUID{
		orderview.CancelByCustomer: {
			legacy, add("cancelled", "", "customer_changed_mind", false), add("cancelled", "", "unreachable", false),
			add("cancelled", "customer", "duplicate", false), // nhân viên chọn "Trùng đơn" ở kiểu Khách hủy
			add("cancelled", "customer", "other", false),
		},
		orderview.CancelOutOfStock: {
			add("cancelled", "", "out_of_stock", false), add("cancelled", "out_of_stock", "out_of_stock", false),
			add("cancelled", "out_of_stock", "other", false), // "Lý do khác" của kiểu Hết hàng
		},
		orderview.CancelBySystem: {
			add("cancelled", "", "duplicate", false), add("cancelled", "", "draft_expired", false),
			add("cancelled", "", "deleted", false), add("cancelled", "", "payment_timeout", false),
		},
		orderview.CancelByCarrier: {add("cancelled", "", "out_of_stock", true), add("cancelled", "customer", "other", true)},
	}
	add("cancel_requested", "out_of_stock", "out_of_stock", false) // chưa hủy xong: không thuộc loại hủy nào
	return out
}

// Loại hủy (Task 635): số đếm mỗi loại bằng số dòng của OrderList lọc loại đó, cộng lại bằng nhãn cancelled; mỗi dòng
// của danh sách mang đúng CancelKind (đơn chưa hủy xong, đơn khác: rỗng); lọc loại hủy đi cùng nhãn là hợp;
// loại lạ → ErrInvalidOrderFilter; tenant khác ra 0.
func TestOrderCounts_CancelKinds(t *testing.T) {
	t.Parallel()
	c := newCountSeed(t)
	want := c.cancelSeed(t)
	c.read(t, c.tenant, func(tx pgx.Tx) error {
		c.checkKindCounts(t, tx, want)
		c.checkKindRows(t, tx)
		c.checkKindFilters(t, tx)
		return nil
	})
	c.read(t, c.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		for k, n := range c.counts(t, tx).CancelKinds {
			if n != 0 {
				t.Errorf("tenant B thấy loại hủy %s = %d", k, n)
			}
		}
		return nil
	})
}

// counts là OrderCounts của người bán own, không lọc; lỗi làm test đỏ.
func (c *countSeed) counts(t *testing.T, tx pgx.Tx) queries.OrderCountsResult {
	t.Helper()
	got, err := queries.OrderCounts(t.Context(), tx, queries.OrderFilter{SellerID: c.own})
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// rows là OrderList của người bán own theo f (thêm SellerID, tối đa 100); lỗi làm test đỏ.
func (c *countSeed) rows(t *testing.T, tx pgx.Tx, f queries.OrderFilter) []queries.OrderListRow {
	t.Helper()
	f.SellerID = c.own
	got, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, 100)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

// checkKindCounts: đủ 4 loại; mỗi loại đếm = số dòng lọc loại đó = số đơn mong đợi, dòng mang đúng loại và nhãn
// cancelled; tổng loại = nhãn cancelled = 14; đơn đang yêu cầu hủy chỉ ở nhãn của nó; OrderLabelCounts khớp.
func (c *countSeed) checkKindCounts(t *testing.T, tx pgx.Tx, want map[orderview.CancelKind][]uuid.UUID) {
	t.Helper()
	got := c.counts(t, tx)
	if len(got.CancelKinds) != len(orderview.CancelKinds()) {
		t.Errorf("số loại hủy %d, muốn 4", len(got.CancelKinds))
	}
	var sum int64
	for _, k := range orderview.CancelKinds() {
		sum += got.CancelKinds[k]
		rows := c.rows(t, tx, queries.OrderFilter{CancelKinds: []orderview.CancelKind{k}})
		if got.CancelKinds[k] != int64(len(want[k])) || len(rows) != len(want[k]) {
			t.Errorf("loại %s: đếm %d, danh sách %d, muốn %d", k, got.CancelKinds[k], len(rows), len(want[k]))
		}
		for _, r := range rows {
			if r.CancelKind != k || r.Label != orderview.LabelCancelled {
				t.Errorf("loại %s: dòng %s có CancelKind %q, nhãn %s", k, r.Code, r.CancelKind, r.Label)
			}
		}
	}
	if sum != got.Labels[orderview.LabelCancelled] || sum != 14 || got.Labels[orderview.LabelCancelRequested] != 1 {
		t.Errorf("tổng loại hủy %d, nhãn cancelled %d (muốn 14), đang yêu cầu hủy %d (muốn 1)", sum,
			got.Labels[orderview.LabelCancelled], got.Labels[orderview.LabelCancelRequested])
	}
	if labels := c.labelCounts(t, tx, queries.OrderFilter{}); labels[orderview.LabelCancelled] != 14 {
		t.Errorf("OrderLabelCounts cancelled = %d, muốn 14", labels[orderview.LabelCancelled])
	}
}

// checkKindRows: chỉ đơn cancelled có CancelKind.
func (c *countSeed) checkKindRows(t *testing.T, tx pgx.Tx) {
	t.Helper()
	for _, r := range c.rows(t, tx, queries.OrderFilter{}) {
		if (r.Status == "cancelled") != (r.CancelKind != "") {
			t.Errorf("đơn %s (%s) có CancelKind %q", r.Code, r.Status, r.CancelKind)
		}
	}
}

// checkKindWithLabel: loại hủy đi cùng nhãn là hợp (tab "Hết hàng": đơn đang chờ hàng và đơn đã hủy vì hết hàng), số dòng
// bằng số đếm của nhãn cộng số đếm của loại; cộng thêm nhãn cancelled không kéo loại hủy khác vào.
func (c *countSeed) checkKindWithLabel(t *testing.T, tx pgx.Tx) {
	t.Helper()
	counts := c.counts(t, tx)
	for _, l := range []orderview.LabelKey{orderview.LabelOutOfStock, orderview.LabelNew, orderview.LabelCancelRequested} {
		want := counts.Labels[l] + counts.CancelKinds[orderview.CancelOutOfStock]
		for _, labels := range [][]orderview.LabelKey{{l}, {l, orderview.LabelCancelled}} {
			rows := c.rows(t, tx, queries.OrderFilter{CancelKinds: []orderview.CancelKind{orderview.CancelOutOfStock}, Labels: labels})
			if int64(len(rows)) != want {
				t.Errorf("Hết hàng cùng nhãn %v: %d dòng, muốn %d", labels, len(rows), want)
			}
			for _, r := range rows {
				if r.Label != l && r.CancelKind != orderview.CancelOutOfStock {
					t.Errorf("Hết hàng cùng nhãn %v có đơn %s nhãn %s, loại %q", labels, r.Code, r.Label, r.CancelKind)
				}
			}
		}
	}
}

// checkKindFilters: nhiều loại là "hoặc", đi cùng nhãn là hợp (nhãn cancelled chỉ còn các loại đã chọn); loại lạ → lỗi.
func (c *countSeed) checkKindFilters(t *testing.T, tx pgx.Tx) {
	t.Helper()
	two := c.rows(t, tx, queries.OrderFilter{
		CancelKinds: []orderview.CancelKind{orderview.CancelBySystem, orderview.CancelByCarrier},
		Labels:      []orderview.LabelKey{orderview.LabelCancelled},
	})
	if len(two) != 5 {
		t.Errorf("hai loại + nhãn cancelled: %d dòng (muốn 5)", len(two))
	}
	c.checkKindWithLabel(t, tx)
	_, _, err := queries.OrderList(t.Context(), tx, queries.OrderFilter{
		SellerID:    c.own,
		CancelKinds: []orderview.CancelKind{"la"},
	}, queries.OrderCursor{}, 10)
	if !errors.Is(err, queries.ErrInvalidOrderFilter) {
		t.Errorf("loại hủy lạ: %v, muốn ErrInvalidOrderFilter", err)
	}
}
