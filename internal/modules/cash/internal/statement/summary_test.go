package statement_test

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// Tổng và bộ lọc của "Lệch đối soát" (Task 636). Hãng A: bảng kê chốt có một dòng lệch thiếu (hãng còn giữ), một dòng lệch
// dư (hãng chuyển dư), một dòng ngoài hệ thống; hãng B: khớp hết (không có mục). Tổng theo (loại, hãng): số mục = số mục
// của danh sách, tiền thiếu/dư = số dư hãng giữ của vận đơn (mỗi vận đơn một lần); lọc loại/hãng nằm trong câu SQL nên
// trang đủ mục và con trỏ đúng (trang 1 mục vẫn đi hết).
func TestDiscrepancy_SummaryAndFilter(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	short := e.shipment(ship{tracking: "SM0001", cod: 450000, status: fulfillment.StatusDelivered})
	over := e.shipment(ship{tracking: "SM0002", cod: 300000, status: fulfillment.StatusDelivered})
	e.shipment(ship{account: e.a2, tracking: "SM0003", cod: 200000, status: fulfillment.StatusDelivered})
	e.mustConfirm(e.statement(uuid.Nil, nil, line{"SM0001", 420000, 20000, 0}, line{"SM0002", 320000, 20000, 0},
		line{"NGOAI001", 50000, 0, 0}))
	e.mustConfirm(e.statement(e.a2, nil, line{"SM0003", 200000, 10000, 0}))

	hs, ho := e.bal(short)[1], e.bal(over)[1]
	if hs <= 0 || ho >= 0 {
		t.Fatalf("dữ liệu thử phải có một vận đơn hãng còn giữ (%d) và một vận đơn hãng chuyển dư (%d)", hs, ho)
	}
	var rows []cash.DiscrepancySummaryRow
	e.mustApp(func(tx pgx.Tx) error {
		var err error
		rows, err = e.mod.Service.DiscrepancySummary(t.Context(), tx, e.shop.Seller)
		return err //nolint:wrapcheck // test
	})
	want := []cash.DiscrepancySummaryRow{
		{Kind: cash.DiscrepancyStatementLine, CarrierKey: shiptest.CarrierKey, Items: 3, ShortAmount: hs, OverAmount: -ho},
	}
	if !slices.Equal(rows, want) {
		t.Errorf("tổng = %+v, mong %+v", rows, want)
	}
	all := e.discrepanciesBy(50)
	if int64(len(all)) != want[0].Items {
		t.Errorf("danh sách %d mục, tổng nói %d", len(all), want[0].Items)
	}

	list := func(page int, f cash.DiscrepancyFilter) []cash.Discrepancy {
		var out []cash.Discrepancy
		var before *uuid.UUID
		for range 100 {
			var items []cash.Discrepancy
			var next *uuid.UUID
			e.mustApp(func(tx pgx.Tx) error {
				var err error
				items, next, err = e.mod.Service.ListDiscrepancies(t.Context(), tx, e.shop.Seller, before, page, f)
				return err //nolint:wrapcheck // test
			})
			out = append(out, items...)
			if next == nil {
				return out
			}
			before = next
		}
		t.Fatal("con trỏ không dừng")
		return nil
	}
	for _, c := range []struct {
		name string
		f    cash.DiscrepancyFilter
		page int
		n    int
	}{
		{"không lọc, trang 1 mục", cash.DiscrepancyFilter{}, 1, 3},
		{"loại dòng bảng kê, trang 1 mục", cash.DiscrepancyFilter{Kind: cash.DiscrepancyStatementLine}, 1, 3},
		{"loại khác, không có", cash.DiscrepancyFilter{Kind: cash.DiscrepancyOpenRemainder}, 2, 0},
		{"hãng A, trang 2 mục", cash.DiscrepancyFilter{CarrierKey: shiptest.CarrierKey}, 2, 3},
		{"hãng B không có mục", cash.DiscrepancyFilter{CarrierKey: "fake_b"}, 2, 0},
		{"hãng không tồn tại", cash.DiscrepancyFilter{CarrierKey: "khong_co"}, 2, 0},
	} {
		if got := list(c.page, c.f); len(got) != c.n {
			t.Errorf("%s: %d mục, mong %d", c.name, len(got), c.n)
		}
	}
}

// Tổng "Quá hạn chưa có tiền" theo hãng (Task 636): chỉ vận đơn quá hạn còn hãng giữ; bộ lọc hãng nằm trong câu SQL.
func TestOverdue_SummaryAndFilter(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	old := func(d int) time.Time { return e.now.Add(-time.Duration(d) * 24 * time.Hour) }
	e.shipment(ship{tracking: "OV0001", cod: 450000, status: fulfillment.StatusDelivered, deliveredAt: old(15)})
	e.shipment(ship{tracking: "OV0002", cod: 100000, status: fulfillment.StatusDelivered, deliveredAt: old(20)})
	e.shipment(ship{account: e.a2, tracking: "OV0003", cod: 200000, status: fulfillment.StatusDelivered, deliveredAt: old(40)})
	e.shipment(ship{tracking: "OV0004", cod: 999000, status: fulfillment.StatusDelivered, deliveredAt: old(13)}) // chưa quá hạn
	var rows []cash.OverdueSummaryRow
	e.mustApp(func(tx pgx.Tx) error {
		var err error
		rows, err = e.mod.Service.OverdueSummary(t.Context(), tx, e.shop.Seller)
		return err //nolint:wrapcheck // test
	})
	want := []cash.OverdueSummaryRow{
		{CarrierKey: shiptest.CarrierKey, Shipments: 2, CarrierHolding: 550000},
		{CarrierKey: "fake_b", Shipments: 1, CarrierHolding: 200000},
	}
	if !slices.Equal(rows, want) {
		t.Errorf("tổng quá hạn = %+v, mong %+v", rows, want)
	}
	for _, c := range []struct {
		carrier string
		n       int
	}{{"", 3}, {"fake_b", 1}, {shiptest.CarrierKey, 2}, {"khong_co", 0}} {
		var items []cash.Overdue
		e.mustApp(func(tx pgx.Tx) error {
			var err error
			items, _, err = e.mod.Service.ListOverdue(t.Context(), tx, e.shop.Seller, nil, 50, c.carrier)
			return err //nolint:wrapcheck // test
		})
		if len(items) != c.n {
			t.Errorf("lọc hãng %q: %d vận đơn, mong %d", c.carrier, len(items), c.n)
		}
	}
}
