package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/google/uuid"
	ht "github.com/ogen-go/ogen/http"
	"github.com/ogen-go/ogen/ogenerrors"
	"github.com/ogen-go/ogen/validate"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/cache"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/idempotency"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Mã lỗi chung trả cho client: mã của nền tảng (xác thực, quyền, chống trùng, giới hạn) và mã nhiều vùng cùng dùng.
// Mã chỉ một vùng trả nằm trong errors_<vùng>.go của vùng đó (Task 441). Đổi lỗi sang mã HTTP chỉ ở nhóm tệp
// errors*.go của gói này (CLAUDE.md, mục "Lỗi và log").
const (
	codeAlreadyProcessed = "already_processed"
	codeBadRequest       = "bad_request"
	codeBadOrigin        = "bad_origin"
	codeBodyTooLarge     = "body_too_large"
	codeForbidden        = "forbidden"
	codeInternal         = "internal"
	codeJobStateConflict = "job_state_conflict"
	// Khóa chống trùng (ADR-41).
	codeIdempotencyKeyInvalid  = "idempotency_key_invalid"
	codeIdempotencyKeyRequired = "idempotency_key_required"
	codeIdempotencyKeyReused   = "idempotency_key_reused"
	codeRequestInProgress      = "request_in_progress"
	codeMFARequired            = "mfa_required"
	codeNotFound               = "not_found"
	codeNotImplemented         = "not_implemented"
	codeRateLimited            = "rate_limited"
	codeRetryLater             = "retry_later"
	codeStreamUnavailable      = "stream_unavailable"
	codeUnauthenticated        = "unauthenticated"
	codeUnsupportedMedia       = "unsupported_media_type"
	// Nhiều vùng cùng dùng.
	codeVersionConflict      = "version_conflict"
	codeRestoreExpired       = "restore_expired" // ảnh, mẫu, khách, nhà cung cấp đã xóa quá 30 ngày (Task 570)
	codeInvalidInput         = "invalid_input"
	codeCodeTaken            = "code_taken"
	codeAlreadyExists        = "already_exists"
	codeInvalidTransition    = "invalid_transition"
	codeOrderNotDeletable    = "order_not_deletable"
	codeSettingOutOfRange    = "setting_out_of_range"
	codeQtyMismatch          = "qty_mismatch"
	codePaymentExceedsTotal  = "payment_exceeds_total"
	codePrepaidBelowReceipts = "prepaid_below_bank_receipts"
	codePreviewStale         = "preview_stale" // cash: điều chỉnh COD (Task M3-33); fulfillment: đảo Thành công (M3-27)
	codeFileNotReady         = "file_not_ready"
	codeFileRejected         = "file_rejected"        // ảnh bị kho tệp từ chối: yêu cầu về đơn (Task 195), banner (Task 453)
	codeStockShort           = "stock_short"          // Task 406: lấy hàng, giao bị chặn vì kiểm kho ghi thấp hơn phần giữ
	codeVariantNotForSale    = "variant_not_for_sale" // đơn (M2) và món flash sale (Task 199)
)

// errForbiddenTarget: người gọi có quyền (guard đã cho qua) nhưng không ở đích của yêu cầu (kho của phiếu): 403.
var errForbiddenTarget = errors.New("httpapi: không có quyền trên đích")

// shortItem là một món thiếu hàng trong errorBody.Items.
type shortItem struct {
	VariantID string `json:"variantId"`
	Available int32  `json:"available"`
}

type errorBody struct {
	Error     string `json:"error"`
	RequestID string `json:"request_id"`
	// Chỉ có ở insufficient_stock (Task M1-29) và out_of_stock (Task M1-30): biến thể đầu tiên không đủ và số còn
	// làm được (có thể bán).
	VariantID *string `json:"variantId,omitempty"`
	Available *int32  `json:"available,omitempty"`
	// Chỉ có ở out_of_stock của lần mở lại, khôi phục đơn (TT-7): đủ món thiếu.
	Items []shortItem `json:"items,omitempty"`
	// Chỉ có ở points_insufficient (TD-3): số điểm khách đang có.
	Balance *int `json:"balance,omitempty"`
	// Chỉ có ở points_over_limit (TD-5): số điểm nhiều nhất đơn này tiêu được.
	MaxPoints *int `json:"maxPoints,omitempty"`
	// Chi tiết của lỗi M2 (Task M2-02), chỉ mã, không dữ liệu cá nhân: identity_taken (gốc của khách đang giữ danh
	// tính), merge_not_latest (lần gộp phải hoàn tác trước), coupon_rejected (lý do).
	OwnerID         *string `json:"ownerId,omitempty"`
	BlockingMergeID *string `json:"blockingMergeId,omitempty"`
	Reason          *string `json:"reason,omitempty"`
	// Chỉ có ở setting_out_of_range (Task M2-15): tên trường cài đặt ngoài khoảng.
	Field *string `json:"field,omitempty"`
	// Chỉ có ở invalid_input của saveWebsiteSettings (WS-4): tên ô cài đặt website sai luật.
	WebsiteField *string `json:"websiteField,omitempty"`
	// Chỉ có ở statement_duplicate (Task M3-31): bảng kê COD đã nhập trước với cùng tệp.
	StatementID *string `json:"statementId,omitempty"`
	// Chỉ có ở quote_changed (Task 194): báo giá CRM hiện tại (WebQuote); item_unavailable: biến thể không bán được.
	Quote      json.RawMessage `json:"quote,omitempty"`
	VariantIDs []string        `json:"variantIds,omitempty"`
	// Chỉ có ở campaign_changed (KM-5): giá chiến dịch hiện tại của các dòng lệch (CampaignPrice).
	CampaignPrices json.RawMessage `json:"campaignPrices,omitempty"`
	// Chỉ có ở version_conflict của setRoleFunction (PQ-4): bản mới của nhóm (PermissionMatrixRole).
	Role json.RawMessage `json:"role,omitempty"`
	// Chỉ có ở template_variable_missing (M4 Task 161): tên biến của mẫu thiếu giá trị; print_template_keyword,
	// print_template_unsafe (CD-3): chỗ sai của mẫu in.
	Name *string `json:"name,omitempty"`
	// Chỉ có ở send_not_allowed (M4, Task 156): lý do chính sách gửi của kênh và hạn cửa sổ.
	DenyReason *string    `json:"denyReason,omitempty"`
	Until      *time.Time `json:"until,omitempty"`
	// Chỉ có ở comment_claimed (M4, Task 172): tên hiển thị người đã chốt, đơn nháp và mã đơn của comment.
	ClaimedBy *string `json:"claimedBy,omitempty"`
	OrderID   *string `json:"orderId,omitempty"`
	OrderCode *string `json:"orderCode,omitempty"`
	// Chỉ có ở open_draft_exists (M4, Task 172): đơn nháp khách đang có trong phiên live (LiveDraftRef).
	Drafts []liveDraftBody `json:"drafts,omitempty"`
	// Chỉ có ở insufficient_stock của lên lịch, thêm suất đợt flash sale (Task 200): mọi món thiếu (FlashShortage).
	Shortages []flashShortageBody `json:"shortages,omitempty"`
	// Chỉ có ở code_taken của tạo đợt mã tự nhập (KM-1): tối đa 20 mã trùng, theo thứ tự nhập.
	Codes []string `json:"codes,omitempty"`
	// Chỉ có ở uncounted_lines (M7, Task 262): số biến thể phải đếm mà chưa có dòng.
	Count *int32 `json:"count,omitempty"`
	// Chỉ có ở legacy_return_exists (M7, Task 264): phiếu hàng hoàn đã có cùng tham chiếu; import_exists (Task 268): bản
	// nhập đơn dự phòng đã có của cùng tệp.
	ExistingID *string `json:"existingId,omitempty"`
	// products chỉ có ở category_in_use, attribute_in_use, brand_in_use: số mẫu chưa xóa đang dùng; children chỉ có ở category_in_use: số
	// danh mục con active đang chặn lưu trữ.
	Products *int32 `json:"products,omitempty"`
	Children *int32 `json:"children,omitempty"`
	// Chỉ có ở not_ready_for_shelf (SP-6): mã điều kiện còn thiếu, như reasons của ProductReadiness.
	Reasons []string `json:"reasons,omitempty"`
	// Chỉ có ở ambiguous_code (M7, Task 263): các biến thể trùng mã quét giữa người bán (AmbiguousCodeCandidate).
	Candidates []ambiguousCandidateBody `json:"candidates,omitempty"`
	// Chỉ có ở affiliate_phone_taken (CTV-4): hồ sơ CTV đang giữ SĐT.
	AffiliateID *string `json:"affiliateId,omitempty"`
	// duplicate_identity (CTV-9): mã CTV đang dùng CCCD đó, số còn nợ khi CTV đó đã đóng; affiliate_commission_paid: hoa hồng
	// đã chi của đơn.
	AffiliateCode        *string `json:"affiliateCode,omitempty"`
	DebtAmount           *int64  `json:"debtAmount,omitempty"`
	PaidCommissionAmount *int64  `json:"paidCommissionAmount,omitempty"`
}

// writeError ghi lỗi theo dạng duy nhất {"error": "<mã>", "request_id": "<id>"}; không bao giờ có vết lỗi.
func writeError(w http.ResponseWriter, r *http.Request, status int, code string) {
	writeErrorBody(w, status, errorBody{Error: code, RequestID: RequestID(r.Context())})
}

// writeErrorBody ghi thân lỗi body (mã, request_id, chi tiết tùy chọn không bao giờ là vết lỗi).
func writeErrorBody(w http.ResponseWriter, status int, body errorBody) {
	b, _ := json.Marshal(body) //nolint:errchkjson // chuỗi và số, không lỗi
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write(append(b, '\n'))
}

// writeHandlerError đổi lỗi của handler (hoặc của mã ogen khi đọc yêu cầu) sang câu trả lời. Lỗi không nhận ra là
// lỗi nội bộ: ghi log một lần ở đây (mép HTTP) rồi trả 500 không kèm chi tiết.
func writeHandlerError(d Deps, w http.ResponseWriter, r *http.Request, err error) {
	if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
		writeError(w, r, http.StatusRequestEntityTooLarge, codeBodyTooLarge)
		return
	}
	if errors.Is(err, ht.ErrNotImplemented) {
		writeError(w, r, http.StatusNotImplemented, codeNotImplemented)
		return
	}
	if _, ok := errors.AsType[*validate.InvalidContentTypeError](err); ok {
		writeError(w, r, http.StatusUnsupportedMediaType, codeUnsupportedMedia)
		return
	}
	if code, ok := reportParamError(r.URL.Path, err); ok {
		writeError(w, r, http.StatusBadRequest, code)
		return
	}
	if oe, ok := errors.AsType[ogenerrors.Error](err); ok && oe.Code() >= 400 && oe.Code() < 500 {
		writeError(w, r, oe.Code(), codeBadRequest)
		return
	}
	if writeDomainError(w, r, err) {
		return
	}
	switch {
	case errors.Is(err, idempotency.ErrInProgress), errors.Is(err, idempotency.ErrClaimLost):
		// Cùng khóa đang chạy, hoặc khóa đã bị yêu cầu khác nhận lại: bên gọi thử lại với đúng khóa đó.
		writeError(w, r, http.StatusConflict, codeRequestInProgress)
		return
	case errors.Is(err, queue.ErrJobNotFound):
		// Việc không có hoặc của tenant khác: không cho biết là có.
		writeError(w, r, http.StatusNotFound, codeNotFound)
		return
	case errors.Is(err, queue.ErrJobState):
		writeError(w, r, http.StatusConflict, codeJobStateConflict)
		return
	case errors.Is(err, idempotency.ErrKeyReused):
		writeError(w, r, http.StatusUnprocessableEntity, codeIdempotencyKeyReused)
		return
	case errors.Is(err, db.ErrRetryLater), errors.Is(err, cache.ErrBusy), db.Unreachable(err):
		// Lỗi tạm hết lượt chạy lại (ADR-46), bộ đệm đọc đang dự phòng đã đủ lượt tải (Task 190), hay không tới được
		// database (Task 529; không log, không ghi error_events: bảng đó cũng không ghi được, bộ kiểm từ ngoài báo):
		// không lưu, bên gọi gửi lại sau 1 s với cùng khóa (website hiện "tạm ngưng" khi kéo dài).
		writeRetryLater(w, r)
		return
	case db.Unavailable(err):
		// Database còn sống nhưng quá tải hay quá hạn (57014, lớp 53, hạn ctx; Task 529): vẫn 503 thử lại, và vẫn ghi
		// như lỗi ứng dụng (câu chậm, đầy đĩa phải có cảnh báo; spec 04 "Gom lỗi").
		logHandlerError(d, r, err)
		writeRetryLater(w, r)
		return
	}
	logHandlerError(d, r, err)
	writeError(w, r, http.StatusInternalServerError, codeInternal)
}

// logHandlerError ghi lỗi không lường trước của một yêu cầu một lần ở mép HTTP (error_events và log), trừ khi client
// đã đóng kết nối (không phải lỗi của máy chủ).
func logHandlerError(d Deps, r *http.Request, err error) {
	if r.Context().Err() != nil {
		return
	}
	fp := recordError(r.Context(), d, err, nil)
	d.Logger.LogAttrs(r.Context(), slog.LevelError, "lỗi xử lý yêu cầu",
		slog.String("request_id", RequestID(r.Context())),
		slog.String("route", r.Pattern),
		slog.String("fingerprint", fp),
		logging.Err(err))
}

// writeDomainError ghi lỗi nghiệp vụ của các module: thiếu hàng có thân chi tiết (variantId, available), rồi bảng đổi
// lỗi của từng module. Trả false khi err không phải lỗi nghiệp vụ nào.
func writeDomainError(w http.ResponseWriter, r *http.Request, err error) bool {
	if writeTooFast(w, r, err) {
		return true
	}
	if code, vid, avail, ok := stockShortage(err); ok {
		body := errorBody{Error: code, RequestID: RequestID(r.Context()), VariantID: &vid, Available: &avail}
		if code == codeOutOfStock {
			body.VariantIDs = []string{vid} // chốt comment live đọc mảng (Task 172); một biến thể mỗi lỗi
		}
		if oos, ok := errors.AsType[*order.OutOfStockError](err); ok {
			for _, it := range oos.Short { // mở lại, khôi phục đơn: đủ món thiếu (TT-7)
				body.Items = append(body.Items, shortItem{VariantID: it.VariantID.String(), Available: it.Available})
			}
		}
		writeErrorBody(w, http.StatusConflict, body)
		return true
	}
	if body, status, ok := detailedError(err); ok {
		body.RequestID = RequestID(r.Context())
		writeErrorBody(w, status, body)
		return true
	}
	for _, mapErr := range domainErrorMappers() {
		if status, code, ok := mapErr(err); ok {
			writeError(w, r, status, code)
			return true
		}
	}
	return false
}

// domainErrorMappers: hàm đổi lỗi của từng vùng (errors_<vùng>.go), theo thứ tự kiểm cố định — lỗi khớp nhiều vùng
// (errForbiddenTarget, ErrStockShort cùng giá trị) lấy kết quả của vùng đứng trước. Vùng mới thêm một hàm vào đây; lỗi
// mới của vùng đã có chỉ sửa tệp của vùng đó.
func domainErrorMappers() []func(error) (int, string, bool) {
	return []func(error) (int, string, bool){
		identityError, accountError, catalogError, filesError, orderError, customerError, promotionError, inventoryError,
		queriesError, fulfillmentError, cashError, webError, contentError, channelError, conversationError, reportsError,
		affiliateError, posError, invoiceError,
	}
}

// errorMapping: một dòng của bảng đổi lỗi: lỗi khớp err (errors.Is) thì trả status và mã code.
type errorMapping struct {
	err    error
	status int
	code   string
}

// matchError trả dòng đầu tiên của table mà err khớp (errors.Is, cả khi đã bọc); thứ tự dòng là thứ tự kiểm.
func matchError(err error, table []errorMapping) (status int, code string, ok bool) {
	for _, m := range table {
		if errors.Is(err, m.err) {
			return m.status, m.code, true
		}
	}
	return 0, "", false
}

// detailedError: lỗi M2 có trường chi tiết trong thân (Task M2-02; setting_out_of_range kèm field, Task M2-15).
func detailedError(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*identity.RoleConflictError](err); ok {
		return roleConflictBody(e), http.StatusConflict, true
	}
	if e, ok := errors.AsType[*customer.IdentityTakenError](err); ok {
		id := e.OwnerRootID.String()
		return errorBody{Error: codeIdentityTaken, OwnerID: &id}, http.StatusConflict, true
	}
	if body, status, ok := affiliateDetail(err); ok {
		return body, status, true
	}
	if e, ok := errors.AsType[*customer.MergeNotLatestError](err); ok {
		id := e.BlockingMergeID.String()
		return errorBody{Error: codeMergeNotLatest, BlockingMergeID: &id}, http.StatusConflict, true
	}
	if body, status, ok := promotionDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := invoiceDetail(err); ok {
		return body, status, true
	}
	if e, ok := errors.AsType[*cash.DuplicateStatementError](err); ok {
		body := errorBody{Error: codeStatementDuplicate}
		if e.StatementID != uuid.Nil { // bảng kê của người bán khác: không trả mã (Task 140)
			id := e.StatementID.String()
			body.StatementID = &id
		}
		return body, http.StatusConflict, true
	}
	if body, status, ok := webOrderDetail(err); ok {
		return body, status, true
	}
	if e, ok := errors.AsType[*conversation.VariableMissingError](err); ok {
		name := e.Name
		return errorBody{Error: codeTemplateVariableMissing, Name: &name}, http.StatusUnprocessableEntity, true
	}
	if body, status, ok := conversationDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := catalogDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := inventoryDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := orderFallbackDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := campaignChangedDetail(err); ok {
		return body, status, true
	}
	if body, status, ok := printTemplateDetail(err); ok {
		return body, status, true
	}
	return fieldDetail(err)
}

// fieldDetail: lỗi của một ô cài đặt, kèm tên ô — cài đặt đơn ngoài khoảng, ô cài đặt website sai luật (WS-4). Đều 422.
func fieldDetail(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*order.SettingOutOfRangeError](err); ok {
		field := string(e.Field)
		return errorBody{Error: codeSettingOutOfRange, Field: &field}, http.StatusUnprocessableEntity, true
	}
	if e, ok := errors.AsType[*websites.FieldError](err); ok {
		return errorBody{Error: codeInvalidInput, WebsiteField: &e.Field}, http.StatusUnprocessableEntity, true
	}
	return errorBody{}, 0, false
}

// stockShortage: hết hàng khi lên đơn (out_of_stock, Task M1-30), thiếu hàng ở phiếu kho (insufficient_stock, Task
// M1-29) hay tồn thực không đủ cho giữ hàng khi lấy hàng, giao (stock_short, Task 406), kèm biến thể đầu tiên không đủ
// và số còn làm được (stock_short: phần trên kệ còn cho dòng giữ hàng).
func stockShortage(err error) (code, variantID string, available int32, ok bool) {
	if oos, ok := errors.AsType[*order.OutOfStockError](err); ok {
		return codeOutOfStock, oos.VariantID.String(), oos.Available, true
	}
	if ie, ok := errors.AsType[*inventory.InsufficientError](err); ok {
		return codeInsufficientStock, ie.VariantID.String(), ie.Available, true
	}
	if se, ok := errors.AsType[*inventory.StockShortError](err); ok {
		return codeStockShort, se.VariantID.String(), se.OnShelf, true
	}
	return "", "", 0, false
}

// writeAuthError đổi lỗi của bước xác thực (kiểm thẻ, nạp nhân viên) sang câu trả lời: thẻ sai 401 unauthenticated,
// thiếu bước hai 401 mfa_required, chưa có hay hết phiên (chế độ mật khẩu) 401 login_required, nhân viên lạ hoặc bị khóa 403 forbidden (không cho biết email có tồn tại), lỗi
// tạm của database 503 retry_later. Lỗi khác: log một lần (không có email, không có thẻ) rồi 500.
func writeAuthError(d Deps, w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, identity.ErrMFARequired):
		writeError(w, r, http.StatusUnauthorized, codeMFARequired)
	case errors.Is(err, identity.ErrInvalidToken):
		writeError(w, r, http.StatusUnauthorized, codeUnauthenticated)
	case errors.Is(err, identity.ErrNoSession):
		writeError(w, r, http.StatusUnauthorized, codeLoginRequired)
	case errors.Is(err, identity.ErrUnknownUser), errors.Is(err, identity.ErrLocked):
		writeError(w, r, http.StatusForbidden, codeForbidden)
	case errors.Is(err, db.ErrRetryLater), db.Unreachable(err):
		writeRetryLater(w, r)
	default:
		writeHandlerError(d, w, r, err)
	}
}

// writeRetryLater ghi 503 retry_later kèm Retry-After: 1 (lỗi tạm, không lưu theo khóa chống trùng).
func writeRetryLater(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Retry-After", "1")
	writeError(w, r, http.StatusServiceUnavailable, codeRetryLater)
}
