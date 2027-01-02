package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
)

// Giới hạn xem đơn (PR PQ-5), một điểm kiểm cho mọi route của nhân viên chạm đơn:
//
//   - orderRoutes khai route nào chạm đơn và lấy mã đơn từ đâu; orderExempt khai route có dữ liệu đơn mà cố ý không áp, kèm
//     lý do. TestOrderRoutes_Declared quét hợp đồng: route mới có mã đơn mà không nằm ở bảng nào thì đỏ.
//   - orderGate đọc phạm vi của người gọi, xét các mã đơn của yêu cầu (ngoài phạm vi → 403 forbidden), trước cả lúc phát lại
//     kết quả đã lưu theo Idempotency-Key.
//   - Route ghi được xét lại trong chính transaction ghi (WriteTxWith gọi checkOrderScope).
//   - Danh sách, số đếm: phạm vi đi theo ctx vào mọi transaction (tenancy.WithSetting), câu SQL lọc bằng ord.order_visible;
//     danh sách đơn và số đếm đơn lọc bằng queries.OrderFilter.View.
//
// Người không bị giới hạn (mặc định: mọi công tắc tắt, không giới hạn kho) đi qua mà không đổi gì.

// errOrderHidden: đơn của yêu cầu ngoài phạm vi xem của người gọi → 403 forbidden, giống nhau cho mọi loại mã.
var errOrderHidden = errors.New("httpapi: đơn ngoài phạm vi xem")

// errSourceHidden: đơn gốc, đơn lấy SĐT của createOrder ngoài phạm vi xem → 422 source_order_not_found như khi không có đơn đó
// (PQ-6), để không dò được đơn nào có thật.
var errSourceHidden = fmt.Errorf("%w: %w", order.ErrSourceOrderNotFound, errOrderHidden)

// orderRefKind là loại mã trong yêu cầu mà orderGate đổi ra đơn.
type orderRefKind string

const (
	refOrder    orderRefKind = "order"
	refReturn   orderRefKind = "return"
	refShipment orderRefKind = "shipment"
	// refShipWork: việc gọi lại, yêu cầu đổi địa chỉ, việc cần xem, lô nhãn.
	refShipWork orderRefKind = "ship_work"
	refRequest  orderRefKind = "order_request"
	refRefund   orderRefKind = "refund_obligation"
	// refAffiliate: hoa hồng, ghi nhận CTV.
	refAffiliate orderRefKind = "affiliate"
	// refInvoice: hóa đơn điện tử của đơn (HD-3).
	refInvoice orderRefKind = "invoice"
)

// orderRef là một chỗ có mã trong yêu cầu: tham số đường dẫn, tham số query (lặp lại hay cách nhau dấu phẩy), hoặc trường
// của thân JSON (một mã hay danh sách). Đúng một trong ba tên khác rỗng.
type orderRef struct {
	kind              orderRefKind
	path, query, body string
}

// orderRule là luật của một route: refs rỗng là route chỉ có danh sách, số đếm. readsOnly: route ghi nhưng chỉ đọc đơn
// (chép đơn, dựng câu trả lời mẫu), nên công tắc "Chi tiết đơn hàng" cho qua.
// hidden là lỗi khi đơn ngoài phạm vi; nil: errOrderHidden (403). filtered: câu trả lời còn có đơn khác ngoài đơn được hỏi,
// nên dù đơn được hỏi mở được nhờ "Chi tiết đơn hàng", câu SQL vẫn lọc theo phạm vi; handler tự trả đơn được hỏi.
type orderRule struct {
	refs      []orderRef
	readsOnly bool
	filtered  bool
	hidden    error
}

// orderRoutes: mọi route của nhân viên bị giới hạn xem đơn, theo operationId.
func orderRoutes() map[string]orderRule {
	path := func(kind orderRefKind, names ...string) orderRule {
		var r orderRule
		for _, n := range names {
			r.refs = append(r.refs, orderRef{kind: kind, path: n})
		}
		return r
	}
	body := func(kind orderRefKind, field string) orderRule {
		return orderRule{refs: []orderRef{{kind: kind, body: field}}}
	}
	query := func(kind orderRefKind, name string) orderRule {
		return orderRule{refs: []orderRef{{kind: kind, query: name}}}
	}
	reads := func(r orderRule) orderRule {
		r.readsOnly = true
		return r
	}
	out := map[string]orderRule{
		"resolveOrderDuplicate":        path(refOrder, "orderId", "otherOrderId"),
		"getAffiliateOrderAttribution": path(refOrder, "orderId"),
		"setAffiliateOrderAttribution": path(refOrder, "orderId"),
		"createOrder": {
			refs:      []orderRef{{kind: refOrder, body: "copiedFromOrderId"}, {kind: refOrder, body: "phoneFromOrderId"}},
			readsOnly: true, hidden: errSourceHidden,
		},
		"setPackingStatus":             body(refOrder, "orderIds"),
		"logOrderPrint":                reads(body(refOrder, "orderIds")),
		"createCallLog":                body(refOrder, "orderId"),
		"attachBankTransaction":        body(refOrder, "orderId"),
		"createAffiliateChangeRequest": body(refOrder, "orderId"),
		"getAffiliateAttributionBuyer": {refs: []orderRef{{kind: refAffiliate, path: "id"}}, filtered: true},
		"claimLiveComment":             body(refOrder, "orderId"),
		"remindPendingDrafts":          body(refOrder, "orderIds"),
		"renderReplyTemplate":          reads(body(refOrder, "orderId")),
		"listRefundObligations":        query(refOrder, "orderId"),
		"checkCoupon":                  query(refOrder, "orderId"),
		"listOrderDuplicates":          {refs: []orderRef{{kind: refOrder, query: "orderId"}}, filtered: true},
		"getPickingList":               query(refShipment, "shipmentIds"),
		"createLabelBatch":             body(refShipment, "shipmentIds"),
		"createCodAdjustment":          body(refShipment, "shipmentId"),
		"previewCodAdjustment":         body(refShipment, "shipmentId"),
	}
	byPath := map[orderRefKind][]string{
		refOrder: {
			"getOrder", "updateOrder", "approveOrderDiscount", "cancelOrder", "claimOrder", "confirmOrder", "deleteOrder",
			"addOrderNote", "listOrderPayments", "recordPayment", "setOrderPending", "reopenOrder", "createReturn",
			"listOrderShipments", "createShipment", "listOrderShippingAccounts", "listShippingQuotes", "requestShippingQuotes",
			"getOrderTimeline", "getOrderInvoiceBuyer", "putOrderInvoiceBuyer", "listOrderInvoices",
			"createOrderPaymentLink", "cancelOrderPaymentLink", "switchOrderToCOD", "recheckOrderPayment",
		},
		refShipment: {
			"getShipment", "listShipmentAddressChanges", "requestAddressChange", "requestAddressFeeEstimate",
			"getAddressFeeEstimate", "cancelShipment", "getShipmentCod", "applyShipmentCorrection", "previewShipmentCorrection",
			"listShipmentEvents", "setShipmentManualStatus", "recordPartialDelivery", "recordShipmentLoss", "resendShipment",
			"resolveShipmentCreate", "resolveShipmentCancel",
			"requestShipmentReturn", "markShipmentReturnMessaged", "syncShipment",
		},
		refShipWork: {
			"resolveAddressChange", "resolveShipmentAnomaly", "assignCallbackTask", "listCallbackTaskCalls",
			"recordCallbackOutcome", "getLabelBatch",
		},
		refRequest: {"getOrderRequest", "replyOrderRequest", "setOrderRequestStatus"},
		refRefund:  {"payRefundObligation", "waiveRefundObligation", "putRefundBankAccount", "revealRefundBankAccount"},
		refAffiliate: {
			"reviewAffiliateAttribution", "getAffiliateCommission",
			"decideAffiliateChangeRequest", "cancelAffiliateChangeRequest",
		},
	}
	for kind, ops := range byPath {
		for _, op := range ops {
			out[op] = path(kind, "id")
		}
	}
	for _, op := range []string{"getReturn", "receiveReturn", "closeReturn", "cancelReturn"} {
		out[op] = path(refReturn, "returnId")
	}
	for _, op := range orderListRoutes() {
		out[op] = orderRule{}
	}
	maps.Copy(out, invoiceOrderRoutes())
	return out
}

// invoiceOrderRoutes: route hóa đơn điện tử nhận mã đơn hay mã hóa đơn (HD-3, HD-4); hóa đơn theo giới hạn xem của đơn nó.
func invoiceOrderRoutes() map[string]orderRule {
	ids := orderRule{refs: []orderRef{{kind: refInvoice, body: "ids"}}}
	one := orderRule{refs: []orderRef{{kind: refInvoice, path: "id"}}}
	return map[string]orderRule{
		"createInvoice":   {refs: []orderRef{{kind: refOrder, body: "orderId"}}},
		"getInvoice":      one,
		"getInvoiceFile":  one,
		"rebuildInvoices": ids,
		"deleteInvoices":  ids,
		"issueInvoices":   ids,
		"refreshInvoices": ids,
	}
}

// orderListRoutes: danh sách, số đếm, tệp xuất; câu SQL lọc dòng, hay để trống mã đơn ở dòng phải giữ (sổ kho, sổ CTV, bảng
// kê, cuộc gọi).
func orderListRoutes() []string {
	return []string{
		"listOrders", "countOrders", "getTodo", "listDeletedOrders", "checkOrderDuplicates", "listReturns",
		"listCustomerPurchases", "listCustomerPointEntries", "getCustomerTimeline", "getConversationCustomerCard", "listStuckShipments",
		"listCarrierCancelledShipments", "listShipmentsForReview", "listCallbackTasks", "listDispatchReviews",
		"listOrderRequests", "countOrderRequests", "listPendingDrafts", "countLivePending", "getLiveCommentContext",
		"countRefundObligations", "listCodStatements", "countCodStatements", "getCodStatement", "listCodDiscrepancies", "listCodOverdue", "listReconcileFindings",
		"listAffiliateAttributions", "listAffiliateCommissions", "exportAffiliateCommissions", "getAffiliateLedger",
		"listAffiliateChangeRequests",
		"listStockMoves", "listStockMoveLines", "getStockMove", "listAgedReservations", "applyStocktake",
		"listCoupons", "createCoupon", "getCoupon", "updateCoupon", "listCouponRedemptions", "listBirthdayCustomers",
		"exportBirthdayCustomers", "listCustomerCalls", "listLiveComments", "createFallbackImport", "getFallbackImport",
		"listCareTasks", "createCareTask", "getCareTask", "recordCareResult", "editCareResult", "listCareHistory", "getCareProfile",
		"setCareFlags", "listInvoices", "countInvoices",
		// Xác nhận thanh toán (TT-7): câu SQL lọc dòng theo đơn; lệnh xử lý một dòng đọc lại dòng đó qua cùng bộ lọc trước khi làm.
		"listBankTransactions", "countBankTransactions", "exportBankTransactions", "recordBankTransaction",
		"restoreOrderFromTransaction", "resolveBankTransaction", "convertRemainderToCOD",
	}
}

// orderExempt: route của nhân viên có dữ liệu đơn, hay trả tệp, luồng sự kiện, mà cố ý không áp giới hạn xem đơn, theo
// operationId, kèm lý do. Hỏi trước khi thêm: route có trả hay sửa được một đơn cụ thể ngoài phạm vi không; có thì
// phải ở orderRoutes.
func orderExempt() map[string]string {
	const jobWhy = "màn vận hành (platform.jobs.manage): không trả payload; chữ lỗi của việc hỏng có thể kèm mã đơn, mở đơn vẫn qua cổng kiểm"
	return map[string]string{
		"listSalesOrdersDrilldown":   "báo cáo tính trên cả shop, khóa bằng quyền báo cáo (plan PQ-5, mục Không áp)",
		"getSalesLedger":             "sổ doanh thu tính trên cả shop như báo cáo Doanh thu, khóa bằng quyền báo cáo; mở đơn vẫn qua cổng kiểm",
		"getSavedLedger":             "sổ đã lưu là bản chụp của sổ doanh thu, cùng khóa quyền báo cáo; mở đơn vẫn qua cổng kiểm",
		"createPosSale":              "lập hóa đơn quầy mới (pos.sell), không đọc hay sửa đơn có sẵn; hóa đơn quầy xem theo pos.sell, không theo Page (plan Quầy Q-3)",
		"pickShippingFee":            "tính phí ship từ giỏ hàng gửi lên, không đọc đơn nào",
		"previewOrderPoints":         "tính điểm tiêu được từ tiền hàng gửi lên, không đọc đơn nào",
		"quoteStaffCampaigns":        "đọc giá chiến dịch của biến thể gửi lên, không đọc đơn nào",
		"listUnmatchedCarrierEvents": "sự kiện hãng chưa khớp vận đơn nào nên chưa thuộc đơn nào",
		"listJobs":                   jobWhy,
		"retryJob":                   jobWhy,
		"abandonJob":                 jobWhy,
		"stream":                     "báo hiệu chỉ có chủ đề và mã đối tượng; đọc nội dung phải qua API có kiểm",
		"getCatalogImportTemplate":   "tệp mẫu nhập sản phẩm, không có đơn",
		"getCustomerImportTemplate":  "tệp mẫu nhập khách, không có đơn",
		"getFallbackTemplate":        "tệp mẫu lên đơn dự phòng, không có đơn",
		"getCodStatementTemplate":    "tệp mẫu bảng kê COD, không có đơn",
		"exportAffiliatePayoutRun":   "tệp chi trả gộp theo CTV, không có đơn",
	}
}

// orderScope là phạm vi xem của người gọi bị giới hạn, kèm mã của yêu cầu; đặt vào ctx cho handler và WriteTxWith.
type orderScope struct {
	view  queries.OrderView
	ids   map[orderRefKind][]uuid.UUID
	write bool
	// hidden là lỗi của route khi đơn ngoài phạm vi (orderRule.hidden).
	hidden error
	// readOnly: đơn ngoài phạm vi, chỉ đọc được nhờ công tắc "Chi tiết đơn hàng".
	readOnly bool
}

type orderScopeKey struct{}

// orderScopeFrom trả phạm vi trong ctx; nil khi người gọi không bị giới hạn hay route không áp.
func orderScopeFrom(ctx context.Context) *orderScope {
	s, _ := ctx.Value(orderScopeKey{}).(*orderScope)
	return s
}

// orderViewFrom là phạm vi để lọc danh sách đơn; rỗng khi không giới hạn.
func orderViewFrom(ctx context.Context) queries.OrderView {
	if s := orderScopeFrom(ctx); s != nil {
		return s.view
	}
	return queries.OrderView{}
}

// checkOrderScope xét các mã của yêu cầu với phạm vi trong ctx, trong tx của bên gọi; ngoài phạm vi → errOrderHidden.
func checkOrderScope(ctx context.Context, tx pgx.Tx) error {
	s := orderScopeFrom(ctx)
	if s == nil {
		return nil
	}
	_, err := s.check(ctx, tx)
	return err
}

// check trả true khi đơn ngoài phạm vi nhưng đọc được. Mã không có thì cho qua: handler trả "không có" như với mọi người.
func (s *orderScope) check(ctx context.Context, tx pgx.Tx) (readOnly bool, err error) {
	var orders []uuid.UUID
	for kind, ids := range s.ids {
		found, err := ordersOfRef(ctx, tx, kind, ids)
		if err != nil {
			return false, err
		}
		orders = append(orders, found...)
	}
	if len(orders) == 0 {
		return false, nil
	}
	seller, err := listSeller(ctx, tx)
	if err != nil {
		return false, err
	}
	full, readable, err := queries.OrderInView(ctx, tx, seller, orders, s.view)
	switch {
	case err != nil:
		return false, err //nolint:wrapcheck // queries đã bọc
	case full:
		return false, nil
	case readable && !s.write:
		return true, nil
	}
	if s.hidden != nil {
		return false, s.hidden
	}
	return false, errOrderHidden
}

func ordersOfRef(ctx context.Context, tx pgx.Tx, kind orderRefKind, ids []uuid.UUID) ([]uuid.UUID, error) {
	switch kind {
	case refReturn:
		return queries.OrdersOfReturns(ctx, tx, ids) //nolint:wrapcheck // queries đã bọc
	case refShipment:
		return queries.OrdersOfShipments(ctx, tx, ids) //nolint:wrapcheck // queries đã bọc
	case refShipWork:
		return fulfillment.ScopeOrders(ctx, tx, ids[0]) //nolint:wrapcheck // fulfillment đã bọc; chỉ có ở đường dẫn: một mã
	case refRequest:
		id, err := order.RequestOrder(ctx, tx, ids[0])
		if errors.Is(err, order.ErrRequestNotFound) {
			return nil, nil
		}
		return []uuid.UUID{id}, err //nolint:wrapcheck // order đã bọc
	case refRefund:
		return cash.RefundOrders(ctx, tx, ids[0]) //nolint:wrapcheck // cash đã bọc
	case refAffiliate:
		return affiliate.ScopeOrders(ctx, tx, ids[0]) //nolint:wrapcheck // affiliate đã bọc
	case refInvoice:
		return invoice.ScopeOrders(ctx, tx, ids) //nolint:wrapcheck // invoice đã bọc
	case refOrder:
	}
	return ids, nil
}

// orderGate là middleware của giới hạn xem đơn, đặt sau guard và trước idempotent. Route không có trong orderRoutes, khóa
// dịch vụ, người không bị giới hạn: đi qua nguyên vẹn.
func orderGate(d Deps, rt Route, next http.Handler) http.Handler {
	rule, ok := orderRoutes()[rt.OperationID]
	if !ok {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := authUser(r.Context())
		if !ok {
			writeHandlerError(d, w, r, errNoAuthUser)
			return
		}
		scoped, bad, err := scopeRequest(r.Context(), d, u, r, rule, rt.Write && !rule.readsOnly)
		switch {
		case err != nil:
			writeHandlerError(d, w, r, err)
		case bad:
			writeError(w, r, http.StatusBadRequest, codeBadRequest)
		default:
			next.ServeHTTP(w, scoped)
		}
	})
}

// scopeRequest trả r mang phạm vi xem đơn của u (nguyên r khi u không bị giới hạn), sau khi xét các mã đơn của yêu cầu;
// ngoài phạm vi → errOrderHidden. bad: mã trong yêu cầu sai dạng (orderRefsOf).
func scopeRequest(ctx context.Context, d Deps, u identity.AuthUser, r *http.Request, rule orderRule, write bool,
) (scoped *http.Request, bad bool, err error) {
	view, err := loadOrderView(ctx, d, u)
	if err != nil {
		return nil, false, err
	}
	if view.Unlimited() {
		return r, false, nil
	}
	value, err := view.SettingValue()
	if err != nil {
		return nil, false, err //nolint:wrapcheck // queries đã bọc
	}
	s := &orderScope{view: view, write: write, hidden: rule.hidden}
	if s.ids, bad, err = orderRefsOf(r, rule); err != nil || bad {
		return nil, bad, err
	}
	if len(s.ids) > 0 {
		if err := tenancy.WithTenant(ctx, d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
			s.readOnly, err = s.check(ctx, tx)
			return err
		}, db.TxAPIRead); err != nil {
			return nil, false, err //nolint:wrapcheck // errOrderHidden hay lỗi đã bọc
		}
	}
	if s.readOnly && !rule.filtered {
		// Yêu cầu chỉ hỏi về các đơn vừa xét: câu SQL đi kèm (hoàn tiền, ghi nhận CTV) không lọc, kẻo báo nhầm "không có".
		value = ""
	}
	ctx = tenancy.WithSetting(ctx, db.Setting{Name: queries.OrderViewSetting, Value: value})
	return r.WithContext(context.WithValue(ctx, orderScopeKey{}, s)), false, nil
}

// loadOrderView đọc phạm vi xem đơn của u lúc này, bằng transaction riêng: gộp vào identity.LoadUser thì mọi route đều trả
// giá, gộp vào transaction của handler thì đã muộn (tham số phải đặt lúc mở transaction, và cổng phải đứng trước phần phát
// lại câu trả lời đã lưu).
func loadOrderView(ctx context.Context, d Deps, u identity.AuthUser) (queries.OrderView, error) {
	now := time.Now
	if d.Now != nil {
		now = d.Now
	}
	var v identity.OrderView
	if err := tenancy.WithTenant(ctx, d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		v, err = identity.LoadOrderView(ctx, tx, u, now())
		return err //nolint:wrapcheck // identity đã bọc
	}, db.TxAPIRead); err != nil {
		return queries.OrderView{}, fmt.Errorf("đọc giới hạn xem đơn: %w", err)
	}
	return queries.OrderView(v), nil
}

// orderReadOnly: đơn của yêu cầu ngoài phạm vi, chỉ đọc được nhờ công tắc "Chi tiết đơn hàng".
func orderReadOnly(ctx context.Context) bool {
	s := orderScopeFrom(ctx)
	return s != nil && s.readOnly
}

// orderRefsOf lấy mọi mã của rule trong yêu cầu (thân được đọc rồi đặt lại). bad: mã không phải uuid hay thân không phải
// object JSON, trả 400 ngay để không có cách đọc nào khác nhau giữa chỗ kiểm và handler.
func orderRefsOf(r *http.Request, rule orderRule) (ids map[orderRefKind][]uuid.UUID, bad bool, err error) {
	ids = map[orderRefKind][]uuid.UUID{}
	for _, ref := range rule.refs {
		raw, ok, err := rawRefs(r, ref)
		if err != nil || !ok {
			return nil, !ok, err
		}
		for _, s := range raw {
			id, err := uuid.Parse(s)
			if err != nil {
				return nil, true, nil //nolint:nilerr // mã sai dạng: bên gọi trả 400
			}
			ids[ref.kind] = append(ids[ref.kind], id)
		}
	}
	return ids, false, nil
}

// rawRefs đọc chữ của các mã ở chỗ ref khai; ok sai khi thân không phải object JSON hay trường sai kiểu.
func rawRefs(r *http.Request, ref orderRef) (raw []string, ok bool, err error) {
	switch {
	case ref.path != "":
		return []string{r.PathValue(ref.path)}, true, nil
	case ref.query != "":
		for _, v := range r.URL.Query()[ref.query] {
			raw = append(raw, strings.Split(v, ",")...)
		}
		return raw, true, nil
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		return nil, true, fmt.Errorf("đọc thân yêu cầu: %w", err)
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	var fields map[string]json.RawMessage
	if json.Unmarshal(body, &fields) != nil || fields == nil {
		return nil, false, nil
	}
	raw, ok = jsonStrings(fields[ref.body])
	return raw, ok, nil
}

// jsonStrings đọc một chuỗi hay danh sách chuỗi; vắng, null là rỗng.
func jsonStrings(raw json.RawMessage) ([]string, bool) {
	var many []string
	if len(raw) == 0 || json.Unmarshal(raw, &many) == nil {
		return many, true
	}
	var one string
	if json.Unmarshal(raw, &one) != nil {
		return nil, false
	}
	return []string{one}, true
}
