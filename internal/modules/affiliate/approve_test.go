package affiliate_test

import (
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/settings"
	"elimaz.com.vn/crm/internal/testkit"
)

// Điều kiện duyệt hoa hồng (CTV-2, chủ shop 24/12): đơn đang Thành công, hết 14 ngày từ lúc giao, không phiếu trả mở.
// Không chờ hãng chuyển tiền thu hộ, trừ khi shop bật ô đó.

// deliveredOrder dựng một CTV có một đơn thu hộ đã giao: hai hoa hồng chờ duyệt, tới hạn lúc due.
func (e *flowEnv) deliveredOrder() (f affiliate.Affiliate, o order.Order, shipment uuid.UUID, due time.Time) {
	e.t.Helper()
	f = e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	o = e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111222", t0)
	if o.CODAmount <= 0 {
		e.t.Fatalf("đơn mẫu phải là đơn thu hộ, có COD %d", o.CODAmount)
	}
	at := t0.Add(time.Hour)
	shipment = e.deliver(o, at)
	e.wantMoney("đã giao", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	return f, o, shipment, at.AddDate(0, 0, 14)
}

// wantApprove chạy một lượt duyệt lúc at, đòi đúng số đã duyệt và bỏ qua.
func (e *flowEnv) wantApprove(label string, at time.Time, approved, skipped int) {
	e.t.Helper()
	if n := e.approveDue(at); n["approved"] != approved || n["skipped"] != skipped {
		e.t.Fatalf("%s: %v, muốn duyệt %d, bỏ qua %d", label, n, approved, skipped)
	}
}

// Mặc định không chờ tiền thu hộ: sổ COD trống mà hết 14 ngày vẫn được duyệt.
func TestApproveDue_CodNotSettled(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, _, _, due := e.deliveredOrder()
	e.wantApprove("tiền chưa về", due, 2, 0)
	e.wantCommissions("tiền chưa về", f.ID, "approved")
	e.wantMoney("tiền chưa về", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

// Shop bật ô "Cần tiền thu hộ đã về": tiền chưa về thì chờ, về đủ thì lượt sau duyệt.
func TestApproveDue_CodRequired(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, shipment, due := e.deliveredOrder()
	e.changeSettings(t0, func(s *affiliate.Settings) { s.RequireCODSettled = true })
	e.wantApprove("bật ô, tiền chưa về", due, 0, 2)
	e.wantMoney("bật ô, tiền chưa về", f.ID, affiliate.Balances{Pending: orderCommission}, 4)

	e.staff.ExecSQL(t, e.tenant, `
		WITH t AS (
			INSERT INTO cash.cod_transfers (tenant_id, shipment_id, kind, idempotency_key, actor_type)
			VALUES ($1, $2, 'remitted', 'ctv-2', 'system') RETURNING id
		)
		INSERT INTO cash.cod_ledger_entries (tenant_id, transfer_id, shipment_id, account, amount)
		SELECT $1, t.id, $2, v.account, v.amount
		FROM t, (VALUES ('shop_received', $3::bigint), ('sales_clearing', -$3::bigint)) AS v (account, amount)`,
		e.tenant, shipment, o.CODAmount)
	e.wantApprove("bật ô, tiền đã về", due, 2, 0)
	e.wantMoney("bật ô, tiền đã về", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

// Hãng vừa đảo "đã giao", đơn đã về đã xác nhận mà sự kiện chưa tới module CTV: đúng giờ duyệt cũng không được duyệt.
// Giao lại thì chờ đủ 14 ngày mới.
func TestApproveDue_ReversedBeforeEvent(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, shipment, due := e.deliveredOrder()
	e.reverse(o, shipment, due)
	e.wantApprove("vừa đảo giao", due, 0, 2)
	e.wantCommissions("vừa đảo giao", f.ID, "pending")
	e.wantMoney("vừa đảo giao", f.ID, affiliate.Balances{Pending: orderCommission}, 4)

	e.sync(o.ID, due)
	e.wantMoney("sự kiện đã chạy", f.ID, affiliate.Balances{Estimated: orderCommission}, 8)

	// Sổ tồn không cho giao lại đơn đã đảo (ReverseConsumption), nên đặt thẳng trạng thái và lịch sử của đơn.
	again := due.Add(time.Hour)
	e.staff.ExecSQL(t, e.tenant, `
		WITH o AS (UPDATE ord.orders SET status = 'delivered' WHERE id = $1 RETURNING tenant_id, id)
		INSERT INTO ord.order_status_history (tenant_id, order_id, from_status, to_status, actor_type, occurred_at)
		SELECT o.tenant_id, o.id, 'confirmed', 'delivered', 'carrier', $2::timestamptz FROM o`, o.ID, again)
	e.sync(o.ID, again)
	e.wantMoney("giao lại", f.ID, affiliate.Balances{Pending: orderCommission}, 12)
	newDue := again.AddDate(0, 0, 14)
	e.wantApprove("giao lại, chưa đủ 14 ngày mới", newDue.Add(-time.Second), 0, 0)
	e.wantApprove("giao lại, đủ 14 ngày mới", newDue, 2, 0)
	e.wantMoney("giao lại đã duyệt", f.ID, affiliate.Balances{Approved: orderCommission}, 16)
	e.reconcileOK("cuối")
}

// Phiếu trả đang mở thì chờ, dù đã quá hạn; phiếu hủy thì lượt sau duyệt.
func TestApproveDue_ReturnOpen(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, o, _, due := e.deliveredOrder()
	r := e.openReturn(o, 0, 1, due.Add(-time.Hour))
	e.wantApprove("phiếu trả mở", due, 0, 2)
	e.wantApprove("phiếu trả vẫn mở", due.AddDate(0, 0, 7), 0, 2)
	e.wantMoney("phiếu trả mở", f.ID, affiliate.Balances{Pending: orderCommission}, 4)

	later := due.AddDate(0, 0, 8)
	e.app(func(tx pgx.Tx) error {
		_, err := e.ow().CancelReturn(t.Context(), tx, e.shop.Seller, r.ID, r.Version, e.oa, later)
		return err //nolint:wrapcheck // test
	})
	e.wantApprove("phiếu trả đã hủy", later, 2, 0)
	e.wantMoney("phiếu trả đã hủy", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
	e.reconcileOK("cuối")
}

// Mốc 14 ngày: thiếu 1 giây thì chưa tới lượt, đúng giờ thì duyệt.
func TestApproveDue_WaitBoundary(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, _, _, due := e.deliveredOrder()
	e.wantApprove("thiếu 1 giây", due.Add(-time.Second), 0, 0)
	e.wantMoney("thiếu 1 giây", f.ID, affiliate.Balances{Pending: orderCommission}, 4)
	e.wantApprove("đúng 14 ngày", due, 2, 0)
	e.wantMoney("đúng 14 ngày", f.ID, affiliate.Balances{Approved: orderCommission}, 8)
}

// moreCommissions chép mỗi hoa hồng của đơn orderID thêm times dòng cùng trạng thái, để đơn có nhiều hơn một trang.
func (e *flowEnv) moreCommissions(orderID uuid.UUID, times int) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `
		INSERT INTO affiliate.commissions (tenant_id, seller_id, order_id, order_item_id, affiliate_id, attribution_id, rule_id,
			quantity, eligible_amount, rate_bp, amount, accrual_seq, status, delivered_at, approve_after, created_at, updated_at)
		SELECT c.tenant_id, c.seller_id, c.order_id, gen_random_uuid(), c.affiliate_id, c.attribution_id, c.rule_id,
			c.quantity, c.eligible_amount, c.rate_bp, c.amount, c.accrual_seq, c.status, c.delivered_at, c.approve_after,
			c.created_at, c.updated_at
		FROM affiliate.commissions AS c, generate_series(1, $2::int) WHERE c.order_id = $1`, orderID, times)
}

// Hơn một trang (500) hoa hồng đến hạn của đơn chưa đạt đứng trước: đơn đạt đứng sau vẫn được duyệt ngay lượt này.
func TestApproveDue_StuckDoNotBlock(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f, stuck, _, due := e.deliveredOrder()
	e.openReturn(stuck, 0, 1, due)
	e.moreCommissions(stuck.ID, 250)

	good := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111333", t0)
	e.deliver(good, t0.Add(time.Hour))
	e.wantApprove("đơn kẹt đứng trước", due, 2, 502)
	e.wantStatuses("đơn đạt", good.ID, f.ID, 2, "approved", "")
}

// savedSetting là một dòng platform.settings.
type savedSetting struct {
	Value   map[string]any
	Version int64
}

func readSetting(t *testing.T, owner *db.DB, tenant uuid.UUID, key string) savedSetting {
	t.Helper()
	var s savedSetting
	testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT value, version FROM platform.settings WHERE key = $1", key).Scan(&s.Value, &s.Version)
	})
	return s
}

// Migration 0828: bản cài đặt đã lưu của mọi shop thôi đòi tiền thu hộ, version + 1, cài đặt khác giữ nguyên. Dòng không
// có khóa, đã tắt sẵn, hay của khóa cài đặt khác không đổi.
func TestMigration_CodSettledOff(t *testing.T) {
	t.Parallel()
	_, ownerURL, _ := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0828")
	owner := testkit.OpenDB(t, ownerURL)

	on := affiliate.DefaultSettings()
	on.RequireCODSettled = true
	raised := on
	raised.PayoutThreshold, raised.Mode = 300_000, affiliate.ModePilot
	off := raised
	off.RequireCODSettled = false
	cases := []struct {
		name, key string
		value     any
		changed   bool
		tenant    uuid.UUID
		before    savedSetting
	}{
		{name: "shop mặc định cũ", key: "affiliate", value: on, changed: true},
		{name: "shop đổi ngưỡng chi 300.000", key: "affiliate", value: raised, changed: true},
		{name: "shop đã tắt sẵn", key: "affiliate", value: off},
		{name: "dòng không có khóa", key: "affiliate", value: map[string]any{"windowDays": 5}},
		{name: "khóa cài đặt khác", key: "fulfillment", value: map[string]any{"requireCodSettled": true}},
	}
	for i := range cases {
		c := &cases[i]
		if err := owner.Pool.QueryRow(t.Context(), "INSERT INTO platform.tenants (name) VALUES ($1) RETURNING id", c.name).
			Scan(&c.tenant); err != nil {
			t.Fatal(err)
		}
		testkit.InTenant(t, owner, c.tenant, func(tx pgx.Tx) error {
			return settings.Put(t.Context(), tx, c.key, 0, c.value, "")
		})
		c.before = readSetting(t, owner, c.tenant, c.key)
	}
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0828: %v", err)
	}
	for _, c := range cases {
		want := c.before
		if c.changed {
			want.Value["requireCodSettled"] = false
			want.Version++
		}
		if got := readSetting(t, owner, c.tenant, c.key); !reflect.DeepEqual(got, want) {
			t.Errorf("%s:\n có  %+v\n muốn %+v", c.name, got, want)
		}
	}
	testkit.CheckSchemaRulesClean(t, owner) // RLS phải được ép lại
}

// newCodeOrder: một CTV đang hoạt động và một đơn web gõ mã của CTV đó.
func newCodeOrder(t *testing.T) (*flowEnv, affiliate.Affiliate, order.Order) {
	t.Helper()
	e := newFlowEnv(t)
	f := e.ctv(e.open(), "wa_1", "Nguyễn Văn Nam", "0912345678")
	return e, f, e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111222", t0)
}

// Giao một phần: khách nhận 1 trong 2 chiếc dòng 1 và chiếc dòng 2. Phần không nhận chưa về kho thì chưa duyệt; kho nhận
// phiếu (tốt hay thiếu) thì hoa hồng chỉ còn của món khách nhận: 9.600 + 7.200.
func TestApproveDue_PartialDelivery(t *testing.T) {
	t.Parallel()
	for name, back := range map[string]order.ReceiveQtyLine{"về đủ": {Sellable: 1}, "thất lạc": {Missing: 1}} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e, f, o := newCodeOrder(t)
			at := t0.Add(time.Hour)
			due := at.AddDate(0, 0, 14)
			r := e.deliverOneShort(o, at)
			e.wantBalances("món không nhận đang về", f.ID, affiliate.Balances{Pending: orderCommission})
			e.wantApprove("món không nhận đang về", due, 0, 2)

			back.OrderItemID = o.Items[0].ID
			e.app(func(tx pgx.Tx) error {
				_, err := e.ow().ReceiveReturnQty(t.Context(), tx, e.shop.Seller, r.ID, r.Version, []order.ReceiveQtyLine{back}, e.oa, due)
				return err //nolint:wrapcheck // test
			})
			e.sync(o.ID, due)
			e.wantBalances("kho đã nhận", f.ID, affiliate.Balances{Pending: 16800})
			e.wantApprove("kho đã nhận", due, 2, 0)
			e.wantBalances("đã duyệt", f.ID, affiliate.Balances{Approved: 16800})
			e.reconcileOK("cuối")
		})
	}
}

// deliverOneShort: hãng giao đơn mẫu o thiếu 1 chiếc dòng 1 (khách không nhận); trả phiếu của chiếc đó.
func (e *flowEnv) deliverOneShort(o order.Order, at time.Time) order.Return {
	e.t.Helper()
	s := e.ship(o, order.StepPickedUp, at)
	carrier := order.Actor{TenantID: e.tenant, Type: inventory.ActorCarrier}
	var r order.Return
	e.app(func(tx pgx.Tx) error {
		applied, err := e.ow().MarkDeliveredPartial(e.t.Context(), tx, e.shop.Seller, o.ID, s,
			[]order.DeliveredLine{{OrderItemID: o.Items[0].ID, Qty: 1}, {OrderItemID: o.Items[1].ID, Qty: 1}}, carrier, at)
		if err != nil || !applied {
			e.t.Fatalf("giao một phần: %v %v", applied, err)
		}
		r, err = e.ow().CreatePartialReturn(e.t.Context(), tx, e.shop.Seller, o.ID, s,
			[]order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}, carrier, at)
		return err //nolint:wrapcheck // test
	})
	e.sync(o.ID, at)
	return r
}
