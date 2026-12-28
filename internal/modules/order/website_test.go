package order_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

// Đơn ghi website (WS-3, docs/plan/ky-thuat/website-may-chu.md).

// siteOf trả website ghi trên đơn id, đọc qua ord.orders_v; uuid.Nil: để trống.
func (e *orderEnv) siteOf(id uuid.UUID) uuid.UUID {
	e.t.Helper()
	var site uuid.NullUUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT website_id FROM ord.orders_v WHERE id = $1`, id).Scan(&site)
	})
	return site.UUID
}

// Đơn web ghi đúng website của khóa kết nối: website mặc định và website phụ.
func TestCreateFromWeb_Website(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	other := e.staff.AddSite(t, e.tenant, "phu")
	_, v := e.product(5, 200000)
	first := e.mustCreateWeb(e.webInput("0903000201", "", wl(v[0], 1, 200000)))
	if got, want := e.siteOf(first.OrderID), e.staff.Site(t, e.tenant); got != want {
		t.Errorf("đơn website mặc định ghi %s, mong %s", got, want)
	}
	in := e.webInput("0903000202", "", wl(v[0], 1, 200000))
	in.WebsiteID = other
	if got := e.siteOf(e.mustCreateWeb(in).OrderID); got != other {
		t.Errorf("đơn website phụ ghi %s, mong %s", got, other)
	}
}

// Gửi lại cùng mã ngoài, kể cả từ khóa của website khác → đúng đơn cũ, website đã ghi không đổi.
func TestCreateFromWeb_ReplayKeepsWebsite(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	other := e.staff.AddSite(t, e.tenant, "phu")
	_, v := e.product(5, 200000)
	in := e.webInput("0903000203", "", wl(v[0], 1, 200000))
	first := e.mustCreateWeb(in)
	for _, site := range []uuid.UUID{uuid.Nil, other} {
		in.WebsiteID = site
		if again := e.mustCreateWeb(in); !again.Replayed || again.OrderID != first.OrderID {
			t.Fatalf("gửi lại (website %s): %+v, mong đơn %s", site, again, first.OrderID)
		}
	}
	if got, want := e.siteOf(first.OrderID), e.staff.Site(t, e.tenant); got != want {
		t.Errorf("website sau khi gửi lại: %s, mong %s", got, want)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 1 {
		t.Errorf("số đơn %d", n)
	}
}

// Đơn nháp flash sale ghi website của khóa kết nối; hoàn tất đơn không đổi website.
func TestFlashOrder_Website(t *testing.T) {
	t.Parallel()
	f := newFlashWebEnv(t)
	other := f.staff.AddSite(t, f.tenant, "phu")
	s := f.schedule(3, 1, 10)
	in := f.in(s, f.phoneCustomer("0912345011"), 1)
	in.WebsiteID = other
	res := f.mustBuy(in)
	if got := f.siteOf(res.OrderID); got != other {
		t.Fatalf("đơn nháp flash ghi %s, mong %s", got, other)
	}
	if _, err := f.complete(f.completeIn(res, "0912345011"), f.start.Add(5*time.Minute)); err != nil {
		t.Fatalf("hoàn tất: %v", err)
	}
	if got := f.siteOf(res.OrderID); got != other {
		t.Errorf("sau khi hoàn tất ghi %s, mong %s", got, other)
	}
}

// Đơn nhân viên lập để trống website: đơn thường (cả khi chọn kênh web), đơn trả và đơn đổi của một đơn website.
func TestCreateOrder_StaffNoWebsite(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	_, v := e.product(5, 200000)
	manual := e.m2Input(0, ln(v[0], 1, 0))
	web := e.m2Input(0, ln(v[0], 1, 0))
	web.Channel = order.ChannelWeb
	for _, in := range []order.CreateInput{manual, web} {
		if got := e.siteOf(e.mustCreateM2(in).Order.ID); got != uuid.Nil {
			t.Errorf("đơn nhân viên kênh %s ghi website %s", in.Channel, got)
		}
	}
	placed := e.mustCreateWeb(e.webInput("0903000204", "", wl(v[0], 2, 200000)))
	if _, err := e.confirm(placed.OrderID, e.get(placed.OrderID).Version, e.actor, e.now); err != nil {
		t.Fatalf("chốt đơn web: %v", err)
	}
	src := e.markDelivered(placed.OrderID)
	ret := e.mustReturn(src.ID, custReturn(rl(src.Items[0].ID, 1)))
	if ret.ReturnOrderID == nil {
		t.Fatalf("phiếu %s không có đơn trả", ret.Code)
	}
	if got := e.siteOf(*ret.ReturnOrderID); got != uuid.Nil {
		t.Errorf("đơn trả ghi website %s", got)
	}
	exch, _ := e.exchangeReturn(src.ID, rl(src.Items[0].ID, 1))
	if exch.ReplacementOrderID == nil {
		t.Fatalf("phiếu %s không có đơn đổi", exch.Code)
	}
	if got := e.siteOf(*exch.ReplacementOrderID); got != uuid.Nil {
		t.Errorf("đơn đổi ghi website %s", got)
	}
}

// Migration 0866 trên đơn cũ của hai shop: đơn web khách đặt (có dòng hàng) nhận website mặc định của đúng shop; đơn trả,
// đơn đổi kênh web và đơn nhân viên để trống; updated_at, version giữ nguyên; RLS và trigger kiểm tổng được bật lại.
func TestMigration_OrderWebsite(t *testing.T) {
	t.Parallel()
	_, ownerURL, _ := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0866")
	owner := testkit.OpenDB(t, ownerURL)
	s := &testkit.Staff{Owner: owner}
	old := time.Date(2026, 12, 1, 3, 0, 0, 0, time.UTC)
	kinds := []struct{ channel, oType string }{
		{order.ChannelWeb, order.OrderTypeShip},
		{order.ChannelWeb, order.OrderTypeCustomerReturn},
		{order.ChannelWeb, order.OrderTypeExchange},
		{order.ChannelManual, order.OrderTypeShip},
		{order.ChannelFacebook, order.OrderTypeShip},
	}
	tenants := []uuid.UUID{s.Tenant(t, "A"), s.Tenant(t, "B")}
	for _, tenant := range tenants {
		testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
			shop := invtest.NewShop(t, tx, tenant)
			variant := shop.Variant(t, tx, shop.Seller, 200000, 5)
			cust, err := customer.Create(t.Context(), tx, "Chị Lan")
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			for i, k := range kinds {
				if err := seedOldOrder(t, tx, shop, cust, variant, fmt.Sprintf("DH%07d", i+1), k.channel, k.oType, old); err != nil {
					return err
				}
			}
			return nil
		})
	}
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0866: %v", err)
	}
	for _, tenant := range tenants {
		checkOrderSites(t, s, tenant, len(kinds), old)
	}
	var forced, enabled bool
	if err := owner.Pool.QueryRow(t.Context(), `SELECT
		(SELECT bool_and(relforcerowsecurity) FROM pg_class WHERE oid IN ('ord.orders'::regclass, 'platform.websites'::regclass)),
		(SELECT tgenabled = 'O' FROM pg_trigger WHERE tgrelid = 'ord.orders'::regclass AND tgname = 'orders_check_totals')`).
		Scan(&forced, &enabled); err != nil || !forced || !enabled {
		t.Errorf("RLS ép %v, trigger kiểm tổng bật %v (%v)", forced, enabled, err)
	}
}

// checkOrderSites kiểm total đơn của tenant sau 0866: chỉ DH0000001 có website mặc định của đúng shop; updated_at vẫn là old.
func checkOrderSites(t *testing.T, s *testkit.Staff, tenant uuid.UUID, total int, old time.Time) {
	t.Helper()
	var site uuid.UUID
	testkit.InTenant(t, s.Owner, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id FROM platform.websites WHERE is_default`).Scan(&site)
	})
	if n := s.CountIn(t, tenant, `SELECT count(*) FROM ord.orders_v WHERE website_id = $1 AND code = 'DH0000001'`, site); n != 1 {
		t.Errorf("đơn web cũ chưa nhận website mặc định")
	}
	if n := s.CountIn(t, tenant, `SELECT count(*) FROM ord.orders WHERE website_id IS NULL`); n != total-1 {
		t.Errorf("%d đơn để trống website, mong %d", n, total-1)
	}
	if n := s.CountIn(t, tenant, `SELECT count(*) FROM ord.orders WHERE updated_at = $1 AND version = 1`, old); n != total {
		t.Errorf("%d đơn giữ nguyên updated_at, version, mong %d", n, total)
	}
}

// seedOldOrder ghi một đơn cũ (chưa có website_id) có một dòng hàng 200.000.
func seedOldOrder(t *testing.T, tx pgx.Tx, shop *invtest.Shop, cust, variant uuid.UUID, code, channel, oType string, at time.Time) error {
	t.Helper()
	cod := int64(200000)
	if oType == order.OrderTypeCustomerReturn {
		cod = 0 // orders_cod_prepaid_check: đơn trả không thu người nhận
	}
	id := uuid.Must(uuid.NewV7())
	if _, err := tx.Exec(t.Context(), `INSERT INTO ord.orders
		(id, tenant_id, seller_id, code, customer_id, channel, order_type, idempotency_key, status, ship_address, subtotal,
		 grand_total, cod_amount, warehouse_id, created_at, updated_at)
		VALUES ($1, current_setting('app.tenant_id')::uuid, $2, $3, $4, $5, $6, $7, 'confirmed', '{}', 200000, 200000, $8,
		        $9, $10, $10)`, id, shop.Seller, code, cust, channel, oType, uuid.New(), cod, shop.Warehouse, at); err != nil {
		return err //nolint:wrapcheck // test
	}
	_, err := tx.Exec(t.Context(), `INSERT INTO ord.order_items
		(tenant_id, seller_id, order_id, position, variant_id, sku_snapshot, name_snapshot, quantity, unit_price,
		 line_discount, allocated_order_discount, net_amount)
		VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 1, $3, 'SKU', 'Áo', 1, 200000, 0, 0, 200000)`,
		shop.Seller, id, variant)
	return err //nolint:wrapcheck // test
}
