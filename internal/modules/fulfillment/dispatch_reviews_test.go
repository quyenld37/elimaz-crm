package fulfillment_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
)

func blockRule(code, reason string) fulfillment.RuleResult {
	return fulfillment.RuleResult{Code: code, Level: fulfillment.RuleLevelBlock, Status: fulfillment.RuleStatusBlock, Reason: reason}
}

func reviewDecision(orderID uuid.UUID, orderVersion, settingsVersion int64, results ...fulfillment.RuleResult) fulfillment.DispatchDecision {
	return fulfillment.DispatchDecision{
		OrderID: orderID, OrderVersion: orderVersion, SettingsVersion: settingsVersion, Outcome: fulfillment.OutcomeReview,
		Results: results,
	}
}

// record ghi quyết định d của đơn o (facts lấy kho và hãng của đơn) trong tx crm_app.
func (e *shipEnv) record(wh uuid.UUID, d fulfillment.DispatchDecision) {
	e.t.Helper()
	f := fulfillment.DispatchFacts{OrderID: d.OrderID, WarehouseID: wh, CarrierKey: "viettelpost"}
	if err := e.app(func(tx pgx.Tx) error {
		return fulfillment.RecordDispatchDecision(e.t.Context(), tx, e.seller, f, d)
	}); err != nil {
		e.t.Fatalf("ghi quyết định: %v", err)
	}
}

func (e *shipEnv) reviews(f fulfillment.DispatchReviewFilter) (page fulfillment.DispatchReviewPage, err error) {
	e.t.Helper()
	f.SellerID = e.seller
	if !f.AllWarehouses && f.WarehouseIDs == nil {
		f.AllWarehouses = true
	}
	err = e.app(func(tx pgx.Tx) (err error) {
		page, err = fulfillment.ListDispatchReviews(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return page, err
}

func (e *shipEnv) reviewCodes(f fulfillment.DispatchReviewFilter) []string {
	e.t.Helper()
	page, err := e.reviews(f)
	if err != nil {
		e.t.Fatalf("đọc danh sách: %v", err)
	}
	out := []string{}
	for _, it := range page.Items {
		out = append(out, it.OrderCode)
	}
	return out
}

// reviewTrio dựng ba đơn bị chặn: o1 (K1, D1 + cảnh báo K8 đứng trước), o2 (A2 thiếu dữ liệu), o3 (H1), cùng kho wh.
type reviewTrio struct {
	wh         uuid.UUID
	o1, o2, o3 order.Order
}

func newReviewTrio(e *shipEnv) reviewTrio {
	e.t.Helper()
	r := reviewTrio{wh: uuid.New()}
	r.o1, _ = e.order(1)
	r.o2, _ = e.order(1)
	r.o3, _ = e.order(1)
	warn := fulfillment.RuleResult{Code: "K8", Level: fulfillment.RuleLevelWarn, Status: fulfillment.RuleStatusWarn, Reason: "Địa chỉ này có khách khác từng hoàn"}
	missing := fulfillment.RuleResult{Code: "A2", Level: fulfillment.RuleLevelBlock, Status: fulfillment.RuleStatusMissing, Reason: fulfillment.MissingDataReason}
	// Cảnh báo đứng TRƯỚC luật chặn trong kết quả: lý do phải hiện chặn trước.
	e.record(r.wh, reviewDecision(r.o1.ID, r.o1.Version, 4, warn, blockRule("K1", "Khách hoàn 2/5 đơn (40%)"), blockRule("D1", "COD 2.100.000đ vượt 1.500.000đ")))
	e.record(r.wh, reviewDecision(r.o2.ID, r.o2.Version, 4, missing))
	e.record(r.wh, reviewDecision(r.o3.ID, r.o3.Version, 4, blockRule("H1", "Thiếu 1 hàng giữ")))
	return r
}

// Danh sách "Cần duyệt" (Task 583) trên PostgreSQL thật: lý do chặn trước cảnh báo, nhóm, số đếm.
func TestDispatchReviewList(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	r := newReviewTrio(e)
	page, err := e.reviews(fulfillment.DispatchReviewFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 3 || page.Next != "" {
		t.Fatalf("muốn 3 đơn, hết trang: %+v", page)
	}
	if want := (fulfillment.DispatchReviewCounts{Total: 3, Customer: 1, Order: 1, Address: 1, Stock: 1}); page.Counts != want {
		t.Fatalf("số đếm = %+v, muốn %+v", page.Counts, want)
	}
	first := page.Items[0] // quyết định cũ nhất = o1
	if first.OrderVersion != r.o1.Version || first.OrderID != r.o1.ID || first.OrderCode != r.o1.Code || first.WarehouseID != r.wh ||
		first.CarrierKey != "viettelpost" || first.Changed {
		t.Fatalf("đơn đầu = %+v", first)
	}
	if !slices.Equal(first.Groups, []string{fulfillment.ReviewGroupCustomer, fulfillment.ReviewGroupOrder}) {
		t.Fatalf("nhóm = %v", first.Groups)
	}
	var codes []string
	for _, x := range first.Reasons {
		codes = append(codes, x.Code+":"+x.Status)
	}
	if want := []string{"K1:block", "D1:block", "K8:warn"}; !slices.Equal(codes, want) {
		t.Fatalf("lý do = %v, muốn %v (chặn trước cảnh báo)", codes, want)
	}
	if first.Reasons[0].Reason != "Khách hoàn 2/5 đơn (40%)" {
		t.Fatalf("câu lý do = %q", first.Reasons[0].Reason)
	}
}

// Lọc theo nhóm, mã đơn (kể cả ký tự đại diện LIKE), nhóm lạ, con trỏ hỏng, đơn đã đổi sau khi chấm.
func TestDispatchReviewFilters(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	r := newReviewTrio(e)
	if got := e.reviewCodes(fulfillment.DispatchReviewFilter{Group: fulfillment.ReviewGroupAddress}); !slices.Equal(got, []string{r.o2.Code}) {
		t.Fatalf("nhóm address = %v", got)
	}
	if got := e.reviewCodes(fulfillment.DispatchReviewFilter{CodePrefix: r.o3.Code[:len(r.o3.Code)-1]}); !slices.Contains(got, r.o3.Code) {
		t.Fatalf("tiền tố mã = %v, muốn có %s", got, r.o3.Code)
	}
	if got := e.reviewCodes(fulfillment.DispatchReviewFilter{CodePrefix: "%"}); len(got) != 0 {
		t.Fatalf("'%%' phải là chữ, không phải ký tự đại diện: %v", got)
	}
	for _, bad := range []fulfillment.DispatchReviewFilter{{Group: "khac"}, {Cursor: "hong"}} {
		if _, err := e.reviews(bad); !errors.Is(err, fulfillment.ErrInvalidPage) {
			t.Fatalf("bộ lọc sai %+v: %v", bad, err)
		}
	}
	e.ownerExec(`UPDATE ord.orders SET version = version + 1 WHERE id = $1`, r.o2.ID)
	if got := e.reviewCodes(fulfillment.DispatchReviewFilter{StaleOnly: true}); !slices.Equal(got, []string{r.o2.Code}) {
		t.Fatalf("đơn đã đổi = %v", got)
	}
	page, _ := e.reviews(fulfillment.DispatchReviewFilter{})
	if page.Counts.Changed != 1 || !page.Items[1].Changed {
		t.Fatalf("đã đổi: %+v", page.Counts)
	}
}

// Phạm vi kho: kho khác không thấy, không đếm; chỉ kho của đơn thì thấy cả ba. Phân trang không trùng.
func TestDispatchReviewScopeAndPaging(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	r := newReviewTrio(e)
	other, _ := e.reviews(fulfillment.DispatchReviewFilter{WarehouseIDs: []uuid.UUID{uuid.New()}})
	if len(other.Items) != 0 || other.Counts.Total != 0 {
		t.Fatalf("kho khác: %+v", other)
	}
	if own, _ := e.reviews(fulfillment.DispatchReviewFilter{WarehouseIDs: []uuid.UUID{r.wh}}); len(own.Items) != 3 {
		t.Fatalf("kho của đơn: %+v", own)
	}
	p1, _ := e.reviews(fulfillment.DispatchReviewFilter{Limit: 2})
	if len(p1.Items) != 2 || p1.Next == "" {
		t.Fatalf("trang 1: %+v", p1)
	}
	p2, err := e.reviews(fulfillment.DispatchReviewFilter{Limit: 2, Cursor: p1.Next})
	if err != nil || len(p2.Items) != 1 || p2.Next != "" || p2.Items[0].OrderID != r.o3.ID {
		t.Fatalf("trang 2: %+v %v", p2, err)
	}
}

// Đơn có vận đơn (gửi hãng) hay đã hủy rời danh sách và số đếm.
func TestDispatchReviewLeavesWhenClosed(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	r := newReviewTrio(e)
	e.mustCreateShipment(r.o1.ID)
	e.ownerExec(`UPDATE ord.orders SET status = 'cancelled' WHERE id = $1`, r.o3.ID)
	if got := e.reviewCodes(fulfillment.DispatchReviewFilter{}); !slices.Equal(got, []string{r.o2.Code}) {
		t.Fatalf("sau gửi và hủy còn %v, muốn chỉ %s", got, r.o2.Code)
	}
	if page, _ := e.reviews(fulfillment.DispatchReviewFilter{}); page.Counts.Total != 1 {
		t.Fatalf("số đếm sau khi rời: %+v", page.Counts)
	}
}

// Người bán khác không thấy đơn của người bán này.
func TestDispatchReviewSellerScope(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _ := e.order(1)
	e.record(uuid.New(), reviewDecision(o.ID, o.Version, 1, blockRule("D1", "COD vượt")))
	var page fulfillment.DispatchReviewPage
	if err := e.app(func(tx pgx.Tx) (err error) {
		page, err = fulfillment.ListDispatchReviews(t.Context(), tx, fulfillment.DispatchReviewFilter{SellerID: uuid.New(), AllWarehouses: true})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 0 || page.Counts.Total != 0 {
		t.Fatalf("người bán khác thấy đơn: %+v", page)
	}
}

// RecordDispatchDecision: vào lô hay loại xóa dòng; chấm cũ hơn không đè chấm mới, không xóa; chấm mới thay.
func TestDispatchReviewRecordRules(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _ := e.order(1)
	wh := uuid.New()
	has := func() int {
		return e.count(`SELECT count(*) FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID)
	}
	version := func() int64 {
		var v int64
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT order_version FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID).Scan(&v)
		})
		return v
	}
	e.record(wh, reviewDecision(o.ID, 5, 1, blockRule("D1", "a")))
	e.record(wh, reviewDecision(o.ID, 3, 1, blockRule("K1", "chấm cũ")))
	if has() != 1 || version() != 5 {
		t.Fatalf("chấm cũ đè chấm mới: có %d, version %d", has(), version())
	}
	e.record(wh, fulfillment.DispatchDecision{OrderID: o.ID, OrderVersion: 4, Outcome: fulfillment.OutcomeDispatch})
	if has() != 1 {
		t.Fatal("chấm 'vào lô' cũ hơn xóa nhầm dòng của chấm mới")
	}
	e.record(wh, fulfillment.DispatchDecision{OrderID: o.ID, OrderVersion: 5, Outcome: fulfillment.OutcomeStale})
	if has() != 1 {
		t.Fatal("kết quả stale không được đổi dòng")
	}
	e.record(wh, reviewDecision(o.ID, 6, 2, blockRule("A1", "Thiếu số nhà")))
	if version() != 6 {
		t.Fatalf("chấm mới không thay: %d", version())
	}
	// Cùng version đơn, cài đặt cũ hơn: không đè, không xóa.
	e.record(wh, reviewDecision(o.ID, 6, 1, blockRule("K1", "chấm cũ")))
	e.record(wh, fulfillment.DispatchDecision{OrderID: o.ID, OrderVersion: 6, SettingsVersion: 1, Outcome: fulfillment.OutcomeDispatch})
	if has() != 1 || e.count(`SELECT settings_version FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID) != 2 {
		t.Fatal("chấm có cài đặt cũ hơn đè hay xóa dòng của chấm mới")
	}
	e.record(wh, fulfillment.DispatchDecision{OrderID: o.ID, OrderVersion: 6, SettingsVersion: 2, Outcome: fulfillment.OutcomeDispatch})
	if has() != 0 {
		t.Fatal("vào lô phải xóa dòng")
	}
	e.record(wh, reviewDecision(o.ID, 7, 2, blockRule("A1", "Thiếu số nhà")))
	e.record(wh, fulfillment.DispatchDecision{OrderID: o.ID, OrderVersion: 8, SettingsVersion: 2, Outcome: fulfillment.OutcomeExcluded, Exclude: fulfillment.ExcludeStatus})
	if has() != 0 {
		t.Fatal("loại phải xóa dòng")
	}
}

// reviewModel là mô hình của một dòng "Cần duyệt": có không, (version đơn, version cài đặt) lúc chấm.
type reviewModel struct {
	exists          bool
	order, settings int64
}

// notAfter: dòng hiện có không mới hơn lần chấm (v, sv), tính theo cặp (version đơn, version cài đặt).
func (m reviewModel) notAfter(v, sv int64) bool {
	return m.order < v || (m.order == v && m.settings <= sv)
}

// step áp một lần chấm lên mô hình và lên cơ sở dữ liệu: chặn → ghi nếu không cũ hơn; vào lô → xóa nếu không cũ hơn.
func (m *reviewModel) step(e *shipEnv, orderID uuid.UUID, v, sv int64, block bool) {
	if block {
		e.record(uuid.Nil, reviewDecision(orderID, v, sv, blockRule("D1", "x")))
		if !m.exists || m.notAfter(v, sv) {
			m.exists, m.order, m.settings = true, v, sv
		}
		return
	}
	e.record(uuid.Nil, fulfillment.DispatchDecision{OrderID: orderID, OrderVersion: v, SettingsVersion: sv, Outcome: fulfillment.OutcomeDispatch})
	if m.exists && m.notAfter(v, sv) {
		m.exists = false
	}
}

// Quy luật (rapid): dòng của đơn luôn khớp mô hình "dòng mới nhất thắng, xóa chỉ khi không cũ hơn dòng đang có".
func TestDispatchReviewProperty(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	o, _ := e.order(1)
	rapid.Check(t, func(rt *rapid.T) {
		e.ownerExec(`DELETE FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID)
		var m reviewModel
		for i, n := 0, rapid.IntRange(1, 12).Draw(rt, "số bước"); i < n; i++ {
			m.step(e, o.ID, rapid.Int64Range(1, 3).Draw(rt, "version"), rapid.Int64Range(1, 3).Draw(rt, "cài đặt"), rapid.Bool().Draw(rt, "chặn"))
		}
		got := e.count(`SELECT count(*) FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID)
		if (got == 1) != m.exists {
			rt.Fatalf("có dòng = %d, mô hình %v", got, m.exists)
		}
		if m.exists {
			if v := e.count(`SELECT order_version * 10 + settings_version FROM fulfillment.dispatch_reviews WHERE order_id = $1`, o.ID); int64(v) != m.order*10+m.settings {
				rt.Fatalf("(version, cài đặt) = %d, mô hình (%d, %d)", v, m.order, m.settings)
			}
		}
	})
}
