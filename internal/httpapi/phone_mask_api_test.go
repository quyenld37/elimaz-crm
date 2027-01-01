package httpapi

import (
	"cmp"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/convtest"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/livetest"
)

// Che SĐT khách qua API với dữ liệu thật (PR PQ-6; docs/plan/ky-thuat/phan-quyen-may-chu.md).

// phoneBlind có mọi quyền trừ customer.phone.read; người đối chiếu là viewSeller, có mọi quyền.
const phoneBlind = "khong-xem-sdt@elimaz.test"

const (
	oldWardAddr = `{"name":"Chị Lan","line":"9 Hai Bà Trưng","provinceCode":"01","wardCode":"00160","oldWardCode":"00166"}`
	oldWardSeen = "+84901234567|9 Hai Bà Trưng|Phường Dịch Vọng|Quận Cầu Giấy|Thành phố Hà Nội" // savedAddr sau khi sửa bằng oldWardAddr
	noPhoneAddr = `{"name":"Chị Lan","line":"12 Lê Lợi","provinceCode":"T01","wardCode":"T01001"}`
	chatPhone   = "907654321" // khách của hội thoại; mọi dữ liệu khác mang 901234567
)

func newPhoneEnv(t *testing.T) *orderViewEnv {
	t.Helper()
	e := newOrderViewEnv(t)
	e.grantUser(phoneBlind, allBut(permPhoneRead)...)
	return e
}

func (e *orderViewEnv) ok(name, email, method, path, body string, status int) map[string]any {
	e.t.Helper()
	return mustOK(e.t, name, e.as(email, method, path, body), status)
}

// phoneRead là một lần đọc: full phải có trong thân của người đủ quyền và không có trong thân của người thiếu quyền;
// masked thì ngược lại.
type phoneRead struct{ path, full, masked string }

// phoneSeed tạo dữ liệu có SĐT cho mọi route đọc; trả lần đọc theo operationId và mã đối tượng theo tiền tố đường dẫn.
func (e *orderViewEnv) phoneSeed() (map[string]phoneRead, map[string]string) {
	t := e.t
	t.Helper()
	ids := e.refSeed()
	custs := e.seedPhoneCustomers()
	first := e.order(viewSeller)
	e.order(viewSeller)
	e.detectDuplicates(first)
	gone := e.order(viewSeller)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(),
		cancel_reason = 'deleted', deleted_at = now(), deleted_label = 'confirmed' WHERE id = $1`, gone)

	page := e.staff.ChannelAccount(t, e.shop.Tenant, "fakechat", "page-che-sdt", "Page thử")
	conv := convtest.Conversation(t, e.staff, e.shop.Tenant, page, "psid-che-sdt")
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, scope, value,
		value_reversed, source) SELECT tenant_id, customer_id, 'phone', '', '+84907654321', '12345670948', 'staff'
		FROM conversation.conversations WHERE id = $1`, conv)
	session := livetest.LiveSession(t, e.staff, e.shop.Tenant, page, "lv-che-sdt", time.Now())
	comment := livetest.LiveComment(t, e.staff, e.shop.Tenant, page, livetest.Customer(t, e.staff, e.shop.Tenant, "Mai"),
		"lv-che-sdt", "u-mai", "cm-mai", "lấy 1 cái, sđt 0901 234 567", time.Now()).ID

	coupon := e.ok("tạo mã", viewSeller, http.MethodPost, "/api/v1/coupons",
		`{"code":"GANSDT","name":"Gắn SĐT","discountKind":"fixed","value":10000,"boundPhone":"0901234567","validFrom":"2026-12-01T00:00:00Z","validTo":"2026-12-02T00:00:00Z"}`,
		http.StatusCreated)
	task := e.ok("việc chăm sóc", viewSeller, http.MethodPost, "/api/v1/care/tasks",
		fmt.Sprintf(`{"customerId":%q,"kind":"ask","dueDay":%q}`, custs[0], time.Now().AddDate(0, 0, 2).Format(time.DateOnly)), http.StatusCreated)
	e.ok("lần chăm sóc", viewSeller, http.MethodPost, "/api/v1/care/results",
		fmt.Sprintf(`{"customerId":%q,"contact":"no_answer","method":"call"}`, custs[0]), http.StatusCreated)
	e.ok("chờ hàng", viewSeller, http.MethodPost, "/api/v1/care/waits", fmt.Sprintf(`{"customerId":%q,"variantId":%q}`, custs[0], e.v), http.StatusCreated)
	done := e.ok("việc cho báo cáo", viewSeller, http.MethodPost, "/api/v1/care/tasks",
		fmt.Sprintf(`{"customerId":%q,"kind":"sell","dueDay":%q}`, custs[0], time.Now().AddDate(0, 0, 2).Format(time.DateOnly)), http.StatusCreated)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE conversation.care_tasks SET status = 'done', closed_at = now() - interval '1 minute' WHERE id = $1`, done["id"])
	order := func(id uuid.UUID) string { return "/api/v1/orders/" + id.String() }
	e.posReturn(e.v, "0901234567")
	const full, masked, boundFull, boundMasked = "901234567", `"******4567"`, "0901 *** 567", `"******567"`
	return map[string]phoneRead{
		"listOrders":                  {"/api/v1/orders", full, masked},
		"listPosSales":                {posSalesPath, full, masked},
		"listPosReturns":              {posReturnsPath, full, masked},
		"getPosSale":                  {posSalesPath + "/" + e.posSale(e.v, "0901234567"), full, masked},
		"getOrder":                    {order(ids[refOrder]), full, masked},
		"listDeletedOrders":           {"/api/v1/deleted-orders", full, masked},
		"checkOrderDuplicates":        {"/api/v1/order-duplicate-check?phone=0901234567&variantIds=" + e.v.String(), full, masked},
		"listOrderDuplicates":         {"/api/v1/order-duplicates", full, masked},
		"listReturns":                 {"/api/v1/returns", full, masked},
		"getReturn":                   {"/api/v1/returns/" + ids[refReturn].String(), full, masked},
		"listCustomers":               {"/api/v1/customers", full, masked},
		"getCustomer":                 {"/api/v1/customers/" + custs[0], full, masked},
		"listCustomerMergeCandidates": {"/api/v1/customers/" + custs[1] + "/merge-candidates", full, masked},
		"listBirthdayTodo":            {bdTodoPath, full, masked},
		"listBirthdayCustomers":       {bdCustomersPath, full, masked},
		"listFeedback":                {feedbackPath, full, masked},
		"listCoupons":                 {"/api/v1/coupons", boundFull, boundMasked},
		"getCoupon":                   {"/api/v1/coupons/" + fmt.Sprint(coupon["id"]), boundFull, boundMasked},
		"getConversationCustomerCard": {"/api/v1/conversations/" + conv.String() + "/customer-card", chatPhone, `"******4321"`},
		"listCareTasks":               {"/api/v1/care/tasks", full, masked},
		"getCareTask":                 {"/api/v1/care/tasks/" + fmt.Sprint(task["id"]), full, masked},
		"listCareHistory":             {"/api/v1/care/history", full, masked},
		"listCareWaits":               {"/api/v1/care/waits", full, masked},
		"listCareReportRows":          {"/api/v1/care/report/rows?days=7&metric=total", full, masked},
		"getCareProfile":              {"/api/v1/customers/" + custs[0] + "/care", full, masked},
		"getLiveCommentContext":       {"/api/v1/live-comments/" + comment.String() + "/context", full, masked},
		"listInvoices":                {"/api/v1/invoice/invoices", full, masked},
		"getInvoice":                  {"/api/v1/invoice/invoices/" + ids[refInvoice].String(), full, masked},
		"getOrderInvoiceBuyer":        {order(ids[refOrder]) + "/invoice-buyer", full, masked},
	}, map[string]string{
		"orders": ids[refOrder].String(), "returns": ids[refReturn].String(), "shipments": ids[refShipment].String(),
		"callback-tasks": ids[refShipWork].String(), "order-requests": ids[refRequest].String(), "customers": custs[0],
		"conversations": conv.String(), "live-sessions": session.String(), "affiliate-attributions": ids[refOrder].String(),
		"channels": page.String(),
	}
}

// seedPhoneCustomers tạo khách thứ nhất có SĐT, quà sinh nhật và góp ý; khách thứ hai chỉ có địa chỉ mang SĐT đó.
func (e *orderViewEnv) seedPhoneCustomers() [2]string {
	t := e.t
	t.Helper()
	w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	system := customer.Actor{Type: customer.ActorService}
	birthday := time.Now().AddDate(0, 0, 3)
	var out [2]string
	if err := tenancy.WithTenant(t.Context(), e.staff.App, e.shop.Tenant, func(tx pgx.Tx) error {
		if _, _, err := w.RegisterBirthday(t.Context(), tx, customer.BirthdayInput{
			Phone: "0901234567", FullName: "Khách Sinh Nhật", Day: birthday.Day(), Month: int(birthday.Month()), Zalo: true,
		}, system, time.Now().Add(-60*24*time.Hour)); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := w.SubmitFeedback(t.Context(), tx, customer.FeedbackInput{Topic: "product", Body: "Áo đẹp", Contact: "0901234567"}, system, time.Now())
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE customer.customers SET delivered_count = 1`)
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT customer_id::text FROM customer.customer_identities WHERE value = '+84901234567'`).Scan(&out[0])
	})
	e.ok("cài đặt quà", viewSeller, http.MethodPut, bdSettingsPath, fmt.Sprintf(bdSettingsBody, 1), http.StatusOK)
	e.ok("phát quà", viewSeller, http.MethodPost, bdRunsPath, "", http.StatusOK)
	other := e.ok("khách thứ hai", viewSeller, http.MethodPost, "/api/v1/customers", `{"fullName":"Khách Địa Chỉ"}`, http.StatusCreated)
	out[1] = fmt.Sprint(other["id"])
	e.ok("địa chỉ", viewSeller, http.MethodPost, "/api/v1/customers/"+out[1]+"/addresses", `{"address":`+fullAddr+`}`, http.StatusCreated)
	return out
}

// Mọi route đọc của nhân viên có trường SĐT (theo hợp đồng): người đủ quyền thấy đủ số, người thiếu quyền chỉ thấy 4 số
// cuối, đều phải trả 200. Route mới có trường SĐT mà không có ở phoneSeed hay phoneUnseeded thì đỏ. Route đọc còn lại, gọi bằng đối tượng có
// thật, không được có số nào trong thân, dù tên trường là gì.
func TestPhoneMask_EveryReadRoute(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	reads, ids := e.phoneSeed()
	contract, exempt, unseeded := readOrderContract(t), phoneExempt(), phoneUnseeded()
	for _, rt := range Routes {
		if rt.Auth != authAccess || rt.Method != http.MethodGet || exempt[rt.OperationID] != "" {
			continue
		}
		read, seeded := reads[rt.OperationID]
		delete(reads, rt.OperationID)
		returns, reason := contract.returnsPhone(t, rt), unseeded[rt.OperationID]
		if returns != (seeded || reason != "") || (seeded && reason != "") {
			t.Errorf("%s: hợp đồng trả SĐT %v, có dữ liệu thử %v, lý do không thử %q", rt.OperationID, returns, seeded, reason)
			continue
		}
		if seeded {
			e.checkMasked(rt.OperationID, read)
		} else {
			e.checkNoPhone(rt, ids)
		}
	}
	for op := range reads {
		t.Errorf("phoneSeed có %s mà không có route đọc đó", op)
	}
}

// checkMasked: người đủ quyền thấy read.full, người thiếu quyền thấy read.masked, đều 200.
func (e *orderViewEnv) checkMasked(op string, read phoneRead) {
	t := e.t
	t.Helper()
	if rec := e.as(viewSeller, http.MethodGet, read.path, ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), read.full) {
		t.Errorf("%s: người đủ quyền không thấy %s, phép thử không chứng minh gì: HTTP %d %s", op, read.full, rec.Code, rec.Body)
	}
	rec := e.as(phoneBlind, http.MethodGet, read.path, "")
	if body := rec.Body.String(); rec.Code != http.StatusOK || strings.Contains(body, read.full) || !strings.Contains(body, read.masked) {
		t.Errorf("%s: người thiếu quyền phải thấy %s, không thấy %s: HTTP %d %s", op, read.masked, read.full, rec.Code, body)
	}
}

// checkNoPhone gọi rt, route không có trường SĐT, bằng đối tượng ids theo tiền tố đường dẫn: thân không được có số nào.
func (e *orderViewEnv) checkNoPhone(rt Route, ids map[string]string) {
	t := e.t
	t.Helper()
	path := strings.TrimPrefix(rt.Pattern, "GET ")
	path = pathParamRe.ReplaceAllLiteralString(path, cmp.Or(ids[strings.Split(path, "/")[3]], uuid.NewString()))
	rec := e.as(phoneBlind, http.MethodGet, path, "")
	if passwordOnly(rt.OperationID) { // môi trường này đăng nhập kiểu access: đường không có
		expect(t, rt.OperationID, rec, http.StatusNotFound, codeNotFound)
		return
	}
	if body := rec.Body.String(); rec.Code == http.StatusTooManyRequests || strings.Contains(body, "901234567") || strings.Contains(body, chatPhone) {
		t.Errorf("%s: HTTP %d, thân có SĐT đủ số: %s", rt.OperationID, rec.Code, body)
	}
	if rec.Code != http.StatusOK {
		t.Logf("%s: chưa soi được thân thành công, HTTP %d", rt.OperationID, rec.Code)
	}
}

// returnsPhone: câu trả lời của rt trong hợp đồng có trường SĐT.
func (c orderContract) returnsPhone(t *testing.T, rt Route) bool {
	t.Helper()
	responses, _ := c.operation(t, rt)["responses"].(map[string]any)
	fields := map[string]bool{}
	for status, r := range responses {
		if status != "default" {
			c.phoneFields(r, map[string]bool{}, fields)
		}
	}
	return len(fields) > 0
}

// SĐT ở tài khoản của chính mình không phải SĐT khách: thiếu customer.phone.read vẫn đọc và sửa thấy đủ số.
func TestPhoneMask_OwnAccount(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	mustOK(t, "tạo kế toán", e.call(http.MethodPost, usersURL, accountBody("hoa.toan", map[string]any{"roleKey": "accounting"}), owner), http.StatusCreated)
	session, _ := e.signIn("hoa.toan", newPassword)
	me := e.call(http.MethodGet, "/api/v1/me", "", session)
	if mustOK(t, "getMe", me, http.StatusOK); strings.Contains(me.Body.String(), string(permPhoneRead)) {
		t.Fatalf("nhóm kế toán có sẵn %s, phép thử không chứng minh gì", permPhoneRead)
	}
	put := e.call(http.MethodPut, accountURL, `{"displayName":"Hoa","email":"","phone":"0901234567"}`, session)
	for name, m := range map[string]map[string]any{
		"sửa": mustOK(t, "updateMyAccount", put, http.StatusOK),
		"đọc": mustOK(t, "getMyAccount", e.call(http.MethodGet, accountURL, "", session), http.StatusOK),
	} {
		if m["phone"] != "+84901234567" {
			t.Errorf("%s tài khoản của mình: SĐT %v", name, m["phone"])
		}
	}
}

// In phiếu lấy số từ API đơn, không ngoại lệ: người in chỉ có 4 số cuối trừ khi có customer.phone.read.
func TestPhoneMask_PrintData(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	path := "/api/v1/orders/" + e.order(viewSeller).String()
	e.grantUser("in-che@elimaz.test", "order.read", "fulfillment.print")
	e.grantUser("in-du@elimaz.test", "order.read", "fulfillment.print", string(permPhoneRead))
	for email, want := range map[string]string{"in-che@elimaz.test": "******4567", "in-du@elimaz.test": "+84901234567"} {
		addr, _ := e.ok("đọc đơn để in", email, http.MethodGet, path, "", http.StatusOK)["shipAddress"].(map[string]any)
		if addr["phone"] != want {
			t.Errorf("%s: SĐT %v, muốn %s", email, addr["phone"], want)
		}
	}
}

// Kết quả đã lưu theo Idempotency-Key luôn che theo quyền lúc trả: mất quyền thì gửi lại không còn thấy số, được cấp lại
// thì thấy đủ.
func TestPhoneMask_Replay(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	send := func() string {
		rec := serveAs(e.srv, e.shipAPIEnv.keys, http.MethodPost, "/api/v1/orders", phoneBlind, "gui-lai", orderBody(0, line(e.v, 1)))
		addr, _ := mustOK(t, "tạo đơn", rec, http.StatusCreated)["shipAddress"].(map[string]any)
		return fmt.Sprint(addr["phone"])
	}
	set := func(change string) {
		e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE identity.staff_access SET own_permissions = `+change+`(own_permissions, 'customer.phone.read')
			WHERE user_id = (SELECT id FROM identity.users WHERE email = $1)`, phoneBlind)
	}
	got := []string{send()}
	set("array_append")
	got = append(got, send())
	set("array_remove")
	got = append(got, send())
	if !slices.Equal(got, []string{"******4567", "+84901234567", "******4567"}) {
		t.Errorf("SĐT ở ba lần trả: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 1 {
		t.Errorf("%d đơn, muốn 1", n)
	}
}

// Danh sách khách sinh nhật, tệp CSV: người thiếu quyền chỉ có 4 số cuối và không dò dần được số.
func TestPhoneMask_Birthdays(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	e.seedPhoneCustomers()
	for q, want := range map[string][2]int{"0901234567": {1, 1}, "4567": {1, 1}, "34567": {1, 0}, "234": {1, 0}, "khách sinh": {1, 1}} {
		for i, email := range []string{viewSeller, phoneBlind} {
			if n := len(e.ids(email, bdCustomersPath+"?q="+url.QueryEscape(q))); n != want[i] {
				t.Errorf("%s tìm %q: %d khách, muốn %d", email, q, n, want[i])
			}
		}
	}
	for email, want := range map[string]string{viewSeller: "+84901234567", phoneBlind: "******4567"} {
		csv := fmt.Sprint(e.ok("xuất", email, http.MethodPost, bdExportPath, `{"state":"all"}`, http.StatusOK)["csv"])
		if !strings.Contains(csv, want) || email == phoneBlind && strings.Contains(csv, "901234567") {
			t.Errorf("%s: tệp %s, muốn có %s", email, csv, want)
		}
	}
	if x := e.ok("dò qua tệp", phoneBlind, http.MethodPost, bdExportPath, `{"state":"all","q":"34567"}`, http.StatusOK); x["rows"] != float64(0) {
		t.Errorf("tìm một phần số khi xuất: %v dòng, muốn 0", x["rows"])
	}
}

func (e *orderViewEnv) shipPhone(id any) string {
	e.t.Helper()
	var p string
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT ship_phone FROM ord.orders WHERE id = $1`, id).Scan(&p)
	})
	return p
}

// Số đang che không bao giờ ghi đè số thật: gửi số có dấu * → 422 phone_masked, dữ liệu giữ nguyên; không gửi phone thì
// phần khác được sửa, số cũ còn nguyên. Áp cho sửa đơn và sửa địa chỉ khách.
func TestMaskedPhone_NotSaved(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	id := e.order(viewSeller)
	path := "/api/v1/orders/" + id.String()
	o := e.ok("đọc đơn", phoneBlind, http.MethodGet, path, "", http.StatusOK)
	body := func(addr string) string { return fmt.Sprintf(`{"version":%v,"shipAddress":%s}`, o["version"], addr) }
	starred := strings.Replace(fullAddr, "0901234567", "******4567", 1)
	expect(t, "sửa đơn bằng số che", e.as(phoneBlind, http.MethodPatch, path, body(starred)), http.StatusUnprocessableEntity, "phone_masked")
	e.ok("sửa đơn không gửi số", phoneBlind, http.MethodPatch, path, body(oldWardAddr), http.StatusOK)
	o = e.ok("đọc lại đơn", viewSeller, http.MethodGet, path, "", http.StatusOK)
	if got := savedAddr(o["shipAddress"]); got != oldWardSeen {
		t.Errorf("sau khi sửa đơn: %s", got)
	}

	cust := e.ok("khách", viewSeller, http.MethodPost, "/api/v1/customers", `{"fullName":"Chị Lan","address":`+fullAddr+`}`, http.StatusCreated)
	addrs, _ := cust["addresses"].([]any)
	if len(addrs) != 1 {
		t.Fatalf("địa chỉ của khách: %v", cust)
	}
	addr, _ := addrs[0].(map[string]any)
	addrPath := fmt.Sprintf("/api/v1/customers/%s/addresses/%s", cust["id"], addr["id"])
	change := func(a string) string { return fmt.Sprintf(`{"version":%v,"address":%s}`, addr["version"], a) }
	expect(t, "sửa địa chỉ bằng số che", e.as(phoneBlind, http.MethodPatch, addrPath, change(starred)), http.StatusUnprocessableEntity, "phone_masked")
	e.ok("sửa địa chỉ không gửi số", phoneBlind, http.MethodPatch, addrPath, change(oldWardAddr), http.StatusOK)
	cust = e.ok("đọc lại khách", viewSeller, http.MethodGet, fmt.Sprintf("/api/v1/customers/%s", cust["id"]), "", http.StatusOK)
	addrs, _ = cust["addresses"].([]any)
	if len(addrs) != 1 {
		t.Fatalf("địa chỉ của khách sau khi sửa: %v", cust)
	}
	addr, _ = addrs[0].(map[string]any)
	if got := savedAddr(addr["address"]); got != oldWardSeen {
		t.Errorf("sau khi sửa địa chỉ khách: %s", got)
	}
}

// savedAddr là "SĐT|số nhà|xã cũ|quận cũ|tỉnh cũ" của địa chỉ addr trong câu trả lời.
func savedAddr(addr any) string {
	a, _ := addr.(map[string]any)
	return fmt.Sprintf("%v|%v|%s", a["phone"], a["line"], oldAreaOf(addr))
}

// noPhoneOrder là thân tạo đơn cho khách cust không gửi SĐT người nhận; extra là các trường thêm.
func (e *orderViewEnv) noPhoneOrder(cust any, extra string) string {
	return withFields(fmt.Sprintf(`{"customerId":"%v","intent":"confirmed","items":[%s],"shipAddress":%s,"shippingFee":0}`,
		cust, m2Line(e.v, 1, 0), noPhoneAddr), extra)
}

// sourceOrder tạo đơn có SĐT người nhận phone cho khách mới; trả mã đơn, mã khách.
func (e *orderViewEnv) sourceOrder(phone string) (id, cust any) {
	e.t.Helper()
	o := e.ok("đơn nguồn", viewSeller, http.MethodPost, "/api/v1/orders",
		m2Body("confirmed", strings.Replace(fullAddr, "0901234567", phone, 1), 0, m2Line(e.v, 1, 0)), http.StatusCreated)
	return o["id"], o["customerId"]
}

// Không gửi SĐT: lấy người nhận của đơn được chỉ, dù khác SĐT của khách; đơn sao chép đứng trước khi vẫn là khách đó;
// đổi khách thì bỏ qua số của đơn sao chép. Trả lời vẫn che, số lưu trong đơn là số đủ.
func TestCreateOrder_PhoneFromOrder(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	a, cust := e.sourceOrder("0912000111")
	b := e.ok("đơn thứ hai", viewSeller, http.MethodPost, "/api/v1/orders", fmt.Sprintf(
		`{"customerId":"%v","intent":"confirmed","items":[%s],"shipAddress":%s,"shippingFee":0}`, cust, m2Line(e.v, 1, 0),
		strings.Replace(fullAddr, "0901234567", "0912000222", 1)), http.StatusCreated)["id"]
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, scope, value,
		value_reversed, source) SELECT tenant_id, id, 'phone', '', '+84912000333', '33300021948', 'staff' FROM customer.customers WHERE id = $1`, cust)
	other := e.ok("khách khác", viewSeller, http.MethodPost, "/api/v1/customers", `{"fullName":"Khách Khác","phone":"0912000444"}`, http.StatusCreated)["id"]
	for name, c := range map[string]struct {
		cust        any
		extra, want string
	}{
		"từ đơn thứ nhất":          {cust, fmt.Sprintf(`"phoneFromOrderId":"%v"`, a), "+84912000111"},
		"từ đơn thứ hai":           {cust, fmt.Sprintf(`"phoneFromOrderId":"%v"`, b), "+84912000222"},
		"sao chép":                 {cust, fmt.Sprintf(`"copiedFromOrderId":"%v"`, a), "+84912000111"},
		"sao chép đứng trước":      {cust, fmt.Sprintf(`"copiedFromOrderId":"%v","phoneFromOrderId":"%v"`, a, b), "+84912000111"},
		"sao chép sang khách khác": {other, fmt.Sprintf(`"copiedFromOrderId":"%v"`, a), "+84912000444"},
	} {
		o := e.ok(name, phoneBlind, http.MethodPost, "/api/v1/orders", e.noPhoneOrder(c.cust, c.extra), http.StatusCreated)
		if got := e.shipPhone(o["id"]); got != c.want {
			t.Errorf("%s: SĐT đơn %s, muốn %s", name, got, c.want)
		}
		if addr, _ := o["shipAddress"].(map[string]any); addr["phone"] != "******"+c.want[len(c.want)-4:] {
			t.Errorf("%s: trả lời có SĐT %v", name, addr["phone"])
		}
	}
}

// Không chỉ đơn nào: SĐT của khách, rồi địa chỉ thêm gần nhất, địa chỉ mặc định đứng trước; không có số nào, hay khách
// mới, thì 422 như thiếu SĐT.
func TestCreateOrder_PhoneFromCustomer(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	cust := e.ok("khách", viewSeller, http.MethodPost, "/api/v1/customers", `{"fullName":"Chị Lan"}`, http.StatusCreated)["id"]
	create := func() *orderReply { return e.orderReply(e.noPhoneOrder(cust, `"orderDiscount":0`)) }
	if r := create(); r.status != http.StatusUnprocessableEntity || r.code != "invalid_phone" {
		t.Errorf("khách không có số: %+v", r)
	}
	fresh := strings.Replace(e.noPhoneOrder(cust, `"orderDiscount":0`), fmt.Sprintf(`"customerId":"%v"`, cust), `"customer":{"fullName":"Khách mới"}`, 1)
	if r := e.orderReply(fresh); r.status != http.StatusUnprocessableEntity || r.code != "invalid_phone" {
		t.Errorf("khách mới không gõ số: %+v", r)
	}
	address := `INSERT INTO customer.customer_addresses (tenant_id, customer_id, recipient_name, phone, province_code, ward_code,
		street, is_default) SELECT tenant_id, id, 'Chị Lan', $2::text, 'T01', 'T01001', '8 Hai Bà Trưng', $3::boolean FROM customer.customers WHERE id = $1`
	for _, step := range []struct {
		name, sql, want string
		args            []any
	}{
		{"SĐT của khách", `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, scope, value, value_reversed, source)
			SELECT tenant_id, id, 'phone', '', '+84912000333', '33300021948', 'staff' FROM customer.customers WHERE id = $1`, "+84912000333", nil},
		{"địa chỉ mặc định", address, "+84912000444", []any{"+84912000444", true}},
		{"địa chỉ mặc định đứng trước địa chỉ mới hơn", address, "+84912000444", []any{"+84912000555", false}},
	} {
		e.staff.ExecSQL(t, e.shop.Tenant, step.sql, append([]any{cust}, step.args...)...)
		if r := create(); r.status != http.StatusCreated || e.shipPhone(r.id) != step.want {
			t.Errorf("%s: %+v", step.name, r)
		}
		// Đơn đầu tiên lưu địa chỉ của nó vào hồ sơ: bỏ đi để chỉ còn địa chỉ của từng bước.
		e.staff.ExecSQL(t, e.shop.Tenant, `DELETE FROM customer.customer_addresses WHERE customer_id = $1 AND phone = '+84912000333'`, cust)
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE customer.customer_addresses SET is_default = false WHERE customer_id = $1`, cust)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE customer.customer_addresses SET created_at = now() + interval '1 minute'
		WHERE customer_id = $1 AND phone = '+84912000555'`, cust)
	if r := create(); r.status != http.StatusCreated || e.shipPhone(r.id) != "+84912000555" {
		t.Errorf("địa chỉ thêm gần nhất: %+v", r)
	}
}

// orderReply là câu trả lời createOrder của phoneBlind: mã HTTP, mã đơn hay mã lỗi.
type orderReply struct {
	status   int
	id, code string
}

func (e *orderViewEnv) orderReply(body string) *orderReply {
	e.t.Helper()
	rec := e.as(phoneBlind, http.MethodPost, "/api/v1/orders", body)
	if rec.Code != http.StatusCreated {
		return &orderReply{status: rec.Code, code: decodeErr(e.t, rec).Error}
	}
	return &orderReply{status: rec.Code, id: fmt.Sprint(decodeJSON(e.t, rec)["id"])}
}

// Đơn lấy SĐT của khách khác, không có, đã xóa, ngoài phạm vi xem, hay không kèm customerId: cùng một thân lỗi, không
// tạo đơn; đơn gốc sao chép ngoài phạm vi cũng vậy.
func TestCreateOrder_PhoneFromOrderOtherCustomer(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	mine, cust := e.sourceOrder("0912000111")
	theirs, _ := e.sourceOrder("0912000222")
	gone := e.ok("đơn sẽ xóa", viewSeller, http.MethodPost, "/api/v1/orders", withFields(fmt.Sprintf(
		`{"customerId":"%v","intent":"confirmed","items":[%s],"shipAddress":%s,"shippingFee":0}`, cust, m2Line(e.v, 1, 0), fullAddr),
		`"orderDiscount":0`), http.StatusCreated)["id"]
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'deleted',
		deleted_at = now(), deleted_label = 'confirmed' WHERE id = $1`, gone)
	from := func(id any) string { return fmt.Sprintf(`"phoneFromOrderId":"%v"`, id) }
	orders := e.count(`SELECT count(*) FROM ord.orders`)
	refuse := func(name, body string) {
		t.Helper()
		rec := e.as(phoneBlind, http.MethodPost, "/api/v1/orders", body)
		expect(t, name, rec, http.StatusUnprocessableEntity, "source_order_not_found")
		if b := decodeJSON(t, rec); len(b) != 2 {
			t.Errorf("%s: thân lỗi có thêm trường: %v", name, b)
		}
	}
	refuse("của khách khác", e.noPhoneOrder(cust, from(theirs)))
	refuse("không có", e.noPhoneOrder(cust, from(uuid.New())))
	refuse("đã xóa", e.noPhoneOrder(cust, from(gone)))
	refuse("khách mới", strings.Replace(e.noPhoneOrder(cust, from(mine)), fmt.Sprintf(`"customerId":"%v"`, cust), `"customer":{"fullName":"Khách mới"}`, 1))
	e.limit(identity.ViewLimits{OwnOrders: true})
	refuse("ngoài phạm vi xem", e.noPhoneOrder(cust, from(mine)))
	refuse("sao chép ngoài phạm vi xem", e.noPhoneOrder(cust, fmt.Sprintf(`"copiedFromOrderId":"%v"`, mine)))
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != orders {
		t.Errorf("bị từ chối mà có đơn mới: %d → %d", orders, n)
	}
}
