package order_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/queries"
)

// deleteAt xóa đơn id ở version (người làm e.actor, giờ e.now()).
func (e *orderEnv) deleteAt(id uuid.UUID, version int64) (order.DeletedOrder, error) {
	var d order.DeletedOrder
	err := e.app(func(tx pgx.Tx) error {
		var err error
		d, err = e.writer().Delete(e.t.Context(), tx, e.seller, id, version, e.actor, e.now())
		return err //nolint:wrapcheck // test
	})
	return d, err
}

func (e *orderEnv) mustDelete(o order.Order) order.DeletedOrder {
	e.t.Helper()
	d, err := e.deleteAt(o.ID, o.Version)
	if err != nil {
		e.t.Fatalf("xóa đơn %s: %v", o.Code, err)
	}
	return d
}

// deletedRows đọc trang đầu "Lịch sử sửa xóa" của người bán e.seller.
func (e *orderEnv) deletedRows(after order.Cursor, limit int) ([]order.DeletedOrderRow, order.Cursor) {
	e.t.Helper()
	var rows []order.DeletedOrderRow
	var next order.Cursor
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		rows, next, err = order.ListDeleted(e.t.Context(), tx, e.seller, after, limit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return rows, next
}

// newOrderOf tạo đơn new một dòng biến thể v ×qty.
func (e *orderEnv) newOrderOf(v uuid.UUID, qty int32) order.Order {
	e.t.Helper()
	in := e.m2Input(0, ln(v, qty, 0))
	in.Intent = order.IntentNew
	return e.mustCreateM2(in).Order
}

// Đơn new giữ 2 → xóa → held về 0, có thể bán tăng lại 2; đơn thành cancelled lý do deleted, có deleted_at, deleted_by,
// nhãn trước khi xóa là new, không loại hủy; lịch sử có dòng sang cancelled và sự kiện order.cancelled.
func TestDeleteOrder_ReleasesStock(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100000, 5)
	o := e.newOrderOf(v, 2)
	if b := e.balance(v); b.Held != 2 || b.Available != 3 {
		t.Fatalf("trước xóa: %+v", b)
	}
	d := e.mustDelete(o)
	if d.ID != o.ID || d.Code != o.Code || d.Label != "new" || d.CancelKind != "" || d.DeletedBy != e.actor.UserID ||
		!d.DeletedAt.Equal(e.now()) {
		t.Errorf("kết quả xóa: %+v", d)
	}
	if b := e.balance(v); b.Held != 0 || b.Available != 5 {
		t.Errorf("sau xóa: %+v, mong held 0, available 5", b)
	}
	if n := e.heldOf(o.ID, inventory.StateHeld); n != 0 {
		t.Errorf("đơn còn giữ %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'cancelled' AND cancel_reason = 'deleted'
		AND cancel_kind IS NULL AND deleted_at IS NOT NULL AND deleted_by = $2 AND deleted_label = 'new'
		AND deleted_cancel_kind IS NULL AND version = $3`, o.ID, e.actor.UserID, o.Version+2); n != 1 {
		t.Errorf("dòng đơn sau xóa chưa đúng")
	}
	if n := e.history(o.ID, "from_status = 'new' AND to_status = 'cancelled' AND reason = 'deleted'"); n != 1 {
		t.Errorf("lịch sử new → cancelled: %d", n)
	}
	if n := e.events(o.ID, "order.cancelled", o.Version+1); n != 1 {
		t.Errorf("order.cancelled: %d", n)
	}
}

// Đơn có mã SALE10 → xóa → lượt mã trả lại (used_count 0, lượt released) như Hủy đơn.
func TestDeleteOrder_ReleasesCoupon(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, cid, _ := e.sale10Order()
	if e.usedCount(cid) != 1 {
		t.Fatalf("trước xóa used_count = %d", e.usedCount(cid))
	}
	if d := e.mustDelete(o); d.Label != "confirmed" {
		t.Errorf("nhãn trước khi xóa %q, mong confirmed", d.Label)
	}
	if e.usedCount(cid) != 0 || e.redemption(o.ID) != "released" {
		t.Errorf("sau xóa: used_count %d, lượt %s", e.usedCount(cid), e.redemption(o.ID))
	}
	if n := e.heldOf(o.ID, inventory.StateHeld); n != 0 {
		t.Errorf("đơn còn giữ %d", n)
	}
}

// Đơn đã hủy, không vận đơn → xóa được; tồn không đổi lần hai, không thêm dòng lịch sử hay sự kiện hủy; giữ lý do hủy
// cũ, lưu nhãn cancelled và loại hủy lúc xóa.
func TestDeleteOrder_Cancelled(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100000, 5)
	o := e.newOrderOf(v, 2)
	c, err := e.cancelAt(o.ID, o.Version, order.CancelKindOutOfStock, order.CancelOther, "")
	if err != nil {
		t.Fatal(err)
	}
	before := e.balance(v)
	d := e.mustDelete(c)
	if d.Label != "cancelled" || d.CancelKind != "out_of_stock" {
		t.Errorf("kết quả xóa đơn đã hủy: %+v", d)
	}
	if b := e.balance(v); b != before {
		t.Errorf("tồn đổi khi xóa đơn đã hủy: %+v → %+v", before, b)
	}
	if n := e.history(o.ID, "to_status = 'cancelled'"); n != 1 {
		t.Errorf("lịch sử sang cancelled: %d, mong 1", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND cancel_reason = 'other' AND cancel_kind = 'out_of_stock'
		AND deleted_label = 'cancelled' AND deleted_cancel_kind = 'out_of_stock' AND version = $2`, o.ID, c.Version+1); n != 1 {
		t.Errorf("dòng đơn đã hủy sau xóa chưa đúng")
	}
	rows, _ := e.deletedRows(order.Cursor{}, 10)
	if len(rows) != 1 || rows[0].CancelReason != "other" || rows[0].CancelKind != "out_of_stock" || rows[0].Label != "cancelled" {
		t.Errorf("lịch sử sửa xóa: %+v", rows)
	}
}

// Không xóa được: confirmed có vận đơn, đang yêu cầu hủy, delivered → ErrOrderNotDeletable; version cũ →
// ErrVersionConflict; đơn không có, người bán khác → ErrNotFound. Đơn không đổi.
func TestDeleteOrder_Refuses(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	shipped, _ := e.attachedDH01()
	requested, _ := e.attachedDH01()
	requested = e.mustCancel(requested)
	delivered, _, _ := e.confirmedDH01()
	s := uuid.New()
	if err := e.attachBy(delivered.ID, s); err != nil {
		t.Fatal(err)
	}
	e.mustOnEvent(delivered.ID, s, order.StepDelivered, true)
	delivered = e.get(delivered.ID)
	for name, o := range map[string]order.Order{"có vận đơn": shipped, "đang yêu cầu hủy": requested, "đã giao": delivered} {
		if _, err := e.deleteAt(o.ID, o.Version); !errors.Is(err, order.ErrOrderNotDeletable) {
			t.Errorf("%s: %v; mong ErrOrderNotDeletable", name, err)
		}
		if got := e.get(o.ID); got.Status != o.Status || got.Version != o.Version {
			t.Errorf("%s: đơn bị đổi: %+v", name, got)
		}
	}
	live := e.newOrderOf(e.variant(100000, 5), 1)
	if _, err := e.deleteAt(live.ID, live.Version+1); !errors.Is(err, order.ErrVersionConflict) {
		t.Errorf("version sai: %v; mong ErrVersionConflict", err)
	}
	if _, err := e.deleteAt(uuid.New(), 1); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().Delete(t.Context(), tx, e.partner, live.ID, live.Version, e.actor, e.now())
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("người bán khác: %v; mong ErrNotFound", err)
	}
	if got := e.get(live.ID); got.Status != order.StatusNew || got.Version != live.Version {
		t.Errorf("đơn bị đổi sau các lần từ chối: %+v", got)
	}
	if rows, _ := e.deletedRows(order.Cursor{}, 10); len(rows) != 0 {
		t.Errorf("lịch sử sửa xóa có %d dòng sau các lần từ chối", len(rows))
	}
}

// Đơn chờ khách xác nhận → xóa → dòng lịch sử sửa xóa mang nhãn awaiting_customer (nhãn trước bước hủy nội bộ), tên
// khách, địa chỉ giao, người xóa; không có lý do hủy (lý do deleted là của hệ thống).
func TestDeleteOrder_KeepsLabelBefore(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o := e.newOrderOf(e.variant(100000, 5), 1)
	p, err := e.setPending(o.ID, o.Version, order.PendingAwaitingCustomer, e.now())
	if err != nil {
		t.Fatal(err)
	}
	e.mustDelete(p)
	rows, next := e.deletedRows(order.Cursor{}, 10)
	if len(rows) != 1 || next != (order.Cursor{}) {
		t.Fatalf("lịch sử sửa xóa: %d dòng, next %+v", len(rows), next)
	}
	r := rows[0]
	if r.ID != o.ID || r.Code != o.Code || r.Label != "awaiting_customer" || r.CancelKind != "" || r.CancelReason != "" ||
		r.DeletedBy == nil || *r.DeletedBy != e.actor.UserID || !r.DeletedAt.Equal(e.now()) || r.CustomerName == "" ||
		r.ShipAddress.Name != o.ShipAddress.Name || r.ShipAddress.Phone != o.ShipAddress.Phone {
		t.Errorf("dòng lịch sử sửa xóa: %+v", r)
	}
}

// Sau xóa: danh sách đơn, số đếm, dòng thời gian, Get không còn thấy đơn; lệnh ghi của nhân viên (hủy, sửa trạng thái
// chờ) trả ErrNotFound; ListDeleted thấy đúng một dòng. Đơn khác của cùng người bán không bị ảnh hưởng.
func TestDeleteOrder_HiddenEverywhere(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100000, 9)
	keep, gone := e.newOrderOf(v, 1), e.newOrderOf(v, 1)
	e.mustDelete(gone)
	if ids := e.mustList(listFilter{}); len(ids) != 1 || ids[0] != keep.ID {
		t.Errorf("danh sách sau xóa: %v, mong chỉ %s", ids, keep.ID)
	}
	var counts queries.OrderCountsResult
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		counts, err = queries.OrderCounts(t.Context(), tx, queries.OrderFilter{SellerID: e.seller})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	var total int64
	for _, n := range counts.Labels {
		total += n
	}
	var kinds int64
	for _, n := range counts.CancelKinds {
		kinds += n
	}
	if total != 1 || kinds != 0 {
		t.Errorf("số đếm sau xóa: nhãn %v (tổng %d, mong 1), loại hủy %v (mong 0)", counts.Labels, total, counts.CancelKinds)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := order.Get(t.Context(), tx, e.seller, gone.ID)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("Get đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if _, err := e.timeline(e.seller, gone.ID); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("Timeline đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if _, err := e.cancelAt(gone.ID, gone.Version+2, "", order.CancelOther, ""); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("hủy đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if _, err := e.setPending(gone.ID, gone.Version+2, order.PendingAwaitingCustomer, e.now()); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("đổi trạng thái chờ của đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if rows, _ := e.deletedRows(order.Cursor{}, 10); len(rows) != 1 || rows[0].ID != gone.ID {
		t.Errorf("lịch sử sửa xóa: %+v", rows)
	}
	if _, err := e.timeline(e.seller, keep.ID); err != nil {
		t.Errorf("Timeline đơn còn lại: %v", err)
	}
}

// Xóa lần hai → ErrNotFound, không đổi gì thêm; trang "Lịch sử sửa xóa" theo cursor: 3 đơn xóa, limit 2 → 2 dòng mới
// xóa trước rồi 1 dòng, không trùng.
func TestDeleteOrder_TwiceAndPaging(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100000, 9)
	var ids []uuid.UUID
	for range 3 {
		o := e.newOrderOf(v, 1)
		e.mustDelete(o)
		ids = append(ids, o.ID)
		if _, err := e.deleteAt(o.ID, o.Version+2); !errors.Is(err, order.ErrNotFound) {
			t.Errorf("xóa lần hai: %v; mong ErrNotFound", err)
		}
	}
	if b := e.balance(v); b.Held != 0 || b.Available != 9 {
		t.Errorf("tồn sau ba lần xóa: %+v", b)
	}
	page1, next := e.deletedRows(order.Cursor{}, 2)
	if len(page1) != 2 || next == (order.Cursor{}) {
		t.Fatalf("trang 1: %d dòng, next %+v", len(page1), next)
	}
	page2, end := e.deletedRows(next, 2)
	if len(page2) != 1 || end != (order.Cursor{}) {
		t.Fatalf("trang 2: %d dòng, next %+v", len(page2), end)
	}
	seen := map[uuid.UUID]bool{}
	for _, r := range append(page1, page2...) {
		seen[r.ID] = true
	}
	for _, id := range ids {
		if !seen[id] {
			t.Errorf("thiếu đơn %s trong hai trang", id)
		}
	}
}

// Lệnh ghi của nhân viên lên đơn đã xóa (đúng version hiện tại của dòng) → ErrNotFound, dòng đơn không đổi: xác nhận,
// sửa đơn, xóa lại.
func TestDeleteOrder_StaffWritesRefused(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o := e.newOrderOf(e.variant(100000, 5), 1)
	e.mustDelete(o)
	ver := o.Version + 2
	if _, err := e.confirm(o.ID, ver, e.actor, e.now()); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("xác nhận đơn đã xóa: %v; mong ErrNotFound", err)
	}
	note := "ghi chú mới"
	if _, err := e.editOrder(o.ID, order.EditInput{Version: ver, CarrierNote: &note}, e.actor); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("sửa đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if _, err := e.deleteAt(o.ID, ver); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("xóa lại đơn đã xóa: %v; mong ErrNotFound", err)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND version = $2 AND status = 'cancelled'`, o.ID, ver); n != 1 {
		t.Errorf("dòng đơn đã xóa bị đổi")
	}
}
