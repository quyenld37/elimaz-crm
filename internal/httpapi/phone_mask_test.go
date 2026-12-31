package httpapi

import (
	"context"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// phoneCaller là nhân viên có đúng các quyền perms ở toàn shop.
func phoneCaller(perms ...identity.Permission) identity.AuthUser {
	var u identity.AuthUser
	for _, p := range perms {
		u.Grants = append(u.Grants, identity.Grant{Permission: p, Scope: identity.Scope{Type: identity.ScopeAll}})
	}
	return u
}

// gateCall gửi một yêu cầu của u qua phoneGate của route op tới handler giả trả reply; got là thân handler nhận được,
// rỗng khi cổng chặn.
func gateCall(t *testing.T, op string, u identity.AuthUser, r *http.Request, kind, reply string) (rec *httptest.ResponseRecorder, got string) {
	t.Helper()
	i := slices.IndexFunc(Routes, func(rt Route) bool { return rt.OperationID == op })
	if i < 0 {
		t.Fatalf("không có route %s", op)
	}
	h := phoneGate(Deps{}, Routes[i], http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		got = "đã tới handler " + string(b)
		w.Header().Set("Content-Type", kind)
		w.Header().Set("Content-Length", "1")
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, reply)
	}))
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, r.WithContext(context.WithValue(r.Context(), authUserKey{}, u)))
	return rec, got
}

func gateRequest(t *testing.T, method, target, body string) *http.Request {
	t.Helper()
	r := httptest.NewRequestWithContext(t.Context(), method, target, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	return r
}

func TestPhoneGate_MasksByFieldName(t *testing.T) {
	t.Parallel()
	const reply = `{"id":9007199254740993,"note":"gọi 0912345678 <b>","shipAddress":{"phone":"+84912345678","line":"0912345678"},
		"phones":["+84912345678","0123"],"hasPhone":true,"phone":null,"boundPhoneMasked":"0912 *** 678",
		"identities":[{"kind":"phone","value":"+84912345678"},{"kind":"zalo_uid","value":"0912345678"},{"kind":"email","value":"a@elimaz.test"}],
		"contact":"0912.345.678 hoặc a@elimaz.test"}`
	const masked = `{"id":9007199254740993,"note":"gọi 0912345678 <b>","shipAddress":{"phone":"******5678","line":"0912345678"},
		"phones":["******5678","******"],"hasPhone":true,"phone":null,"boundPhoneMasked":"******678",
		"identities":[{"kind":"phone","value":"******5678"},{"kind":"zalo_uid","value":"******5678"},{"kind":"email","value":"a@elimaz.test"}],
		"contact":"******5678 hoặc a@elimaz.test"}`
	call := func(op string, u identity.AuthUser, kind string) *httptest.ResponseRecorder {
		rec, _ := gateCall(t, op, u, gateRequest(t, http.MethodGet, "/", ""), kind, reply)
		if rec.Code != http.StatusCreated {
			t.Errorf("%s: mã %d, muốn giữ 201", op, rec.Code)
		}
		return rec
	}
	rec := call("getOrder", phoneCaller("order.read"), jsonContentType)
	if got := rec.Body.String(); got != masked {
		t.Errorf("thiếu quyền:\n%s\nmuốn\n%s", got, masked)
	}
	if rec.Header().Get("Content-Length") != "" {
		t.Error("còn Content-Length của thân chưa che")
	}
	for name, body := range map[string]string{
		"có quyền thì giữ nguyên từng byte":   call("getOrder", phoneCaller("order.read", permPhoneRead), jsonContentType).Body.String(),
		"route loại trừ thì không che":        call("listSuppliers", phoneCaller("inventory.read"), jsonContentType).Body.String(),
		"thân không phải JSON thì giữ nguyên": call("getOrder", phoneCaller("order.read"), "text/csv").Body.String(),
	} {
		if body != reply {
			t.Errorf("%s: %s", name, body)
		}
	}
}

// Che chỉ thay đúng giá trị SĐT, phần còn lại giữ nguyên từng byte.
func TestMaskJSON_KeepsBytes(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct{ raw, want string }{
		"không có SĐT": {
			"{ \"z\" : 1.0, \"a\":[1e2, 9007199254740993 ,true,null],\n\t\"note\":\"\\u0110\\/ <b> & 0912345678\", \"m\":{}, \"l\":[] }\n",
			"{ \"z\" : 1.0, \"a\":[1e2, 9007199254740993 ,true,null],\n\t\"note\":\"\\u0110\\/ <b> & 0912345678\", \"m\":{}, \"l\":[] }\n",
		},
		"thứ tự khóa, khoảng trắng, số lớn": {
			`{"z":123456789012345678901234567890, "phone" : "+84912345678" ,"a":-0.10}` + "\n",
			`{"z":123456789012345678901234567890, "phone" : "******5678" ,"a":-0.10}` + "\n",
		},
		"SĐT viết bằng ký tự thoát, sau chuỗi có ký tự thoát": {
			`{"note":"\"phone\":\"0912345678\" \\","phone":"\u002b8491234567\u0038","x":"\u00e9"}`,
			`{"note":"\"phone\":\"0912345678\" \\","phone":"******5678","x":"\u00e9"}`,
		},
		"tên khóa viết bằng ký tự thoát": {`{"\u0070hone":"0912345678"}`, `{"\u0070hone":"******5678"}`},
		"tên trường nằm trong giá trị":   {`{"a":"phone","b":"0912345678"}`, `{"a":"phone","b":"0912345678"}`},
		"khóa lặp thì che cả hai":        {`{"phone":"0912345678","phone":"0912345679"}`, `{"phone":"******5678","phone":"******5679"}`},
		"danh sách, đối tượng ở trường SĐT": {
			`{"phones":["0912345678",["0912345679"],7],"phone":{"b":"0912345670","a":null}}`,
			`{"phones":["******5678",["******5679"],7],"phone":{"b":"******5670","a":null}}`,
		},
		"value đứng trước kind, có SĐT lồng phía sau": {
			`[{"value":"0912345678","more":{"phone":"0912345679"},"kind":"phone"}]`,
			`[{"value":"******5678","more":{"phone":"******5679"},"kind":"phone"}]`,
		},
		"liên hệ có chữ khác": {`{"contact":"<Lan> 0912 345 678 & chồng"}`, `{"contact":"<Lan> ******5678 & chồng"}`},
		"giá trị đơn":         {` "0912345678" `, ` "0912345678" `},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			got, err := maskJSON([]byte(c.raw))
			if err != nil || string(got) != c.want {
				t.Errorf("được %s, lỗi %v\nmuốn %s", got, err, c.want)
			}
		})
	}
}

// Thân hỏng hay thừa dữ liệu thì không trả gì, lỗi không mang số.
func TestMaskJSON_Broken(t *testing.T) {
	t.Parallel()
	for _, raw := range []string{
		`{"phone":"0912345678"`, `{"phone":"0912345678"} {"phone":"0912345678"}`, `{"a":1}0912345678`, `{"phone":"0912345678",}`,
		`{"phone" "0912345678"}`, `["0912345678" 1]`, `{"phone":"0912345678`, ` `,
	} {
		if got, err := maskJSON([]byte(raw)); err == nil || got != nil || strings.Contains(err.Error(), "912345678") {
			t.Errorf("%s: được %s, lỗi %v", raw, got, err)
		}
	}
}

// Câu trả lời hỏng dạng JSON không được ra ngoài khi chưa che được.
func TestPhoneGate_BrokenJSON(t *testing.T) {
	t.Parallel()
	d := Deps{Logger: discardLogger(t)}
	h := phoneGate(d, Route{OperationID: "getOrder", Auth: authAccess}, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", jsonContentType)
		_, _ = io.WriteString(w, `{"phone":"+84912345678"`)
	}))
	rec := httptest.NewRecorder()
	r := gateRequest(t, http.MethodGet, "/", "")
	h.ServeHTTP(rec, r.WithContext(context.WithValue(r.Context(), authUserKey{}, phoneCaller("order.read"))))
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), "912345678") {
		t.Errorf("mã %d, thân %s", rec.Code, rec.Body)
	}
}

// Số có dấu * không bao giờ tới handler, kể cả của người được xem SĐT.
func TestMaskedPhone_Rejected(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		op, method, target, body string
		blocked                  bool
	}{
		"đơn mới":              {"createOrder", http.MethodPost, "/", `{"shipAddress":{"phone":"******5678"}}`, true},
		"khách mới của đơn":    {"createOrder", http.MethodPost, "/", `{"customer":{"phone":"******5678"}}`, true},
		"sửa đơn":              {"updateOrder", http.MethodPatch, "/", `{"shipAddress":{"phone":"******5678"}}`, true},
		"dấu * viết dạng mã":   {"updateOrder", http.MethodPatch, "/", `{"shipAddress":{"phone":"\u002A5678"}}`, true},
		"đơn thay thế":         {"createReturn", http.MethodPost, "/", `{"replacement":{"shipAddress":{"phone":"******5678"}}}`, true},
		"khách":                {"createCustomer", http.MethodPost, "/", `{"phone":"******5678"}`, true},
		"danh tính SĐT":        {"addCustomerIdentity", http.MethodPost, "/", `{"kind":"phone","value":"******5678"}`, true},
		"danh tính email":      {"addCustomerIdentity", http.MethodPost, "/", `{"kind":"email","value":"a*b@elimaz.test"}`, false},
		"thêm địa chỉ":         {"addCustomerAddress", http.MethodPost, "/", `{"address":{"phone":"******5678"}}`, true},
		"sửa địa chỉ":          {"updateCustomerAddress", http.MethodPatch, "/", `{"address":{"phone":"******5678"}}`, true},
		"đổi địa chỉ vận đơn":  {"requestAddressChange", http.MethodPost, "/", `{"address":{"phone":"******5678"}}`, true},
		"gọi lại đổi địa chỉ":  {"recordCallbackOutcome", http.MethodPost, "/", `{"newAddress":{"phone":"******5678"}}`, true},
		"mã của khách":         {"createCoupon", http.MethodPost, "/", `{"boundPhone":"******5678"}`, true},
		"lô mã của khách":      {"createCouponBatch", http.MethodPost, "/", `{"boundPhones":["0912345678","******5678"]}`, true},
		"tra đơn trùng":        {"checkOrderDuplicates", http.MethodGet, "/?phone=%2A%2A%2A%2A%2A%2A5678", "", true},
		"dấu * ở ghi chú":      {"createOrder", http.MethodPost, "/", `{"carrierNote":"*** gọi trước","shipAddress":{"phone":"0912345678"}}`, false},
		"SĐT của nhà cung cấp": {"createSupplier", http.MethodPost, "/", `{"phone":"******5678"}`, false},
		"thân hỏng":            {"createOrder", http.MethodPost, "/", `{"phone":"*"`, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			rec, got := gateCall(t, c.op, phoneCaller(permPhoneRead), gateRequest(t, c.method, c.target, c.body), jsonContentType, `{}`)
			if !c.blocked {
				if got != "đã tới handler "+c.body {
					t.Errorf("handler nhận %q, muốn nguyên thân", got)
				}
				return
			}
			if got != "" || rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), `"phone_masked"`) {
				t.Errorf("mã %d, thân %s, handler nhận %q", rec.Code, rec.Body, got)
			}
		})
	}
}

// Người không được xem SĐT chỉ tìm được bằng đủ số hay đúng 4 số cuối: tìm bằng phần khác thì thêm từng chữ số là dò ra số.
func TestPhoneSearch_NoProbing(t *testing.T) {
	t.Parallel()
	for q, ok := range map[string]bool{
		"0912345678": true, "+84 912 345 678": true, "5678": true, " 56.78 ": true, "": true, "Lan 5678": true, "DH2600001": true,
		"45678": false, "345678": false, "912345678": false, "678": false, "12345678901234": false, "+8 45678": false,
	} {
		for _, op := range slices.Sorted(maps.Keys(phoneSearch())) {
			r := gateRequest(t, http.MethodGet, "/", "")
			r.URL.RawQuery = "q=" + strings.NewReplacer("+", "%2B", " ", "%20").Replace(q)
			rec, got := gateCall(t, op, phoneCaller("order.read"), r, jsonContentType, `{}`)
			if ok != (got != "") || !ok && (rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), `"query_too_short"`)) {
				t.Errorf("%s tìm %q: mã %d %s, muốn cho qua %v", op, q, rec.Code, rec.Body, ok)
			}
			if _, got := gateCall(t, op, phoneCaller(permPhoneRead), r, jsonContentType, `{}`); got == "" {
				t.Errorf("%s tìm %q: người có quyền bị chặn", op, q)
			}
		}
	}
}

// phoneText: tên trường có thể mang SĐT.
var phoneText = regexp.MustCompile(`(?i)phone|contact$`)

// addPhoneField ghi trường SĐT name có schema m vào out; giá trị true khi mọi lần khai đều là chuỗi hay danh sách chuỗi.
func (c orderContract) addPhoneField(out map[string]bool, name string, m map[string]any) {
	if m["type"] == "array" {
		m, _ = m["items"].(map[string]any)
		m, _ = c.deref(m)
	}
	text, seen := out[name]
	out[name] = m["type"] == "string" && (text || !seen)
}

// phoneFields ghi vào out các trường không phải boolean có thể mang SĐT trong n (addPhoneField).
func (c orderContract) phoneFields(n any, seen map[string]bool, out map[string]bool) {
	switch v := n.(type) {
	case []any:
		for _, x := range v {
			c.phoneFields(x, seen, out)
		}
	case map[string]any:
		m, ref := c.deref(v)
		if seen[ref] {
			return
		}
		if ref != "" {
			seen[ref] = true
		}
		props, _ := m["properties"].(map[string]any)
		for name, p := range props {
			pm, _ := p.(map[string]any)
			pm, _ = c.deref(pm)
			if phoneText.MatchString(name) && pm["type"] != "boolean" {
				c.addPhoneField(out, name, pm)
			}
		}
		for _, x := range m {
			c.phoneFields(x, seen, out)
		}
	}
}

// operation trả operation của rt trong hợp đồng.
func (c orderContract) operation(t *testing.T, rt Route) map[string]any {
	t.Helper()
	paths, _ := c.doc["paths"].(map[string]any)
	item, _ := paths[strings.TrimPrefix(rt.Pattern, rt.Method+" ")].(map[string]any)
	op, ok := item[strings.ToLower(rt.Method)].(map[string]any)
	if !ok {
		t.Fatalf("hợp đồng không có %s", rt.Pattern)
	}
	return op
}

// Mọi trường SĐT của route nhân viên hoặc được che theo tên, hoặc route nằm ở phoneExempt kèm lý do; route trả tệp thì
// phải khai lý do vì cổng không đọc được trong tệp; route có ô tìm thì phải nói rõ có tìm theo SĐT khách không.
func TestPhoneRoutes_Declared(t *testing.T) {
	t.Parallel()
	c := readOrderContract(t)
	exempt, search, other := phoneExempt(), phoneSearch(), otherSearch()
	seen := map[string]bool{}
	for _, rt := range Routes {
		if rt.Auth != authAccess {
			continue
		}
		seen[rt.OperationID] = true
		c.checkPhoneFields(t, rt, exempt[rt.OperationID])
		hasQ := c.hasSearch(t, rt)
		if n := btoi(search[rt.OperationID]) + btoi(other[rt.OperationID] != ""); n != btoi(hasQ) {
			t.Errorf("%s: có ô tìm q là %v, khai %d lần; khai đúng một lần ở phoneSearch hay otherSearch", rt.OperationID, hasQ, n)
		}
	}
	for _, op := range slices.Concat(slices.Collect(maps.Keys(exempt)), slices.Collect(maps.Keys(search)), slices.Collect(maps.Keys(other))) {
		if !seen[op] {
			t.Errorf("hợp đồng không có route nhân viên %s", op)
		}
	}
}

// checkPhoneFields kiểm trường SĐT và tệp trong câu trả lời của rt với lý do why ở phoneExempt (rỗng: cổng có che).
func (c orderContract) checkPhoneFields(t *testing.T, rt Route, why string) {
	t.Helper()
	op := c.operation(t, rt)
	responses := maps.Clone(op["responses"].(map[string]any)) //nolint:forcetypeassert // hợp đồng: operation nào cũng có responses
	delete(responses, "default")
	fields, input := map[string]bool{}, map[string]bool{}
	c.phoneFields(responses, map[string]bool{}, fields)
	c.phoneFields(op["requestBody"], map[string]bool{}, input)
	ok, _ := responses["200"].(map[string]any)
	content, _ := ok["content"].(map[string]any)
	file := len(content) > 0 && content["application/json"] == nil
	switch {
	case file && why == "":
		t.Errorf("%s trả tệp: khai ở phoneExempt vì sao tệp không có SĐT khách chưa che", rt.OperationID)
	case why != "" && !file && len(fields)+len(input) == 0:
		t.Errorf("%s không có SĐT: bỏ khỏi phoneExempt", rt.OperationID)
	}
	for name, text := range fields {
		if why == "" && (!isPhoneField(name) || !text) {
			t.Errorf("%s trả trường %s mà cổng không che: tên không khớp, hay kiểu không phải chuỗi", rt.OperationID, name)
		}
	}
}

// hasSearch: rt có ô tìm q, hay ô customer của hóa đơn tại quầy.
func (c orderContract) hasSearch(t *testing.T, rt Route) bool {
	t.Helper()
	params, _ := c.operation(t, rt)["parameters"].([]any)
	return slices.ContainsFunc(params, func(p any) bool {
		m, _ := p.(map[string]any)
		m, _ = c.deref(m)
		name, _ := m["name"].(string)
		return name == "q" || name == "customer"
	})
}

// otherSearch: route có ô tìm q không khớp SĐT khách, hay tự chặn việc dò số, kèm lý do.
func otherSearch() map[string]string {
	const product, promo = "tìm sản phẩm", "tìm theo mã, tên khuyến mãi"
	return map[string]string{
		"listProducts": product, "searchVariants": product, "listBalances": product, "listTopSellers": product,
		"getInventoryStock": product, "getInventoryStockTotals": product, "getInventoryMovements": product,
		"listCoupons": promo, "listPromotionPrograms": promo, "listWebCampaigns": promo, "listCampaignTargets": promo,
		"listSuppliers":            "tìm nhà cung cấp",
		"listBankTransactions":     "tìm theo mã giao dịch, nội dung chuyển khoản; nội dung đó hiện nguyên trên màn",
		"countBankTransactions":    "cùng ô tìm với listBankTransactions",
		"listInvoiceNames":         "tìm tên xuất hóa đơn",
		"listInvoiceVariants":      product,
		"listAdminUnits":           "tìm tỉnh, xã",
		"listReplyTemplates":       "tìm mẫu trả lời",
		"listLiveComments":         "tìm trong chữ bình luận, chữ đó hiện nguyên trên màn",
		"listAffiliates":           "SĐT của cộng tác viên",
		"listAffiliateCommissions": "tìm theo mã đơn, cộng tác viên",
		"listBirthdayCustomers":    "tìm trong chữ lẫn số nên module tự chặn (BirthdayCustomerQuery.PhoneHidden)",
	}
}

func btoi(b bool) int {
	if b {
		return 1
	}
	return 0
}

// phoneUnseeded là các route có trường SĐT mà TestPhoneMask_EveryReadRoute không gọi, kèm lý do. Lệnh ghi đi qua cùng
// phoneGate với route đọc nên chỉ khai ở đây.
func phoneUnseeded() map[string]string {
	out := map[string]string{}
	for reason, ops := range map[string][]string{
		"lệnh ghi, trả đơn như getOrder":                                        {"createOrder", "updateOrder", "approveOrderDiscount", "cancelOrder", "confirmOrder", "setOrderPending", "reopenOrder", "switchOrderToCOD"},
		"lệnh ghi, trả khách như getCustomer":                                   {"createCustomer", "updateCustomer", "addCustomerAddress", "deleteCustomerAddress", "updateCustomerAddress", "addCustomerIdentity", "removeCustomerIdentity", "restoreCustomer", "removeCustomerTag", "addCustomerTag"},
		"lệnh ghi, trả phiếu hoàn như getReturn":                                {"createReturn", "cancelReturn", "closeReturn", "receiveReturn"},
		"lệnh ghi, trả phiếu trả tại quầy như listPosReturns":                   {"createPosReturn"},
		"lệnh ghi, trả mã giảm giá như getCoupon":                               {"createCoupon", "updateCoupon"},
		"lệnh ghi, trả việc, lần chăm sóc như listCareTasks":                    {"createCareTask", "recordCareResult", "editCareResult", "setCareFlags", "createCareWait"},
		"lệnh ghi, trả góp ý như listFeedback":                                  {"updateFeedback"},
		"lệnh ghi, trả cặp đơn trùng như listOrderDuplicates":                   {"resolveOrderDuplicate"},
		"lệnh ghi, trả hóa đơn như getInvoice":                                  {"createInvoice"},
		"lệnh ghi, trả thông tin xuất hóa đơn của đơn như getOrderInvoiceBuyer": {"putOrderInvoiceBuyer"},
		// buyerPhone là mẫu chữ của cài đặt (từ khóa CUSTOMER_MOBILE), không phải số của khách nào.
		"cài đặt hóa đơn điện tử: buyerPhone là mẫu chữ, không phải SĐT khách": {"getInvoiceSettings", "putInvoiceSettings"},
	} {
		for _, op := range ops {
			out[op] = reason
		}
	}
	return out
}

// Danh sách phoneUnseeded khớp hợp đồng: thiếu lệnh ghi nào trả SĐT, hay thừa route nào không trả, đều đỏ.
func TestPhoneUnseeded_MatchesContract(t *testing.T) {
	t.Parallel()
	contract, exempt, left := readOrderContract(t), phoneExempt(), phoneUnseeded()
	for _, rt := range Routes {
		if rt.Auth != authAccess || exempt[rt.OperationID] != "" {
			continue
		}
		listed := left[rt.OperationID] != ""
		delete(left, rt.OperationID)
		returns := contract.returnsPhone(t, rt)
		if listed && !returns || returns && !listed && rt.Method != http.MethodGet {
			t.Errorf("%s: hợp đồng trả SĐT %v, có trong phoneUnseeded %v", rt.OperationID, returns, listed)
		}
	}
	for op := range left {
		t.Errorf("phoneUnseeded có %s mà không có route nhân viên đó", op)
	}
}
