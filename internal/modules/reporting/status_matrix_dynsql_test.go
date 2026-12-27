package reporting

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runMatrix chạy StatusMatrix bằng crm_app trong ngữ cảnh tenant của s.
func runMatrix(ctx context.Context, d *db.DB, s DataScope, p MatrixParams) (rows []MatrixRow, total MatrixRow, err error) {
	err = tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		rows, total, err = StatusMatrix(ctx, tx, s, p)
		return err
	})
	if err != nil {
		return nil, MatrixRow{}, fmt.Errorf("ma trận trạng thái: %w", err)
	}
	return rows, total, nil
}

func (e setEnv) matrix(t *testing.T, s DataScope, p MatrixParams) ([]MatrixRow, MatrixRow) {
	t.Helper()
	rows, total, err := runMatrix(t.Context(), e.st.App, s, p)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range append(slices.Clone(rows), total) {
		if len(r.Cells) != 17 {
			t.Fatalf("dòng %s có %d ô, mong đủ 17", r.Key, len(r.Cells))
		}
	}
	return rows, total
}

// statusCase là một kiểu đơn: cột mong đợi, lịch sử, trạng thái vận đơn ("" không có), phần SET sửa cột sau khi chèn.
type statusCase struct {
	col      orderview.ReportColumn
	steps    []string
	shipment string
	set      string
}

// statusCases: 17 đơn, mỗi cột có thể có đơn một đơn (Đổi kho hàng, Xác nhận hoàn CRM chưa có), cộng một đơn đang gửi
// hãng và một đơn đang yêu cầu hủy, tính ở nhãn trước đó.
func statusCases() []statusCase {
	confirmed := []string{"new", "confirmed"}
	cancelled := []string{"new", "cancelled"}
	return []statusCase{
		{col: orderview.ReportNew, steps: []string{"new"}},
		{col: orderview.ReportAwaiting, steps: []string{"new"}, set: "pending_reason = 'awaiting_customer'"},
		{col: orderview.ReportConfirmed, steps: confirmed},
		{col: orderview.ReportOutOfStock, steps: []string{"new"}, set: "pending_reason = 'out_of_stock'"},
		{col: orderview.ReportPacking, steps: confirmed, set: "packing_status = 'picking'"},
		{col: orderview.ReportPacked, steps: confirmed, set: "packing_status = 'packed'"},
		{col: orderview.ReportAwaitingPickup, steps: confirmed, shipment: "awaiting_pickup", set: "packing_status = 'packed'"},
		{col: orderview.ReportShipping, steps: confirmed, shipment: "shipping", set: "packing_status = 'packed'"},
		{col: orderview.ReportDelivered, steps: []string{"new", "confirmed", "delivered"}, shipment: "delivered"},
		{col: orderview.ReportFailed, steps: confirmed, shipment: "delivery_failed", set: "packing_status = 'packed'"},
		{col: orderview.ReportCancelCustomer, steps: cancelled},
		{col: orderview.ReportCancelSystem, steps: cancelled, set: "cancel_reason = 'draft_expired'"},
		{col: orderview.ReportCancelCarrier, steps: cancelled, set: "cancelled_via_carrier = true"},
		{col: orderview.ReportReturning, steps: confirmed, shipment: "returning", set: "packing_status = 'packed'"},
		{col: orderview.ReportReturned, steps: []string{"new", "confirmed", "returned"}, shipment: "returned"},
		{col: orderview.ReportPacked, steps: confirmed, shipment: "creating", set: "packing_status = 'packed'"},
		{col: orderview.ReportAwaitingPickup, steps: []string{"new", "confirmed", "cancel_requested"}, shipment: "cancel_requested", set: "packing_status = 'packed'"},
	}
}

// statusOrder chèn đơn kiểu c; base đã có biến thể, kênh, nguồn, nhân viên. Lịch sử bắt đầu lúc at, vận đơn tạo sau một
// giờ.
func (e setEnv) statusOrder(t *testing.T, c statusCase, base reportseed.OrderSpec, at time.Time) uuid.UUID {
	t.Helper()
	base.History = stepsAt(at, c.steps...)
	if c.shipment != "" {
		base.Shipments = []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: c.shipment, CreatedAt: at.Add(time.Hour)}}
	}
	id := e.seed.Order(base)
	if c.set != "" {
		e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET "+c.set+" WHERE id = $1", id)
	}
	return id
}

// Mỗi đơn thuộc đúng một cột; tiền là tiền hàng sau giảm, không gồm phí ship; hai cột CRM chưa có luôn 0; đơn đang gửi
// hãng, đang yêu cầu hủy tính ở nhãn trước đó.
func TestStatusMatrix_AllColumns(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	want := map[string]StatusCell{}
	for _, c := range orderview.ReportColumns() {
		want[string(c)] = StatusCell{}
	}
	var sum StatusCell
	for i, c := range statusCases() {
		price := int64(i+1) * 100_000
		e.statusOrder(t, c, reportseed.OrderSpec{
			Channel: "manual", ShippingFee: 30_000, Discount: 10_000, Items: []reportseed.Item{{Variant: v, Qty: 2, Price: price}},
		}, novAt(17, 10, 0, 0))
		cell := StatusCell{Orders: 1, Amount: 2*price - 10_000}
		want[string(c.col)] = want[string(c.col)].add(cell)
		sum = sum.add(cell)
	}
	period := mustPeriod(t, "2026-11-17", "2026-11-17")
	rows, total := e.matrix(t, e.all, MatrixParams{Period: period, Basis: orderview.DateCreated, RowBy: RowByDay})
	if fmt.Sprint(total.Cells) != fmt.Sprint(want) {
		t.Errorf("Tổng %v\nmong %v", total.Cells, want)
	}
	if got := total.Sum(); got != sum || got.Orders != 17 {
		t.Errorf("cộng mọi cột %+v, mong %+v", got, sum)
	}
	if len(rows) != 1 || rows[0].Key != "2026-11-17" || rows[0].Label != "17/11/2026" || fmt.Sprint(rows[0].Cells) != fmt.Sprint(want) {
		t.Errorf("dòng %+v", rows)
	}
}

// Đơn tạo tháng 11, gửi hãng và giao tháng 12: ở tháng 11 theo ngày tạo, tháng 12 theo ngày gửi và ngày giao; cột luôn
// là trạng thái hiện tại. Ngày theo giờ Việt Nam. Giao lại thì lấy lần giao cuối, không đếm hai lần. Đơn chưa gửi, chưa
// giao không có ở hai mốc sau.
func TestStatusMatrix_Basis(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	item := []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}
	dec := func(day, hour int) time.Time { return time.Date(2026, 12, day, hour, 10, 0, 0, VN).UTC() }
	e.seed.Order(reportseed.OrderSpec{
		Channel: "web", Items: item,
		History: []reportseed.Step{
			{To: "new", At: novAt(28, 9, 0, 0)},
			{To: "confirmed", At: novAt(28, 10, 0, 0)},
			{To: "delivered", At: dec(5, 0)},
			{To: "delivered", At: dec(8, 9)},
		},
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: "delivered", CreatedAt: dec(2, 0)}},
	})
	e.seed.Order(reportseed.OrderSpec{Channel: "web", Items: item, History: stepsAt(novAt(28, 9, 0, 0), "new")})
	for _, c := range []struct {
		basis    DateBasis
		rowBy    string
		from, to string
		want     string
	}{
		{orderview.DateCreated, RowByMonth, "2026-11-01", "2026-12-31", "2026-11 11/2026: delivered=1 new=1"},
		{orderview.DateCreated, RowByDay, "2026-12-01", "2026-12-31", ""},
		{orderview.DateHandedOver, RowByMonth, "2026-11-01", "2026-12-31", "2026-12 12/2026: delivered=1"},
		{orderview.DateHandedOver, RowByDay, "2026-12-02", "2026-12-02", "2026-12-02 02/12/2026: delivered=1"},
		{orderview.DateHandedOver, RowByDay, "2026-12-01", "2026-12-01", ""},
		{orderview.DateDelivered, RowByDay, "2026-12-01", "2026-12-31", "2026-12-08 08/12/2026: delivered=1"},
		{orderview.DateDelivered, RowByDay, "2026-12-01", "2026-12-07", ""},
	} {
		rows, _ := e.matrix(t, e.all, MatrixParams{Period: mustPeriod(t, c.from, c.to), Basis: c.basis, RowBy: c.rowBy})
		if got := matrixText(rows); got != c.want {
			t.Errorf("%s theo %s, %s–%s: %q, mong %q", c.basis, c.rowBy, c.from, c.to, got, c.want)
		}
	}
}

// matrixText viết các dòng thành "khóa nhãn: cột=số đơn …" (bỏ ô 0, cột theo ABC), cách nhau bằng dấu chấm phẩy.
func matrixText(rows []MatrixRow) string {
	out := ""
	for i, r := range rows {
		if i > 0 {
			out += "; "
		}
		out += r.Key + " " + r.Label + ":"
		cols := make([]string, 0, len(r.Cells))
		for c, cell := range r.Cells {
			if cell.Orders != 0 {
				cols = append(cols, fmt.Sprintf(" %s=%d", c, cell.Orders))
			}
		}
		slices.Sort(cols)
		for _, c := range cols {
			out += c
		}
	}
	return out
}

// Thuộc tính: theo ngày tạo, với mọi dữ liệu, kỳ, phạm vi Page và cách chia dòng, tổng mọi cột bằng Tổng quan TQ-1 (số
// đơn, tiền), và cộng các dòng bằng dòng Tổng.
func TestStatusMatrix_TotalEqualsOverview(t *testing.T) {
	t.Parallel()
	checkPropWorlds(t, func(rt *rapid.T, e setEnv, w propWorld) {
		for i := range rapid.IntRange(0, 12).Draw(rt, "orders") {
			w.order(rt, i)
		}
		s, f, _ := w.query(rt)
		overview, err := runOverview(t.Context(), e.st.App, s, OverviewParams{Period: f.Period})
		if err != nil {
			rt.Fatal(err)
		}
		rowBy := rapid.SampledFrom(rowBys()).Draw(rt, "rowBy")
		rows, total, err := runMatrix(t.Context(), e.st.App, s, MatrixParams{Period: f.Period, Basis: orderview.DateCreated, RowBy: rowBy})
		if err != nil {
			rt.Fatal(err)
		}
		if got, want := total.Sum(), (StatusCell{overview.Total.Now.Orders, overview.Total.Now.Revenue}); got != want {
			rt.Fatalf("tổng mọi cột %+v ≠ Tổng quan %+v", got, want)
		}
		sum := newMatrixRow("", "")
		for _, r := range rows {
			for c, cell := range r.Cells {
				sum.Cells[c] = sum.Cells[c].add(cell)
			}
		}
		if fmt.Sprint(sum.Cells) != fmt.Sprint(total.Cells) {
			rt.Fatalf("cộng các dòng %v ≠ Tổng %v", sum.Cells, total.Cells)
		}
	})
}

// listFilter là bộ lọc danh sách đơn mà màn hình mở từ dòng key của ma trận p, cho phạm vi s.
func listFilter(t *testing.T, s DataScope, p MatrixParams, key string) queries.OrderFilter {
	t.Helper()
	r := &queries.OrderReport{Basis: p.Basis, From: p.Period.Start, To: p.Period.End}
	if !s.AllPages {
		r.Pages = append([]uuid.UUID{}, s.PageIDs...)
	}
	f := queries.OrderFilter{SellerID: s.SellerID, Report: r}
	switch p.RowBy {
	case RowByDay:
		day := mustPeriod(t, key, key)
		r.From, r.To = day.Start, day.End
	case RowByMonth: // mọi kỳ của test nằm trong một tháng
	case RowByWarehouse:
		f.WarehouseID = new(uuid.MustParse(key))
	case RowByStaff:
		if f.Unassigned = key == NoneKey; !f.Unassigned {
			f.CareBy = new(uuid.MustParse(key))
		}
	case RowByChannel:
		if f.NoTrafficSource = key == NoneKey; !f.NoTrafficSource {
			f.TrafficSourceIDs = []uuid.UUID{uuid.MustParse(key)}
		}
	}
	return f
}

// checkMatrixCells: mỗi ô của mỗi dòng ma trận p bằng số dòng của danh sách mở từ ô đó; ô có đơn thì số đếm cũng khớp.
func (e setEnv) checkMatrixCells(t *testing.T, s DataScope, p MatrixParams) {
	t.Helper()
	rows, _ := e.matrix(t, s, p)
	for _, r := range rows {
		f := listFilter(t, s, p, r.Key)
		for col, cell := range r.Cells {
			f.Report.Columns = []orderview.ReportColumn{orderview.ReportColumn(col)}
			list, counted := e.listAndCount(t, f, cell.Orders > 0)
			if list != cell.Orders || counted != cell.Orders {
				t.Errorf("%s theo %s, dòng %s (%s), cột %s: ô %d, danh sách %d, số đếm %d",
					p.Basis, p.RowBy, r.Key, r.Label, col, cell.Orders, list, counted)
			}
		}
	}
}

// listAndCount trả số dòng trang đầu của danh sách đơn theo f và, khi count, tổng số đếm theo nhãn cùng bộ lọc (không
// thì bằng số dòng).
func (e setEnv) listAndCount(t *testing.T, f queries.OrderFilter, count bool) (list, counted int64) {
	t.Helper()
	if err := tenancy.WithTenant(t.Context(), e.st.App, e.tenant, func(tx pgx.Tx) error {
		rows, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, queries.MaxOrderListLimit)
		list, counted = int64(len(rows)), int64(len(rows))
		if err != nil || !count {
			return err //nolint:wrapcheck // test
		}
		c, err := queries.OrderCounts(t.Context(), tx, f)
		counted = 0
		for _, n := range c.Labels {
			counted += n
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	return list, counted
}

// Số ở mỗi ô bằng số đơn của danh sách mở từ ô đó và bằng số đếm của danh sách, với cả ba cơ sở ngày và năm cách chia
// dòng, kể cả dòng chưa gán nhân viên, không rõ nguồn; đơn đổi, đơn đã xóa, người bán khác không lọt vào bên nào.
func TestStatusMatrix_CellEqualsList(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	page := e.seed.Page("P1")
	base := reportseed.OrderSpec{
		Channel: "facebook", Page: page, Source: e.seed.Source("Quảng cáo"), CareBy: e.seed.Staff("Nhân viên một"),
		Items: []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), Qty: 1, Price: 100_000}},
	}
	loose := base
	loose.Channel, loose.Page, loose.Source, loose.CareBy = "manual", uuid.Nil, uuid.Nil, uuid.Nil
	w2 := e.seed.Warehouse("Kho hai")
	for _, c := range statusCases() {
		e.statusOrder(t, c, base, novAt(16, 23, 30, 0))
		id := e.statusOrder(t, c, loose, novAt(17, 0, 10, 0))
		e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", id, w2)
	}
	e.statusOrder(t, statusCase{steps: []string{"new"}, set: "order_type = 'exchange'"}, base, novAt(17, 9, 0, 0))
	e.statusOrder(t, statusCase{steps: []string{"new", "cancelled"}, set: "deleted_at = now()"}, base, novAt(17, 9, 0, 0))
	e.outsiders(t, page)
	onPage, _ := e.pageScopes(page)
	for _, basis := range []DateBasis{orderview.DateCreated, orderview.DateHandedOver, orderview.DateDelivered} {
		for _, rowBy := range rowBys() {
			e.checkMatrixCells(t, e.all, MatrixParams{Period: mustPeriod(t, "2026-11-01", "2026-11-30"), Basis: basis, RowBy: rowBy})
		}
		e.checkMatrixCells(t, onPage, MatrixParams{Period: mustPeriod(t, "2026-11-01", "2026-11-30"), Basis: basis, RowBy: RowByStaff})
	}
	staff, _ := e.matrix(t, e.all, MatrixParams{Period: mustPeriod(t, "2026-11-17", "2026-11-17"), Basis: orderview.DateCreated, RowBy: RowByStaff})
	if len(staff) != 1 || staff[0].Key != NoneKey || staff[0].Label != "Chưa gán" || staff[0].Sum().Orders != 17 {
		t.Errorf("dòng chưa gán: %+v", staff)
	}
	sources, _ := e.matrix(t, e.all, MatrixParams{Period: mustPeriod(t, "2026-11-01", "2026-11-30"), Basis: orderview.DateCreated, RowBy: RowByChannel})
	if len(sources) != 2 || sources[0].Label != "Quảng cáo" || sources[1].Key != NoneKey || sources[1].Label != "Không rõ nguồn" {
		t.Errorf("dòng nguồn: %+v", sources)
	}
}

// Đơn giao xong 12/11, hãng đảo về đang giao 13/11, rồi giao lại: tính một lần, vào ngày của lần giao cuối (chủ shop
// chốt 25/12/2026), kể cả khi giao lại sang tháng sau; danh sách mở từ mỗi ô cũng vậy.
func TestStatusMatrix_RedeliveredCountsOnce(t *testing.T) {
	t.Parallel()
	type period struct{ from, to, want string }
	const nov, dec = "2026-11-15 15/11/2026: delivered=1", "2026-12-02 02/12/2026: delivered=1"
	for _, c := range []struct {
		name    string
		again   time.Time
		periods []period
	}{
		{"cùng tháng", novAt(15, 9, 0, 0), []period{
			{"2026-11-01", "2026-11-30", nov},
			{"2026-11-15", "2026-11-15", nov},
			{"2026-11-12", "2026-11-12", ""},
		}},
		{"sang tháng sau", time.Date(2026, 12, 2, 9, 0, 0, 0, VN).UTC(), []period{
			{"2026-11-01", "2026-11-30", ""},
			{"2026-12-01", "2026-12-31", dec},
			{"2026-11-01", "2026-12-31", dec},
		}},
		{"đúng 00:00 ngày đầu tháng sau", time.Date(2026, 12, 1, 0, 0, 0, 0, VN).UTC(), []period{
			{"2026-11-01", "2026-11-30", ""},
			{"2026-12-01", "2026-12-31", "2026-12-01 01/12/2026: delivered=1"},
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			e := newSetEnv(t)
			v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
			e.seed.Order(reportseed.OrderSpec{
				Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}},
				History: []reportseed.Step{
					{To: "new", At: novAt(10, 9, 0, 0)},
					{To: "confirmed", At: novAt(10, 10, 0, 0)},
					{To: "delivered", At: novAt(12, 9, 0, 0)},
					{To: "confirmed", At: novAt(13, 9, 0, 0)},
					{To: "delivered", At: c.again},
				},
				Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: "delivered", CreatedAt: novAt(11, 9, 0, 0)}},
			})
			for _, w := range c.periods {
				e.checkOneBasis(t, orderview.DateDelivered, w.from, w.to, w.want)
			}
		})
	}
}

// checkOneBasis: ma trận theo ngày của kỳ from–to đúng bằng want (matrixText), và danh sách, số đếm khớp từng ô, cả kỳ.
func (e setEnv) checkOneBasis(t *testing.T, basis DateBasis, from, to, want string) {
	t.Helper()
	p := MatrixParams{Period: mustPeriod(t, from, to), Basis: basis, RowBy: RowByDay}
	rows, _ := e.matrix(t, e.all, p)
	if got := matrixText(rows); got != want {
		t.Errorf("%s, %s–%s: %q, mong %q", basis, from, to, got, want)
	}
	e.checkMatrixCells(t, e.all, p)
	e.checkPeriodTotal(t, p)
}

// Đơn đã gửi hãng rồi hủy, theo ngày gửi hãng: đơn không còn vận đơn hiện hành nên không có ở ô nào và cũng không có ở
// danh sách; đơn gửi hãng còn lại vẫn đủ ở cả hai. Theo ngày tạo thì đơn hủy có ở cả hai. Luật "chỉ xét vận đơn hiện
// hành" đang chờ chủ shop quyết; đổi luật thì sửa test này.
func TestStatusMatrix_HandedOverThenCancelled(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	base := reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), Qty: 1, Price: 100_000}},
	}
	e.statusOrder(t, statusCase{steps: []string{"new", "confirmed", "cancelled"}, shipment: "cancelled", set: "cancelled_via_carrier = true"},
		base, novAt(17, 9, 0, 0))
	e.statusOrder(t, statusCase{steps: []string{"new", "confirmed"}, shipment: "shipping", set: "packing_status = 'packed'"},
		base, novAt(17, 9, 0, 0))
	for _, c := range []struct {
		basis DateBasis
		want  string
	}{
		{orderview.DateHandedOver, "2026-11-17 17/11/2026: shipping=1"},
		{orderview.DateCreated, "2026-11-17 17/11/2026: cancel_carrier=1 shipping=1"},
	} {
		p := MatrixParams{Period: mustPeriod(t, "2026-11-17", "2026-11-17"), Basis: c.basis, RowBy: RowByDay}
		rows, _ := e.matrix(t, e.all, p)
		if got := matrixText(rows); got != c.want {
			t.Errorf("%s: %q, mong %q", c.basis, got, c.want)
		}
		e.checkMatrixCells(t, e.all, p)
		e.checkPeriodTotal(t, p)
	}
}

// Đơn gửi lại bằng vận đơn mới, theo ngày gửi hãng: chỉ tính ngày của vận đơn hiện hành (02/12), không tính vận đơn cũ
// đã hủy (28/11); kỳ chứa cả hai vận đơn vẫn đếm một lần.
func TestStatusMatrix_HandedOverAgain(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	resent := time.Date(2026, 12, 2, 9, 0, 0, 0, VN).UTC()
	e.seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), Qty: 1, Price: 100_000}},
		History: stepsAt(novAt(28, 9, 0, 0), "new", "confirmed"),
		Shipments: []reportseed.ShipmentSpec{
			{CarrierKey: "vtp", Status: "cancelled", CreatedAt: novAt(28, 10, 0, 0)},
			{CarrierKey: "vtp", Status: "shipping", CreatedAt: resent},
		},
	})
	const once = "2026-12-02 02/12/2026: shipping=1"
	for _, period := range []struct{ from, to, want string }{
		{"2026-11-01", "2026-11-30", ""},
		{"2026-12-01", "2026-12-31", once},
		{"2026-11-01", "2026-12-31", once},
	} {
		e.checkOneBasis(t, orderview.DateHandedOver, period.from, period.to, period.want)
	}
}

// checkPeriodTotal: danh sách cả kỳ không lọc cột bằng dòng Tổng của ma trận, kể cả khi ma trận không có dòng nào.
func (e setEnv) checkPeriodTotal(t *testing.T, p MatrixParams) {
	t.Helper()
	_, total := e.matrix(t, e.all, p)
	f := queries.OrderFilter{
		SellerID: e.all.SellerID, Report: &queries.OrderReport{Basis: p.Basis, From: p.Period.Start, To: p.Period.End},
	}
	if list, counted := e.listAndCount(t, f, true); list != total.Sum().Orders || counted != list {
		t.Errorf("%s cả kỳ %s: Tổng %d, danh sách %d, số đếm %d", p.Basis, p.Period.FromDay, total.Sum().Orders, list, counted)
	}
}

// Phạm vi: người có một Page chỉ thấy đơn của Page đó; không grant thì 0; lọc kho chỉ thu hẹp; đơn đổi, đơn đã xóa,
// người bán khác, tenant khác không lọt vào.
func TestStatusMatrix_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	p1, p2, w2 := e.seed.Page("P1"), e.seed.Page("P2"), e.seed.Warehouse("Kho hai")
	add := func(page uuid.UUID, price int64, set string) {
		e.statusOrder(t, statusCase{steps: []string{"new"}, set: set},
			reportseed.OrderSpec{Channel: "facebook", Page: page, Items: []reportseed.Item{{Variant: v, Qty: 1, Price: price}}}, novAt(17, 10, 0, 0))
	}
	add(p1, 1_000, "")
	add(p2, 10_000, "warehouse_id = '"+w2.String()+"'")
	add(uuid.Nil, 100_000, "")
	add(p1, 7, "order_type = 'customer_return', cod_amount = 0")
	e.statusOrder(t, statusCase{steps: []string{"new", "cancelled"}, set: "deleted_at = now()"},
		reportseed.OrderSpec{Page: p1, Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 9}}}, novAt(17, 10, 0, 0))
	e.outsiders(t, p1)
	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name       string
		s          DataScope
		warehouses []uuid.UUID
		want       StatusCell
	}{
		{"mọi Page", e.all, nil, StatusCell{3, 111_000}},
		{"một Page", onP1, nil, StatusCell{1, 1_000}},
		{"không grant", none, nil, StatusCell{}},
		{"kho hai", e.all, []uuid.UUID{w2}, StatusCell{1, 10_000}},
		{"một Page, kho chỉ có đơn Page khác", onP1, []uuid.UUID{w2}, StatusCell{}},
	} {
		_, total := e.matrix(t, c.s, MatrixParams{
			Period: mustPeriod(t, "2026-11-17", "2026-11-17"), Basis: orderview.DateCreated, RowBy: RowByDay, WarehouseIDs: c.warehouses,
		})
		if got := total.Sum(); got != c.want {
			t.Errorf("%s: %+v, mong %+v", c.name, got, c.want)
		}
	}
}

// Thiếu người bán, thiếu kỳ, cách chia dòng lạ, cơ sở ngày lạ → ErrBadParams, trước khi có câu nào.
func TestStatusMatrix_BadParams(t *testing.T) {
	t.Parallel()
	ok := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	good := MatrixParams{Period: mustPeriod(t, "2026-11-17", "2026-11-17"), Basis: orderview.DateCreated, RowBy: RowByDay}
	noPeriod, badRow, badBasis := good, good, good
	noPeriod.Period, badRow.RowBy, badBasis.Basis = Period{}, "la", "la"
	for _, c := range []struct {
		name string
		s    DataScope
		p    MatrixParams
	}{
		{"thiếu người bán", DataScope{AllPages: true}, good},
		{"thiếu kỳ", ok, noPeriod},
		{"chia dòng lạ", ok, badRow},
		{"cơ sở lạ", ok, badBasis},
	} {
		if _, _, err := StatusMatrix(t.Context(), nil, c.s, c.p); !errors.Is(err, ErrBadParams) {
			t.Errorf("%s: lỗi %v, mong ErrBadParams", c.name, err)
		}
	}
}

// EXPLAIN bằng crm_app (thiết lập của TxReport) của kỳ 31 ngày trên 100.000 đơn, ba cơ sở ngày, mỗi cách chia dòng, và
// phạm vi một Page: không Seq Scan (orders_seller_created, shipments_created, order_status_history_report).
func TestStatusMatrix_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	report := reportDB(t, e)
	onePage := DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: e.seed.Pages()[:1]}
	for _, basis := range []DateBasis{orderview.DateCreated, orderview.DateHandedOver, orderview.DateDelivered} {
		p := MatrixParams{Period: mustPeriod(t, "2026-03-01", "2026-03-31"), Basis: basis}
		for _, rowBy := range rowBys() {
			p.RowBy = rowBy
			b := &sqlBuilder{}
			q, err := statusMatrixSQL(e.all, p, b)
			explainNoSeqScanOn(t, report, e.tenant, string(basis)+" "+rowBy, q, err, b.args)
		}
		b := &sqlBuilder{}
		q, err := statusMatrixSQL(onePage, p, b)
		explainNoSeqScanOn(t, report, e.tenant, string(basis)+" một Page", q, err, b.args)
	}
}
