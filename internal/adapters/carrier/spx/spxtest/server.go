// Package spxtest là máy chủ giả của SPX Express cho test (httptest): nói đúng dây của tài liệu SPX Open API
// (docs/carriers/spx.md: POST JSON, header app-id/check-sign/timestamp/random-num, chữ ký HMAC-SHA256 trên đúng byte
// thân; phong bì ret_code/message/data; lô orders + fail_list) cho 3.2 account/verify, 2.1 batch_check_order, 1.1
// get_pickup_time, 1.2 batch_create_order (order_id duy nhất: gửi lại → 13103; hỏa tốc service_type 2: 2.1 khác tỉnh → 13051, mã VN…BU; giao một phần: item_list bắt buộc — Task 625), 1.3 batch_search_order (theo
// order_id_list, tracking_no_list, có routes; trả đủ thông tin đơn đã tạo), 1.4 batch_cancel_order (chỉ đơn 1001; còn lại
// 13002 như môi trường thử), 1.5 batch_get_shipping_label (awb_link trên chính máy chủ giả, có access_token; GET link →
// PDF, đơn đã hủy → JSON retcode 1000), 1.11 update_order (v2), 1.12 confirm_order, 2.2 batch_get_asf (phí thực tế),
// 2.3 estimate_address_adjustment_fee,
// 5.1 get_address_download_url và đường tải tệp địa chỉ; cài carriertest.Harness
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
	"slices"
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
	// OpUpdate là 1.11 Update Order V2, OpConfirm là 1.12 Confirm Order.
	OpUpdate  = "update"
	OpConfirm = "confirm"
	// OpAddressFee là 2.3 Estimate Address Adjustment Fee.
	OpAddressFee = "address_fee"
)

// Chế độ lỗi riêng: ModeRet trả ret_code của lô bằng Options/SetRet; ModeFail trả đơn trong fail_list với mã đặt
// bằng SetRet; ModeForbidden trả HTTP 403 (tải tệp địa chỉ của môi trường thử).
const (
	ModeRet       = "ret"
	ModeFail      = "fail"
	ModeForbidden = "forbidden"
	// ModeRedirect trả 302 tới một đường khác (đích chuyển hướng phục vụ tệp và đếm OpRedirected).
	ModeRedirect = "redirect"
	// ModeUpdateFailed: 1.11 trả ret_code 0 nhưng nhóm giao hàng (update_info_type 2) lỗi trong
	// update_order_result_list; ModeOpFailed: 1.12 trả operation_result 2 (failed).
	ModeUpdateFailed = "update_failed"
	ModeOpFailed     = "op_failed"
	// ModeForeignLink (OpLabels): awb_link trỏ ra host khác máy chủ giả.
	ModeForeignLink = "foreign_link"
	// ModeNotPDF (OpLabelFile): link trả 200 nhưng thân không phải PDF.
	ModeNotPDF = "not_pdf"
	// Task 628 (ngoại lệ): ModeHTTP trả mã HTTP đặt bằng SetHTTP; ModeBadJSON trả 200 với thân không phải JSON (cổng
	// trung gian trả trang lỗi); ModeNoData trả ret_code 0 không có data; ModeStoredFail (chỉ 1.2) giữ đơn rồi trả
	// fail_list mã đặt bằng SetStoredFail (hãng đã tạo mà vẫn báo lỗi chung).
	ModeHTTP       = "http"
	ModeBadJSON    = "bad_json"
	ModeNoData     = "no_data"
	ModeStoredFail = "stored_fail"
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
	retLocation      = 99001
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

// route là một bước hành trình; message rỗng → câu mặc định có tên, SĐT shipper.
type route struct {
	code    string
	ts      int64
	message string
}

// parcel là một đơn đã tạo: mã SPX, mã trạng thái, thông tin đơn như 1.3 trả (các nhóm base_info, sender_info,
// fulfillment_info, deliver_info, parcel_info lấy từ thân 1.2, bỏ *_address_version vì 1.3 không có), các bước hành
// trình và phí thực tế (2.2).
type parcel struct {
	tracking, status string
	detail           map[string]any
	routes           []route
	fee, returnFee   *float64
	addrFee          *[2]float64 // 2.3: phí ship theo địa chỉ mới, phí đổi địa chỉ
}

// Server là máy chủ giả; dùng qua httptest.NewServer(s).
type Server struct {
	opts Options

	mu     sync.Mutex
	modes  map[string]string
	rets   map[string]int
	left   map[string]int    // Task 628: số yêu cầu còn lại của chế độ đặt bằng Times (hết → về bình thường)
	msgs   map[string]string // Task 628: message của trả lời lỗi đặt bằng SetMessage
	calls  map[string]int
	reqs   map[string][]Request
	orders map[string]parcel // order_id của shop → vận đơn
	seq    int
	// instantMode: chế độ lỗi chỉ cho 2.1 hỏa tốc (service_type 2), Task 625.
	instantMode string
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
	s.left = map[string]int{}
	s.msgs = map[string]string{}
	s.calls = map[string]int{}
	s.reqs = map[string][]Request{}
	s.orders = map[string]parcel{}
	s.instantMode = ""
}

// SetInstantMode đặt chế độ lỗi chỉ cho lần báo phí hỏa tốc (2.1 với service_type 2):
// carriertest.ModeFailBeforeSend → 503, carriertest.ModeTimeoutAfterSend → treo (như hang); lần báo phí tiêu chuẩn
// không bị ảnh hưởng.
func (s *Server) SetInstantMode(mode string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.instantMode = mode
}

// Item là một món của delivered_item_list (1.3) mà SetDelivered đặt.
type Item struct {
	Name string
	Qty  int
}

// SetDelivered đặt parcel_info.delivered_item_list (1.3) của vận đơn tracking: các món hãng báo đã giao.
func (s *Server) SetDelivered(tracking string, items []Item) {
	list := make([]any, len(items))
	for i, it := range items {
		list[i] = map[string]any{"item_id": 1000 + i, "item_name": it.Name, "item_weight": "", "item_price": "", "item_picture": "", "item_quantity": it.Qty}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mutate(tracking, func(p *parcel) {
		if pi, ok := p.detail["parcel_info"].(map[string]any); ok {
			pi["delivered_item_list"] = list
		}
	})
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

// SetHTTP đặt chế độ ModeHTTP của op: trả mã HTTP status (thân văn bản, không phải phong bì SPX).
func (s *Server) SetHTTP(op string, status int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.modes[op], s.rets[op] = ModeHTTP, status
}

// SetStoredFail đặt chế độ ModeStoredFail của 1.2: đơn được giữ (gửi lại cùng order_id ra 13103) mà trả lời là
// fail_list mã code.
func (s *Server) SetStoredFail(code int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.modes[carriertest.OpCreate], s.rets[carriertest.OpCreate] = ModeStoredFail, code
}

// SetMessage đặt message của trả lời lỗi của op (ModeRet, ModeFail của 1.2, 1.4); rỗng → message mặc định.
func (s *Server) SetMessage(op, msg string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.msgs[op] = msg
}

// Times giới hạn chế độ đang đặt của op cho n yêu cầu tới; sau đó op về bình thường (ví dụ "13001 một lần rồi
// thành công").
func (s *Server) Times(op string, n int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.left[op] = n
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
	s.mutate(tracking, func(p *parcel) {
		p.status = ev.RawStatus
		p.routes = append(p.routes, route{code: ev.RawStatus, ts: ts, message: stationMessage(ev)})
	})
}

// stationMessage là câu SPX viết cho chặng có tên kho; không có kho → "" (server trả câu có tên, SĐT shipper).
func stationMessage(ev fulfillment.CarrierEvent) string {
	switch {
	case ev.Station == "":
		return ""
	case ev.Heading:
		return "Đơn hàng đang được trung chuyển tới " + ev.Station
	}
	return "Đơn hàng đã đến kho " + ev.Station
}

// SetFee đặt phí thực tế (actual_shipping_fee của 2.2) của vận đơn tracking; chưa đặt thì 2.2 trả 0.
func (s *Server) SetFee(tracking string, fee float64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mutate(tracking, func(p *parcel) { p.fee = &fee })
}

// SetReturnFee đặt phí hoàn (return_shipping_fee của 2.2) của vận đơn tracking; chưa đặt thì 2.2 trả 0.
func (s *Server) SetReturnFee(tracking string, fee float64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mutate(tracking, func(p *parcel) { p.returnFee = &fee })
}

// mutate áp f lên vận đơn tracking (gọi khi giữ s.mu).
func (s *Server) mutate(tracking string, f func(*parcel)) {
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
	case "/open/api/v2/order/update_order":
		return OpUpdate, true
	case "/open/api/v1/order/confirm_order":
		return OpConfirm, true
	case "/open/api/v1/order/estimate_address_adjustment_fee":
		return OpAddressFee, true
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
	key := op
	if op == OpSearch && s.modes[op] == "" {
		key = carriertest.OpTrack
	}
	mode, ret, msg := s.modes[key], s.rets[key], s.msgs[key]
	if n, ok := s.left[key]; ok && mode != "" {
		s.left[key] = n - 1
		if n <= 1 {
			delete(s.left, key)
			delete(s.modes, key)
		}
	}
	s.mu.Unlock()
	if code := s.checkSign(r, body); code != retOK {
		envelope(w, code, nil)
		return
	}
	if s.failMode(w, r, mode, ret, msg) {
		return
	}
	if s.bodyRejected(w, op, body) {
		return
	}
	s.serve(w, r, op, mode, ret, msg, body)
}

// failMode trả lời theo chế độ lỗi chung mode (không xét thân) và báo true; chế độ khác → false.
func (s *Server) failMode(w http.ResponseWriter, r *http.Request, mode string, ret int, msg string) bool {
	switch mode {
	case carriertest.ModeRateLimited:
		w.Header().Set("Retry-After", "7")
		http.Error(w, "too many requests", http.StatusTooManyRequests)
		return true
	case carriertest.ModeFailBeforeCreate, carriertest.ModeFailBeforeSend:
		http.Error(w, "service unavailable", http.StatusServiceUnavailable)
		return true
	case carriertest.ModeAuthRevoked:
		envelope(w, retAccountLocked, nil)
		return true
	case ModeRet:
		envelopeMsg(w, ret, cmp.Or(msg, "error "+strconv.Itoa(ret)))
		return true
	case ModeHTTP:
		http.Error(w, "upstream error", ret)
		return true
	case ModeBadJSON:
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html><body>502 Bad Gateway</body></html>"))
		return true
	case ModeNoData:
		writeJSON(w, map[string]any{"ret_code": retOK, "message": "success. "})
		return true
	case carriertest.ModeTimeoutAfterSend:
		s.hang(r)
		return true
	}
	return false
}

// bodyRejected trả lỗi thân và báo true: thiếu trường bắt buộc → 11001 "<trường> can not be null or empty"
// (missingField); khóa tài khoản sai (trừ 5.1, 3.2) → 12051.
func (s *Server) bodyRejected(w http.ResponseWriter, op string, body []byte) bool {
	if f := missingField(op, body); f != "" {
		envelopeMsg(w, retParam, f+" can not be null or empty")
		return true
	}
	if op != OpAddress && !s.userOK(body) && op != OpVerify {
		envelope(w, retAccountBad, nil)
		return true
	}
	return false
}

func (s *Server) serve(w http.ResponseWriter, r *http.Request, op, mode string, ret int, msg string, body []byte) {
	switch op {
	case OpVerify:
		envelope(w, retOK, map[string]any{"match_result": s.userOK(body)})
	case carriertest.OpQuote:
		if mode == carriertest.ModeReject || mode == ModeFail {
			envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItem(failCode(mode, ret), "GW1")}})
			return
		}
		s.quote(w, r, body)
	case OpPickup:
		raw(w, s.opts.PickupTime)
	case carriertest.OpCreate:
		s.create(w, r, mode, ret, msg, body)
	case OpSearch:
		s.search(w, body)
	case carriertest.OpCancel:
		s.cancel(w, mode, ret, msg, body)
	case carriertest.OpLabels:
		s.labels(w, r, mode, body)
	case OpFee:
		s.fee(w, body)
	case OpAddress:
		envelope(w, retOK, map[string]any{"address_download_url": "http://" + r.Host + downloadPath})
	case OpUpdate:
		s.update(w, mode, body)
	case OpConfirm:
		s.confirm(w, mode, body)
	case OpAddressFee:
		s.addressFee(w, body)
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

// Hằng của Task 625: 13051 là mã 2.1 trả khi hỏa tốc khác vùng (gọi thật 30/11: NotSupportDeliverAddressErrorCode);
// phí hỏa tốc nội vùng HCM → HCM 15.000 đ (gọi thật); phí giao một phần là số giả.
const (
	serviceInstant  = 2
	retInstantArea  = 13051
	instantFee      = 15000
	partialFeeValue = 3000
)

type quoteIn struct {
	Orders []struct {
		BaseInfo struct {
			ServiceType int `json:"service_type"`
		} `json:"base_info"`
		SenderInfo struct {
			State string `json:"sender_state"`
		} `json:"sender_info"`
		FulfillmentInfo struct {
			Partial int `json:"allow_partial_delivery"`
		} `json:"fulfillment_info"`
		DeliverInfo struct {
			State string `json:"deliver_state"`
		} `json:"deliver_info"`
	} `json:"orders"`
}

// quote là 2.1: mẫu Quote của tài liệu; hỏa tốc (service_type 2) khác tỉnh → fail_list 13051, cùng tỉnh → mẫu với
// estimated_shipping_fee 15.000; allow_partial_delivery 1 → partial_delivery_service_fee 3.000.
func (s *Server) quote(w http.ResponseWriter, r *http.Request, body []byte) {
	var in quoteIn
	if err := json.Unmarshal(body, &in); err != nil || len(in.Orders) != 1 {
		envelope(w, retParam, nil)
		return
	}
	o := in.Orders[0]
	if o.BaseInfo.ServiceType == serviceInstant {
		s.mu.Lock()
		mode := s.instantMode
		s.mu.Unlock()
		switch mode {
		case carriertest.ModeFailBeforeSend:
			http.Error(w, "service unavailable", http.StatusServiceUnavailable)
			return
		case carriertest.ModeTimeoutAfterSend:
			s.hang(r)
			return
		}
		if o.SenderInfo.State != o.DeliverInfo.State {
			envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItem(retInstantArea, "")}})
			return
		}
	}
	writeSample(w, s.opts.Quote, func(q map[string]any) {
		if o.BaseInfo.ServiceType == serviceInstant {
			q["estimated_shipping_fee"] = instantFee
		}
		if o.FulfillmentInfo.Partial == 1 {
			q["partial_delivery_service_fee"] = partialFeeValue
		}
	})
}

// writeSample trả mẫu tmpl (phong bì ret_code/message/data của tài liệu) sau khi set sửa đơn đầu của data.orders (chỉ
// giữ đơn đó); mẫu hỏng → 500.
func writeSample(w http.ResponseWriter, tmpl json.RawMessage, set func(map[string]any)) {
	var rep map[string]any
	if err := json.Unmarshal(tmpl, &rep); err != nil {
		http.Error(w, "mẫu trả lời hỏng", http.StatusInternalServerError)
		return
	}
	if d, ok := rep["data"].(map[string]any); ok {
		if os, ok := d["orders"].([]any); ok && len(os) > 0 {
			if o, ok := os[0].(map[string]any); ok {
				set(o)
				d["orders"] = []any{o}
			}
		}
	}
	writeJSON(w, rep)
}

type itemIn struct {
	Name     string `json:"item_name"`
	Weight   string `json:"item_weight"`
	Price    string `json:"item_price"`
	Quantity int    `json:"item_quantity"`
}

// itemsOK: item_list của 1.2 khi giao một phần — không rỗng, mỗi món có tên, gam và giá dạng chuỗi số, số lượng > 0.
func itemsOK(items []itemIn) bool {
	if len(items) == 0 {
		return false
	}
	for _, it := range items {
		_, errW := strconv.Atoi(it.Weight)
		_, errP := strconv.ParseInt(it.Price, 10, 64)
		if strings.TrimSpace(it.Name) == "" || errW != nil || errP != nil || it.Quantity <= 0 {
			return false
		}
	}
	return true
}

type createIn struct {
	Orders []struct {
		OrderID  string `json:"order_id"`
		BaseInfo struct {
			ServiceType int `json:"service_type"`
		} `json:"base_info"`
		FulfillmentInfo struct {
			CollectType int `json:"collect_type"`
			Partial     int `json:"allow_partial_delivery"`
		} `json:"fulfillment_info"`
		ParcelInfo struct {
			Items []itemIn `json:"item_list"`
		} `json:"parcel_info"`
	} `json:"orders"`
}

// create tạo đơn theo order_id: đã có → fail_list 13103; chế độ reject, fail → fail_list; timeout_after_create → tạo
// rồi treo. Trả lời là mẫu CreateOrd với order_id, tracking_no của đơn vừa tạo.
func (s *Server) create(w http.ResponseWriter, r *http.Request, mode string, ret int, msg string, body []byte) {
	var in createIn
	// Trường bắt buộc đã kiểm ở missingField; order_id (tài liệu: N) máy giả cần để giữ đơn và trả 13103.
	if err := json.Unmarshal(body, &in); err != nil || len(in.Orders) != 1 || in.Orders[0].OrderID == "" {
		envelope(w, retParam, nil)
		return
	}
	if in.Orders[0].FulfillmentInfo.Partial == 1 && !itemsOK(in.Orders[0].ParcelInfo.Items) {
		envelope(w, retParam, nil)
		return
	}
	id := in.Orders[0].OrderID
	if mode == carriertest.ModeReject || mode == ModeFail {
		envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItemMsg(failCode(mode, ret), id, msg)}})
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
	if in.Orders[0].BaseInfo.ServiceType == serviceInstant {
		tracking = fmt.Sprintf("VN26326%07dBU", s.seq) // dạng mã hỏa tốc của gọi thật (VN263264942957BU)
	}
	s.orders[id] = parcel{tracking: tracking, status: statusPending, detail: detailOf(body), routes: []route{{code: statusPending, ts: createdAt}}}
	s.mu.Unlock()
	switch mode {
	case carriertest.ModeTimeoutAfterCreate:
		s.hang(r)
		return
	case ModeStoredFail:
		envelope(w, retOK, map[string]any{"orders": []any{}, "fail_list": []any{failItemMsg(ret, id, msg)}})
		return
	}
	writeSample(w, s.opts.CreateOrd, func(o map[string]any) { o["order_id"], o["tracking_no"] = id, tracking })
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
		routes[i] = map[string]any{"status": "Status " + r.code, "status_code": r.code, "message": cmp.Or(r.message, "Shipper Nguyễn Văn Thử 0912345678"), "timestamp": r.ts}
	}
	out := map[string]any{
		"order_type": 1, "tracking_no": p.tracking, "order_id": id, "status": "Status " + p.status, "status_code": p.status,
		"sender_info":  map[string]any{"sender_state": "Thành phố Hà Nội", "sender_name": "Kho MAIN", "sender_phone": "0912345678"},
		"deliver_info": map[string]any{"deliver_state": "Thành phố Hồ Chí Minh", "deliver_name": "Khách Thử", "deliver_phone": "0987654321"},
		"routes":       routes, "remote_area_fee": nil,
		// Hình dạng thật của môi trường thử (28/12/2026).
		"sort_code_info": map[string]any{"r_first_sort_code": "104125", "r_third_sort_code": "", "return_first_sort_code": "Test RR pickup"},
	}
	for k, v := range p.detail {
		out[k] = clone(v)
	}
	return out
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
func (s *Server) cancel(w http.ResponseWriter, mode string, ret int, msg string, body []byte) {
	ts, ok := readTracking(w, body)
	if !ok {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	done, fails := []string{}, []any{}
	for _, t := range ts {
		p, found := s.parcelOf(t)
		switch {
		case mode == ModeFail:
			fails = append(fails, trackingFail(ret, cmp.Or(msg, "Cancel Order Failed."), t))
		case !found:
			fails = append(fails, trackingFail(retCancelFail, "Cancel Order Failed.", t))
		case p.status != statusPending:
			fails = append(fails, trackingFail(retUnableCancel, "Only those orders with processing or pending pickup/dropoff status can be cancelled.", t))
		default:
			s.mutate(t, func(p *parcel) {
				p.status = statusCancelled
				p.routes = append(p.routes, route{code: statusCancelled, ts: createdAt + 60})
			})
			done = append(done, t)
		}
	}
	envelope(w, retOK, map[string]any{"tracking_no_list": done, "fail_list": fails})
}

// parcelOf tìm vận đơn theo mã SPX (gọi khi giữ s.mu).
func (s *Server) parcelOf(t string) (p parcel, found bool) {
	s.mutate(t, func(q *parcel) { p, found = *q, true })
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
		if _, found := s.parcelOf(t); found { // đơn đã hủy vẫn có link (môi trường thử); mở link ra JSON 1000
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
		if p, ok := s.parcelOf(c); !ok || p.status == statusCancelled {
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

// fee trả 2.2 cho tracking_no_list: phí thực tế đặt bằng SetFee, phí hoàn bằng SetReturnFee (0 khi chưa đặt); mã lạ → fail_list 13151.
func (s *Server) fee(w http.ResponseWriter, body []byte) {
	ts, ok := readTracking(w, body)
	if !ok {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	orders, fails := []any{}, []any{}
	for _, t := range ts {
		p, found := s.parcelOf(t)
		if !found {
			fails = append(fails, trackingFail(retFeeFail, "Get Actual Shipping Fee Failed. ", t))
			continue
		}
		fee, ret := 0.0, 0.0
		if p.fee != nil {
			fee = *p.fee
		}
		if p.returnFee != nil {
			ret = *p.returnFee
		}
		orders = append(orders, map[string]any{
			"tracking_no": t, "parcel_info": map[string]any{"actual_weight": 0.9, "cod_amount": 630000},
			"fee_info": map[string]any{
				"payment_status": 1, "payment_role": 1, "actual_shipping_fee": fee, "basic_shipping_fee": fee,
				"return_shipping_fee": ret,
			},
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
	return failItemMsg(code, id, "")
}

// failItemMsg là dòng fail_list với message msg (rỗng → "Check Order Failed.").
func failItemMsg(code int, id, msg string) map[string]any {
	return map[string]any{"ret_code": code, "message": cmp.Or(msg, "Check Order Failed."), "debug_msg": "order " + id + " failed", "order_id": id}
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

// envelopeMsg là phong bì lỗi có message riêng (như SPX thật ghi chi tiết lỗi).
func envelopeMsg(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, map[string]any{"ret_code": code, "message": msg, "data": nil})
}

func raw(w http.ResponseWriter, b json.RawMessage) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

// Phần 1.11, 1.12 (Task 618).

// Mã của bảng lỗi mà 1.11, 1.12 trả: 13401 Update Order Failed, 13403 Confirm Order Failed.
const (
	retUpdateFailed  = 13401
	retConfirmFailed = 13403
)

// detailGroups là các nhóm thông tin đơn của 1.3 (cũng là các nhóm của thân 1.11).
var detailGroups = []string{"base_info", "sender_info", "fulfillment_info", "deliver_info", "parcel_info"} //nolint:gochecknoglobals // bảng hằng của máy chủ giả

// fullStates là tên tỉnh đầy đủ mà SPX thật lưu và trả ở 1.3 cho tên ngắn của tệp địa chỉ (gọi thật 30/11: 1.3 trả
// "Thành phố Hà Nội"); chỉ các tỉnh của dữ liệu test. 2.3 chỉ nhận tên đầy đủ.
var fullStates = map[string]string{ //nolint:gochecknoglobals // bảng hằng của máy chủ giả
	"Hà Nội": "Thành phố Hà Nội", "Hồ Chí Minh": "Thành phố Hồ Chí Minh", "Ninh Bình": "Tỉnh Ninh Bình",
}

// detailOf lấy các nhóm thông tin đơn từ thân 1.2 (một đơn) như 1.3 trả: tỉnh theo tên đầy đủ (fullStates), bỏ
// *_address_version (1.3 không có), thêm
// *_district rỗng (địa chỉ 2 cấp), giờ lấy 0 khi đơn không có (drop off), item_list rỗng; vas_info chỉ còn
// collect_fee_amount.
func detailOf(body []byte) map[string]any {
	var in struct {
		Orders []map[string]any `json:"orders"`
	}
	if json.Unmarshal(body, &in) != nil || len(in.Orders) != 1 {
		return nil
	}
	out := map[string]any{}
	for _, g := range detailGroups {
		m, _ := in.Orders[0][g].(map[string]any)
		if m == nil {
			m = map[string]any{}
		}
		out[g] = m
	}
	for _, side := range []string{"sender", "deliver"} {
		m, _ := out[side+"_info"].(map[string]any)
		delete(m, side+"_address_version")
		if st, _ := m[side+"_state"].(string); fullStates[st] != "" {
			m[side+"_state"] = fullStates[st]
		}
		if _, ok := m[side+"_district"]; !ok {
			m[side+"_district"] = ""
		}
	}
	if fi, ok := out["fulfillment_info"].(map[string]any); ok { // đơn drop off: 1.3 thật trả giờ lấy 0 (gọi thật 30/11)
		for _, k := range []string{"pickup_time", "pickup_time_range_id"} {
			if _, has := fi[k]; !has {
				fi[k] = 0.0
			}
		}
	}
	if pi, ok := out["parcel_info"].(map[string]any); ok && pi["item_list"] == nil {
		pi["item_list"] = []any{}
	}
	if v, ok := in.Orders[0]["vas_info"].(map[string]any); ok {
		out["vas_info"] = map[string]any{"collect_fee_amount": v["collect_fee_amount"]}
	}
	return out
}

// clone sao sâu một giá trị JSON đã giải (map, mảng).
func clone(v any) any {
	switch x := v.(type) {
	case map[string]any:
		m := make(map[string]any, len(x))
		for k, e := range x {
			m[k] = clone(e)
		}
		return m
	case []any:
		a := make([]any, len(x))
		for i, e := range x {
			a[i] = clone(e)
		}
		return a
	}
	return v
}

// byTracking trả order_id của vận đơn tracking (gọi khi giữ s.mu).
func (s *Server) byTracking(tracking string) (string, bool) {
	for id, p := range s.orders {
		if p.tracking == tracking {
			return id, true
		}
	}
	return "", false
}

// Detail trả trường field của nhóm group trong thông tin đơn của vận đơn tracking (nil khi không có).
func (s *Server) Detail(tracking, group, field string) any {
	s.mu.Lock()
	defer s.mu.Unlock()
	id, ok := s.byTracking(tracking)
	if !ok {
		return nil
	}
	m, _ := s.orders[id].detail[group].(map[string]any)
	return m[field]
}

// DropDetail xóa trường field của nhóm group khỏi thông tin đơn mà 1.3 trả (giả 1.3 trả thiếu, như tài liệu cảnh báo
// ngay sau khi tạo).
func (s *Server) DropDetail(tracking, group, field string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id, ok := s.byTracking(tracking); ok {
		if m, ok := s.orders[id].detail[group].(map[string]any); ok {
			delete(m, field)
		}
	}
}

// fixed là các trường "không được sửa, phải gửi giá trị cũ" của 1.11 (service_type, payment_role,
// high_value_processing_collection, collect_type, express_insured_value); trường bắt buộc kiểm ở missingField.
var (
	fixed = [][2]string{ //nolint:gochecknoglobals // bảng hằng của máy chủ giả
		{"base_info", "service_type"},
		{"fulfillment_info", "payment_role"},
		{"fulfillment_info", "high_value_processing_collection"},
		{"fulfillment_info", "collect_type"},
		{"parcel_info", "express_insured_value"},
	}
	// deliverAddress là trường giao hàng chỉ sửa được "before Pickup/Dropoff" (1.11).
	deliverAddress = []string{"deliver_state", "deliver_city", "deliver_district", "deliver_detail_address"} //nolint:gochecknoglobals // bảng hằng
)

type updateIn struct {
	Order map[string]json.RawMessage `json:"order"`
}

// update là 1.11: một đơn theo tracking_no (thiếu trường bắt buộc, *_district rỗng mà không có *_address_version = 2
// → 11001 ở missingField; gọi thật 30/11: "sender district can not be null or empty"); SĐT không phải tối đa 9 chữ số
// → 11001; vận đơn lạ, đổi
// trường không được sửa, pickup_time hay pickup_time_range_id bằng 0 → 13401 (gọi thật 30/11: "value '0' must be
// greater than '0'"); đổi địa chỉ giao khi đơn không còn 1001 (đã lấy) → nhóm 2 lỗi trong
// update_order_result_list (không áp); còn lại áp nhóm giao hàng vào đơn và trả nhóm 2 thành công với diff_field_list.
func (s *Server) update(w http.ResponseWriter, mode string, body []byte) {
	tracking, groups, ok := parseUpdate(body)
	if !ok {
		envelope(w, retParam, nil)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	id, ok := s.byTracking(tracking)
	if !ok || changesFixed(s.orders[id].detail, groups) || zeroPickup(groups["fulfillment_info"]) {
		envelope(w, retUpdateFailed, nil)
		return
	}
	delete(groups["deliver_info"], "deliver_address_version") // 1.3 không trả trường này
	p := s.orders[id]
	diff, addrChanged := deliverDiff(p.detail, groups["deliver_info"])
	result := map[string]any{"update_info_type": "2", "result_msg": "success", "result_code": retOK, "diff_field_list": diff}
	if mode == ModeUpdateFailed || (addrChanged && p.status != statusPending) {
		result["result_msg"], result["result_code"] = "failed", retUpdateFailed
	} else {
		p.detail["deliver_info"] = groups["deliver_info"]
	}
	envelope(w, retOK, map[string]any{
		"order_id": id, "tracking_no": tracking, "update_order_result_list": []any{result}, "channel_code": "x",
	})
}

// parseUpdate đọc thân 1.11: tracking_no, đủ năm nhóm, SĐT đúng dạng 1.11; sai → false.
func parseUpdate(body []byte) (string, map[string]map[string]any, bool) {
	var in updateIn
	var tracking string
	if json.Unmarshal(body, &in) != nil || json.Unmarshal(in.Order["tracking_no"], &tracking) != nil || tracking == "" {
		return "", nil, false
	}
	groups := map[string]map[string]any{}
	for _, g := range detailGroups {
		var m map[string]any
		if json.Unmarshal(in.Order[g], &m) != nil || m == nil {
			return "", nil, false
		}
		groups[g] = m
	}
	sp, _ := groups["sender_info"]["sender_phone"].(string)
	dp, _ := groups["deliver_info"]["deliver_phone"].(string)
	return tracking, groups, phone9OK(sp) && phone9OK(dp)
}

// zeroPickup: thân 1.11 có pickup_time hay pickup_time_range_id bằng 0 (SPX thật từ chối; đơn drop off phải bỏ trường).
func zeroPickup(f map[string]any) bool {
	for _, k := range []string{"pickup_time", "pickup_time_range_id"} {
		if v, ok := f[k]; ok && fmt.Sprint(v) == "0" {
			return true
		}
	}
	return false
}

// changesFixed: thân 1.11 đổi một trường "không được sửa, phải gửi giá trị cũ" so với đơn đã lưu.
func changesFixed(detail map[string]any, groups map[string]map[string]any) bool {
	for _, f := range fixed {
		old, _ := detail[f[0]].(map[string]any)
		if fmt.Sprint(old[f[1]]) != fmt.Sprint(groups[f[0]][f[1]]) {
			return true
		}
	}
	return false
}

// deliverDiff là các trường giao hàng đổi so với đơn đã lưu, và có đổi địa chỉ (tỉnh, phường, quận, chi tiết) không.
func deliverDiff(detail map[string]any, in map[string]any) ([]string, bool) {
	old, _ := detail["deliver_info"].(map[string]any)
	var diff []string
	for k, v := range in {
		if fmt.Sprint(old[k]) != fmt.Sprint(v) {
			diff = append(diff, k)
		}
	}
	addr := slices.ContainsFunc(deliverAddress, func(f string) bool { return fmt.Sprint(old[f]) != fmt.Sprint(in[f]) })
	return diff, addr
}

// phone9OK: SĐT của 1.11 là chuỗi chữ số, tối đa 9 chữ số (tài liệu "max length: 9 digits Must be numeric").
func phone9OK(p string) bool {
	if p == "" || len(p) > 9 {
		return false
	}
	for _, c := range p {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// addressFeeIn là thân 2.3 (phẳng); trường bắt buộc đã kiểm ở missingField.
type addressFeeIn struct {
	TrackingNo   string `json:"tracking_no"`
	SenderState  string `json:"sender_state"`
	SenderCity   string `json:"sender_city"`
	DeliverState string `json:"deliver_state"`
	DeliverCity  string `json:"deliver_city"`
}

// SetAddressFee đặt phí 2.3 trả cho vận đơn tracking (mặc định ship 30 000, đổi địa chỉ 0 như môi trường thử).
func (s *Server) SetAddressFee(tracking string, shipping, adjust float64) {
	s.mutate(tracking, func(p *parcel) { p.addrFee = &[2]float64{shipping, adjust} })
}

// addressFee là 2.3: thiếu trường bắt buộc (tỉnh, phường, địa chỉ chi tiết hai bên; quận khi không có
// *_address_version = 2) → 11001 ở missingField; tỉnh không phải tên đầy đủ SPX lưu → 99001 "location
// [<tỉnh> <phường>] not found" (gọi thật 30/11); vận đơn lạ → 13251; còn lại ret 0 với các phí.
func (s *Server) addressFee(w http.ResponseWriter, body []byte) {
	var in addressFeeIn
	if json.Unmarshal(body, &in) != nil {
		envelope(w, retParam, nil)
		return
	}
	full := func(st string) bool {
		for _, f := range fullStates {
			if f == st {
				return true
			}
		}
		return false
	}
	if !full(in.SenderState) || !full(in.DeliverState) {
		bad, city := in.DeliverState, in.DeliverCity
		if !full(in.SenderState) {
			bad, city = in.SenderState, in.SenderCity
		}
		envelopeMsg(w, retLocation, "location ["+bad+" "+city+"] not found")
		return
	}
	s.mu.Lock()
	id, ok := s.byTracking(in.TrackingNo)
	fee := [2]float64{30000, 0}
	if ok && s.orders[id].addrFee != nil {
		fee = *s.orders[id].addrFee
	}
	s.mu.Unlock()
	if !ok {
		envelope(w, retNotFound, nil)
		return
	}
	envelope(w, retOK, map[string]any{
		"order_id": id, "tracking_no": in.TrackingNo, "estimated_shipping_fee": fee[0], "basic_shipping_fee": fee[0],
		"address_adjustment_fee": fee[1], "cod_service_fee": 0, "high_value_processing_fee": 0, "vat_fee": 0,
		"voucher_shipping_fee": 0,
	})
}

type confirmIn struct {
	TrackingNo string `json:"tracking_no"`
	Operation  int    `json:"operation"`
}

// confirm là 1.12: operation 1 (return) hay 2 (re-attempt), khác → 11001; vận đơn lạ → 13403; ModeOpFailed →
// operation_result 2; còn lại 1. Tài liệu không nói trạng thái nào gọi được nên máy chủ giả không chặn theo trạng
// thái (ca từ chối dựng bằng SetRet, ví dụ 13404).
func (s *Server) confirm(w http.ResponseWriter, mode string, body []byte) {
	var in confirmIn
	if json.Unmarshal(body, &in) != nil || in.TrackingNo == "" || (in.Operation != 1 && in.Operation != 2) {
		envelope(w, retParam, nil)
		return
	}
	s.mu.Lock()
	_, ok := s.byTracking(in.TrackingNo)
	s.mu.Unlock()
	if !ok {
		envelope(w, retConfirmFailed, nil)
		return
	}
	res := 1
	if mode == ModeOpFailed {
		res = 2
	}
	envelope(w, retOK, map[string]any{"tracking_no": in.TrackingNo, "operation_result": res})
}
