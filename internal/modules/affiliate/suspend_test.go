package affiliate_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
)

// setStatusAt đổi trạng thái CTV lúc at.
func (e *flowEnv) setStatusAt(id uuid.UUID, to string, at time.Time) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		f, err := affiliate.Get(e.t.Context(), tx, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.SetStatus(e.t.Context(), tx, id, f.Version, to, "chờ kiểm tra đơn", e.sa, at)
		return err //nolint:wrapcheck // test
	})
}

// suspendCase: ngày đặt đơn, ngày CRM xử lý sự kiện; CTV tạm dừng ngày 2 tới ngày 4.
type suspendCase struct {
	name          string
	order, event  int
	closed, count bool
}

// Đơn tính cho CTV hay không là theo lúc khách đặt, dù sự kiện của đơn tới khi CTV đã đổi trạng thái (chủ shop 28/12/2026).
func TestSuspend_ByOrderTime(t *testing.T) {
	t.Parallel()
	for _, c := range []suspendCase{
		{name: "đặt trước khi dừng", order: 1, event: 1, count: true},
		{name: "đặt trước khi dừng, xử lý lúc đang dừng", order: 1, event: 3, count: true},
		{name: "đặt đúng lúc dừng", order: 2, event: 2},
		{name: "đặt lúc đang dừng", order: 3, event: 3},
		{name: "đặt lúc đang dừng, xác nhận sau khi mở lại", order: 3, event: 6},
		{name: "đặt đúng lúc mở lại", order: 4, event: 4, count: true},
		{name: "đặt sau khi mở lại", order: 5, event: 5, count: true},
		{name: "CTV đã đóng", order: 1, event: 6, closed: true},
	} {
		for _, by := range []string{"mã", "link"} {
			t.Run(c.name+"/"+by, func(t *testing.T) {
				t.Parallel()
				c.run(t, by == "link")
			})
		}
	}
}

func (c suspendCase) run(t *testing.T, link bool) {
	t.Helper()
	day := func(n int) time.Time { return t0.AddDate(0, 0, n) }
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	ref := map[string]string{"typedCode": f.Code.String}
	if link {
		ref = map[string]string{"linkCode": f.Code.String, "clickId": e.click(f.Code.String, t0).String()}
	}
	between := func(from, to int) { // đổi trạng thái CTV trong các ngày sau from, tới hết to
		if from < 2 && to >= 2 {
			e.setStatusAt(f.ID, affiliate.StatusSuspended, day(2))
		}
		if from < 4 && to >= 4 {
			e.setStatusAt(f.ID, affiliate.StatusActive, day(4))
		}
	}
	between(0, c.order)
	var id uuid.UUID
	e.app(func(tx pgx.Tx) error {
		res, err := e.ow().Create(t.Context(), tx, e.webInput(ref, "0901111222"), e.oa, day(c.order))
		id = res.Order.ID
		return err //nolint:wrapcheck // test
	})
	between(c.order, c.event)
	if c.closed {
		e.setStatusAt(f.ID, affiliate.StatusClosed, day(c.event))
	}
	e.sync(id, day(c.event))
	e.sync(id, day(c.event)) // sự kiện lặp không đổi kết quả
	if !c.count {
		e.noAttribution(c.name, id)
		e.wantMoney(c.name, f.ID, affiliate.Balances{}, 0)
		return
	}
	if a := e.attribution(id); a.AffiliateID != f.ID || a.ReviewStatus != affiliate.ReviewOK {
		t.Fatalf("ghi nhận %+v, muốn tính cho CTV", a)
	}
}

// Dừng nhầm: đơn đặt lúc tạm dừng không tự tính lại, nhưng nhân viên gắn được khi CTV đã mở lại.
func TestSuspend_StaffCanAttachLater(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	e.setStatusAt(f.ID, affiliate.StatusSuspended, t0.Add(time.Hour))
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111222", t0.Add(2*time.Hour))
	e.setStatusAt(f.ID, affiliate.StatusActive, t0.Add(3*time.Hour))
	e.sync(o.ID, t0.Add(4*time.Hour))
	e.noAttribution("trước khi gắn", o.ID)
	e.app(e.assign(o.ID, &f.ID, 0, true))
	if a := e.attribution(o.ID); a.AffiliateID != f.ID || a.SourceType != affiliate.SourceStaff {
		t.Fatalf("ghi nhận %+v, muốn gắn tay cho CTV", a)
	}
	e.sync(o.ID, t0.Add(5*time.Hour))
	if b := e.balances(f.ID); b.Estimated == 0 {
		t.Fatalf("số dư %+v, muốn có hoa hồng dự kiến", b)
	}
}
