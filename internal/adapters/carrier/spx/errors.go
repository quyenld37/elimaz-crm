package spx

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// kind là loại việc của một lời gọi: quyết định hạn giờ và nghĩa của lỗi sau khi đã gửi. Tạo vận đơn (1.2), hủy
// (1.4) và việc ghi (sửa đơn 1.11, giao lại 1.12) đổi gì ở hãng (có "không rõ hãng đã làm chưa"); kiểm khóa, báo
// phí, khung lấy hàng, tra, phí thực tế, nhãn, địa giới không đổi gì nên lỗi tạm là chưa gửi, gửi lại được.
type kind int

const (
	kindRead kind = iota
	kindQuote
	kindCreate
	kindWrite
	kindCancel
)

// Hạn giờ client (Global Constraints M3): báo phí 10 s, tạo vận đơn 20 s, còn lại 15 s.
func (k kind) timeout() time.Duration {
	switch k {
	case kindQuote:
		return 10 * time.Second
	case kindCreate, kindWrite:
		return 20 * time.Second
	case kindRead, kindCancel:
	}
	return 15 * time.Second
}

// Mã lỗi (CarrierError.Code) của adapter; mã của SPX là spx_<ret_code>, của HTTP là http_<mã>.
const (
	codeUnmapped     = "address_unmapped"
	codeNoCreds      = "spx_no_credentials" //nolint:gosec // G101: mã lỗi, không phải khóa
	codeCredentials  = "spx_credentials"
	codeDuplicate    = "spx_13103_duplicate"
	codeService      = "spx_service"
	codeNoPickup     = "spx_no_pickup_slot"
	codeWeight       = "spx_weight_limit"
	codeSize         = "spx_size_limit"
	codeCOD          = "spx_cod_limit"
	codeInsured      = "spx_insured_limit"
	codePhone        = "spx_phone_invalid"
	codeOrderID      = "spx_order_id_too_long"
	codeAddrDownload = "spx_address_download"
	codeAddrFile     = "spx_address_file"
	codeAddrFileV0   = "spx_address_file_v0"
	codeNoParent     = "no_parent"
	codeBadReply     = "bad_reply"
	codeTransport    = "transport"
	codeDial         = "dial"
	codeBuildRequest = "build_request"
	// Task 618: tùy chọn giao, sửa đơn (1.11).
	codeInspectionView = "spx_inspection_view"
	// Task 625: hỏa tốc không hỗ trợ COD và các tùy chọn (1.2), giao một phần (allow_partial_delivery, item_list).
	codeInstantCOD    = "spx_instant_cod"
	codeInstantOption = "spx_instant_option"
	// Task 629: hỏa tốc chỉ nhận hàng khi hãng tới lấy; chọn cả hai cách giao.
	codeInstantDropOff = "spx_instant_dropoff"
	codeHandover       = "spx_handover"
	// Task 631: hỏa tốc tắt theo cấu hình (SPX_INSTANT_ENABLED), chặn trước mạng.
	codeInstantDisabled = "spx_instant_disabled"
	codePartialDelivery = "spx_partial_delivery"
	codePartialItems    = "spx_partial_items"
	codeDeclaredValue   = "spx_declared_value_required"
	codeAfterPickup     = "spx_update_after_pickup"
	codeUpdateClosed    = "spx_update_closed"
	codeIncomplete      = "spx_detail_incomplete"
	codeNoTracking      = "spx_no_tracking"
	codeLabelCount      = "spx_label_count"
	codeLabelHost       = "spx_label_host"
	codeLabelRedir      = "spx_label_redirect"
	codeLabelMissing    = "spx_label_not_found"
	codeInvalidPDF      = "invalid_pdf"
	codeTooLarge        = "too_large"

	// Task 626: trường tài liệu ghi bắt buộc rỗng ở dữ liệu CRM → chặn trước (không để SPX trả 11001).
	codeMissing = "spx_missing_field"
)

// ret_code của Guide "Error codes mapping" mà adapter xử lý riêng.
const (
	retOK             = 0
	retAppStatus      = 1001
	retRepeat         = 1002
	retNoTimestamp    = 1003
	retNoRandom       = 1004
	retInvalidAppID   = 1005
	retNoSign         = 1006
	retSignFailed     = 1007
	retEmptyBody      = 1008
	retExpired        = 1009
	retVerifyAccount  = 12051
	retAccountLocked  = 12052
	retDuplicateOrder = 13103
	// 13101 CreateOrderFailedCode (1.2); kèm "order id duplicate" thì là trùng mã (duplicateOrder).
	retCreateFailed = 13101
	retUnableCancel = 13002
	retNotFound     = 13251
	retCutoff       = 10080
	retServerError  = 99001
	retDBRead       = 99002
	retNoRecord     = 99003
	retBusy         = 99004
	// 13407 TicketResolveFailedCode (1.12): "confirm failed because of inner problem, please try again".
	retConfirmRetry = 13407
	// 13001 CancelOrderFailedCode (1.4): "Cancel Order Failed." (không nói lý do; sự cố 01/12/2026).
	retCancelFailed = 13001
)

// maxMessage là số ký tự tối đa của thông điệp hãng giữ lại cho nhân viên đọc.
const maxMessage = 200

// generic cho biết ret là mã "thất bại chung" của Guide "Error codes mapping" (Task 628): bảng chỉ ghi "... Failed"
// không nói lý do (13001 hủy, 13101 tạo, 13102, 13151 phí thực tế, 13201 nhãn, 13301 khung lấy hàng, 13401 sửa đơn,
// 13403 xác nhận), "unexpected error" (10020, 10044, 10045, 10052), "try again" (10049 lấy AWB, 13407). Không coi là
// từ chối vĩnh viễn: chưa gửi, gửi lại an toàn (SafeRetry) — tạo gửi lại cùng order_id (13103 → tra 1.3), hủy lần hai
// ra 13002 → tra 1.3. Không thuộc tập: mã nói rõ sai dữ liệu (11001, 13051, 10001…), 13251 (thực tế là "không thấy
// đơn", Task 129), 13002, 13402, 13404–13406 (trạng thái không cho).
func generic(ret int) bool {
	switch ret {
	case retCancelFailed, retCreateFailed, 13102, 13151, 13201, 13301, 13401, 13403, retConfirmRetry,
		10020, 10044, 10045, 10049, 10052:
		return true
	}
	return false
}

// safe là lỗi "thất bại chung" ret kèm thông điệp msg của hãng: chưa gửi, gửi lại an toàn.
func safe(ret int, msg string) *fulfillment.CarrierError {
	ce := notSent(code(ret))
	ce.SafeRetry, ce.Message = true, cleanMessage(msg)
	return ce
}

// cleanMessage che dữ liệu cá nhân, khóa (logging.ScrubText) trong thông điệp của hãng và cắt còn maxMessage ký tự.
func cleanMessage(msg string) string {
	msg = strings.TrimSpace(logging.ScrubText(msg))
	if r := []rune(msg); len(r) > maxMessage {
		msg = string(r[:maxMessage]) + "…"
	}
	return msg
}

// withMessage gắn thông điệp msg của hãng (đã che) vào ce.
func withMessage(ce *fulfillment.CarrierError, msg string) *fulfillment.CarrierError {
	ce.Message = cleanMessage(msg)
	return ce
}

// retryAfterDefault là thời gian chờ khi hãng trả 429 mà không có Retry-After đọc được.
const retryAfterDefault = 30 * time.Second

var (
	errStatus  = errors.New("spx: hãng trả lời lỗi")
	errUnknown = errors.New("spx: không rõ hãng đã làm chưa (tạo hay hủy vận đơn)")
	// errUnknownWrite: việc ghi (1.11, 1.12) đã gửi mà không có trả lời dùng được.
	errUnknownWrite = errors.New("spx: không rõ hãng đã nhận yêu cầu chưa")
)

func code(ret int) string { return "spx_" + strconv.Itoa(ret) }

// classifyHTTP phân lớp trả lời có mã HTTP khác 200 (tài liệu không nói, theo thông lệ): 401, 403 → auth; 429 →
// rate_limited theo Retry-After; 503 → chưa gửi; 4xx khác → từ chối; 5xx khác → tạo vận đơn không rõ, việc khác chưa
// gửi.
func classifyHTTP(k kind, status int, h http.Header) *fulfillment.CarrierError {
	c := "http_" + strconv.Itoa(status)
	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return authErr(c)
	case http.StatusTooManyRequests:
		ce := notSent(c)
		ce.Class, ce.RetryAfter = fulfillment.ClassRateLimited, retryAfter(h)
		return ce
	case http.StatusServiceUnavailable:
		return notSent(c)
	}
	if status/100 == 4 {
		return rejected(c, "")
	}
	return afterSend(k, c)
}

// classifyRet phân lớp ret_code khác 0 của cả lô theo bảng mã của tài liệu: app-id/app-secret/chữ ký sai, khóa tài
// khoản sai hay bị khóa → auth; thiếu header, thân rỗng (lỗi của adapter) → permanent; timestamp quá cũ, hãng bận →
// chưa gửi; mã "thất bại chung" (generic) → chưa gửi, gửi lại an toàn; yêu cầu trùng, lỗi nội bộ → tạo/ghi không rõ,
// việc khác chưa gửi; còn lại (11001 tham số, 13402–13406, 10xxx nói rõ dữ liệu, mã lạ) → từ chối. msg: message của
// phong bì (đã che khi gắn vào lỗi).
func classifyRet(k kind, ret int, msg string) *fulfillment.CarrierError {
	switch {
	case generic(ret):
		return safe(ret, msg)
	case ret == retAppStatus, ret == retInvalidAppID, ret == retSignFailed, ret == retVerifyAccount,
		ret == retAccountLocked:
		return withMessage(authErr(code(ret)), msg)
	case ret == retNoTimestamp, ret == retNoRandom, ret == retNoSign, ret == retEmptyBody:
		return withMessage(&fulfillment.CarrierError{Class: fulfillment.ClassPermanent, Code: code(ret), Err: errStatus}, msg)
	case ret == retExpired, ret == retBusy:
		return withMessage(notSent(code(ret)), msg)
	case ret == retRepeat, ret == retServerError, ret == retDBRead, ret == retNoRecord:
		return withMessage(afterSend(k, code(ret)), msg)
	}
	return withMessage(rejected(code(ret), ""), msg)
}

// classifyFail phân lớp dòng f của fail_list (đơn đó chưa được nhận): mã "thất bại chung" → chưa gửi, gửi lại an
// toàn; 10080 hết giờ chốt lấy hàng → chưa gửi (gửi lại lấy khung mới); lỗi nội bộ 99001–99003 → tạo không rõ; 99004
// bận → chưa gửi; còn lại → từ chối. Thông điệp của dòng (đã che) gắn vào lỗi.
func classifyFail(k kind, f failItem) *fulfillment.CarrierError {
	switch f.RetCode {
	case retCutoff, retBusy:
		return withMessage(notSent(code(f.RetCode)), f.Message)
	case retServerError, retDBRead, retNoRecord:
		return withMessage(afterSend(k, code(f.RetCode)), f.Message)
	}
	if generic(f.RetCode) {
		return safe(f.RetCode, f.Message)
	}
	return withMessage(rejected(code(f.RetCode), ""), f.Message)
}

// afterSend là lỗi sau khi yêu cầu đã tới hãng mà không có trả lời dùng được: tạo, hủy vận đơn, việc ghi → không rõ
// (in_doubt); việc khác → chưa gửi, gửi lại được.
func afterSend(k kind, c string) *fulfillment.CarrierError {
	switch k {
	case kindCreate, kindCancel:
		return &fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: c, Err: errUnknown}
	case kindWrite:
		return &fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: c, Err: errUnknownWrite}
	case kindRead, kindQuote:
	}
	return notSent(c)
}

func notSent(c string) *fulfillment.CarrierError {
	return &fulfillment.CarrierError{Class: fulfillment.ClassNotSentRetry, Code: c, Err: fulfillment.ErrNotSent}
}

// rejected là hãng (hay adapter, trước khi gọi) từ chối dữ liệu; msg là câu tiếng Việt cho người đọc (rỗng: không
// có), không bao giờ chứa SĐT, địa chỉ. Câu hiện trên đơn sau logging.ScrubText: tránh các nhãn bị che ("số điện
// thoại", "địa chỉ"…), không thì mất phần chữ đứng sau.
func rejected(c, msg string) *fulfillment.CarrierError {
	err := fulfillment.ErrRejected
	if msg != "" {
		err = fmt.Errorf("SPX: %s: %w", msg, fulfillment.ErrRejected)
	}
	return &fulfillment.CarrierError{Class: fulfillment.ClassRejected, Code: c, Err: err, Message: msg}
}

// missing là dữ liệu CRM thiếu một trường tài liệu SPX ghi bắt buộc (what: tên tiếng Việt của trường): chặn trước khi
// gọi, không để SPX báo 11001.
func missing(what string) *fulfillment.CarrierError {
	return rejected(codeMissing, "thiếu "+what+" (SPX bắt buộc)")
}

// incomplete là 1.3 trả thiếu trường what mà API sau cần (tài liệu 1.3: ngay sau khi tạo có thể trả thiếu): chưa gửi,
// lệnh thử lại sau.
func incomplete(what string) *fulfillment.CarrierError {
	return &fulfillment.CarrierError{
		Class: fulfillment.ClassNotSentRetry, Code: codeIncomplete,
		Err: fmt.Errorf("SPX: tra đơn (1.3) chưa trả %s: %w", what, fulfillment.ErrNotSent),
	}
}

func permanent(c string) *fulfillment.CarrierError {
	return &fulfillment.CarrierError{Class: fulfillment.ClassPermanent, Code: c, Err: errStatus}
}

// authErr: khóa sai hay bị thu hồi; bọc ErrRejected (không tự gửi lại, như hãng giả).
func authErr(c string) *fulfillment.CarrierError {
	return &fulfillment.CarrierError{Class: fulfillment.ClassAuth, Code: c, Err: fulfillment.ErrRejected}
}

// asNotSent đổi lỗi của bước trước khi gửi yêu cầu tạo (lấy khung giờ) thành chưa gửi: yêu cầu tạo chưa đi nên lỗi
// "không rõ" của bước đó không được làm vận đơn thành in_doubt. Lỗi auth, rate_limited, từ chối giữ nguyên.
func asNotSent(err error) error {
	ce, ok := errors.AsType[*fulfillment.CarrierError](err)
	if !ok {
		return notSent(codeTransport)
	}
	if ce.Class == fulfillment.ClassUnknownOutcome {
		return notSent(ce.Code)
	}
	return err
}

// retryAfter đọc Retry-After dạng số giây (tài liệu SPX không nói; theo HTTP), tối đa một ngày; thiếu hay không đọc
// được → retryAfterDefault.
func retryAfter(h http.Header) time.Duration {
	v := strings.TrimSpace(h.Get("Retry-After"))
	d, err := time.ParseDuration(v + "s")
	if v == "" || strings.ContainsAny(v, "+-.") || err != nil || d <= 0 || d > 24*time.Hour {
		return retryAfterDefault
	}
	return d
}
