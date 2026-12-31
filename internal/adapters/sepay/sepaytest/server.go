// Package sepaytest là máy chủ giả của API SePay v2 (userapi.sepay.vn/v2) cho test của lớp nối và của bên dùng nó. Hình dạng
// thân trả về theo tài liệu công khai (docs/carriers/sepay-tai-lieu-cong-khai.md mục 5); riêng câu trả lời 401 là thân thật
// (gọi thật 31/12/2026). Thân thành công chưa đối chiếu với SePay thật: docs/carriers/sepay.md.
package sepaytest

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Txn là một giao dịch SePay giữ. At là giờ giao dịch; ID là UUID của API v2 (khác id số nguyên của webhook).
type Txn struct {
	ID, AccountNumber, Content, Reference, Code string
	In, Out                                     int64
	At                                          time.Time
}

// Account là một tài khoản ngân hàng của công ty ở SePay.
type Account struct {
	ID, Number, Holder, Bank, BIN string
	Active                        bool
}

// Reply là một câu trả lời dựng sẵn, trả thay cho câu thật ở yêu cầu kế tiếp. Hang: giữ yêu cầu tới khi bên gọi bỏ.
type Reply struct {
	Status int
	Header map[string]string
	Body   string
	Hang   bool
}

// Request là một yêu cầu máy chủ đã nhận: đường dẫn, tham số, header Authorization.
type Request struct {
	Path  string
	Query map[string]string
	Auth  string
}

// Server là máy chủ SePay giả; URL là gốc API (đặt vào SEPAY_API_BASE_URL).
type Server struct {
	URL   string
	Token string

	mu       sync.Mutex
	txns     []Txn
	accounts []Account
	next     []Reply
	seen     []Request
}

// ICT là múi giờ SePay dùng cho giờ giao dịch.
func ICT() *time.Location { return time.FixedZone("ICT", 7*60*60) }

// New dựng máy chủ giả chỉ nhận token; đóng khi test xong.
func New(t testing.TB, token string) *Server {
	t.Helper()
	s := &Server{Token: token}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v2/transactions", s.guard(s.transactions))
	mux.HandleFunc("GET /v2/bank-accounts", s.guard(s.bankAccounts))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s.URL = srv.URL + "/v2"
	return s
}

// AddTxns thêm giao dịch.
func (s *Server) AddTxns(txns ...Txn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.txns = append(s.txns, txns...)
}

// AddAccounts thêm tài khoản ngân hàng.
func (s *Server) AddAccounts(accounts ...Account) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.accounts = append(s.accounts, accounts...)
}

// Next xếp các câu trả lời dựng sẵn cho những yêu cầu kế tiếp (đã qua bước kiểm token).
func (s *Server) Next(replies ...Reply) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.next = append(s.next, replies...)
}

// Requests trả các yêu cầu đã nhận, theo thứ tự.
func (s *Server) Requests() []Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Request(nil), s.seen...)
}

// guard ghi lại yêu cầu, kiểm token như SePay thật (401 kèm header giới hạn tần suất), rồi trả câu dựng sẵn nếu có.
func (s *Server) guard(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		req := Request{Path: r.URL.Path, Query: map[string]string{}, Auth: r.Header.Get("Authorization")}
		for k := range r.URL.Query() {
			req.Query[k] = r.URL.Query().Get(k)
		}
		s.mu.Lock()
		s.seen = append(s.seen, req)
		var canned *Reply
		if req.Auth == "Bearer "+s.Token && len(s.next) > 0 {
			canned, s.next = &s.next[0], s.next[1:]
		}
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Ratelimit-Limit", "3")
		switch {
		case req.Auth == "":
			writeError(w, http.StatusUnauthorized, "Missing Authorization header", "unauthorized")
		case req.Auth != "Bearer "+s.Token:
			writeError(w, http.StatusUnauthorized, "Invalid API token", "unauthorized")
		case canned != nil && canned.Hang:
			<-r.Context().Done()
		case canned != nil:
			for k, v := range canned.Header {
				w.Header().Set(k, v)
			}
			w.WriteHeader(canned.Status)
			_, _ = w.Write([]byte(canned.Body))
		default:
			h(w, r)
		}
	}
}

func writeError(w http.ResponseWriter, status int, message, code string) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "error", "message": message, "error_code": code})
}

// page cắt items theo page, per_page (mặc định 20, tối đa 100) và trả meta.pagination.
func page[T any](r *http.Request, items []T) ([]T, map[string]any) {
	per, _ := strconv.Atoi(r.URL.Query().Get("per_page"))
	if per <= 0 {
		per = 20
	}
	per = min(per, 100)
	n, _ := strconv.Atoi(r.URL.Query().Get("page"))
	n = max(n, 1)
	last := max((len(items)+per-1)/per, 1)
	from := min((n-1)*per, len(items))
	to := min(from+per, len(items))
	return items[from:to], map[string]any{"pagination": map[string]any{
		"total": len(items), "per_page": per, "current_page": n, "last_page": last, "has_more": n < last,
	}}
}

func writeList(w http.ResponseWriter, data any, meta map[string]any) {
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "success", "data": data, "meta": meta})
}

func (s *Server) transactions(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from, errFrom := time.ParseInLocation(time.DateTime, q.Get("transaction_date_from"), ICT())
	to, errTo := time.ParseInLocation(time.DateTime, q.Get("transaction_date_to"), ICT())
	iso := q.Get("timestamp_format") == "iso8601"
	s.mu.Lock()
	var out []map[string]any
	for _, t := range s.txns {
		kind := "in"
		if t.Out > 0 {
			kind = "out"
		}
		if (errFrom == nil && t.At.Before(from)) || (errTo == nil && t.At.After(to)) ||
			(q.Get("transfer_type") != "" && q.Get("transfer_type") != kind) {
			continue
		}
		at := t.At.In(ICT()).Format(time.DateTime)
		if iso {
			at = t.At.In(ICT()).Format(time.RFC3339)
		}
		var code any
		if t.Code != "" {
			code = t.Code
		}
		out = append(out, map[string]any{
			"id": t.ID, "transaction_date": at, "account_number": t.AccountNumber, "va": "", "transfer_type": kind,
			"amount_in": t.In, "amount_out": t.Out, "accumulated": 0, "transaction_content": t.Content,
			"reference_number": t.Reference, "code": code, "bank_brand_name": "MBBank", "va_id": nil, "webhook_success": 1,
		})
	}
	s.mu.Unlock()
	items, meta := page(r, out)
	if items == nil {
		items = []map[string]any{}
	}
	writeList(w, items, meta)
}

func (s *Server) bankAccounts(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	out := make([]map[string]any, 0, len(s.accounts))
	for _, a := range s.accounts {
		active := 0
		if a.Active {
			active = 1
		}
		out = append(out, map[string]any{
			"id": a.ID, "account_holder_name": a.Holder, "account_number": a.Number, "accumulated": 0, "label": "",
			"active": active, "bank_short_name": a.Bank, "bank_full_name": a.Bank, "bank_bin": a.BIN,
			"bank_code": strings.ToUpper(a.Bank), "connection_type": "api", "official_va_supported": false, "va_only": false,
		})
	}
	s.mu.Unlock()
	items, meta := page(r, out)
	writeList(w, items, meta)
}
