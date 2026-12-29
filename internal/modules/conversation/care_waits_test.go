package conversation_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation"
)

// variant tạo biến thể màu Đen size size của mẫu product.
func (e *careEnv) variant(product, size string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `WITH p AS (
				INSERT INTO catalog.products (tenant_id, seller_id, code, name, name_search, status)
				SELECT tenant_id, id, $1 || $2, $1, $1, 'active' FROM catalog.sellers RETURNING tenant_id, seller_id, id)
			INSERT INTO catalog.variants (tenant_id, seller_id, product_id, sku, barcode, color, size, price)
			SELECT tenant_id, seller_id, id, $1 || '-' || $2, 'MV-' || $1 || $2, 'Đen', $2, 0 FROM p RETURNING id`, product, size).Scan(&id)
	})
	return id
}

// item thêm món variant vào đơn; tên chụp là name.
func (e *careEnv) item(order, variant uuid.UUID, pos int, name string) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `INSERT INTO ord.order_items (tenant_id, seller_id, order_id, position, variant_id,
			sku_snapshot, name_snapshot, quantity, unit_price, net_amount)
		SELECT tenant_id, seller_id, id, $2, $3, 'SKU', $4, 1, 0, 0 FROM ord.orders WHERE id = $1`, order, pos, variant, name)
}

func (e *careEnv) newCustomer(n int) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `INSERT INTO customer.customers (tenant_id, full_name, name_search)
			VALUES (current_setting('app.tenant_id')::uuid, $1, $2) RETURNING id`,
			fmt.Sprintf("Khách %02d", n), fmt.Sprintf("khach %02d", n)).Scan(&id)
	})
	return id
}

func (e *careEnv) wait(cust, variant uuid.UUID) (conversation.CareWait, error) {
	var w conversation.CareWait
	err := e.tx(func(tx pgx.Tx) error {
		var err error
		w, err = e.w.CreateWait(e.t.Context(), tx, e.sale, conversation.CareWaitInput{
			CustomerID: cust, VariantID: variant, Item: "Đầm lụa - Đen / S", SKU: "DAM-S",
		}, e.now)
		return err //nolint:wrapcheck // test
	})
	return w, err
}

func (e *careEnv) mustWait(cust, variant uuid.UUID) conversation.CareWait {
	e.t.Helper()
	w, err := e.wait(cust, variant)
	if err != nil {
		e.t.Fatal(err)
	}
	return w
}

func (e *careEnv) waits(f conversation.CareWaitFilter) (list []conversation.CareWait, next string) {
	e.t.Helper()
	e.mustTx(func(tx pgx.Tx) error {
		var err error
		list, next, err = conversation.ListCareWaits(e.t.Context(), tx, f)
		return err //nolint:wrapcheck // test
	})
	return list, next
}

func (e *careEnv) statuses() map[string]int {
	e.t.Helper()
	out := map[string]int{}
	list, _ := e.waits(conversation.CareWaitFilter{Limit: 100})
	for _, w := range list {
		out[w.Status]++
	}
	return out
}

// Mười khách chờ, về ba cái: báo ba khách hỏi trước, chạy lại không thêm; báo xong một thì tới lượt khách thứ tư; hết hàng
// thì việc ghi "Vừa hết hàng", có lại thì bỏ chữ đó; khách đã mua thì việc đóng, khách chưa báo mà đã mua thì thôi báo.
func TestCareWaits_Restock(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	dress := e.variant("DAM", "S")
	var all []conversation.CareWait
	for i := range 10 {
		e.now = e.now.Add(time.Minute)
		all = append(all, e.mustWait(e.newCustomer(i), dress))
	}
	e.now = e.now.Add(time.Minute)
	e.run() // lượt đầu, chưa có hàng
	e.stock[dress] = 3
	if n := e.run(); n.Added != 3 {
		t.Fatalf("về 3 thêm %d việc, muốn 3", n.Added)
	}
	if n := e.run(); n != (conversation.CareChanges{}) {
		t.Errorf("chạy lại: %+v", n)
	}
	list, _ := e.waits(conversation.CareWaitFilter{Status: conversation.CareWaitArrived})
	if len(list) != 3 || list[0].ID != all[0].ID || list[2].ID != all[2].ID {
		t.Errorf("báo ai hỏi trước: %+v", list)
	}
	tasks := e.list().Items
	if len(tasks) != 3 || tasks[0].Kind != "other" || tasks[0].Note != "Báo hàng về: Đầm lụa - Đen / S · DAM-S" {
		t.Fatalf("việc báo hàng về: %+v", tasks)
	}

	e.stock[dress] = 0
	e.run()
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE note LIKE '%(Vừa hết hàng)'`); n != 3 {
		t.Errorf("%d việc ghi vừa hết hàng, muốn 3", n)
	}
	e.stock[dress] = 3
	e.run()
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE note LIKE '%(Vừa hết hàng)'`); n != 0 {
		t.Errorf("có hàng lại mà %d việc còn ghi hết hàng", n)
	}

	// Khách đầu tiên mua: việc đóng. Khách cuối chưa tới lượt cũng mua. Còn 2 cái, đang báo 2 người: không thêm ai.
	e.now = e.now.Add(time.Hour)
	e.item(e.order(all[0].Customer.ID, "confirmed", e.now.Add(-time.Minute)), dress, 1, "Đầm")
	e.item(e.order(all[9].Customer.ID, "confirmed", e.now.Add(-time.Minute)), dress, 1, "Đầm")
	e.stock[dress] = 2
	e.run()
	if got := e.statuses(); got[conversation.CareWaitBought] != 2 || got[conversation.CareWaitArrived] != 2 || got[conversation.CareWaitWaiting] != 6 {
		t.Errorf("sau khi hai khách mua: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE close_reason = 'bought'`); n != 1 {
		t.Errorf("đóng %d việc vì đã mua, muốn 1", n)
	}
	// Báo xong một khách: khách tiếp theo tới lượt.
	e.staff.ExecSQL(t, e.tenant, `UPDATE conversation.care_tasks SET status = 'done', closed_at = $2
		WHERE id = (SELECT task_id FROM conversation.care_waits WHERE id = $1)`, all[1].ID, e.now)
	if n := e.run(); n.Added != 1 {
		t.Errorf("báo xong một khách, thêm %d việc, muốn 1", n.Added)
	}
	if got := e.statuses(); got[conversation.CareWaitTold] != 1 || got[conversation.CareWaitArrived] != 2 {
		t.Errorf("sau khi báo một khách: %v", got)
	}
}

// Khách bật Không liên hệ trước khi được báo: việc đóng, không ghi đã báo; tắt cờ thì được báo lại, vẫn trước người hỏi sau.
func TestCareWaits_ReleaseClosed(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	dress := e.variant("DAM", "S")
	first := e.mustWait(e.newCustomer(0), dress)
	e.now = e.now.Add(time.Minute)
	e.mustWait(e.newCustomer(1), dress)
	flag := func(on bool) {
		e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET do_not_contact = $2 WHERE id = $1`, first.Customer.ID, on)
	}
	e.run()
	e.stock[dress] = 1
	e.run()
	e.stock[dress] = 0
	flag(true)
	e.run()
	if s := e.statuses(); s[conversation.CareWaitTold] != 0 || s[conversation.CareWaitWaiting] != 2 {
		t.Errorf("việc đóng khi chưa báo: %v", s)
	}
	flag(false)
	e.stock[dress] = 1
	e.run()
	list, _ := e.waits(conversation.CareWaitFilter{Status: conversation.CareWaitArrived})
	if len(list) != 1 || list[0].ID != first.ID {
		t.Errorf("liên hệ được lại thì báo trước: %+v", list)
	}
}

// Ghi chờ: trùng món (kể cả hồ sơ đã gộp) thì báo trùng; khách không muốn liên hệ thì không ghi. Bỏ chờ: đóng việc báo, mất
// khỏi danh sách; đã mua thì không bỏ được. Tìm theo tên khách, theo món không dấu; phân trang không trùng, không sót.
func TestCareWaits_CreateCancelList(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	dress, shirt := e.variant("DAM", "S"), e.variant("AO", "M")
	w := e.mustWait(e.kb, dress)
	if w.Customer.ID != e.ka || w.Status != conversation.CareWaitWaiting {
		t.Errorf("ghi cho hồ sơ gốc: %+v", w)
	}
	if _, err := e.wait(e.ka, dress); !errors.Is(err, conversation.ErrCareWaitExists) {
		t.Errorf("ghi trùng: %v", err)
	}
	other := e.newCustomer(1)
	e.now = e.now.Add(time.Minute)
	e.mustWait(other, dress)
	e.now = e.now.Add(time.Minute)
	e.mustWait(other, shirt)

	first, next := e.waits(conversation.CareWaitFilter{Limit: 2})
	rest, end := e.waits(conversation.CareWaitFilter{Limit: 2, Cursor: next})
	if len(first) != 2 || len(rest) != 1 || next == "" || end != "" || rest[0].VariantID != shirt {
		t.Errorf("phân trang: %d + %d, %q %q", len(first), len(rest), next, end)
	}
	for q, want := range map[string]int{"khach 01": 2, "dam lua": 3, "lụa DEN": 3, "%%": 0} {
		if list, _ := e.waits(conversation.CareWaitFilter{Q: q}); len(list) != want {
			t.Errorf("tìm %q ra %d, muốn %d", q, len(list), want)
		}
	}

	cancel := func(id uuid.UUID) error {
		return e.tx(func(tx pgx.Tx) error { return e.w.CancelWait(t.Context(), tx, e.sale, id, "", e.now) })
	}
	e.stock[dress] = 5
	e.run()
	if err := cancel(w.ID); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM conversation.care_tasks WHERE close_reason = 'wait_cancelled'`); n != 1 {
		t.Errorf("bỏ chờ đóng %d việc, muốn 1", n)
	}
	if err := cancel(w.ID); !errors.Is(err, conversation.ErrCareNotFound) {
		t.Errorf("bỏ lần hai: %v", err)
	}
	e.now = e.now.Add(time.Hour)
	e.item(e.order(other, "confirmed", e.now.Add(-time.Minute)), shirt, 1, "Áo")
	e.run()
	if err := cancel(rest[0].ID); !errors.Is(err, conversation.ErrCareTaskDone) {
		t.Errorf("bỏ khi đã mua: %v", err)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET do_not_contact = true WHERE id = $1`, e.ka)
	if _, err := e.wait(e.ka, shirt); !errors.Is(err, conversation.ErrCareDoNotContact) {
		t.Errorf("khách không muốn liên hệ: %v", err)
	}
}

// Kịch bản VIP: nhóm VIP đang tắt thì bật cũng chưa sinh; bật nhóm thì khách có nhãn, đủ ngày chưa mua, được một việc, và
// kịch bản Kéo khách quay lại không sinh thêm việc cho khách đó.
func TestCareRun_VIP(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	e.staff.ExecSQL(t, e.tenant, `SELECT customer.seed_care_groups()`)
	e.run()
	enable := func(key string, days int) {
		e.mustTx(func(tx pgx.Tx) error {
			_, err := conversation.UpdateCareRule(t.Context(), tx, nil, e.sale, key, conversation.CareRuleInput{Enabled: true, Days: days}, e.now)
			return err //nolint:wrapcheck // test
		})
	}
	enable("vip", 60)
	enable("winback", 45)
	groupOff := func() bool {
		var off bool
		e.mustTx(func(tx pgx.Tx) error {
			rules, err := conversation.ListCareRules(t.Context(), tx)
			i := slices.IndexFunc(rules.Items, func(r conversation.CareRule) bool { return r.Key == "vip" })
			off = i >= 0 && rules.Items[i].GroupOff
			return err //nolint:wrapcheck // test
		})
		return off
	}
	e.now = e.now.Add(time.Hour)
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET delivered_count = 3, first_purchase_at = $2, last_purchase_at = $2
		WHERE id = $1`, e.ka, e.now)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO customer.customer_tag_links (tenant_id, customer_id, tag_id, source)
		SELECT tenant_id, $1, tag_id, 'rule' FROM customer.customer_tag_rules WHERE care_key = 'vip'`, e.ka)
	if !groupOff() {
		t.Error("nhóm VIP tắt mà kịch bản không báo")
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customer_tag_rules SET enabled = true WHERE care_key = 'vip'`)
	if groupOff() {
		t.Error("nhóm VIP bật mà kịch bản còn báo tắt")
	}
	e.now = e.now.AddDate(0, 0, 46)
	if n := e.run(); n.Added != 0 {
		t.Errorf("khách VIP nhận %d việc của Kéo khách quay lại", n.Added)
	}
	e.now = e.now.AddDate(0, 0, 15)
	if n := e.run(); n.Added != 1 {
		t.Errorf("sinh %d việc, muốn 1", n.Added)
	}
	e.wantKinds("đủ ngày", "vip")
}

// Báo cáo: đúng hạn, gặp được, khách chưa hài lòng theo mẫu (một khách nhiều lần tính một), mua lại trong 30 ngày bỏ đơn
// hoàn; danh sách khớp số; kỳ không có việc thì mọi số là 0.
func TestCareReport(t *testing.T) {
	t.Parallel()
	e := newCareEnv(t)
	goods := func(_ context.Context, _ pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]conversation.CareGoods, error) {
		return map[uuid.UUID]conversation.CareGoods{ids[0]: {Product: "Đầm lụa", Size: "S"}}, nil
	}
	report := func() conversation.CareReport {
		var r conversation.CareReport
		e.mustTx(func(tx pgx.Tx) error {
			var err error
			r, err = conversation.GetCareReport(t.Context(), tx, 30, goods, e.now)
			return err //nolint:wrapcheck // test
		})
		return r
	}
	rows := func(metric, key string) []conversation.CareReportRow {
		var out []conversation.CareReportRow
		e.mustTx(func(tx pgx.Tx) error {
			var err error
			out, err = conversation.ListCareReportRows(t.Context(), tx, 30, metric, key, goods, e.now)
			return err //nolint:wrapcheck // test
		})
		return out
	}
	if r := report(); r.Total != 0 || r.OnTime.Of != 0 || len(r.Unhappy) != 0 || len(r.Rebuy) != 0 {
		t.Errorf("kỳ trống: %+v", r)
	}

	dress := e.variant("DAM", "S")
	order := e.order(e.ka, "delivered", e.now.AddDate(0, 0, -5))
	e.item(order, dress, 1, "Đầm lụa - Đen / S")
	ask := e.add("ask")
	e.mustRecord(&ask.ID, conversation.CareResultInput{Contact: "reached", ReasonID: "hai-long"})
	for range 2 { // cùng khách, cùng món, hai lần chưa hài lòng
		e.now = e.now.Add(time.Minute)
		e.mustRecord(nil, conversation.CareResultInput{Contact: "reached", ReasonID: "hang-loi"})
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE conversation.care_results SET order_id = $1 WHERE happy = false`, order)
	e.order(e.ka, "returned", e.now.AddDate(0, 0, 1))
	e.now = e.now.AddDate(0, 0, 4) // việc xử lý không hài lòng quá hạn
	r := report()
	if r.Total != 2 || r.OnTime.Count != 1 || r.OnTime.Of != 2 || r.Reached.Count != 1 || r.Reached.Of != 1 {
		t.Errorf("số việc: %+v", r)
	}
	if len(r.Unhappy) != 1 || r.Unhappy[0].Product != "Đầm lụa" || r.Unhappy[0].Customers != 1 ||
		len(r.Unhappy[0].Sizes) != 1 || r.Unhappy[0].Sizes[0].N != 1 || len(r.Unhappy[0].Reasons) != 1 {
		t.Errorf("khách chưa hài lòng: %+v", r.Unhappy)
	}
	if len(r.Rebuy) != 1 || r.Rebuy[0].Count != 0 || r.Rebuy[0].Of != 1 {
		t.Errorf("đơn hoàn vẫn tính mua lại: %+v", r.Rebuy)
	}
	e.order(e.ka, "confirmed", e.now.Add(-time.Hour))
	if r = report(); r.Rebuy[0].Count != 1 {
		t.Errorf("mua lại: %+v", r.Rebuy)
	}
	if got := rows("rebuy", "ask"); len(got) != 1 || got[0].RebuyDays == nil || got[0].Customer.ID != e.ka {
		t.Errorf("danh sách mua lại: %+v", got)
	}
	if got := rows("unhappy", "Đầm lụa"); len(got) != 1 || got[0].ReasonName == "" {
		t.Errorf("danh sách chưa hài lòng: %+v", got)
	}
	if got := rows("late", ""); len(got) != 1 || got[0].Done || got[0].LateDays == nil || *got[0].LateDays < 1 {
		t.Errorf("danh sách trễ: %+v", got)
	}
	if got := rows("total", ""); len(got) != 2 {
		t.Errorf("danh sách việc: %+v", got)
	}
}
