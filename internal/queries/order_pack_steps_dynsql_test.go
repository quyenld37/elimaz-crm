package queries_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// packSeed: đơn đã xác nhận của người bán own ở mọi ô con của tab Đóng gói (Task 693) cộng một đơn đang chuyển.
type packSeed struct {
	c                          *countSeed
	plain, packedFirst, resend uuid.UUID // Chưa gửi hãng (cả đã gói trước, vận đơn cũ đã hủy)
	unprinted, printed, packed uuid.UUID // Chờ đóng gói chưa in, đã in; Chờ hãng lấy
	want                       map[orderview.PackStep][]uuid.UUID
}

func newPackSeed(t *testing.T) *packSeed {
	t.Helper()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	seed := reportseed.New(t, s.Owner, tenant)
	own := seed.Own()
	at := time.Date(2026, 12, 14, 3, 0, 0, 0, time.UTC)
	item := []reportseed.Item{{Variant: seed.Variant(own, "Đầm", "D-S"), Qty: 1, Price: 100000}}
	confirmed := []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at.Add(time.Minute)}}
	order := func(ship ...string) uuid.UUID {
		spec := reportseed.OrderSpec{Items: item, History: confirmed}
		for _, st := range ship {
			spec.Shipments = append(spec.Shipments, reportseed.ShipmentSpec{CarrierKey: "fake_a", Status: st, CreatedAt: at})
		}
		return seed.Order(spec)
	}
	p := &packSeed{c: &countSeed{staff: s, tenant: tenant, own: own}}
	p.plain, p.packedFirst, p.resend = order(), order(), order("cancelled")
	order("creating")
	p.unprinted, p.printed, p.packed = order("awaiting_pickup"), order("awaiting_pickup"), order("awaiting_pickup")
	order("shipping")
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "UPDATE ord.orders SET packing_status = 'packed' WHERE id = ANY($1)",
			[]uuid.UUID{p.packedFirst, p.packed}); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), "UPDATE fulfillment.shipments SET label_printed_at = now() WHERE order_id = ANY($1)",
			[]uuid.UUID{p.printed, p.packed})
		return err //nolint:wrapcheck // test
	})
	p.want = map[orderview.PackStep][]uuid.UUID{
		orderview.PackToSend:   {p.plain, p.packedFirst, p.resend},
		orderview.PackToPack:   {p.unprinted, p.printed},
		orderview.PackToPickup: {p.packed},
	}
	return p
}

// list là các dòng của OrderList của người bán own theo f (thêm SellerID) theo mã đơn; lỗi làm test đỏ.
func (p *packSeed) list(t *testing.T, tx pgx.Tx, f queries.OrderFilter) map[uuid.UUID]queries.OrderListRow {
	t.Helper()
	f.SellerID = p.c.own
	rows, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, 100)
	if err != nil {
		t.Fatal(err)
	}
	out := make(map[uuid.UUID]queries.OrderListRow, len(rows))
	for _, r := range rows {
		out[r.ID] = r
	}
	return out
}

// checkStep: danh sách lọc ô step có đúng n dòng, có đủ ids; chỉ đơn có vận đơn cũ đã hủy là ResendNeeded.
func (p *packSeed) checkStep(t *testing.T, tx pgx.Tx, step orderview.PackStep, ids []uuid.UUID, n int64) {
	t.Helper()
	rows := p.list(t, tx, queries.OrderFilter{PackStep: step})
	if int64(len(rows)) != n {
		t.Errorf("ô %s: danh sách %d dòng, đếm %d", step, len(rows), n)
	}
	for _, id := range ids {
		if r, ok := rows[id]; !ok || r.ResendNeeded != (id == p.resend) {
			t.Errorf("ô %s, đơn %s: có %v, ResendNeeded %v", step, id, ok, r.ResendNeeded)
		}
	}
}

// Ba ô con của tab Đóng gói (Task 693, ca 1, 2, 3, 5, 6, 13): số đếm của từng ô bằng số dòng danh sách lọc ô đó (đơn
// đang gửi hãng cũng ở Chưa gửi hãng); đơn chờ thu gom chưa in nhãn đếm riêng; vận đơn đã hủy (đơn không còn vận đơn
// hiện hành) → ResendNeeded; đơn đang chuyển không thuộc ô nào; ô lạ lỗi.
func TestOrderPackSteps(t *testing.T) {
	t.Parallel()
	p := newPackSeed(t)
	p.c.read(t, p.c.tenant, func(tx pgx.Tx) error {
		got, err := queries.OrderCounts(t.Context(), tx, queries.OrderFilter{SellerID: p.c.own, PackStep: orderview.PackToPickup})
		if err != nil {
			t.Fatal(err)
		}
		if got.PackSteps[orderview.PackToSend] != 4 || got.PackSteps[orderview.PackToPack] != 2 ||
			got.PackSteps[orderview.PackToPickup] != 1 || got.ToPackUnprinted != 1 {
			t.Errorf("đếm ô con %v, chưa in nhãn %d; muốn 4/2/1, 1", got.PackSteps, got.ToPackUnprinted)
		}
		for step, ids := range p.want {
			p.checkStep(t, tx, step, ids, got.PackSteps[step])
		}
		f := false
		if rows := p.list(t, tx, queries.OrderFilter{PackStep: orderview.PackToPack, LabelPrinted: &f}); len(rows) != 1 {
			t.Errorf("Chờ đóng gói chưa in nhãn: %d dòng, muốn 1", len(rows))
		} else if _, ok := rows[p.unprinted]; !ok {
			t.Error("Chờ đóng gói chưa in nhãn không phải đơn chưa in")
		}
		if _, _, err := queries.OrderList(t.Context(), tx, queries.OrderFilter{SellerID: p.c.own, PackStep: "la"},
			queries.OrderCursor{}, 1); err == nil {
			t.Error("ô con lạ phải lỗi")
		}
		return nil
	})
}
