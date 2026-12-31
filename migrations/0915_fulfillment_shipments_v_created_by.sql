-- View công bố fulfillment.shipments_v thêm cột cuối created_by (người bấm gửi hãng, NULL: hệ thống) cho mục "gửi hãng" của
-- lịch trình đơn (queries.OrderShippingTimeline). Giữ nguyên 35 cột trước, thứ tự, security_invoker (CREATE OR REPLACE
-- giữ GRANT). Pha mở rộng.

-- +goose Up
CREATE OR REPLACE VIEW fulfillment.shipments_v WITH (security_invoker = true) AS
SELECT id, order_id, code, carrier_key, carrier_account_id, tracking_code, status, cod_amount, fee,
       tenant_id, seller_id, mode, service, sub_status, cancel_kind, create_state, cod_collected_amount,
       declared_value, fee_actual, weight_grams, partial, picked_up_at, delivered_at, carrier_reported_returned_at,
       returned_at, last_status_at, last_carrier_event_at, last_synced_at, last_sync_error, stuck_since, needs_review,
       label_file_id, label_printed_at, created_at, ship_to ->> 'provinceCode' AS province_code, created_by
FROM fulfillment.shipments;
