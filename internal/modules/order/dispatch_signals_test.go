package order_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// dispatchSignals đọc đơn id của e.seller rồi tín hiệu tự gửi của nó trong một transaction tenant.
func (e *webEnv) dispatchSignals(id uuid.UUID, w order.DispatchWindows) (s order.DispatchSignals, err error) {
	err = e.app(func(tx pgx.Tx) error {
		o, readErr := order.Get(e.t.Context(), tx, e.seller, id)
		if readErr == nil {
			s, readErr = order.ReadDispatchSignals(e.t.Context(), tx, o, w)
		}
		return readErr //nolint:wrapcheck // test
	})
	return s, err
}

// setOrder đặt các cột set của đơn id bằng chủ bảng (dựng tình huống); $1 là id, $2… là args.
func (e *webEnv) setOrder(id uuid.UUID, set string, args ...any) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), "UPDATE ord.orders SET "+set+" WHERE id = $1", append([]any{id}, args...)...)
		return err //nolint:wrapcheck // test
	})
}

// Tín hiệu của đơn web (Task 581): ghi chú khách gửi kèm đơn đếm, ghi chú của nhân viên không đếm; dòng đơn kèm mẫu;
// giá cần xem; yêu cầu mở (đã xong thì không); đơn khác cùng SĐT chưa gửi trong cửa sổ (biên: đúng mốc since không
// tính, đơn hủy, đơn đã có vận đơn không tính); đơn khách khác cùng xã (nháp, hủy, ngoài cửa sổ không tính).
func TestReadDispatchSignals(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	_, v := e.product(20, 200000, 210000, 220000)
	in := e.webInput("0903000501", "", wl(v[0], 1, 200000), wl(v[1], 2, 210000))
	in.Note = "Giao giờ hành chính"
	main := e.mustCreateWeb(in).OrderID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := order.AddNote(t.Context(), tx, e.seller, main, "Đã gọi khách", e.actor, e.now)
		return err //nolint:wrapcheck // test
	})

	w := order.DispatchWindows{SamePhoneSince: e.now.Add(-24 * time.Hour), SameAddressSince: e.now.Add(-30 * 24 * time.Hour)}
	s, err := e.dispatchSignals(main, w)
	if err != nil {
		t.Fatal(err)
	}
	if s.CreatorNotes != 1 || s.PriceReview || len(s.EditedFields) != 0 || len(s.OpenRequests) != 0 {
		t.Fatalf("tín hiệu đơn sạch: %+v", s)
	}
	if len(s.Items) != 2 || s.Items[0].ProductID != s.Items[1].ProductID || s.Items[1].Quantity != 2 ||
		s.Items[0].VariantID != v[0] {
		t.Fatalf("dòng đơn: %+v", s.Items)
	}
	if s.PendingSamePhone != 0 || len(s.SameWard) != 0 {
		t.Fatalf("chưa có đơn khác: %+v", s)
	}

	// Đơn khác cùng SĐT (cùng khách): một đơn trong cửa sổ, một đúng mốc since (không tính), một đã hủy, một đã có vận đơn.
	other := func(phone string) uuid.UUID {
		return e.mustCreateWeb(e.webInput(phone, "", wl(v[2], 1, 220000))).OrderID
	}
	inside, atEdge, cancelled, shipped := other("0903000501"), other("0903000501"), other("0903000501"), other("0903000501")
	e.setOrder(atEdge, `created_at = $2`, w.SamePhoneSince)
	e.setOrder(cancelled, `status = 'cancelled', cancelled_at = now()`)
	e.setOrder(shipped, `status = 'confirmed', confirmed_at = now()`)
	ship := uuid.New()
	e.stubShipment(shipped, ship)
	e.setOrder(shipped, `current_shipment_id = $2`, ship)
	_ = inside

	// Khách khác cùng xã: đơn đã hoàn (tính), đơn nháp, đơn quá 30 ngày (không tính).
	peer := other("0903000502")
	e.setOrder(peer, `status = 'returned'`)
	old := other("0903000503")
	e.setOrder(old, `created_at = $2`, w.SameAddressSince.Add(-time.Second))
	draft := other("0903000504")
	e.setOrder(draft, `status = 'draft', draft_expires_at = now() + interval '1 hour'`)

	// Giá cần xem, sửa tay, yêu cầu mở (hủy, hỏi) và một yêu cầu đã xong.
	e.setOrder(main, `price_review = true, edited_fields = '{lines,shipAddress}'`)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		for i, r := range []struct{ kind, status string }{{"cancel", "received"}, {"question", "in_review"}, {"return", "resolved"}} {
			if _, err := tx.Exec(t.Context(), `INSERT INTO ord.order_requests (tenant_id, order_id, ref, kind, status, reason_code, source)
				VALUES ($1, $2, $3, $4, $5, 'OTHER', 'web')`, e.tenant, main, "YC-0000000"+string(rune('A'+i)), r.kind, r.status); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})

	s, err = e.dispatchSignals(main, w)
	if err != nil {
		t.Fatal(err)
	}
	if !s.PriceReview || !slices.Equal(s.EditedFields, []string{"lines", "shipAddress"}) ||
		!slices.Equal(s.OpenRequests, []string{"cancel", "question"}) {
		t.Fatalf("tín hiệu: %+v", s)
	}
	if s.PendingSamePhone != 1 {
		t.Fatalf("đơn cùng SĐT chưa gửi: %d, muốn 1", s.PendingSamePhone)
	}
	if len(s.SameWard) != 1 || s.SameWard[0].OrderID != peer || s.SameWard[0].Status != order.StatusReturned ||
		s.SameWard[0].Line != logging.Address("12 Lê Lợi") {
		t.Fatalf("đơn cùng xã: %+v", s.SameWard)
	}

	// Đơn không còn (người bán khác) → ErrNotFound.
	if _, err := e.app2Signals(main); !errors.Is(err, order.ErrNotFound) {
		t.Fatalf("người bán khác: %v", err)
	}
}

// app2Signals đọc tín hiệu của đơn id như thể đơn thuộc người bán đối tác (không có → ErrNotFound).
func (e *webEnv) app2Signals(id uuid.UUID) (order.DispatchSignals, error) {
	var s order.DispatchSignals
	err := e.app(func(tx pgx.Tx) error {
		var err error
		s, err = order.ReadDispatchSignals(e.t.Context(), tx, order.Order{ID: id, SellerID: e.partner},
			order.DispatchWindows{})
		return err //nolint:wrapcheck // test
	})
	return s, err
}

// Edit ghi tên trường đã sửa vào edited_fields (hợp, xếp, không trùng); lần sửa không đổi gì không ghi (Task 581, D4).
func TestEditRecordsEditedFields(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	v := e.variant(100000, 5)
	o := e.mustCreate(e.input(30000, item(v, 1)))
	fields := func() []string {
		var got []string
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT edited_fields FROM ord.orders WHERE id = $1`, o.ID).Scan(&got)
		})
		return got
	}
	if f := fields(); len(f) != 0 {
		t.Fatalf("đơn mới: %v", f)
	}
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, CarrierNote: editPtr("Gọi trước")}, e.actor)
	e.staff.SeedAdminUnits(t)
	addr := fullAddress()
	addr.Line = "15 Lê Lợi"
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, ShipAddress: addr, CarrierNote: editPtr("Gọi trước")}, e.actor)
	if f := fields(); !slices.Equal(f, []string{order.EditFieldCarrierNote, order.EditFieldShipAddress}) {
		t.Fatalf("sau hai lần sửa: %v", f)
	}
	before := o.Version
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, CarrierNote: editPtr("Gọi trước")}, e.actor)
	if f := fields(); o.Version != before || len(f) != 2 {
		t.Fatalf("sửa y nguyên: version %d→%d, %v", before, o.Version, f)
	}
}
