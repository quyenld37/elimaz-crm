package arch

import (
	"strings"
	"testing"
)

// orderReadersOfAnyType: tệp hay câu SQL chạm bảng đơn mà không nhắc order_type, kèm lý do đơn trả hàng (ADR-52,
// order_type 'customer_return') không lọt vào hay được tính đúng. Đơn trả không bao giờ là draft, new, returned, không có
// vận đơn, sự kiện, phiếu trả của chính nó, ghi nhận CTV, dòng khuyến mãi, giữ hàng; mọi lệnh thẳng bị từ chối.
func orderReadersOfAnyType() map[string]string {
	const (
		byShipment = "đi từ vận đơn; đơn trả không có vận đơn"
		draftOnly  = "chỉ đơn nháp hoặc đơn của ghi nhận chốt live; đơn trả không bao giờ là nháp"
		byAffil    = "đi từ ghi nhận CTV; đơn trả không có ghi nhận"
		locked     = "ghi một đơn bên gọi đã khóa và đã từ chối đơn trả (rejectReturnOrder)"
		newLead    = "khách có đơn nào chưa: có đơn trả nghĩa là đã từng mua"
		byRefund   = "đi từ nghĩa vụ hoàn tiền, luôn gắn đơn gốc"
		webRef     = "tra theo mã đơn website; đơn trả không có mã ngoài"
	)
	return map[string]string{
		"queries/affiliate/ledger.sql":                                       byAffil,
		"queries/affiliate/orders.sql":                                       byAffil,
		"queries/affiliate/payouts.sql#PayoutReviewOrders":                   byAffil,
		"queries/affiliate/report.sql#ReconcileFindings":                     byAffil,
		"queries/affiliate/report.sql#ReportByDay":                           byAffil,
		"queries/affiliate/requests.sql":                                     "đề nghị đổi CTV chỉ tạo được cho đơn web hay đơn đổi, không cho đơn trả",
		"queries/cash/bank_transactions.sql#CountBankTxnRows":                "đi từ giao dịch ngân hàng, chỉ lấy mã và trạng thái đơn; đơn trả không có lượt chuyển khoản",
		"queries/cash/bank_transactions.sql#ListBankTxnRows":                 "đi từ giao dịch ngân hàng, chỉ lấy mã và trạng thái đơn; đơn trả không có lượt chuyển khoản",
		"queries/cash/lists.sql":                                             byShipment,
		"queries/cash/refunds.sql":                                           byRefund,
		"queries/cash/seller_scope.sql":                                      byRefund,
		"queries/cash/statements.sql":                                        byShipment,
		"queries/conversation/assign.sql#GetConversationRow":                 newLead,
		"queries/conversation/calls.sql#ListGroupCalls":                      "chỉ lấy mã của đơn đã gắn vào cuộc gọi",
		"queries/conversation/calls.sql#ListGroupConversations":              newLead,
		"queries/conversation/calls.sql#OrderCustomer":                       "khách của một đơn nhân viên đã chọn để gọi; gọi khách của đơn trả là đúng",
		"queries/conversation/care.sql#CareOrders":                           "đơn đã sinh ra việc chăm sóc; GenerateOrderCareTasks đã loại đơn trả",
		"queries/conversation/care.sql#ListCareHistory":                      "chỉ lấy mã của đơn đã gắn vào lần chăm sóc",
		"queries/conversation/care.sql#CareResultsByID":                      "chỉ lấy mã của đơn đã gắn vào lần chăm sóc",
		"queries/conversation/card.sql#GroupDraftOrders":                     draftOnly,
		"queries/conversation/claims.sql":                                    draftOnly,
		"queries/conversation/pending.sql":                                   draftOnly,
		"queries/conversation/read.sql#ConversationRowExtras":                newLead,
		"queries/conversation/templates.sql#TemplateOrder":                   "mã của một đơn nhân viên đã chọn để chèn vào tin",
		"queries/customer/candidates.sql#ListMergeCandidates":                "SĐT nhận của đơn trả là SĐT của đơn gốc cùng khách",
		"queries/flashverify/verify.sql":                                     "đi từ dòng flash sale; dòng đơn trả không gắn flash sale",
		"queries/fulfillment/auto_dispatch_facts.sql":                        "chỉ đơn returned (hãng hoàn); đơn trả không có trạng thái này",
		"queries/fulfillment/auto_dispatch_run.sql#AutoDispatchSentRows":     byShipment,
		"queries/fulfillment/auto_dispatch_run.sql#AutoDispatchEarlyShipped": byShipment,
		"queries/fulfillment/auto_dispatch_shadow.sql":                       "đi từ kết quả chạy bóng, chỉ có đơn mà AutoDispatchCandidates đã chọn",
		"queries/fulfillment/auto_dispatch_watch.sql":                        byShipment,
		"queries/fulfillment/callbacks.sql":                                  byShipment,
		"queries/fulfillment/create.sql":                                     "đơn đang gửi hãng; lockShippable đã từ chối đơn trả",
		"queries/fulfillment/dispatch_reviews.sql":                           "đi từ danh sách cần duyệt của tự gửi, chỉ có đơn mà AutoDispatchCandidates đã chọn",
		"queries/fulfillment/labels.sql":                                     byShipment,
		"queries/fulfillment/lists.sql":                                      byShipment,
		"queries/ord/cancel.sql":                                             "ghi trong bước hủy, sau khi khóa; đơn trả chỉ hủy theo phiếu",
		"queries/ord/code.sql":                                               "mã đơn chung một dãy cho mọi loại đơn",
		"queries/ord/create.sql#SetOrderCouponTotals":                        "ghi lượt mã lúc tạo đơn bán; đơn trả không có mã giảm giá",
		"queries/ord/create.sql#OrderByIdempotencyKey":                       "khóa gửi lại của đơn bán; đơn trả có khóa riêng tự sinh",
		"queries/ord/orders.sql#HoldOrder":                                   "chỉ giữ khóa dòng đơn, không trả cột nào; bên gọi đi từ sự kiện đơn, đơn trả không phát sự kiện",
		"queries/ord/orders.sql#LockOrdersSkipBusy":                          "chỉ khóa đơn có lượt thanh toán; đơn trả không mở được lượt (cash.OpenAttempt)",
		"queries/ord/delete.sql":                                             "đơn trả không xóa được nên không vào lịch sử xóa",
		"queries/ord/dispatch.sql#DispatchOrderSignals":                      "tín hiệu của một đơn mà AutoDispatchCandidates đã chọn",
		"queries/ord/drafts.sql":                                             draftOnly,
		"queries/ord/duplicates.sql":                                         "đi từ cặp nghi trùng hay sự kiện đơn; FindDuplicateCandidates đã loại đơn trả, đơn trả không phát sự kiện",
		"queries/ord/edit.sql":                                               locked,
		"queries/ord/fallback.sql":                                           "đi từ dòng nhập Excel của đơn bán",
		"queries/ord/flash.sql":                                              webRef,
		"queries/ord/read.sql":                                               "phần thêm của các đơn bên gọi đã chọn theo id",
		"queries/ord/requests.sql":                                           "đi từ yêu cầu của khách trên đơn website; đơn trả không có mã ngoài",
		"queries/ord/returns.sql":                                            "phiếu trả và đơn gốc của nó; đơn trả nối bằng return_order_id",
		"queries/ord/shiphooks.sql":                                          locked,
		"queries/ord/shipping.sql":                                           locked,
		"queries/ord/transition.sql":                                         "đổi trạng thái sau khi khóa, dùng chung cho mọi loại đơn",
		"queries/ord/web_orders.sql":                                         webRef,
		"queries/reporting/filters.sql":                                      "lựa chọn của bộ lọc: đơn trả chép nguồn, người phụ trách của đơn gốc",
		"queries/weborders/weborders.sql":                                    webRef,
		"internal/modules/reporting/bestsellers_dynsql.go":                   "tập đơn từ orderSet (đã loại đơn trả); hàng trả đi từ phiếu của đơn gốc",
		"internal/modules/reporting/carriers_dynsql.go":                      byShipment,
		"internal/modules/reporting/discounts_dynsql.go":                     "tập đơn từ orderSet (đã loại đơn trả)",
		"internal/queries/aged_dynsql.go":                                    "đi từ hàng đang giữ; đơn trả không giữ hàng",
		"internal/queries/picking_dynsql.go":                                 byShipment,
		"internal/queries/promo_revenue_dynsql.go":                           "đi từ dòng chiến dịch, flash sale; dòng đơn trả không gắn khuyến mãi",
		"internal/queries/shipment_of_order_dynsql.go":                       byShipment,
		"internal/queries/stock_moves_dynsql.go":                             "đi từ chứng từ kho; nhập kho của hàng trả ghi theo phiếu và đơn gốc",
	}
}

// Mọi câu SQL chạm bảng đơn phải nhắc order_type (chọn có tính đơn trả hàng hay không) hoặc nằm trong
// orderReadersOfAnyType kèm lý do (ADR-52, điểm 7). Dòng cho phép thừa cũng làm test đỏ.
func TestOrderReadersHandleReturnOrders(t *testing.T) {
	t.Parallel()
	checkOrderReaders(t, orderReadersOfAnyType(), func(body string) bool { return strings.Contains(body, "order_type") },
		"không nhắc order_type: loại đơn trả (customer_return), hoặc ghi vào orderReadersOfAnyType kèm lý do")
}
