package affiliate_test

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Đề nghị và người thứ hai (CTV-8) trên PostgreSQL thật: sa đề nghị, sb quyết. Mỗi ca tiền kiểm cả số dư lẫn dòng sổ thô.

const (
	proposeReason = "khách nói CTV này giới thiệu"
	rejectReason  = "gọi khách, khách nói không biết CTV"
	bonus         = int64(200_000)
)

// attribute là đề nghị gắn đơn orderID cho CTV to, dựa trên version ghi nhận hiện tại.
func attribute(orderID, to uuid.UUID, version int64) affiliate.RequestInput {
	return affiliate.RequestInput{
		Kind: affiliate.RequestAttribution, AffiliateID: to, OrderID: &orderID, AttributionVersion: version, Reason: proposeReason,
	}
}

// addMoney là đề nghị cộng amount vào số dư của CTV id.
func addMoney(id uuid.UUID, amount int64) affiliate.RequestInput {
	return affiliate.RequestInput{Kind: affiliate.RequestAdjustment, AffiliateID: id, Amount: amount, Reason: proposeReason}
}

func (e *flowEnv) create(in affiliate.RequestInput, a affiliate.Actor) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.CreateRequest(e.t.Context(), tx, in, a, t0)
		return err //nolint:wrapcheck // test
	}
}

// propose: nhân viên sa tạo đề nghị in, đòi còn mở.
func (e *flowEnv) propose(in affiliate.RequestInput) affiliate.ChangeRequest {
	e.t.Helper()
	var r affiliate.ChangeRequest
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.CreateRequest(e.t.Context(), tx, in, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	if r.Status != affiliate.RequestOpen || r.RequestedBy != e.sa.StaffID || r.DecidedBy != nil || r.DecidedAt != nil || r.Version != 1 {
		e.t.Fatalf("đề nghị mới: %+v", r)
	}
	return r
}

// approval là quyết định duyệt r của người có quyền đổi CTV của đơn đã giao, đã thấy tổng tiền người mua là seen.
func approval(r affiliate.ChangeRequest, seen int64) affiliate.Decision {
	return affiliate.Decision{Version: r.Version, Approve: true, BuyerTotal: &seen, Override: true}
}

// decide: a quyết đề nghị r. Duyệt thì coi như đã thấy tổng tiền lớn hơn mọi ca thử; từ chối thì kèm lý do hợp lệ.
func (e *flowEnv) decide(r affiliate.ChangeRequest, approve bool, a affiliate.Actor) func(tx pgx.Tx) error {
	d := affiliate.Decision{Version: r.Version, Note: rejectReason}
	if approve {
		d = approval(r, 1_000_000_000)
	}
	return e.decideWith(r, d, a)
}

func (e *flowEnv) decideWith(r affiliate.ChangeRequest, d affiliate.Decision, a affiliate.Actor) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.DecideRequest(e.t.Context(), tx, r.ID, d, a, t0.Add(48*time.Hour))
		return err //nolint:wrapcheck // test
	}
}

func (e *flowEnv) cancel(r affiliate.ChangeRequest, a affiliate.Actor) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.CancelRequest(e.t.Context(), tx, r.ID, r.Version, a, t0)
		return err //nolint:wrapcheck // test
	}
}

// wantRequest đòi đề nghị id ở trạng thái status; đã đóng thì có người quyết by.
func (e *flowEnv) wantRequest(label string, id uuid.UUID, status string, by uuid.UUID) {
	e.t.Helper()
	var r affiliate.ChangeRequest
	e.app(func(tx pgx.Tx) (err error) {
		r, err = affiliate.GetRequest(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	})
	decided := r.DecidedBy != nil && *r.DecidedBy == by && r.DecidedAt != nil
	if r.Status != status || decided == (status == affiliate.RequestOpen) {
		e.t.Fatalf("%s: %+v, muốn %s", label, r, status)
	}
}

func (e *flowEnv) requests(f affiliate.RequestFilter) []affiliate.ChangeRequestRow {
	e.t.Helper()
	f.Limit = 100
	var rows []affiliate.ChangeRequestRow
	var total int
	e.app(func(tx pgx.Tx) (err error) {
		if total, err = affiliate.CountRequests(e.t.Context(), tx, f); err != nil {
			return err //nolint:wrapcheck // test
		}
		rows, err = affiliate.ListRequests(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	if total != len(rows) {
		e.t.Fatalf("danh sách %d dòng, đếm %d", len(rows), total)
	}
	return rows
}

// together chạy các fn cùng lúc, mỗi fn một transaction; trả lỗi theo thứ tự.
func (e *flowEnv) together(fns ...func(tx pgx.Tx) error) []error {
	errs := make([]error, len(fns))
	var wg sync.WaitGroup
	for i, fn := range fns {
		wg.Go(func() { errs[i] = e.try(fn) })
	}
	wg.Wait()
	return errs
}

// wantOneWinner đòi đúng một lần thành công, các lần khác bị từ chối bằng lost.
func (e *flowEnv) wantOneWinner(label string, errs []error, lost error) {
	e.t.Helper()
	won := 0
	for _, err := range errs {
		switch {
		case err == nil:
			won++
		case !errors.Is(err, lost):
			e.t.Fatalf("%s: lỗi %v, muốn %v", label, err, lost)
		}
	}
	if won != 1 {
		e.t.Fatalf("%s: %d lần thành công, muốn 1 (%v)", label, won, errs)
	}
}

func (e *flowEnv) deleteOrder(id uuid.UUID) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'deleted',
		deleted_at = now(), deleted_label = 'confirmed' WHERE id = $1`, id)
}

func TestRequest_AttributionNoMoneyUntilApproved(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	e.deliver(o, t0.Add(time.Hour))

	r := e.propose(attribute(o.ID, f.ID, 0))
	e.noAttribution("chờ duyệt", o.ID)
	e.wantMoney("chờ duyệt", f.ID, affiliate.Balances{}, 0)
	if rows := e.requests(affiliate.RequestFilter{Status: affiliate.RequestOpen}); len(rows) != 1 || rows[0].OrderCode != o.Code ||
		rows[0].AffiliateName != f.FullName || rows[0].RequestedByName == "" || rows[0].OverThreshold {
		t.Fatalf("danh sách đang mở: %+v", rows)
	}

	noOverride := approval(r, 660_000)
	noOverride.Override = false
	e.refused("đơn đã giao, thiếu quyền ghi đè", affiliate.ErrAttributionLocked, e.decideWith(r, noOverride, e.sb))
	e.noAttribution("sau từ chối", o.ID)
	e.app(e.decide(r, true, e.sb))
	e.wantRequest("đã duyệt", r.ID, affiliate.RequestApproved, e.sb.StaffID)
	a := e.attribution(o.ID)
	if a.AffiliateID != f.ID || a.SourceType != affiliate.SourceStaff || a.ReviewStatus != affiliate.ReviewOK || a.ReviewNote != proposeReason ||
		a.ReviewedBy == nil || *a.ReviewedBy != e.sb.StaffID || len(a.JudgedKey) == 0 || a.JudgedAmount.Int64 != 660_000 {
		t.Fatalf("ghi nhận: %+v", a)
	}
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.refused("duyệt lần hai", affiliate.ErrInvalidTransition, e.decide(r, true, e.sb))
	e.wantMoney("duyệt lần hai", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.reconcileOK("cuối")
}

func TestRequest_SelfApproval(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	for label, r := range map[string]affiliate.ChangeRequest{"gắn": e.propose(attribute(o.ID, f.ID, 0)), "cộng": e.propose(addMoney(f.ID, bonus))} {
		e.refused(label+", tự duyệt", affiliate.ErrSelfApproval, e.decide(r, true, e.sa))
		e.refused(label+", tự từ chối", affiliate.ErrSelfApproval, e.decide(r, false, e.sa))
		e.refused(label+", người khác hủy", affiliate.ErrNotRequester, e.cancel(r, e.sb))
		e.wantRequest(label, r.ID, affiliate.RequestOpen, uuid.Nil)
		e.app(e.cancel(r, e.sa))
		e.wantRequest(label+", đã hủy", r.ID, affiliate.RequestCancelled, e.sa.StaffID)
		e.refused(label+", duyệt sau khi hủy", affiliate.ErrInvalidTransition, e.decide(r, true, e.sb))
	}
	e.noAttribution("cuối", o.ID)
	e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
}

// Đề nghị của Chủ shop có hiệu lực ngay, vẫn lưu là đề nghị đã duyệt, ở cả API mới lẫn API cũ.
func TestRequest_OwnerImmediate(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	owner := asOwner(e.sb)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, otherPhone, t0)
	e.app(e.create(attribute(o.ID, to.ID, e.attribution(o.ID).Version), owner))
	e.wantMoney("CTV cũ", from.ID, affiliate.Balances{}, 0)
	e.wantMoney("CTV mới", to.ID, affiliate.Balances{Estimated: orderCommission}, 0)

	e.app(e.create(addMoney(from.ID, bonus), owner))
	e.wantMoney("cộng qua đề nghị", from.ID, affiliate.Balances{Approved: bonus}, 2)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.Adjust(t.Context(), tx, from.ID, bonus, proposeReason, "cong-1", owner, t0)
		return err //nolint:wrapcheck // test
	})
	e.wantMoney("cộng qua API cũ", from.ID, affiliate.Balances{Approved: 2 * bonus}, 4)
	e.app(e.assign(o.ID, &from.ID, e.attribution(o.ID).Version, false))
	rows := e.requests(affiliate.RequestFilter{Status: affiliate.RequestApproved})
	if len(rows) != 4 {
		t.Fatalf("có %d đề nghị đã duyệt, muốn 4", len(rows))
	}
	for _, r := range rows {
		if q := r.AffiliateChangeRequest; q.RequestedBy != owner.StaffID || q.DecidedBy == nil || *q.DecidedBy != owner.StaffID {
			t.Fatalf("đề nghị của chủ: %+v", q)
		}
	}
	delivered := e.webOrder(nil, "0901111333", t0)
	e.deliver(delivered, t0.Add(time.Hour))
	e.refused("đơn đã giao, thiếu quyền ghi đè", affiliate.ErrAttributionLocked, e.create(attribute(delivered.ID, to.ID, 0), owner))
	e.reconcileOK("cuối")
}

func TestRequest_RejectKeepsOldAffiliate(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, otherPhone, t0)
	before := e.attribution(o.ID)
	r := e.propose(attribute(o.ID, to.ID, before.Version))
	if r.CurrentAffiliateID == nil || *r.CurrentAffiliateID != from.ID || r.AttributionVersion.Int64 != before.Version {
		t.Fatalf("đề nghị thiếu CTV hiện tại: %+v", r)
	}
	for _, note := range []string{"", "123456789", "   12345678   "} {
		e.refusedField("lý do từ chối ngắn", "reason", e.decideWith(r, affiliate.Decision{Version: r.Version, Note: note}, e.sb))
	}
	e.app(e.decide(r, false, e.sb))
	e.wantRequest("đã từ chối", r.ID, affiliate.RequestRejected, e.sb.StaffID)
	if a := e.attribution(o.ID); a.AffiliateID != from.ID || a.Version != before.Version {
		t.Fatalf("ghi nhận bị đổi: %+v", a)
	}
	e.deliver(o, t0.Add(time.Hour))
	e.wantMoney("CTV cũ", from.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.wantMoney("CTV mới", to.ID, affiliate.Balances{}, 0)
}

// Đang có đề nghị đổi CTV: hoa hồng của CTV hiện tại tới hạn vẫn chờ; từ chối xong mới duyệt.
func TestRequest_PendingBlocksApprove(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, otherPhone, t0)
	e.deliver(o, t0.Add(time.Hour))
	due := t0.Add(time.Hour).AddDate(0, 0, 14)
	r := e.propose(attribute(o.ID, to.ID, e.attribution(o.ID).Version))
	e.propose(addMoney(from.ID, bonus)) // đề nghị cộng số dư không giữ hoa hồng nào
	e.wantApprove("đề nghị đang mở", due, 0, 2)
	e.wantMoney("đề nghị đang mở", from.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.app(e.decide(r, false, e.sb))
	e.wantApprove("đã từ chối", due, 2, 0)
	e.wantMoney("đã từ chối", from.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.wantMoney("CTV được đề nghị", to.ID, affiliate.Balances{}, 0)
	e.reconcileOK("cuối")
}

// CTV tạm dừng hay bị xóa trong lúc chờ: không duyệt được, từ chối thì được; đề nghị mới cũng không tạo được.
func TestRequest_AffiliateSuspended(t *testing.T) {
	t.Parallel()
	for name, stop := range map[string]func(e *flowEnv, id uuid.UUID){
		"tạm dừng": func(e *flowEnv, id uuid.UUID) { e.setStatus(id, affiliate.StatusSuspended) },
		"đã xóa":   func(e *flowEnv, id uuid.UUID) { e.closeAndErase(id) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e, f := oneCTV(t)
			o := e.webOrder(nil, otherPhone, t0)
			rs := []affiliate.ChangeRequest{e.propose(attribute(o.ID, f.ID, 0)), e.propose(addMoney(f.ID, bonus))}
			stop(e, f.ID)
			for _, r := range rs {
				e.refused(r.Kind+", duyệt", affiliate.ErrInvalidTransition, e.decide(r, true, e.sb))
				e.wantRequest(r.Kind, r.ID, affiliate.RequestOpen, uuid.Nil)
				e.app(e.decide(r, false, e.sb))
			}
			e.refused("gắn mới", affiliate.ErrInvalidTransition, e.create(attribute(o.ID, f.ID, 0), e.sa))
			e.refused("cộng mới", affiliate.ErrInvalidTransition, e.create(addMoney(f.ID, bonus), e.sa))
			e.noAttribution("cuối", o.ID)
			e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
		})
	}
}

// Đơn bị xóa trong lúc chờ: đề nghị không hiện ở danh sách, không duyệt được, vẫn từ chối được theo mã.
func TestRequest_OrderDeletedMeanwhile(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	r := e.propose(attribute(o.ID, f.ID, 0))
	e.deleteOrder(o.ID)
	if rows := e.requests(affiliate.RequestFilter{}); len(rows) != 0 {
		t.Fatalf("đề nghị của đơn đã xóa còn hiện: %+v", rows)
	}
	e.refused("duyệt", affiliate.ErrInvalidTransition, e.decide(r, true, e.sb))
	e.refused("gắn mới, kể cả chủ", affiliate.ErrInvalidTransition, func(tx pgx.Tx) error {
		in := attribute(o.ID, f.ID, 0)
		in.Override = true
		return e.create(in, asOwner(e.sb))(tx)
	})
	e.app(e.decide(r, false, e.sb))
	e.wantRequest("từ chối", r.ID, affiliate.RequestRejected, e.sb.StaffID)
	e.noAttribution("cuối", o.ID)
	e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
}

func TestRequest_AttributionChangedMeanwhile(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(map[string]string{"typedCode": from.Code.String}, otherPhone, t0)
	version := e.attribution(o.ID).Version
	e.refused("đề nghị trên version cũ", affiliate.ErrVersionConflict, e.create(attribute(o.ID, to.ID, version+1), e.sa))
	e.refused("đề nghị không kèm version", affiliate.ErrVersionConflict, e.create(attribute(o.ID, to.ID, 0), e.sa))
	r := e.propose(attribute(o.ID, to.ID, version))
	e.app(e.assign(o.ID, nil, version, false)) // người khác bỏ CTV khỏi đơn trong lúc chờ
	e.refused("duyệt sau khi ghi nhận đổi", affiliate.ErrVersionConflict, e.decide(r, true, e.sb))
	e.wantRequest("còn mở", r.ID, affiliate.RequestOpen, uuid.Nil)
	e.wantReview("ghi nhận", o.ID, affiliate.ReviewRejected, "manual")

	fresh := e.webOrder(nil, "0901111333", t0) // lúc đề nghị chưa có ghi nhận, lúc duyệt đã có
	r = e.propose(attribute(fresh.ID, to.ID, 0))
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type,
			model, window_days, attributed_at, rule_at, updated_at)
		SELECT tenant_id, seller_id, id, $2, 'code', 'last_click', 7, now(), now(), now() FROM ord.orders WHERE id = $1`, fresh.ID, from.ID)
	e.refused("duyệt khi đơn vừa có CTV", affiliate.ErrVersionConflict, e.decide(r, true, e.sb))
	e.wantMoney("CTV được đề nghị", to.ID, affiliate.Balances{}, 0)
}

// Luật 1: người mua là CTV thì không ai gắn được, kể cả Chủ shop; SĐT nhận đổi trong lúc chờ thì lúc duyệt vẫn chặn.
func TestRequest_AffiliateBuyerRefused(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	own := e.webOrder(nil, ctvPhone, t0)
	e.refused("đề nghị", affiliate.ErrAffiliateBuyer, e.create(attribute(own.ID, f.ID, 0), e.sa))
	e.refused("Chủ shop", affiliate.ErrAffiliateBuyer, e.create(attribute(own.ID, f.ID, 0), asOwner(e.sb)))
	e.refused("Chủ shop, API cũ", affiliate.ErrAffiliateBuyer, e.assign(own.ID, &f.ID, 0, true))
	if rows := e.requests(affiliate.RequestFilter{}); len(rows) != 0 {
		t.Fatalf("lần bị từ chối vẫn lưu: %+v", rows)
	}
	o := e.webOrder(nil, otherPhone, t0)
	r := e.propose(attribute(o.ID, f.ID, 0))
	e.rewrite(o.ID, ctvPhone)
	e.refused("duyệt", affiliate.ErrAffiliateBuyer, e.decide(r, true, e.sb))
	e.refused("Chủ shop duyệt", affiliate.ErrAffiliateBuyer, e.decide(r, true, asOwner(e.sb)))
	e.wantRequest("còn mở", r.ID, affiliate.RequestOpen, uuid.Nil)
	e.noAttribution("cuối", o.ID)
	e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
}

// Luật 2: người mua tới mốc thì đề nghị báo overThreshold; duyệt là đã xem, đơn được tính và giữ dữ kiện đã xem.
func TestRequest_OverThreshold(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	e.changeSettings(t0, func(s *affiliate.Settings) { s.BuyerHoldAmount = 1_000_000 })
	e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0)
	o := e.webOrder(nil, otherPhone, t0.Add(time.Hour))
	r := e.propose(attribute(o.ID, f.ID, 0))
	if rows := e.requests(affiliate.RequestFilter{OrderID: &o.ID}); len(rows) != 1 || !rows[0].OverThreshold {
		t.Fatalf("phải báo tới mốc: %+v", rows)
	}
	e.app(e.decide(r, true, e.sb))
	if a := e.attribution(o.ID); a.ReviewStatus != affiliate.ReviewOK || a.JudgedAmount.Int64 != 1_320_000 {
		t.Fatalf("sau khi duyệt: %+v", a)
	}
	e.sync(o.ID, t0.Add(2*time.Hour))
	e.wantReview("máy xét lại, số không đổi", o.ID, affiliate.ReviewOK, "")
	e.wantMoney("cuối", f.ID, affiliate.Balances{Estimated: 2 * orderCommission}, 0)
}

// seenTotal là tổng tiền của người mua mà màn duyệt đang hiện ở đề nghị của đơn.
func (e *flowEnv) seenTotal(orderID uuid.UUID) int64 {
	e.t.Helper()
	rows := e.requests(affiliate.RequestFilter{OrderID: &orderID})
	if len(rows) != 1 || rows[0].BuyerTotal == nil {
		e.t.Fatalf("đề nghị thiếu tổng của người mua: %+v", rows)
	}
	return *rows[0].BuyerTotal
}

// Người duyệt thấy 660.000đ, trong lúc đó người mua có thêm đơn: phải tải lại, thấy tổng mới rồi mới duyệt được.
func TestRequest_BuyerTotalGrew(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0.Add(2*time.Hour))
	seen := func() int64 { return e.seenTotal(o.ID) }
	r := e.propose(attribute(o.ID, f.ID, 0))
	old := seen()
	e.webOrder(map[string]string{"typedCode": f.Code.String}, otherPhone, t0.Add(time.Hour)) // về muộn, đặt trước đơn đang xét
	if now := seen(); old != 660_000 || now != 1_320_000 {
		t.Fatalf("tổng trước %d, sau %d", old, now)
	}
	e.refused("duyệt với tổng cũ", affiliate.ErrVersionConflict, e.decideWith(r, approval(r, old), e.sb))
	e.refused("kém 1 đồng", affiliate.ErrVersionConflict, e.decideWith(r, approval(r, 1_319_999), e.sb))
	e.refused("Chủ shop, tổng cũ", affiliate.ErrVersionConflict, e.decideWith(r, approval(r, old), asOwner(e.sb)))
	missing := approval(r, 0)
	missing.BuyerTotal = nil
	e.refusedField("không gửi tổng", "buyerTotal", e.decideWith(r, missing, e.sb))
	e.wantRequest("còn mở", r.ID, affiliate.RequestOpen, uuid.Nil)
	e.noAttribution("chưa duyệt", o.ID)
	e.wantMoney("chưa duyệt", f.ID, affiliate.Balances{Estimated: orderCommission}, 0)

	e.app(e.decideWith(r, approval(r, seen()), e.sb))
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Estimated: 2 * orderCommission}, 0)
	if rows := e.requests(affiliate.RequestFilter{}); rows[0].BuyerTotal != nil || rows[0].OverThreshold {
		t.Fatalf("đề nghị đã đóng vẫn trả tổng: %+v", rows[0])
	}
	noTotal := approval(e.propose(addMoney(f.ID, bonus)), 0)
	noTotal.BuyerTotal = nil
	rows := e.requests(affiliate.RequestFilter{Kind: affiliate.RequestAdjustment})
	if len(rows) != 1 || rows[0].BuyerTotal != nil {
		t.Fatalf("đề nghị cộng số dư: %+v", rows)
	}
	e.app(e.decideWith(rows[0].AffiliateChangeRequest, noTotal, e.sb))
	e.wantMoney("cộng số dư không cần tổng", f.ID, affiliate.Balances{Estimated: 2 * orderCommission, Approved: bonus}, 2)
}

// Hai người duyệt cùng lúc: cộng đúng một lần.
func TestRequest_AdjustOnce(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	third := affiliate.Actor{TenantID: e.tenant, StaffID: e.staff.User(t, e.tenant, "nv3@elimaz.test", "active")}
	r := e.propose(addMoney(f.ID, bonus))
	e.wantMoney("chờ duyệt", f.ID, affiliate.Balances{}, 0)
	e.wantOneWinner("duyệt song song", e.together(e.decide(r, true, e.sb), e.decide(r, true, third)), affiliate.ErrInvalidTransition)
	e.wantMoney("đã duyệt", f.ID, affiliate.Balances{Approved: bonus}, 2)
	e.refused("duyệt lại", affiliate.ErrInvalidTransition, e.decide(r, true, e.sb))
	e.wantMoney("duyệt lại", f.ID, affiliate.Balances{Approved: bonus}, 2)

	stale := e.propose(addMoney(f.ID, bonus))
	stale.Version++
	e.refused("version khác", affiliate.ErrVersionConflict, e.decide(stale, true, e.sb))
	for _, amount := range []int64{0, -1, 50_000_001} {
		e.refusedField(fmt.Sprintf("số tiền %d", amount), "amount", e.create(addMoney(f.ID, amount), e.sa))
	}
	e.wantMoney("cuối", f.ID, affiliate.Balances{Approved: bonus}, 2)
	e.reconcileOK("cuối")
}

// Duyệt và từ chối cùng lúc một đề nghị gắn CTV: đúng một bên thắng, tiền khớp bên thắng.
func TestRequest_ApproveRejectRace(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	e.deliver(o, t0.Add(time.Hour))
	third := affiliate.Actor{TenantID: e.tenant, StaffID: e.staff.User(t, e.tenant, "nv3@elimaz.test", "active")}
	r := e.propose(attribute(o.ID, f.ID, 0))
	errs := e.together(e.decide(r, true, e.sb), e.decide(r, false, third))
	e.wantOneWinner("duyệt và từ chối", errs, affiliate.ErrInvalidTransition)
	if errs[0] == nil {
		e.wantMoney("duyệt thắng", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	} else {
		e.noAttribution("từ chối thắng", o.ID)
		e.wantMoney("từ chối thắng", f.ID, affiliate.Balances{}, 0)
	}
}

// Số âm ghi ngay, không cần người thứ hai; số dương của nhân viên thì phải đề nghị.
func TestRequest_NegativeAdjustImmediate(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	adjust := func(amount int64, key string) func(tx pgx.Tx) error {
		return func(tx pgx.Tx) error {
			_, err := e.w.Adjust(t.Context(), tx, f.ID, amount, proposeReason, key, e.sa, t0)
			return err //nolint:wrapcheck // test
		}
	}
	e.refused("số dương", affiliate.ErrApprovalRequired, adjust(bonus, "duong"))
	e.wantMoney("số dương", f.ID, affiliate.Balances{}, 0)
	e.app(adjust(-bonus, "am"))
	e.wantMoney("số âm", f.ID, affiliate.Balances{Approved: -bonus}, 2)
	if rows := e.requests(affiliate.RequestFilter{}); len(rows) != 0 {
		t.Fatalf("không được có đề nghị nào: %+v", rows)
	}
	o := e.webOrder(nil, otherPhone, t0)
	e.refused("gắn CTV bằng API cũ", affiliate.ErrApprovalRequired, func(tx pgx.Tx) error {
		_, err := e.w.SetOrderAttribution(t.Context(), tx, o.ID, &f.ID, 0, proposeReason, true, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	e.noAttribution("API cũ", o.ID)
}

func TestRequest_OneOpenPerOrder(t *testing.T) {
	t.Parallel()
	e, from, to := newTwoCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	in := attribute(o.ID, from.ID, 0)
	e.wantOneWinner("tạo song song", e.together(e.create(in, e.sa), e.create(in, e.sb)), affiliate.ErrRequestOpen)
	e.refused("đề nghị thứ hai, CTV khác", affiliate.ErrRequestOpen, e.create(attribute(o.ID, to.ID, 0), e.sa))
	e.refused("Chủ shop gắn thẳng", affiliate.ErrRequestOpen, e.create(attribute(o.ID, to.ID, 0), asOwner(e.sb)))
	e.noAttribution("đang chờ", o.ID)
	rows := e.requests(affiliate.RequestFilter{OrderID: &o.ID})
	if len(rows) != 1 {
		t.Fatalf("có %d đề nghị, muốn 1", len(rows))
	}
	e.app(e.cancel(rows[0].AffiliateChangeRequest, asOwner(e.sb))) // Chủ shop hủy được của mọi người
	e.propose(attribute(o.ID, to.ID, 0))
	e.propose(addMoney(to.ID, bonus)) // cộng số dư không gắn đơn nên không vướng
	e.propose(addMoney(to.ID, bonus))
}

func TestRequest_InvalidInput(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	o := e.webOrder(nil, otherPhone, t0)
	for field, change := range map[string]func(in *affiliate.RequestInput){
		"reason":  func(in *affiliate.RequestInput) { in.Reason = "  ngắn quá  " },
		"kind":    func(in *affiliate.RequestInput) { in.Kind = "khac" },
		"orderId": func(in *affiliate.RequestInput) { in.OrderID = nil },
		"amount":  func(in *affiliate.RequestInput) { in.Amount = 1 },
	} {
		in := attribute(o.ID, f.ID, 0)
		change(&in)
		e.refusedField("gắn", field, e.create(in, e.sa))
	}
	in := addMoney(f.ID, bonus)
	in.OrderID = &o.ID
	e.refusedField("cộng kèm đơn", "orderId", e.create(in, e.sa))
	e.refused("đơn kênh khác", affiliate.ErrInvalidTransition, e.create(attribute(e.draftOrder(order.ChannelManual).ID, f.ID, 0), e.sa))
	e.refused("đơn không có", affiliate.ErrNotFound, e.create(attribute(uuid.New(), f.ID, 0), e.sa))
	e.refused("quyết đề nghị không có", affiliate.ErrNotFound, e.decide(affiliate.ChangeRequest{ID: uuid.New(), Version: 1}, true, e.sb))
	e.refused("hủy đề nghị không có", affiliate.ErrNotFound, e.cancel(affiliate.ChangeRequest{ID: uuid.New(), Version: 1}, e.sb))
}

// Shop khác không đọc, không quyết được đề nghị.
func TestRequest_OtherTenant(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	r := e.propose(addMoney(f.ID, bonus))
	other := e.staff.Tenant(t, "B")
	if err := tenancy.WithTenant(t.Context(), e.staff.App, other, func(tx pgx.Tx) error {
		if n, err := affiliate.CountRequests(t.Context(), tx, affiliate.RequestFilter{}); err != nil || n != 0 {
			t.Errorf("shop khác thấy %d đề nghị, lỗi %v", n, err)
		}
		_, err := e.w.DecideRequest(t.Context(), tx, r.ID, approval(r, 0), affiliate.Actor{TenantID: other, StaffID: uuid.New(), Owner: true}, t0)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, affiliate.ErrNotFound) {
		t.Fatalf("shop khác duyệt: %v, muốn ErrNotFound", err)
	}
	e.wantRequest("còn mở", r.ID, affiliate.RequestOpen, uuid.Nil)
	e.wantMoney("cuối", f.ID, affiliate.Balances{}, 0)
}

// verifyAs: a duyệt hồ sơ nhận tiền của CTV id ở version.
func (e *flowEnv) verifyAs(id uuid.UUID, version int64, a affiliate.Actor) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.VerifyProfile(e.t.Context(), tx, id, version, "", a, t0)
		return err //nolint:wrapcheck // test
	}
}

// Nhân viên nhập hồ sơ nhận tiền không tự duyệt; người khác, hay Chủ shop, thì được.
func TestVerifyProfile_EnteredBySelf(t *testing.T) {
	t.Parallel()
	for name, by := range map[string]func(e *flowEnv) affiliate.Actor{
		"người khác": func(e *flowEnv) affiliate.Actor { return e.sb },
		"Chủ shop":   func(e *flowEnv) affiliate.Actor { return asOwner(e.sa) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e, f := oneCTV(t)
			e.app(func(tx pgx.Tx) error {
				_, err := e.w.PutProfile(t.Context(), tx, f.ID, affiliate.ProfileInput{
					IDNumber: sharedID, BankBIN: "970436", BankName: "Vietcombank", BankAccount: "0123456789012", AccountHolder: "NGUYEN VAN NAM",
				}, e.sa, t0)
				return err //nolint:wrapcheck // test
			})
			e.refused("tự duyệt", affiliate.ErrSelfApproval, e.verifyAs(f.ID, 1, e.sa))
			if p := e.staffProfile(f.ID); p.Verified || p.Version != 1 {
				t.Fatalf("hồ sơ bị đổi: %+v", p)
			}
			e.app(e.verifyAs(f.ID, 1, by(e)))
			if p := e.staffProfile(f.ID); !p.Verified {
				t.Fatalf("chưa duyệt: %+v", p)
			}
		})
	}
}

// CTV tự nhập (hay sửa lại sau nhân viên) trên website: không có người nhập, nhân viên nào cũng duyệt được.
func TestVerifyProfile_EnteredByAffiliate(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	in := affiliate.ProfileInput{
		IDNumber: sharedID, BankBIN: "970436", BankName: "Vietcombank", BankAccount: "0123456789012", AccountHolder: "NGUYEN VAN NAM",
	}
	for _, a := range []affiliate.Actor{e.sa, {TenantID: e.tenant}} {
		e.app(func(tx pgx.Tx) error {
			_, err := e.w.PutProfile(t.Context(), tx, f.ID, in, a, t0)
			return err //nolint:wrapcheck // test
		})
	}
	empty := false
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT entered_by IS NULL FROM affiliate.affiliate_payout_profiles WHERE affiliate_id = $1`, f.ID).Scan(&empty)
	})
	if !empty {
		t.Fatal("CTV tự nhập thì entered_by phải rỗng")
	}
	e.app(e.verifyAs(f.ID, 2, e.sa))
}

func (e *flowEnv) buyer(orderID uuid.UUID) affiliate.Buyer {
	e.t.Helper()
	var b affiliate.Buyer
	e.app(func(tx pgx.Tx) (err error) {
		b, err = affiliate.AttributionBuyer(e.t.Context(), tx, e.attribution(orderID).ID)
		return err //nolint:wrapcheck // test
	})
	return b
}

// Người mua: gộp đơn cùng SĐT hoặc cùng địa chỉ, mới nhất trước, nói rõ vì sao gộp; đơn của người khác không có.
func TestAttributionBuyer_Orders(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(100_000)
	phone := e.buy(f, v, otherPhone, "1 Trần Phú", t0)
	address := e.buy(f, v, "0901111333", "5 Hai Bà Trưng", t0.Add(time.Hour))
	e.buy(f, v, "0901111444", "7 Lý Thái Tổ", t0.Add(2*time.Hour))
	current := e.buy(f, v, otherPhone, "5 Hai Bà Trưng", t0.Add(3*time.Hour))
	b := e.buyer(current.ID)
	if b.Total != 300_000 || b.OrderCount != 3 || b.HoldAmount != 3_000_000 || b.HoldDays != 30 || len(b.Orders) != 3 {
		t.Fatalf("người mua: %+v", b)
	}
	for i, want := range []affiliate.BuyerOrder{
		{ID: current.ID, Code: current.Code, SamePhone: true, SameAddress: true, Current: true},
		{ID: address.ID, Code: address.Code, SameAddress: true},
		{ID: phone.ID, Code: phone.Code, SamePhone: true},
	} {
		want.Amount, want.ReviewStatus, want.CreatedAt = 100_000, affiliate.ReviewOK, b.Orders[i].CreatedAt
		if b.Orders[i] != want {
			t.Errorf("đơn %d: %+v, muốn %+v", i, b.Orders[i], want)
		}
	}
}

// Quá 50 đơn: chỉ trả 50 đơn mới nhất, tổng và số đơn vẫn đủ.
func TestAttributionBuyer_Limit(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	v := e.variant(100_000)
	var last order.Order
	for i := range 52 {
		last = e.buy(f, v, otherPhone, "12 Lê Lợi", t0.Add(time.Duration(i)*time.Minute))
	}
	b := e.buyer(last.ID)
	if b.Total != 5_200_000 || b.OrderCount != 52 || len(b.Orders) != 50 || !b.Orders[0].Current || b.Orders[0].ID != last.ID {
		t.Fatalf("tổng %d, %d đơn, trả %d đơn", b.Total, b.OrderCount, len(b.Orders))
	}
}

// 40 đơn mà chỉ 3 người nhận: người thứ nhất cùng SĐT khác địa chỉ, người thứ hai cùng địa chỉ khác SĐT, người thứ ba cùng cả hai.
func TestPayout_ReviewCounts(t *testing.T) {
	t.Parallel()
	const staffAssigned, released = 5, 2
	e := newFlowEnv(t)
	f := e.payable(1)[0] // đã có một đơn: SĐT 0901111220
	e.changeSettings(t0, func(s *affiliate.Settings) { s.BuyerHoldAmount = 100_000_000 })
	v := e.variant(100_000)
	at := t0.Add(2 * time.Hour)
	for i := range 39 {
		phone, line := "0901111220", fmt.Sprintf("%d Trần Phú", i+1)
		switch i % 3 {
		case 1:
			phone, line = fmt.Sprintf("09022222%02d", i), "5 Hai Bà Trưng"
		case 2:
			phone, line = "0903333444", "9 Lý Thái Tổ"
		}
		from := f
		if i < staffAssigned {
			from.Code.String = "KHONGCO"
		}
		o := e.buy(from, v, phone, line, at)
		if i < staffAssigned {
			e.app(e.assign(o.ID, &f.ID, 0, false))
		}
		e.deliver(o, at)
		if i >= staffAssigned && i < staffAssigned+released { // như đã có người bấm Cho tính
			e.staff.ExecSQL(t, e.tenant, `UPDATE affiliate.affiliate_attributions
				SET judged_key = decode(repeat('00', 32), 'hex'), judged_amount = 0 WHERE order_id = $1`, o.ID)
		}
	}
	due := t0.AddDate(0, 0, 18)
	e.approveDue(due)
	want := affiliate.Balances{Approved: orderCommission + 39*4_000}
	e.wantBalances("đã duyệt", f.ID, want)
	_, ps := e.run(e.createRun("2027-01", inFeb).ID)
	p := ps[f.ID]
	var got map[uuid.UUID]affiliate.PayoutReview
	e.app(func(tx pgx.Tx) (err error) {
		got, err = affiliate.PayoutReviews(t.Context(), tx, []uuid.UUID{p.ID})
		return err //nolint:wrapcheck // test
	})
	if w := (affiliate.PayoutReview{Orders: 40, Recipients: 3, StaffAssigned: staffAssigned, Released: staffAssigned + released}); got[p.ID] != w {
		t.Fatalf("bốn số: %+v, muốn %+v (khoản %+v)", got[p.ID], w, p)
	}
}
