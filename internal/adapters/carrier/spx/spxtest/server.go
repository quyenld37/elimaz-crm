// Package spxtest là máy chủ giả của SPX Express cho test (httptest): nói đúng dây của tài liệu SPX Open API
// (docs/carriers/spx.md: POST JSON, header app-id/check-sign/timestamp/random-num, chữ ký HMAC-SHA256 trên đúng byte
// thân; phong bì ret_code/message/data; lô orders + fail_list) cho 3.2 account/verify, 2.1 batch_check_order, 1.1
// get_pickup_time, 1.2 batch_create_order (order_id duy nhất: gửi lại → 13103), 1.3 batch_search_order (theo
// order_id_list, tracking_no_list, có routes), 1.4 batch_cancel_order (chỉ đơn 1001; còn lại 13002 như môi trường thử),
// 1.5 batch_get_shipping_label (awb_link trên chính máy chủ giả, có access_token; GET link → PDF, đơn đã hủy → JSON
// retcode 1000), 2.2 batch_get_asf (phí thực tế), 5.1 get_address_download_url và đường tải tệp địa chỉ; cài carriertest.Harness
// (chế độ lỗi theo thao tác, đếm lời gọi, hỏi kiện theo mã đơn, đẩy trạng thái). Trả lời báo phí, khung lấy hàng, tạo
// đơn là mẫu chép từ tài liệu (spx/testdata, bên gọi nạp vào Options).
//
// Khi nào không dùng: không chạy ngoài test; không làm mẫu cho hãng khác (mỗi hãng một máy chủ giả <hãng>test).
package spxtest

import (
	"bytes"
	"cmp"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"elimaz.com.vn/crm/internal/adapters/carrier/carriertest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Thao tác riêng của SPX (ngoài carriertest.OpCreate, OpQuote, OpCancel 1.4, OpLabels 1.5): kiểm khóa (3.2), khung
// lấy hàng (1.1), tra đơn (1.3; chế độ đặt cho carriertest.OpTrack cũng áp vào đây), phí thực tế (2.2), lấy link tệp
// địa chỉ (5.1), tải tệp địa chỉ, tải tệp nhãn (GET awb_link).
const (
	OpFee       = "fee"
	OpLabelFile = "label_file"
	OpVerify    = "verify"
	OpPickup    = "pickup"
	OpSearch    = "search"
	OpAddress   = "address"
	OpDownload  = "download"
	// OpRedirected là đích của chuyển hướng ModeRedirect (adapter không được tới đây).
	OpRedirected = "redirected"
)

// Chế độ lỗi riêng: ModeRet trả ret_code của lô bằng Options/SetRet; ModeFail trả đơn trong fail_list với mã đặt
// bằng SetRet; ModeForbidden trả HTTP 403 (tải tệp địa chỉ của môi trường thử).
const (
	ModeRet       = "ret"
	ModeFail      = "fail"
	ModeForbidden = "forbidden"
	// ModeRedirect trả 302 tới một đường khác (đích chuyển hướng phục vụ tệp và đếm OpRedirected).
	ModeRedirect = "redirect"
	// ModeForeignLink (OpLabels): awb_link trỏ ra host khác máy chủ giả.
	ModeForeignLink = "foreign_link"
	// ModeNotPDF (OpLabelFile): link trả 200 nhưng thân không phải PDF.
	ModeNotPDF = "not_pdf"
)

// Mã ret_code của tài liệu mà máy chủ giả trả.
const (
	retOK            = 0
	retSign          = 1007
	retEmpty         = 1008
	retParam         = 11001
	retAccountBad    = 12051
	retAccountLocked = 12052
	retDuplicate     = 13103
	retNotFound      = 13251
	retAddress       = 10019
	retCancelFail    = 13001
	retUnableCancel  = 13002
	retLabelFail     = 13201
	retFeeFail       = 13151
	retDataNotFound  = 1000
)

// Mã trạng thái (G-Order status code): 1001 Pending Pickup (đơn mới tạo), 7001 Cancelled. createdAt là thời điểm
// (Unix giây) của bước hành trình đầu.
const (
	statusPending   = "1001"
	statusCancelled = "7001"
	createdAt       = 1764460800
)

// Options là khóa hợp lệ và trả lời mẫu. Quote, PickupTime, CreateOrder là JSON nguyên văn của tài liệu (phong bì
// ret_code/message/data); AddressFile là thân tệp .xlsx trả ở đường tải. Hang là thời gian treo tối đa của chế độ
// timeout_after_create, timeout_after_send (0 → 5 s).
type Options struct {
	AppID                        int64
	AppSecret                    string
	UserID                       int64
	UserSecret                   string
	Quote, PickupTime, CreateOrd json.RawMessage
	AddressFile                  []byte
	Hang                         time.Duration
}

// Request là một yêu cầu đã nhận: header ký và thân nguyên văn.
type Request struct {
	AppID, CheckSign, Timestamp, RandomNum, ContentType string
	Body                                                json.RawMessage
}

type route struct {
	code string
	ts   int64
}

type parcel struct {
	tracking, status string
	routes           []route
	fee              *float64
}

// Server là máy chủ giả; dùng qua httptest.NewServer(s).
type Server struct {
	opts Options

	mu     sync.Mutex
	modes  map[string]string
	rets   map[string]int
	calls  map[string]int
	reqs   map[string][]Request
	orders map[string]parcel // order_id của shop → vận đơn
	seq    int
}

// New dựng máy chủ giả với khóa và mẫu trả lời o.
func New(o Options) *Server {
	s := &Server{opts: o}
	s.Reset()
	return s
}

// Reset xóa kiện, chế độ, bộ đếm.
func (s *Server) Reset() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.modes = map[string]string{}
	s.rets = map[string]int{}
	s.calls = map[string]int{}
	s.reqs = map[string][]Request{}
	s.orders = map[string]parcel{}
}

// SetMode đặt chế độ lỗi của thao tác op.
func (s *Server) SetMode(op, mode string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.modes[op] = mode
}

// SetRet đặt chế độ ModeRet (inFail false) hay ModeFail (inFail true) của op với mã code.
func (s *Server) SetRet(op string, code int, inFail bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rets[op] = code
	s.modes[op] = ModeRet
	if inFail {
		s.modes[op] = ModeFail
	}
}

// Push đặt trạng thái hiện tại của vận đơn tracking thành ev.RawStatus và thêm một bước hành trình (thời điểm
// ev.OccurredAt, zero → bước đầu + 1 giờ); vận đơn lạ bị bỏ qua.
func (s *Server) Push(tracking string, ev fulfillment.CarrierEvent) {
	ts := int64(createdAt + 3600)
	if !ev.OccurredAt.IsZero() {
		ts = ev.OccurredAt.Unix()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.update(tracking, func(p *parcel) {
		p.status = ev.RawStatus
		p.routes = append(p.routes, route{code: ev.RawStatus, ts: ts})
	})
}

// SetFee đặt phí thực tế (actual_shipping_fee của 2.2) của vận đơn tracking; chưa đặt thì 2.2 trả 0.
func (s *Server) SetFee(tracking string, fee float64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.update(tracking, func(p *parcel) { p.fee = &fee })
}

// update áp f lên vận đơn tracking (gọi khi giữ s.mu).
func (s *Server) update(tracking string, f func(*parcel)) {
	for id, p := range s.orders {
		if p.tracking == tracking {
			f(&p)
			s.orders[id] = p
		}
	}
}

// Has cho biết đã có đơn với order_id code.
func (s *Server) Has(code string) (ok bool) {
	s.mu.Lock()
	_, ok = s.orders[code]
	s.mu.Unlock()
	return ok
}

// Calls đếm số yêu cầu tới thao tác op (kể cả yêu cầu bị lỗi theo chế độ hay sai chữ ký).
func (s *Server) Calls(op string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.calls[op]
}

// Requests trả các yêu cầu đã nhận của op, theo thứ tự.
func (s *Server) Requests(op string) []Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Request(nil), s.reqs[op]...)
}

// Sign là chữ ký của tài liệu: hex(HMAC-SHA256(secret, "<app-id>_<timestamp>_<random-num>_<thân>")).
func Sign(appID int64, secret, ts, rnd string, body []byte) string {
	h := hmac.New(sha256.New, []byte(secret))
	_, _ = fmt.Fprintf(h, "%d_%s_%s_%s", appID, ts, rnd, body)
	return hex.EncodeToString(h.Sum(nil))
}

// opOf đổi đường dẫn của tài liệu sang thao tác.
func opOf(path string) (string, bool) {
	switch path {
	case "/open/api/v1/account/verify":
		return OpVerify, true
	case "/open/api/v1/order/batch_check_order":
		return carriertest.OpQuote, true
	case "/open/api/v1/order/get_pickup_time":
		return OpPickup, true
	case "/open/api/v1/order/batch_create_order":
		return carriertest.OpCreate, true
	case "/open/api/v1/order/batch_search_order":
		return OpSearch, true
	case "/open/api/v1/order/batch_cancel_order":
		return carriertest.OpCancel, true
	case "/open/api/v1/order/batch_get_shipping_label":
		return carriertest.OpLabels, true
	case "/open/api/v1/order/batch_get_asf":
		return OpFee, true
	case "/open/api/address/get_address_download_url":
		return OpAddress, true
	}
	return "", false
}

// downloadPath là đường tải tệp địa chỉ mà 5.1 trả (trên chính máy chủ giả).
const (
	downloadPath   = "/downloads/resource/location_list/address.xlsx"
	redirectedPath = "/noi-bo/address.xlsx"
	// labelPath là đường của awb_link (như mẫu 1.5: .../batch_get_shipping_label?order_sn_list=…&access_token=…).
	labelPath = "/shipment/order/open/order/batch_get_shipping_label"
	// labelToken là access_token giả trong awb_link (adapter không được log hay đưa vào lỗi).
	labelToken = "e85f41c9-0000-4000-8000-00000000a11b" //nolint:gosec // G101: token giả của máy chủ giả, không phải khóa
	// fakePDF là thân tệp nhãn giả (bắt đầu %PDF- như PDF thật).
	fakePDF = "%PDF-1.7\n% nhãn giả của spxtest\n%%EOF\n"
)

// ServeHTTP định tuyến theo đường dẫn của tài liệu.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet && r.URL.Path == downloadPath {
		s.download(w, r)
		return
	}
	if r.Method == http.MethodGet && r.URL.Path == labelPath {
		s.labelFile(w, r)
		return
	}
	if r.Method == http.MethodGet && r.URL.Path == redirectedPath {
		s.mu.Lock()
		s.calls[OpRedirected]++
		s.mu.Unlock()
		_, _ = w.Write(s.opts.AddressFile)
		return
	}
	op, ok := opOf(r.URL.Path)
	if !ok || r.Method != http.MethodPost {
		http.NotFound(w, r)
		return
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	s.mu.Lock()
	s.calls[op]++
	s.reqs[op] = append(s.reqs[op], Request{
		AppID: r.Header.Get("app-id"), CheckSign: r.Header.Get("check-sign"), Timestamp: r.Header.Get("timestamp"),
		RandomNum: r.Header.Get("random-num"), ContentType: r.Header.Get("Content-Type"), Body: bytes.Clone(body),
	})
	mode, ret := s.modes[op], s.rets[op]
	if op == OpSearch && mode == "" {
		mode, ret = s.modes[carriertest.OpTrack], s.rets[carriertest.OpTrack]
	}
	s.mu.Unlock()
	if code := s.checkSign(r, body); code != retOK {
		envelope(w, code, nil)
		return
	}
	switch mode {
	case carriertest.ModeRateLimited:
		w.Header().Set("Retry-After", "7")
		http.Error(w, "too many requests", http.StatusTooManyRequests)
		return
	case carriertest.ModeFailBeforeCreate, carriertest.ModeFailBeforeSend:
		http.Error(w, "service unavailable", http.StatusServiceUnavailable)
		return
	case carriertest.ModeAuthRevoked:
		envelope(w, retAccountLocked, nil)
		return
	case ModeRet:
		envelope(w, ret, nil)
		return
	case carriertest.ModeTimeoutAfterSend:
		s.hang(r)
		return
	}
	if op != OpAddress && !s.userOK(body) && op != OpVerify {
		envelope(w, retAccountBad, nil)
		return
	}
	s.serve(w, r, op, mode, ret, body)
}

func (s *Server) serve(w http.ResponseWriter, r *http.Request, op, mode string, ret int, body []byte) {
	switch op {
	case OpVerify:
		envelope(w, retOK, map[string]any{"match_result": s.userOK(body)})
	case carriertest.OpQuote:
		if mode == carriertest.ModeReject || mode == ModeFail {
			envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItem(failCode(mode, ret), "GW1")}})
			return
		}
		raw(w, s.opts.Quote)
	case OpPickup:
		raw(w, s.opts.PickupTime)
	case carriertest.OpCreate:
		s.create(w, r, mode, ret, body)
	case OpSearch:
		s.search(w, body)
	case carriertest.OpCancel:
		s.cancel(w, mode, ret, body)
	case carriertest.OpLabels:
		s.labels(w, r, mode, body)
	case OpFee:
		s.fee(w, body)
	case OpAddress:
		envelope(w, retOK, map[string]any{"address_download_url": "http://" + r.Host + downloadPath})
	}
}

// failCode: chế độ reject → 10019 (địa chỉ nhận không hỗ trợ); ModeFail → mã đặt bằng SetRet.
func failCode(mode string, ret int) int {
	if mode != ModeFail {
		ret = retAddress
	}
	return ret
}

// checkSign kiểm header ký theo tài liệu: thiếu → mã thiếu của bảng lỗi; sai app-id → 1005; sai chữ ký → 1007; thân
// rỗng → 1008.
func (s *Server) checkSign(r *http.Request, body []byte) int {
	appID, ts, rnd, sig := r.Header.Get("app-id"), r.Header.Get("timestamp"), r.Header.Get("random-num"), r.Header.Get("check-sign")
	switch {
	case len(bytes.TrimSpace(body)) == 0:
		return retEmpty
	case ts == "":
		return 1003
	case rnd == "":
		return 1004
	case sig == "":
		return 1006
	case appID != strconv.FormatInt(s.opts.AppID, 10):
		return 1005
	}
	if _, err := strconv.ParseInt(ts, 10, 64); err != nil {
		return 1003
	}
	if _, err := strconv.ParseInt(rnd, 10, 64); err != nil {
		return 1004
	}
	if !hmac.Equal([]byte(sig), []byte(Sign(s.opts.AppID, s.opts.AppSecret, ts, rnd, body))) {
		return retSign
	}
	return retOK
}

type userIn struct {
	UserID     json.Number `json:"user_id"`
	UserSecret string      `json:"user_secret"`
}

func (s *Server) userOK(body []byte) bool {
	var u userIn
	if json.Unmarshal(body, &u) != nil {
		return false
	}
	return u.UserID.String() == strconv.FormatInt(s.opts.UserID, 10) && u.UserSecret == s.opts.UserSecret
}

type createIn struct {
	Orders []struct {
		OrderID         string `json:"order_id"`
		FulfillmentInfo struct {
			CollectType int `json:"collect_type"`
		} `json:"fulfillment_info"`
		DeliverInfo struct {
			State string `json:"deliver_state"`
			City  string `json:"deliver_city"`
			Phone string `json:"deliver_phone"`
		} `json:"deliver_info"`
	} `json:"orders"`
}

// create tạo đơn theo order_id: đã có → fail_list 13103; chế độ reject, fail → fail_list; timeout_after_create → tạo
// rồi treo. Trả lời là mẫu CreateOrd với order_id, tracking_no của đơn vừa tạo.
func (s *Server) create(w http.ResponseWriter, r *http.Request, mode string, ret int, body []byte) {
	var in createIn
	if err := json.Unmarshal(body, &in); err != nil || len(in.Orders) != 1 || in.Orders[0].OrderID == "" ||
		in.Orders[0].DeliverInfo.State == "" || in.Orders[0].DeliverInfo.City == "" || in.Orders[0].DeliverInfo.Phone == "" {
		envelope(w, retParam, nil)
		return
	}
	id := in.Orders[0].OrderID
	if mode == carriertest.ModeReject || mode == ModeFail {
		envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItem(failCode(mode, ret), id)}})
		return
	}
	s.mu.Lock()
	if _, dup := s.orders[id]; dup {
		s.mu.Unlock()
		envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItem(retDuplicate, id)}})
		return
	}
	s.seq++
	tracking := fmt.Sprintf("SPXVN2188%08d", s.seq) // không có chuỗi giống SĐT (0 + 9 số)
	s.orders[id] = parcel{tracking: tracking, status: statusPending, routes: []route{{code: statusPending, ts: createdAt}}}
	s.mu.Unlock()
	if mode == carriertest.ModeTimeoutAfterCreate {
		s.hang(r)
		return
	}
	var rep map[string]any
	if err := json.Unmarshal(s.opts.CreateOrd, &rep); err != nil {
		http.Error(w, "mẫu tạo đơn hỏng", http.StatusInternalServerError)
		return
	}
	if d, ok := rep["data"].(map[string]any); ok {
		if os, ok := d["orders"].([]any); ok && len(os) > 0 {
			if o, ok := os[0].(map[string]any); ok {
				o["order_id"], o["tracking_no"] = id, tracking
				d["orders"] = []any{o}
			}
		}
	}
	writeJSON(w, rep)
}

type searchIn struct {
	OrderIDs    []string `json:"order_id_list"`
	TrackingNos []string `json:"tracking_no_list"`
}

// search trả đơn theo order_id_list và tracking_no_list; không thấy → fail_list 13251 như mẫu của tài liệu.
func (s *Server) search(w http.ResponseWriter, body []byte) {
	var in searchIn
	if err := json.Unmarshal(body, &in); err != nil || len(in.OrderIDs)+len(in.TrackingNos) == 0 {
		envelope(w, retParam, nil)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	orders, fails := []any{}, []any{}
	for _, id := range in.OrderIDs {
		p, ok := s.orders[id]
		if !ok {
			fails = append(fails, map[string]any{"ret_code": retNotFound, "message": "order id cannot be found", "tracking_no": "", "order_id": id})
			continue
		}
		orders = append(orders, orderOut(id, p))
	}
	for _, t := range in.TrackingNos {
		found := false
		for id, p := range s.orders {
			if p.tracking == t {
				orders, found = append(orders, orderOut(id, p)), true
			}
		}
		if !found {
			fails = append(fails, map[string]any{"ret_code": retNotFound, "message": "tracking no cannot be found", "tracking_no": t, "order_id": ""})
		}
	}
	envelope(w, retOK, map[string]any{"orders": orders, "fail_list": fails})
}

// orderOut là một dòng orders của 1.3: như mẫu của tài liệu (có sender_info, deliver_info với SĐT, message của bước
// hành trình) để adapter phải bỏ dữ liệu cá nhân; status_code là chuỗi.
func orderOut(id string, p parcel) map[string]any {
	routes := make([]any, len(p.routes))
	for i, r := range p.routes {
		routes[i] = map[string]any{"status": "Status " + r.code, "status_code": r.code, "message": "Shipper Nguyễn Văn Thử 0912345678", "timestamp": r.ts}
	}
	return map[string]any{
		"order_type": 1, "tracking_no": p.tracking, "order_id": id, "status": "Status " + p.status, "status_code": p.status,
		"sender_info":  map[string]any{"sender_state": "Thành phố Hà Nội", "sender_name": "Kho MAIN", "sender_phone": "0912345678"},
		"deliver_info": map[string]any{"deliver_state": "Thành phố Hồ Chí Minh", "deliver_name": "Khách Thử", "deliver_phone": "0987654321"},
		"routes":       routes, "remote_area_fee": nil,
	}
}

type trackingIn struct {
	TrackingNos []string `json:"tracking_no_list"`
}

func readTracking(w http.ResponseWriter, body []byte) ([]string, bool) {
	var in trackingIn
	if err := json.Unmarshal(body, &in); err != nil || len(in.TrackingNos) == 0 {
		envelope(w, retParam, nil)
		return nil, false
	}
	return in.TrackingNos, true
}

func trackingFail(code int, msg, tracking string) map[string]any {
	return map[string]any{"ret_code": code, "message": msg, "tracking_no": tracking}
}

// cancel hủy theo tracking_no_list: đơn 1001 → hủy (7001 ngay, thêm bước hành trình), vào tracking_no_list; đơn ở
// trạng thái khác (gồm đã hủy) → fail_list 13002 như môi trường thử; mã lạ → 13001; ModeFail → mã đặt bằng SetRet.
func (s *Server) cancel(w http.ResponseWriter, mode string, ret int, body []byte) {
	ts, ok := readTracking(w, body)
	if !ok {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	done, fails := []string{}, []any{}
	for _, t := range ts {
		p, found := s.byTracking(t)
		switch {
		case mode == ModeFail:
			fails = append(fails, trackingFail(ret, "Cancel Order Failed.", t))
		case !found:
			fails = append(fails, trackingFail(retCancelFail, "Cancel Order Failed.", t))
		case p.status != statusPending:
			fails = append(fails, trackingFail(retUnableCancel, "Only those orders with processing or pending pickup/dropoff status can be cancelled.", t))
		default:
			s.update(t, func(p *parcel) {
				p.status = statusCancelled
				p.routes = append(p.routes, route{code: statusCancelled, ts: createdAt + 60})
			})
			done = append(done, t)
		}
	}
	envelope(w, retOK, map[string]any{"tracking_no_list": done, "fail_list": fails})
}

// byTracking tìm vận đơn theo mã SPX (gọi khi giữ s.mu).
func (s *Server) byTracking(t string) (p parcel, found bool) {
	s.update(t, func(q *parcel) { p, found = *q, true })
	return p, found
}

// labels trả awb_link cho các mã có thật (kể cả đã hủy, như môi trường thử), fail_list 13201 cho mã lạ (như mẫu 1.5);
// ModeForeignLink → link trên host khác.
func (s *Server) labels(w http.ResponseWriter, r *http.Request, mode string, body []byte) {
	ts, ok := readTracking(w, body)
	if !ok {
		return
	}
	s.mu.Lock()
	ok2, fails := []string{}, []any{}
	for _, t := range ts {
		if _, found := s.byTracking(t); found { // đơn đã hủy vẫn có link (môi trường thử); mở link ra JSON 1000
			ok2 = append(ok2, t)
			continue
		}
		fails = append(fails, trackingFail(retLabelFail, "Get Shipping Label Failed. ", t))
	}
	s.mu.Unlock()
	link := ""
	if len(ok2) > 0 {
		host := "http://" + r.Host
		if mode == ModeForeignLink {
			host = "http://169.254.169.254"
		}
		link = host + labelPath + "?order_sn_list=" + strings.Join(ok2, ",") + "&access_token=" + labelToken
	}
	envelope(w, retOK, map[string]any{"awb_link": link, "fail_list": fails})
}

// labelFile phục vụ awb_link: access_token sai → JSON retcode 1000; có mã đã hủy (hay lạ) → JSON retcode 1000 "data
// not found in db" (như môi trường thử); còn lại → PDF. Chế độ của OpLabelFile: ModeForbidden 403, ModeRedirect 302,
// ModeRateLimited 429, ModeNotPDF thân HTML.
func (s *Server) labelFile(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.calls[OpLabelFile]++
	mode := s.modes[OpLabelFile]
	codes := strings.Split(r.URL.Query().Get("order_sn_list"), ",")
	missing := r.URL.Query().Get("access_token") != labelToken
	for _, c := range codes {
		if p, ok := s.byTracking(c); !ok || p.status == statusCancelled {
			missing = true
		}
	}
	s.mu.Unlock()
	switch mode {
	case ModeForbidden:
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	case ModeRedirect:
		http.Redirect(w, r, redirectedPath, http.StatusFound)
		return
	case carriertest.ModeRateLimited:
		w.Header().Set("Retry-After", "9")
		http.Error(w, "too many requests", http.StatusTooManyRequests)
		return
	case ModeNotPDF:
		_, _ = w.Write([]byte("<html>login</html>"))
		return
	}
	if missing {
		writeJSON(w, map[string]any{"retcode": retDataNotFound, "message": "data not found in db"})
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	_, _ = w.Write([]byte(fakePDF))
}

// fee trả 2.2 cho tracking_no_list: phí thực tế đặt bằng SetFee (0 khi chưa đặt); mã lạ → fail_list 13151.
func (s *Server) fee(w http.ResponseWriter, body []byte) {
	ts, ok := readTracking(w, body)
	if !ok {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	orders, fails := []any{}, []any{}
	for _, t := range ts {
		p, found := s.byTracking(t)
		if !found {
			fails = append(fails, trackingFail(retFeeFail, "Get Actual Shipping Fee Failed. ", t))
			continue
		}
		fee := 0.0
		if p.fee != nil {
			fee = *p.fee
		}
		orders = append(orders, map[string]any{
			"tracking_no": t, "parcel_info": map[string]any{"actual_weight": 0.9, "cod_amount": 630000},
			"fee_info": map[string]any{"payment_status": 1, "payment_role": 1, "actual_shipping_fee": fee, "basic_shipping_fee": fee},
		})
	}
	envelope(w, retOK, map[string]any{"orders": orders, "fail_list": fails})
}

func (s *Server) download(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	s.calls[OpDownload]++
	mode := s.modes[OpDownload]
	s.mu.Unlock()
	switch mode {
	case ModeForbidden:
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	case ModeRedirect:
		http.Redirect(w, r, redirectedPath, http.StatusFound)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	_, _ = w.Write(s.opts.AddressFile)
}

func failItem(code int, id string) map[string]any {
	return map[string]any{"ret_code": code, "message": "Check Order Failed.", "debug_msg": "order " + id + " failed", "order_id": id}
}

// hang treo tới khi bên gọi bỏ hay hết Hang (0 → 5 s).
func (s *Server) hang(r *http.Request) {
	t := time.NewTimer(cmp.Or(s.opts.Hang, 5*time.Second))
	defer t.Stop()
	select {
	case <-r.Context().Done():
	case <-t.C:
	}
}

func envelope(w http.ResponseWriter, code int, data any) {
	msg := "success. "
	if code != retOK {
		msg = "error " + strconv.Itoa(code)
	}
	writeJSON(w, map[string]any{"ret_code": code, "message": msg, "data": data})
}

func raw(w http.ResponseWriter, b json.RawMessage) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}
