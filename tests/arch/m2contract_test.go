package arch

import (
	"slices"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/httpapi"
)

// m2Operations là bảng operation của kế hoạch M2, Task M2-02 (hợp đồng viết một lần cho cả mốc): operationId,
// "METHOD đường", quyền. Hai dòng cuối là operation của M1 được mở rộng (Q-X2).
func m2Operations() [][3]string {
	return [][3]string{
		{"listCustomers", "GET /api/v1/customers", "customer.read"},
		{"createCustomer", "POST /api/v1/customers", "customer.create"},
		{"getCustomer", "GET /api/v1/customers/{id}", "customer.detail"},
		{"updateCustomer", "PATCH /api/v1/customers/{id}", "customer.write"},
		{"addCustomerIdentity", "POST /api/v1/customers/{id}/identities", "customer.write"},
		{"removeCustomerIdentity", "DELETE /api/v1/customers/{id}/identities/{identityId}", "customer.write"},
		{"addCustomerAddress", "POST /api/v1/customers/{id}/addresses", "customer.write"},
		{"updateCustomerAddress", "PATCH /api/v1/customers/{id}/addresses/{addressId}", "customer.write"},
		{"deleteCustomerAddress", "DELETE /api/v1/customers/{id}/addresses/{addressId}", "customer.write"},
		{"listAdminUnits", "GET /api/v1/admin-units", ""}, // CD-1: chỉ cần đăng nhập (x-authenticated)
		{"listCustomerMergeCandidates", "GET /api/v1/customers/{id}/merge-candidates", "customer.read"},
		{"mergeCustomer", "POST /api/v1/customers/{id}/merge", "customer.merge"},
		{"undoCustomerMerge", "POST /api/v1/customer-merges/{mergeId}/undo", "customer.merge"},
		{"getCustomerTimeline", "GET /api/v1/customers/{id}/timeline", "customer.detail"},
		{"addCustomerNote", "POST /api/v1/customers/{id}/notes", "customer.write"},
		{"listCustomerTags", "GET /api/v1/customer-tags", "customer.read"},
		{"createCustomerTag", "POST /api/v1/customer-tags", "customer.tags.manage"},
		{"updateCustomerTag", "PATCH /api/v1/customer-tags/{tagId}", "customer.tags.manage"},
		{"addCustomerTag", "PUT /api/v1/customers/{id}/tags/{tagId}", "customer.write"},
		{"removeCustomerTag", "DELETE /api/v1/customers/{id}/tags/{tagId}", "customer.write"},
		{"getCustomerTagRule", "GET /api/v1/customer-tags/{tagId}/rule", "customer.read"},
		{"putCustomerTagRule", "PUT /api/v1/customer-tags/{tagId}/rule", "customer.tags.manage"},
		{"getCustomerImportTemplate", "GET /api/v1/customer-imports/template", "customer.import"},
		{"startCustomerImport", "POST /api/v1/customer-imports", "customer.import"},
		{"getCustomerImport", "GET /api/v1/customer-imports/{importId}", "customer.import"},
		{"listOrders", "GET /api/v1/orders", "order.read"},
		{"updateOrder", "PATCH /api/v1/orders/{id}", "order.update"},
		{"claimOrder", "POST /api/v1/orders/{id}/claim", "order.update"},
		{"confirmOrder", "POST /api/v1/orders/{id}/confirm", "order.confirm"},
		{"approveOrderDiscount", "POST /api/v1/orders/{id}/approve-discount", "order.discount.approve"},
		{"setOrderPending", "POST /api/v1/orders/{id}/pending", "order.cancel"},
		{"cancelOrder", "POST /api/v1/orders/{id}/cancel", "order.cancel"},
		{"getOrderTimeline", "GET /api/v1/orders/{id}/timeline", "order.read"},
		{"addOrderNote", "POST /api/v1/orders/{id}/notes", "order.note"},
		{"checkOrderDuplicates", "GET /api/v1/order-duplicate-check", "order.create"},
		{"listOrderDuplicates", "GET /api/v1/order-duplicates", "order.read"},
		{"resolveOrderDuplicate", "POST /api/v1/order-duplicates/{orderId}/{otherOrderId}/resolve", "order.duplicates.resolve"},
		{"createReturn", "POST /api/v1/orders/{id}/returns", "order.return"},
		{"listReturns", "GET /api/v1/returns", "order.return.read"},
		{"getReturn", "GET /api/v1/returns/{returnId}", "order.return.read"},
		{"receiveReturn", "POST /api/v1/returns/{returnId}/receive", "order.return.receive"},
		{"closeReturn", "POST /api/v1/returns/{returnId}/close", "order.return"},
		{"cancelReturn", "POST /api/v1/returns/{returnId}/cancel", "order.return"},
		{"listTrafficSources", "GET /api/v1/traffic-sources", ""},
		{"createTrafficSource", "POST /api/v1/traffic-sources", "order.source.manage"},
		{"updateTrafficSource", "PATCH /api/v1/traffic-sources/{sourceId}", "order.source.manage"},
		{"getOrderSettings", "GET /api/v1/order-settings", "order.read"},
		{"updateOrderSettings", "PATCH /api/v1/order-settings", "order.settings.manage"},
		{"listCoupons", "GET /api/v1/coupons", "promotion.read"},
		{"createCoupon", "POST /api/v1/coupons", "promotion.manage"},
		{"getCoupon", "GET /api/v1/coupons/{couponId}", "promotion.read"},
		{"updateCoupon", "PATCH /api/v1/coupons/{couponId}", "promotion.manage"},
		{"createCouponBatch", "POST /api/v1/coupon-batches", "promotion.manage"},
		{"getCouponBatch", "GET /api/v1/coupon-batches/{batchId}", "promotion.read"},
		{"listCouponRedemptions", "GET /api/v1/coupons/{couponId}/redemptions", "promotion.read"},
		{"checkCoupon", "GET /api/v1/coupon-check", "order.create"},
		// M1, mở rộng (Q-X2): giữ đường, operationId, quyền.
		{"createOrder", "POST /api/v1/orders", "order.create"},
		{"getOrder", "GET /api/v1/orders/{id}", "order.read"},
	}
}

func TestM2Contract_Operations(t *testing.T) {
	want := m2Operations()
	if len(want) != 58 {
		t.Fatalf("bảng kế hoạch có 56 operation mới và 2 của M1, bảng test có %d", len(want))
	}
	checkContractOps(t, "M2", want)
}

// checkContractOps: mỗi dòng (operationId, "METHOD đường", quyền) có trong Routes đúng đường, quyền, cờ ghi; route ghi
// bắt buộc Idempotency-Key; operationId không trùng. milestone chỉ để nêu trong thông báo lỗi.
func checkContractOps(t *testing.T, milestone string, want [][3]string) {
	t.Helper()
	byID := map[string]httpapi.Route{}
	for _, r := range httpapi.Routes {
		if _, dup := byID[r.OperationID]; dup {
			t.Errorf("operationId %s trùng", r.OperationID)
		}
		byID[r.OperationID] = r
	}
	for _, w := range want {
		r, ok := byID[w[0]]
		switch {
		case !ok:
			t.Errorf("thiếu operation %s (%s)", w[0], w[1])
		case r.Pattern != w[1] || r.Permission != w[2]:
			t.Errorf("%s: mong %s quyền %s, có %s quyền %s", w[0], w[1], w[2], r.Pattern, r.Permission)
		case r.Write != !strings.HasPrefix(w[1], "GET "):
			t.Errorf("%s: cờ ghi sai", w[0])
		case r.Write && r.IdempotencyMode != "required":
			t.Errorf("%s: route ghi %s phải bắt buộc Idempotency-Key, có %q", w[0], milestone, r.IdempotencyMode)
		}
	}
}

// checkViewsDocCols: mỗi view của want có dòng trong docs/views.md đúng cột (chuỗi "cột, cột" theo thứ tự).
func checkViewsDocCols(t *testing.T, doc viewsDoc, want map[string]string) {
	t.Helper()
	for view, cols := range want {
		got, ok := doc.views[view]
		if !ok {
			t.Errorf("docs/views.md thiếu dòng %s", view)
			continue
		}
		if w := strings.Split(cols, ", "); !slices.Equal(got, w) {
			t.Errorf("%s: mong cột %v, có %v", view, w, got)
		}
	}
}

// TestM2Contract_ViewsDoc: dòng docs/views.md của view mới M2 có đúng cột của kế hoạch (Task M2-03, 05, 06); hai dòng
// view M1 sửa cùng migration (R13): customers_v ở Task M2-03 (nối 11 cột), orders_v ở Task M2-05.
func TestM2Contract_ViewsDoc(t *testing.T) {
	doc := readViewsDoc(t, repoRoot(t))
	want := map[string]string{
		"customer.customers_v": "id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, " +
			"delivered_count, returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source, " +
			"return_rate_bp, deleted_at, purged_at, first_purchase_at, last_purchase_at, " +
			"name_search, no_ads, level_id, is_walk_in", // Quầy Q-3 (0889) nối is_walk_in; TD-2 (0883) nối level_id; 0872 nối no_ads; M4 Task 152, M6 Task 238 (0605), Task 570 (0743), Task 607 (0745), KH-1 (0809), KH-2 (0812) nối cuối (Q-X2)
		"ord.orders_v": "id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, " +
			"current_shipment_id, created_at, pending_reason, packing_status, payment_status, channel_account_id, " +
			"traffic_source_id, conversation_id, external_ref, order_type, warehouse_id, ship_phone, address_complete, " +
			"subtotal, line_discount_total, order_discount, coupon_discount, discount_total, shipping_fee_charged, " +
			"prepaid_total, created_by, care_by, confirmed_at, cancelled_at, cancel_reason, draft_expires_at, " +
			"duplicate_suspect, version, ship_phone_reversed, updated_at, cancelled_via_carrier, referral_ref, cancel_kind, deleted_at, website_id, points_discount", // M3 119, M5 196, 593, CTV 284, kiểu hủy 0802, xóa đơn 0804, website 0866, điểm 0893 nối cuối (Q-X2)
		"customer.customer_identities_v": "tenant_id, id, customer_id, kind, scope, value, verified_at, source, created_at",
		"customer.customer_addresses_v":  "tenant_id, id, customer_id, recipient_name, phone, province_code, ward_code, street, is_default",
		"customer.customer_tags_v":       "tenant_id, id, name, color",
		"customer.customer_tag_links_v":  "tenant_id, customer_id, tag_id, source",
		"ord.order_items_v": "id, tenant_id, seller_id, order_id, variant_id, position, sku_snapshot, name_snapshot, quantity, " +
			"unit_price, line_discount, allocated_order_discount, net_amount",
		"ord.order_status_history_v": "id, tenant_id, order_id, from_status, to_status, from_pending, to_pending, actor_type, " +
			"actor_id, reason, occurred_at, recorded_at",
		"ord.returns_v": "id, tenant_id, code, order_id, shipment_id, kind, status, refund_amount, replacement_order_id, " +
			"received_at, created_at, return_fee, return_order_id, carrier_fault, reason", // cuối: 0836 (ADR-52), 0876, 0891
		// M3 Task 92 nối ba cột số lượng vào cuối (Q-X2: chỉ thêm cuối).
		"ord.return_items_v": "id, tenant_id, return_id, order_item_id, quantity, condition, refund_amount, " +
			"sellable_qty, damaged_qty, missing_qty",
		"ord.traffic_sources_v": "id, tenant_id, key, name, channel_account_id, active, position",
		"promotion.coupons_v": "id, tenant_id, code, batch_id, name, discount_kind, value, max_discount, min_subtotal, channels, " +
			"seller_id, max_uses, used_count, per_customer_limit, valid_from, valid_to, status, created_at, updated_at",
	}
	checkViewsDocCols(t, doc, want)
	if slices.Contains(doc.views["promotion.coupons_v"], "bound_phone") {
		t.Error("promotion.coupons_v không được có bound_phone (dữ liệu cá nhân)")
	}
	for v := range doc.views {
		if v == "customer.identities_v" {
			t.Error("không có tên thứ hai customer.identities_v (dùng customer.customer_identities_v)")
		}
	}
}
