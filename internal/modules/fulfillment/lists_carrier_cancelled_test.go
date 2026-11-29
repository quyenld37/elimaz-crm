package fulfillment_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Danh sách "HVC hủy đơn" (Task 571, N3): chỉ vận đơn đã hủy do hãng (cancel_kind carrier_cancelled), mới nhất trước,
// theo phạm vi người bán và kho; phân trang theo con trỏ không lặp; con trỏ hỏng → ErrInvalidPage.
func TestListCarrierCancelled(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	now := time.Now().UTC().Truncate(time.Second)
	mk := func(status, kind string, ago time.Duration) fulfillment.Shipment {
		_, _, s := e.shipped(1)
		if kind == "" {
			e.ownerExec(`UPDATE fulfillment.shipments SET status = $2, last_status_at = $3 WHERE id = $1`, s.ID, status, now.Add(-ago))
		} else {
			e.ownerExec(`UPDATE fulfillment.shipments SET status = $2, cancel_kind = $3, last_status_at = $4 WHERE id = $1`,
				s.ID, status, kind, now.Add(-ago))
		}
		return s
	}
	old := mk("cancelled", "carrier_cancelled", 3*time.Hour)
	recent := mk("cancelled", "carrier_cancelled", time.Hour)
	mk("cancelled", "order_cancel", 2*time.Hour) // shop hủy: không thuộc danh sách
	mk("shipping", "", time.Hour)                // còn đang giao

	list := func(f fulfillment.CarrierCancelledFilter) ([]fulfillment.CarrierCancelledShipment, string, error) {
		type page struct {
			rows []fulfillment.CarrierCancelledShipment
			next string
		}
		var p page
		err := e.app(func(tx pgx.Tx) (err error) {
			if f.SellerID == uuid.Nil {
				f.SellerID = e.seller
			}
			p.rows, p.next, err = e.svc.ListCarrierCancelled(context.Background(), tx, f)
			return err //nolint:wrapcheck // test
		})
		return p.rows, p.next, err
	}
	ids := func(rows []fulfillment.CarrierCancelledShipment) []uuid.UUID {
		out := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			out = append(out, r.ShipmentID)
		}
		return out
	}

	rows, next, err := list(fulfillment.CarrierCancelledFilter{AllWarehouses: true})
	if err != nil || next != "" || !slices.Equal(ids(rows), []uuid.UUID{recent.ID, old.ID}) {
		t.Fatalf("danh sách = %v next %q err %v, muốn [recent old]", ids(rows), next, err)
	}
	if got := rows[0]; got.OrderCode == "" || got.CarrierKey == "" || got.AccountName == "" || got.OrderID == uuid.Nil ||
		!got.CancelledAt.Equal(now.Add(-time.Hour)) {
		t.Fatalf("dòng mới nhất thiếu trường: %+v", got)
	}

	checkCancelledPaging(t, list, ids, []uuid.UUID{recent.ID, old.ID})
	checkCancelledScopes(t, list, ids, e.shop.Warehouse, []uuid.UUID{recent.ID, old.ID})
	if _, _, err := list(fulfillment.CarrierCancelledFilter{AllWarehouses: true, Cursor: "hỏng"}); !errors.Is(err, fulfillment.ErrInvalidPage) {
		t.Fatalf("con trỏ hỏng = %v", err)
	}
}

type (
	cancelledLister func(fulfillment.CarrierCancelledFilter) ([]fulfillment.CarrierCancelledShipment, string, error)
	cancelledIDs    func([]fulfillment.CarrierCancelledShipment) []uuid.UUID
)

func checkCancelledPaging(t *testing.T, list cancelledLister, ids cancelledIDs, want []uuid.UUID) {
	t.Helper()
	// phân trang cỡ 1: không lặp, không sót.
	var paged []uuid.UUID
	cursor := ""
	for range 4 {
		page, nx, err := list(fulfillment.CarrierCancelledFilter{AllWarehouses: true, Limit: 1, Cursor: cursor})
		if err != nil {
			t.Fatal(err)
		}
		paged = append(paged, ids(page)...)
		if nx == "" {
			break
		}
		cursor = nx
	}
	if !slices.Equal(paged, want) {
		t.Fatalf("các trang = %v", paged)
	}
}

func checkCancelledScopes(t *testing.T, list cancelledLister, ids cancelledIDs, wh uuid.UUID, both []uuid.UUID) {
	t.Helper()
	for _, c := range []struct {
		name string
		f    fulfillment.CarrierCancelledFilter
		want []uuid.UUID
	}{
		{"không kho nào", fulfillment.CarrierCancelledFilter{}, []uuid.UUID{}},
		{"kho khác", fulfillment.CarrierCancelledFilter{WarehouseIDs: []uuid.UUID{uuid.New()}}, []uuid.UUID{}},
		{"kho MAIN", fulfillment.CarrierCancelledFilter{WarehouseIDs: []uuid.UUID{wh}}, both},
		{"người bán khác", fulfillment.CarrierCancelledFilter{AllWarehouses: true, SellerID: uuid.New()}, []uuid.UUID{}},
	} {
		got, _, err := list(c.f)
		if err != nil || !slices.Equal(ids(got), c.want) {
			t.Errorf("%s = %v (%v), muốn %v", c.name, ids(got), err, c.want)
		}
	}
}
