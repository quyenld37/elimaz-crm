package reporting

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries/orderview"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// funnel chạy SourceFunnel bằng crm_app trong ngữ cảnh tenant của s, kỳ tháng 11/2026.
func (e setEnv) funnel(t *testing.T, s DataScope, p FunnelParams) (rows []FunnelRow, total FunnelRow, err error) {
	t.Helper()
	p.Period = mustPeriod(t, "2026-11-01", "2026-11-30")
	if p.Basis == "" {
		p.Basis = orderview.DateCreated
	}
	err = tenancy.WithTenant(t.Context(), e.st.App, s.TenantID, func(tx pgx.Tx) (err error) {
		rows, total, err = SourceFunnel(t.Context(), tx, s, p)
		return err
	})
	return rows, total, err //nolint:wrapcheck // test
}

// Kênh và nguồn: 17 đơn mỗi trạng thái của một nguồn Facebook, một đơn nhập tay không nguồn. Mất = Hủy (gồm Hết hàng) +
// Chuyển hoàn; Net = Tạo − Mất; Tổng bằng ma trận trạng thái cùng kỳ; bộ lọc và phạm vi Page chỉ thu hẹp; lọc Page ngoài
// phạm vi → ErrPageForbidden.
func TestSourceFunnel_NetAndSources(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	p1, p2, src, w2 := e.seed.Page("P1"), e.seed.Page("P2"), e.seed.Source("Quảng cáo"), e.seed.Warehouse("Kho hai")
	item := []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), Qty: 1, Price: 100_000}}
	for _, c := range statusCases() {
		e.statusOrder(t, c, reportseed.OrderSpec{Channel: "facebook", Page: p1, Source: src, Items: item}, novAt(17, 10, 0, 0))
	}
	e.statusOrder(t, statusCase{steps: []string{"new"}, set: "warehouse_id = '" + w2.String() + "'"},
		reportseed.OrderSpec{Channel: "manual", Items: item}, novAt(18, 10, 0, 0))
	e.outsiders(t, p1)

	const facebook = "facebook Facebook 17-6-11-1; facebook/nguồn Quảng cáo 17-6-11-1"
	const manual = "manual Nhập tay 1-0-1-0; manual/none Không rõ nguồn 1-0-1-0"
	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name string
		s    DataScope
		p    FunnelParams
		want string
	}{
		{"mọi đơn", e.all, FunnelParams{}, facebook + "; " + manual},
		{"một Page", onP1, FunnelParams{}, facebook},
		{"không grant", none, FunnelParams{}, ""},
		{"lọc Page", e.all, FunnelParams{PageIDs: []uuid.UUID{p1}}, facebook},
		{"lọc Page không đơn", e.all, FunnelParams{PageIDs: []uuid.UUID{p2}}, ""},
		{"lọc nguồn", e.all, FunnelParams{SourceIDs: []uuid.UUID{src}}, facebook},
		{"lọc kênh", e.all, FunnelParams{Channels: []string{"manual", "web"}}, manual},
		{"lọc kho", e.all, FunnelParams{WarehouseIDs: []uuid.UUID{w2}}, manual},
		{"ngày giao", e.all, FunnelParams{Basis: orderview.DateDelivered}, "facebook Facebook 1-0-1-1; facebook/nguồn Quảng cáo 1-0-1-1"},
	} {
		rows, _, err := e.funnel(t, c.s, c.p)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if got := funnelText(rows); got != c.want {
			t.Errorf("%s: %s\nmong %s", c.name, got, c.want)
		}
	}
	if _, _, err := e.funnel(t, onP1, FunnelParams{PageIDs: []uuid.UUID{p1, p2}}); !errors.Is(err, ErrPageForbidden) {
		t.Errorf("lọc Page ngoài phạm vi: lỗi %v", err)
	}

	_, total, err := e.funnel(t, e.all, FunnelParams{})
	if err != nil {
		t.Fatal(err)
	}
	_, matrix := e.matrix(t, e.all, MatrixParams{Period: mustPeriod(t, "2026-11-01", "2026-11-30"), Basis: orderview.DateCreated, RowBy: RowByMonth})
	if total.Created != matrix.Sum() || total.Delivered != matrix.Cells["delivered"] || total.Net.Amount != total.Created.Amount-total.Lost.Amount {
		t.Errorf("Tổng %+v không khớp ma trận %+v", total, matrix)
	}
}

// Hàng khách trả, trừ ở cột Doanh thu như Nhanh: Đơn tạo theo ngày tạo phiếu kể cả chưa nhận, Đơn thành công chỉ phiếu đã nhận; theo
// ngày giao thì cả hai theo ngày kho nhận; ngày gửi hãng không có. Về kênh và nguồn của đơn gốc, kể cả khi kỳ không có đơn nào; số đơn
// không đổi; theo đúng phạm vi Page và bộ lọc. Không tính phiếu hủy, phần khách không nhận, phiếu đổi hàng, đơn thay thế.
func TestSourceFunnel_Returns(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	p1, src, w2 := e.seed.Page("P1"), e.seed.Source("Quảng cáo"), e.seed.Warehouse("Kho hai")
	item := []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), Qty: 5, Price: 100_000}}
	may := novAt(1, 9, 0, 0).AddDate(0, -1, 0)
	add := func(o reportseed.OrderSpec, returns ...reportseed.ReturnSpec) uuid.UUID {
		o.Items, o.History, o.Returns = item, stepsAt(may, "new", "confirmed", "delivered"), returns
		return e.seed.Order(o)
	}
	at := novAt(17, 9, 0, 0)
	open, cancelled, swap := received(at, 1, 20), received(at, 1, 1_000), received(at, 1, 1_000)
	open.Status, open.ReceivedAt = "requested", nil
	cancelled.Status, swap.Kind = "cancelled", "exchange"
	early := received(novAt(18, 9, 0, 0), 1, 300) // tạo phiếu tháng 10, kho nhận tháng 11
	early.CreatedAt = may.Add(time.Hour)
	add(reportseed.OrderSpec{Channel: "facebook", Page: p1, Source: src}, received(at, 1, 1), open, cancelled, swap, undelivered(at, 1))
	manual := add(reportseed.OrderSpec{Channel: "manual"}, early, received(at, 1, 4_000))
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", manual, w2)
	e.setType(t, add(reportseed.OrderSpec{Channel: "web"}, received(at, 1, 50_000)), "exchange")
	// Khách trả rồi hãng đảo đơn: đơn đã nằm trong Đơn hoàn hủy, phiếu không trừ thêm.
	e.seed.Order(reportseed.OrderSpec{
		Channel: "facebook", Page: p1, Source: src, Items: item, History: stepsAt(may, "new", "confirmed", "delivered", "confirmed", "returned"),
		Returns: []reportseed.ReturnSpec{received(at, 1, 700_000)},
	})
	// Đơn đang chuyển đã có phiếu khách trả vẫn nằm trong Đơn tạo, nên phiếu vẫn trừ.
	e.seed.Order(reportseed.OrderSpec{
		Channel: "facebook", Page: p1, Source: src, Items: item, History: stepsAt(may, "new", "confirmed"),
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: "shipping", CreatedAt: may}},
		Returns:   []reportseed.ReturnSpec{received(at, 1, 100)},
	})
	e.outsiders(t, p1)

	const facebook = "facebook 121/101; facebook/nguồn 121/101"
	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name string
		s    DataScope
		p    FunnelParams
		want string
	}{
		{"ngày tạo", e.all, FunnelParams{}, facebook + "; manual 4000/4000; manual/none 4000/4000; Tổng 4121/4101"},
		{"ngày giao", e.all, FunnelParams{Basis: orderview.DateDelivered}, "facebook 101/101; facebook/nguồn 101/101; manual 4300/4300; manual/none 4300/4300; Tổng 4401/4401"},
		{"ngày gửi hãng", e.all, FunnelParams{Basis: orderview.DateHandedOver}, "Tổng 0/0"},
		{"một Page", onP1, FunnelParams{}, facebook + "; Tổng 121/101"},
		{"không grant", none, FunnelParams{}, "Tổng 0/0"},
		{"lọc Page", e.all, FunnelParams{PageIDs: []uuid.UUID{p1}}, facebook + "; Tổng 121/101"},
		{"lọc nguồn", e.all, FunnelParams{SourceIDs: []uuid.UUID{src}}, facebook + "; Tổng 121/101"},
		{"lọc kênh", e.all, FunnelParams{Channels: []string{"facebook"}}, facebook + "; Tổng 121/101"},
		{"lọc kho", e.all, FunnelParams{WarehouseIDs: []uuid.UUID{w2}}, "manual 4000/4000; manual/none 4000/4000; Tổng 4000/4000"},
	} {
		rows, total, err := e.funnel(t, c.s, c.p)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if got := returnsText(append(rows, total)); got != c.want {
			t.Errorf("%s: %s\nmong %s", c.name, got, c.want)
		}
		if total.Created != (StatusCell{}) || total.Delivered != (StatusCell{}) {
			t.Errorf("%s: phiếu trả làm đổi ô đơn: %+v", c.name, total)
		}
	}
}

// Thiếu người bán, thiếu kỳ, cơ sở ngày lạ, kênh lạ → ErrBadParams, trước khi có câu nào.
func TestSourceFunnel_BadParams(t *testing.T) {
	t.Parallel()
	ok := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	period := mustPeriod(t, "2026-11-17", "2026-11-17")
	for _, c := range []struct {
		name string
		s    DataScope
		p    FunnelParams
	}{
		{"thiếu người bán", DataScope{AllPages: true}, FunnelParams{Period: period, Basis: orderview.DateCreated}},
		{"thiếu kỳ", ok, FunnelParams{Basis: orderview.DateCreated}},
		{"cơ sở lạ", ok, FunnelParams{Period: period, Basis: "la"}},
		{"kênh lạ", ok, FunnelParams{Period: period, Basis: orderview.DateCreated, Channels: []string{"la"}}},
	} {
		if _, _, err := SourceFunnel(t.Context(), nil, c.s, c.p); !errors.Is(err, ErrBadParams) {
			t.Errorf("%s: lỗi %v, mong ErrBadParams", c.name, err)
		}
	}
}

// EXPLAIN bằng crm_app của kỳ 31 ngày trên 100.000 đơn, ba cơ sở ngày, có và không có bộ lọc: không Seq Scan.
func TestSourceFunnel_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	report := reportDB(t, e)
	for _, basis := range []DateBasis{orderview.DateCreated, orderview.DateHandedOver, orderview.DateDelivered} {
		p := FunnelParams{Period: mustPeriod(t, "2026-03-01", "2026-03-31"), Basis: basis}
		b := &sqlBuilder{}
		q, err := sourceFunnelSQL(e.all, p, b)
		explainNoSeqScanOn(t, report, e.tenant, string(basis), q, err, b.args)
		p.PageIDs, p.SourceIDs, p.Channels = e.seed.Pages()[:1], []uuid.UUID{uuid.New()}, []string{"facebook"}
		b = &sqlBuilder{}
		q, err = sourceFunnelSQL(e.all, p, b)
		explainNoSeqScanOn(t, report, e.tenant, string(basis)+", có lọc", q, err, b.args)
	}
}
