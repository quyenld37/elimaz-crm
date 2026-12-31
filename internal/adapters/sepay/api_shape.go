package sepay

import (
	"bytes"
	"encoding/json"
	"math"
	"net/url"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// MỌI GIẢ ĐỊNH VỀ HÌNH DẠNG API SePay v2 NẰM Ở TỆP NÀY (đường dẫn, tên tham số, tên trường, dạng giờ, cách phân trang).
// Nguồn: tài liệu công khai developer.sepay.vn mục API v2, đọc 31/12/2026 (docs/carriers/sepay-tai-lieu-cong-khai.md mục 5).
// CHƯA ĐỐI CHIẾU THÂN THẬT: lúc viết chưa có token nên chưa gọi thành công lần nào; mới thấy thật câu 401
// (testdata/api_unauthorized_real.json). Khi có thân thật: lưu vào testdata, sửa tệp này, ghi vào docs/carriers/sepay.md.
// Vì vậy mọi trường đều đọc khoan dung: thiếu, null, số viết thành chuỗi đều không làm vỡ cả trang.

const (
	pathTransactions = "/transactions"  // GET, liệt kê giao dịch
	pathBankAccounts = "/bank-accounts" // GET, liệt kê tài khoản ngân hàng của công ty

	paramDateFrom   = "transaction_date_from" // gồm cả hai đầu, dạng apiDateTime theo giờ Việt Nam
	paramDateTo     = "transaction_date_to"
	paramType       = "transfer_type" // in | out
	paramPage       = "page"
	paramPerPage    = "per_page" // mặc định 20, tối đa 100
	paramTimeFormat = "timestamp_format"
	paramDateSort   = "transaction_date_sort"

	typeIn        = "in"
	typeOut       = "out"
	timeFormatISO = "iso8601" // giờ trả về kèm múi giờ (+07:00), không phải đoán
	sortAsc       = "asc"
	perPage       = 100
	statusSuccess = "success"

	apiDateTime = time.DateTime // "2006-01-02 15:04:05", giờ Việt Nam không kèm múi giờ (như transactionDate của webhook)
)

// Header SePay báo phải chờ khi 429 (tài liệu ghi lẫn hai tên đầu; tên thứ ba thấy ở câu 401 thật). Đều là số giây.
func retryHeaders() []string {
	return []string{"Retry-After", "X-Sepay-Userapi-Retry-After", "X-Ratelimit-Reset"}
}

// ict là múi giờ của mọi giờ SePay không kèm múi giờ.
func ict() *time.Location { return time.FixedZone("ICT", 7*60*60) }

// envelope là vỏ câu trả lời: {"status":"success","data":[...],"meta":{"pagination":{...}}}; lỗi: {"status":"error",
// "message","error_code"}.
type envelope struct {
	Status    string            `json:"status"`
	ErrorCode flexString        `json:"error_code"`
	Data      []json.RawMessage `json:"data"`
	Meta      struct {
		Pagination struct {
			CurrentPage flexInt `json:"current_page"`
			LastPage    flexInt `json:"last_page"`
			HasMore     *bool   `json:"has_more"`
		} `json:"pagination"`
	} `json:"meta"`
}

// more: còn trang sau trang page. Tin has_more khi có; không có thì so last_page; không có cả hai thì trang đầy là còn.
func (e envelope) more(page int) bool {
	p := e.Meta.Pagination
	switch {
	case p.HasMore != nil:
		return *p.HasMore
	case p.LastPage > 0:
		return int64(page) < int64(p.LastPage)
	}
	return len(e.Data) >= perPage
}

// apiTransaction là một phần tử của GET /transactions. id là UUID, KHÁC id số nguyên của webhook: cash.Ingest ghép hai bên
// bằng reference_number, số tiền, tài khoản và giờ.
type apiTransaction struct {
	ID              flexString `json:"id"`
	TransactionDate flexString `json:"transaction_date"`
	AccountNumber   flexString `json:"account_number"`
	TransferType    flexString `json:"transfer_type"`
	AmountIn        flexInt    `json:"amount_in"`
	Content         flexString `json:"transaction_content"`
	ReferenceNumber flexString `json:"reference_number"`
	Code            flexString `json:"code"`
}

// apiBankAccount là một phần tử của GET /bank-accounts (chỉ các trường lớp nối dùng). active theo tài liệu là 1|0: kết nối
// ngân hàng (API/SMS) của tài khoản có đang bật không. CHƯA KIỂM VỚI API THẬT (tên trường, kiểu giá trị).
type apiBankAccount struct {
	AccountNumber flexString  `json:"account_number"`
	Off           flexOffFlag `json:"active"`
}

// flexOffFlag là true chỉ khi trường ghi rõ đang tắt: 0, "0", false, "false". Thiếu trường, null, giá trị lạ đều là false
// (coi như đang bật): không báo động giả vì một trường vắng hay đổi kiểu.
type flexOffFlag bool

// UnmarshalJSON không bao giờ trả lỗi.
func (f *flexOffFlag) UnmarshalJSON(b []byte) error {
	s := strings.ToLower(strings.Trim(strings.TrimSpace(string(b)), `"`))
	*f = s == "0" || s == "false"
	return nil
}

// transactionQuery là tham số hỏi giao dịch tiền vào trong [from, to], trang page. Không lọc theo tài khoản ở đây: v2 chỉ lọc
// được bằng bank_account_id (UUID của SePay) mà CRM không lưu, và số tài khoản không được nằm trong đường dẫn; lọc theo
// account_number của từng dòng sau khi nhận (incoming).
func transactionQuery(from, to time.Time, page int) url.Values {
	return url.Values{
		paramDateFrom: {from.In(ict()).Format(apiDateTime)}, paramDateTo: {to.In(ict()).Format(apiDateTime)},
		paramType: {typeIn}, paramTimeFormat: {timeFormatISO}, paramDateSort: {sortAsc},
		paramPage: {strconv.Itoa(page)}, paramPerPage: {strconv.Itoa(perPage)},
	}
}

func pageQuery(page int) url.Values {
	return url.Values{paramPage: {strconv.Itoa(page)}, paramPerPage: {strconv.Itoa(perPage)}}
}

// Lý do bỏ một dòng của GET /transactions (chỉ đếm vào log, không kèm nội dung).
const (
	dropOut          = "out"           // tiền ra (transfer_type=out)
	dropOtherAccount = "other_account" // tài khoản khác của cùng công ty
	dropShape        = "bad_shape"     // thiếu id, giờ không đọc được, không có số tiền vào: hình dạng khác giả định
)

// incoming đổi một dòng sang cash.Incoming khi là tiền vào của tài khoản account. Dòng không có account_number được nhận: thà
// ghi thừa một khoản vào Cần xử lý còn hơn bỏ sót tiền nếu SePay đổi tên trường.
func (t apiTransaction) incoming(account string) (cash.Incoming, string) {
	at, ok := parseAPITime(string(t.TransactionDate))
	switch {
	case t.TransferType == typeOut:
		return cash.Incoming{}, dropOut
	case t.AccountNumber != "" && digits(string(t.AccountNumber)) != digits(account):
		return cash.Incoming{}, dropOtherAccount
	case t.ID == "" || !ok || t.AmountIn <= 0: // không ghi là tiền ra mà không có số tiền vào: tên trường khác giả định
		return cash.Incoming{}, dropShape
	}
	return cash.Incoming{
		ProviderTxnID: string(t.ID), Amount: int64(t.AmountIn), OccurredAt: at.UTC(), Content: logging.Text(clean(string(t.Content))),
		BankRef: clean(string(t.ReferenceNumber)), ProviderCode: logging.Text(clean(string(t.Code))),
	}, ""
}

// parseAPITime đọc giờ của SePay: ISO 8601 có múi giờ (khi xin timestamp_format=iso8601), hoặc giờ Việt Nam không kèm múi giờ.
func parseAPITime(s string) (time.Time, bool) {
	s = strings.TrimSpace(s)
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t, true
	}
	for _, layout := range []string{apiDateTime, "2006-01-02T15:04:05"} {
		if t, err := time.ParseInLocation(layout, s, ict()); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// digits giữ lại chữ số của số tài khoản (bỏ dấu cách, gạch).
func digits(s string) string {
	return strings.Map(func(r rune) rune {
		if r < '0' || r > '9' {
			return -1
		}
		return r
	}, s)
}

// flexString đọc chuỗi, số hay null thành chuỗi; kiểu khác thành rỗng.
type flexString string

// UnmarshalJSON không bao giờ trả lỗi: kiểu lạ thành rỗng.
func (f *flexString) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	var s string
	switch {
	case len(b) > 0 && b[0] == '"' && json.Unmarshal(b, &s) == nil:
		*f = flexString(s)
	case len(b) > 0 && (b[0] == '-' || (b[0] >= '0' && b[0] <= '9')):
		*f = flexString(b)
	default:
		*f = ""
	}
	return nil
}

// flexInt đọc số nguyên viết thành số (5000, 5000.0) hay chuỗi ("5000", "5000.00"); phần lẻ khác 0, kiểu khác → 0.
type flexInt int64

// UnmarshalJSON không bao giờ trả lỗi: giá trị lạ thành 0.
func (f *flexInt) UnmarshalJSON(b []byte) error {
	s := strings.Trim(strings.TrimSpace(string(b)), `"`)
	*f = 0
	if n, err := strconv.ParseInt(s, 10, 64); err == nil {
		*f = flexInt(n)
	} else if x, err := strconv.ParseFloat(s, 64); err == nil && x == math.Trunc(x) && math.Abs(x) < 1<<53 {
		*f = flexInt(int64(x))
	}
	return nil
}
