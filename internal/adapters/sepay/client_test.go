package sepay_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/sepay"
	"elimaz.com.vn/crm/internal/adapters/sepay/sepaytest"
	"elimaz.com.vn/crm/internal/modules/cash"
)

const (
	apiToken  = "token-thu-cua-sepay-khong-duoc-lo"
	accountNo = "0000000001"
)

func cred() cash.Credentials {
	return cash.Credentials{APIKey: apiToken, AccountNumber: accountNo, BankBin: "970422"}
}

// SePay trả dòng mà không dòng nào đọc được (tên trường khác giả định ở api_shape.go): phải là lỗi, không phải "không có giao
// dịch nào", để đơn quá hạn không bị hủy ngay khi tiền có thể đã về. Có dòng đọc được thì dòng hỏng chỉ ghi log.
func TestSePayClient_UnreadableRows(t *testing.T) {
	t.Parallel()
	srv, c, buf := newClient(t)
	from := time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC)
	for _, body := range []string{
		`{"status":"success","data":[{"transaction_id":"u-1","date":"2026-12-31 10:26:41","amount":1000000}]}`,
		`{"status":"success","data":[{"id":"u-2","transaction_date":"2026-12-31 10:26:41","money_in":1000000}]}`,
	} {
		srv.Next(sepaytest.Reply{Status: http.StatusOK, Body: body})
		got, err := c.ListIncoming(t.Context(), cred(), from, from.Add(time.Hour))
		var se *sepay.Error
		if !errors.As(err, &se) || se.Code != "bad_shape" || !errors.Is(err, cash.ErrProviderUnavailable) || got != nil {
			t.Errorf("mọi dòng không đọc được mà trả %v, %v", got, err)
		}
	}
	srv.Next(sepaytest.Reply{Status: http.StatusOK, Body: `{"status":"success","data":[
		{"id":"u-3","transaction_date":"2026-12-31 10:26:41","amount_in":1000,"transfer_type":"in"},
		{"transaction_id":"u-4","date":"x","amount_in":5}]}`})
	got, err := c.ListIncoming(t.Context(), cred(), from, from.Add(time.Hour))
	if err != nil || len(got) != 1 || !strings.Contains(buf.String(), "bỏ giao dịch không đọc được") {
		t.Errorf("một dòng hỏng, một dòng đọc được: %v, %v, log %q", got, err, buf.String())
	}
}

// newClient dựng máy chủ SePay giả và lớp nối trỏ vào nó; log của lớp nối vào buf.
func newClient(t *testing.T) (*sepaytest.Server, *sepay.Client, *bytes.Buffer) {
	t.Helper()
	srv := sepaytest.New(t, apiToken)
	buf := &bytes.Buffer{}
	c := sepay.NewClient(sepay.ClientOptions{
		BaseURL: srv.URL, Timeout: 300 * time.Millisecond, RetryWait: time.Millisecond, PageWait: time.Millisecond,
		Logger: slog.New(slog.NewTextHandler(buf, nil)),
	})
	return srv, c, buf
}

func docBody(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Thân theo tài liệu công khai (chưa có thân thật, docs/carriers/sepay.md): chỉ lấy tiền vào của đúng tài khoản; đọc được giờ
// ISO có múi giờ lẫn giờ Việt Nam không kèm múi giờ, số tiền dạng số lẫn dạng chuỗi, trường thiếu hay null. Yêu cầu mang
// Bearer token, khoảng ngày theo giờ Việt Nam, chỉ tiền vào.
func TestSePayClient_ListIncoming(t *testing.T) {
	t.Parallel()
	srv, c, _ := newClient(t)
	srv.Next(sepaytest.Reply{Status: http.StatusOK, Body: docBody(t, "api_transactions_theo_tai_lieu.json")})
	from := time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC)
	got, err := c.ListIncoming(t.Context(), cred(), from, from.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	want := []cash.Incoming{
		{
			ProviderTxnID: "0196f0a2-7c1e-7d3a-9b1f-2f6f3c1a0001", Amount: 1000000,
			OccurredAt: time.Date(2026, 12, 31, 3, 26, 41, 0, time.UTC),
			Content:    "MBVCB.8812345 KHACH THU chuyen tien elz7k2m9pqr thanh toan don", BankRef: "SB9779F30DECF1", ProviderCode: "elz7k2m9pqr",
		},
		{
			ProviderTxnID: "0196f0a2-7c1e-7d3a-9b1f-2f6f3c1a0004", Amount: 45000,
			OccurredAt: time.Date(2026, 12, 31, 3, 32, 10, 0, time.UTC), Content: "khong co ma",
		},
	}
	if len(got) != len(want) {
		t.Fatalf("đọc được %d giao dịch, muốn %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("giao dịch %d:\n có   %+v\n muốn %+v", i, got[i], want[i])
		}
	}
	reqs := srv.Requests()
	if len(reqs) != 1 || reqs[0].Path != "/v2/transactions" || reqs[0].Auth != "Bearer "+apiToken {
		t.Fatalf("yêu cầu: %+v", reqs)
	}
	q := reqs[0].Query
	if q["transaction_date_from"] != "2026-12-31 10:00:00" || q["transaction_date_to"] != "2026-12-31 11:00:00" ||
		q["transfer_type"] != "in" || q["per_page"] != "100" || q["page"] != "1" || q["timestamp_format"] != "iso8601" {
		t.Errorf("tham số: %v", q)
	}
	for k, v := range q {
		if strings.Contains(v, accountNo) || strings.Contains(v, apiToken) {
			t.Errorf("tham số %s mang số tài khoản hay khóa", k)
		}
	}
}

// Cùng khoản tiền của webhook thật (testdata/webhook_in_testmode.json) đọc qua API ra đúng giờ, số tiền, mã tham chiếu như
// webhook: ba thứ cash.Ingest dùng để nhận ra một khoản tiền tới theo hai đường.
func TestSePayClient_SameMoneyAsWebhook(t *testing.T) {
	t.Parallel()
	srv, c, _ := newClient(t)
	srv.Next(sepaytest.Reply{Status: http.StatusOK, Body: docBody(t, "api_transactions_theo_tai_lieu.json")})
	api, err := c.ListIncoming(t.Context(), cred(), time.Now().Add(-time.Hour), time.Now())
	if err != nil || len(api) == 0 {
		t.Fatal(err, api)
	}
	raw, err := os.ReadFile("testdata/webhook_in_testmode.json")
	if err != nil {
		t.Fatal(err)
	}
	hook := splitOne(t, raw)
	if hook.Amount != api[0].Amount || hook.BankRef != api[0].BankRef || !hook.OccurredAt.Equal(api[0].OccurredAt) ||
		hook.Content != api[0].Content {
		t.Errorf("webhook %+v khác API %+v", hook, api[0])
	}
	if hook.ProviderTxnID == api[0].ProviderTxnID {
		t.Error("mã của webhook và của API phải khác nhau trong bộ mẫu")
	}
}

// splitOne đọc thân webhook raw bằng nguồn webhook thật của gói và trả giao dịch của nó.
func splitOne(t *testing.T, raw []byte) cash.Incoming {
	t.Helper()
	res, err := sepay.Source{}.SplitRouted(raw, routeA)
	if err != nil || len(res.Events) != 1 {
		t.Fatalf("tách webhook: %v", err)
	}
	var ev cash.BankTxnEvent
	if err := json.Unmarshal(res.Events[0].Payload, &ev); err != nil {
		t.Fatal(err)
	}
	return ev.Txn
}

// Nhiều trang: đọc hết, dừng theo has_more; giữa chừng bị 429 thì chờ rồi hỏi lại đúng trang đó.
func TestSePayClient_Pages(t *testing.T) {
	t.Parallel()
	srv, c, _ := newClient(t)
	at := time.Date(2026, 12, 31, 10, 0, 0, 0, sepaytest.ICT())
	for i := range 230 {
		srv.AddTxns(sepaytest.Txn{
			ID: uuid.NewString(), AccountNumber: accountNo, Content: fmt.Sprint("ck ", i), Reference: fmt.Sprint("FT", i),
			In: 1000 + int64(i), At: at.Add(time.Duration(i) * time.Second),
		})
	}
	srv.AddTxns(sepaytest.Txn{ID: uuid.NewString(), AccountNumber: accountNo, Out: 5000, At: at},
		sepaytest.Txn{ID: uuid.NewString(), AccountNumber: accountNo, In: 5000, At: at.Add(-time.Hour)})
	srv.Next(sepaytest.Reply{
		Status: http.StatusTooManyRequests, Header: map[string]string{"Retry-After": "1"},
		Body: `{"status":"error","message":"Too many requests","error_code":"rate_limited"}`,
	})
	got, err := c.ListIncoming(t.Context(), cred(), at, at.Add(time.Hour))
	if err != nil || len(got) != 230 {
		t.Fatalf("đọc %d giao dịch: %v", len(got), err)
	}
	seen := map[string]bool{}
	for _, in := range got {
		seen[in.ProviderTxnID] = true
	}
	if len(seen) != 230 {
		t.Errorf("%d mã khác nhau, muốn 230", len(seen))
	}
	if n := len(srv.Requests()); n != 4 { // 429, rồi ba trang
		t.Errorf("gọi %d lần, muốn 4", n)
	}
}

// Lỗi của SePay chia ba loại như lệnh ra ngoài, và đổi sang lỗi của cash. Câu lỗi, log không bao giờ có khóa, số tài khoản hay
// thân trả về.
func TestSePayClient_Errors(t *testing.T) {
	t.Parallel()
	big := `{"status":"success","data":[{"transaction_content":"` + strings.Repeat("x", 3<<20) + `"}]}`
	cases := []struct {
		name   string
		token  string
		reply  []sepaytest.Reply
		kind   string
		status int
		code   string
		is     error
	}{
		{"401 khóa sai", "khoa-sai", nil, sepay.KindRejected, 401, "unauthorized", cash.ErrProviderRejected},
		{
			"401 thân thật", apiToken,
			[]sepaytest.Reply{{Status: 401, Body: docBody(t, "api_unauthorized_real.json")}},
			sepay.KindRejected, 401, "unauthorized", cash.ErrProviderRejected,
		},
		{
			"403 IP không được phép", apiToken,
			[]sepaytest.Reply{{Status: 403, Body: `{"status":"error","error_code":"ip_not_allowed"}`}},
			sepay.KindRejected, 403, "ip_not_allowed", cash.ErrProviderRejected,
		},
		{
			"422 tham số", apiToken,
			[]sepaytest.Reply{{Status: 422, Body: `{"status":"error","error_code":"Validation Failed!"}`}},
			sepay.KindRejected, 422, "provider_error", cash.ErrProviderUnavailable,
		},
		{"429 mãi", apiToken, []sepaytest.Reply{{Status: 429}, {Status: 429}, {Status: 429}}, sepay.KindNotSent, 429, "", cash.ErrProviderUnavailable},
		{"500", apiToken, []sepaytest.Reply{{Status: 500, Body: "<html>" + apiToken + "</html>"}}, sepay.KindUnknown, 500, "", cash.ErrProviderUnavailable},
		{"quá hạn", apiToken, []sepaytest.Reply{{Hang: true}}, sepay.KindUnknown, 0, "", cash.ErrProviderUnavailable},
		{"thân quá lớn", apiToken, []sepaytest.Reply{{Status: 200, Body: big}}, sepay.KindUnknown, 200, "body_too_large", cash.ErrProviderUnavailable},
		{"thân không phải JSON", apiToken, []sepaytest.Reply{{Status: 200, Body: "<html>bao tri</html>"}}, sepay.KindUnknown, 200, "bad_body", cash.ErrProviderUnavailable},
		{
			"200 mà status error", apiToken,
			[]sepaytest.Reply{{Status: 200, Body: `{"status":"error","error_code":"unauthorized"}`}},
			sepay.KindUnknown, 200, "unauthorized", cash.ErrProviderUnavailable,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			srv, c, buf := newClient(t)
			srv.Next(tc.reply...)
			if tc.token != apiToken { // máy chủ giả chỉ nhận token khác: đi đúng đường 401 của nó
				srv.Token = "token-khac"
			}
			_, err := c.ListIncoming(t.Context(), cred(), time.Now().Add(-time.Hour), time.Now())
			e, ok := errors.AsType[*sepay.Error](err)
			if !ok {
				t.Fatalf("lỗi %v không phải *sepay.Error", err)
			}
			if e.Kind != tc.kind || e.Status != tc.status || e.Code != tc.code || !errors.Is(err, tc.is) {
				t.Errorf("lỗi %+v (%v), muốn %s %d %q, là %v", e, err, tc.kind, tc.status, tc.code, tc.is)
			}
			wantNoLeak(t, err, buf.String())
		})
	}
}

// wantNoLeak đòi lỗi err chỉ thuộc một loại và câu lỗi, log không mang khóa, số tài khoản hay thân trả lời.
func wantNoLeak(t *testing.T, err error, logged string) {
	t.Helper()
	if errors.Is(err, cash.ErrProviderRejected) && errors.Is(err, cash.ErrProviderUnavailable) {
		t.Error("một lỗi không thể vừa là khóa sai vừa là chưa gọi được")
	}
	for _, leak := range []string{apiToken, accountNo, "html", "xxxx"} {
		if strings.Contains(err.Error(), leak) || strings.Contains(logged, leak) {
			t.Errorf("câu lỗi hay log lộ %q: %v | %s", leak, err, logged)
		}
	}
}

// Máy chủ không tới được: chắc chắn chưa gửi.
func TestSePayClient_NotSent(t *testing.T) {
	t.Parallel()
	c := sepay.NewClient(sepay.ClientOptions{BaseURL: "http://127.0.0.1:1/v2", Timeout: time.Second})
	_, err := c.ListIncoming(t.Context(), cred(), time.Now().Add(-time.Hour), time.Now())
	e, ok := errors.AsType[*sepay.Error](err)
	if !ok || e.Kind != sepay.KindNotSent || !errors.Is(err, cash.ErrProviderUnavailable) || strings.Contains(err.Error(), "127.0.0.1") {
		t.Errorf("lỗi %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := c.ListIncoming(ctx, cred(), time.Now().Add(-time.Hour), time.Now()); !errors.Is(err, cash.ErrProviderUnavailable) {
		t.Errorf("bên gọi đã bỏ: %v", err)
	}
}

// Kiểm tra kết nối: khóa đúng và thấy số tài khoản; khóa đúng mà không thấy; khóa sai. Số tài khoản không đi trong tham số.
func TestSePayClient_Ping(t *testing.T) {
	t.Parallel()
	srv, c, _ := newClient(t)
	for i := range 120 { // tài khoản cần tìm nằm ở trang hai
		srv.AddAccounts(sepaytest.Account{ID: uuid.NewString(), Number: fmt.Sprint(7000000000 + i), Bank: "ACB", Active: true})
	}
	if seen, err := c.Ping(t.Context(), cred()); err != nil || seen {
		t.Errorf("chưa có tài khoản: %v %v", seen, err)
	}
	srv.AddAccounts(sepaytest.Account{ID: uuid.NewString(), Number: accountNo, Bank: "MBBank", BIN: "970422", Active: true})
	if seen, err := c.Ping(t.Context(), cred()); err != nil || !seen {
		t.Errorf("có tài khoản: %v %v", seen, err)
	}
	for _, r := range srv.Requests() {
		if r.Path != "/v2/bank-accounts" {
			t.Errorf("gọi %s", r.Path)
		}
		for k, v := range r.Query {
			if strings.Contains(v, accountNo) {
				t.Errorf("tham số %s mang số tài khoản", k)
			}
		}
	}
	bad := cred()
	bad.APIKey = "khoa-sai"
	if _, err := c.Ping(t.Context(), bad); !errors.Is(err, cash.ErrProviderRejected) {
		t.Errorf("khóa sai: %v", err)
	}
	srv.Next(sepaytest.Reply{Status: 200, Body: `{"status":"success","data":[{"account_number":123,"active":"1"},{"id":7},"la"]}`})
	if seen, err := c.Ping(t.Context(), cred()); err != nil || seen {
		t.Errorf("thân lạ: %v %v", seen, err)
	}
}

// Kết nối ngân hàng của tài khoản nhận (trường active của /bank-accounts): ghi rõ đang tắt (0, "0", false) thì Ping báo
// cash.ErrBankLinkInactive; thiếu trường, null, giá trị lạ, hay còn một dòng cùng số tài khoản đang bật thì coi như đang bật,
// không báo động giả. Tài khoản khác tắt không ảnh hưởng.
func TestSePayClient_Ping_BankLink(t *testing.T) {
	t.Parallel()
	srv, c, _ := newClient(t)
	row := func(active string) string {
		if active != "" {
			active = `,"active":` + active
		}
		return `{"account_number":"` + accountNo + `"` + active + `}`
	}
	other := `{"account_number":"7000000001","active":0}`
	for name, tc := range map[string]struct {
		rows     string
		inactive bool
	}{
		"số 0":               {row("0"), true},
		"chuỗi 0":            {row(`"0"`), true},
		"false":              {row("false"), true},
		"số 1":               {row("1"), false},
		"chuỗi 1":            {row(`"1"`), false},
		"true":               {row("true"), false},
		"thiếu trường":       {row(""), false},
		"null":               {row("null"), false},
		"giá trị lạ":         {row(`"paused"`), false},
		"kiểu lạ":            {row(`{"on":0}`), false},
		"một dòng còn bật":   {row("0") + "," + row("1"), false},
		"tài khoản khác tắt": {other + "," + row("1"), false},
	} {
		srv.Next(sepaytest.Reply{Status: 200, Body: `{"status":"success","data":[` + tc.rows + `]}`})
		seen, err := c.Ping(t.Context(), cred())
		if tc.inactive && (!seen || !errors.Is(err, cash.ErrBankLinkInactive)) {
			t.Errorf("%s: muốn ErrBankLinkInactive, được %v %v", name, seen, err)
		}
		if !tc.inactive && (!seen || err != nil) {
			t.Errorf("%s: muốn đang bật, được %v %v", name, seen, err)
		}
	}
	// Máy chủ giả trả active theo đúng dạng tài liệu (1|0).
	srv.AddAccounts(sepaytest.Account{ID: uuid.NewString(), Number: accountNo, Bank: "MBBank", BIN: "970422", Active: false})
	if seen, err := c.Ping(t.Context(), cred()); !seen || !errors.Is(err, cash.ErrBankLinkInactive) {
		t.Errorf("tài khoản tắt kết nối: %v %v", seen, err)
	}
	if errors.Is(cash.ErrBankLinkInactive, cash.ErrProviderUnavailable) || errors.Is(cash.ErrBankLinkInactive, cash.ErrProviderRejected) {
		t.Error("ErrBankLinkInactive không được lẫn với hai lỗi gọi nhà cung cấp")
	}
}
