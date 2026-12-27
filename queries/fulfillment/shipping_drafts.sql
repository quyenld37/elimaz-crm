-- Lựa chọn gửi hãng đã nhập ở đơn (PR 11). Mọi câu trong tenancy.WithTenant (RLS); ghi khi đang khóa đơn (ADR-46).

-- name: UpsertShippingDraft :exec
INSERT INTO fulfillment.order_shipping_drafts (tenant_id, order_id, carrier_account_id, service, weight_grams, length_cm,
    width_cm, height_cm, declared_value, fee_on_refuse, partial_delivery)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @order_id, sqlc.narg(carrier_account_id)::uuid, @service,
    sqlc.narg(weight_grams)::int, sqlc.narg(length_cm)::int, sqlc.narg(width_cm)::int, sqlc.narg(height_cm)::int,
    sqlc.narg(declared_value)::bigint, sqlc.narg(fee_on_refuse)::bigint, @partial_delivery)
ON CONFLICT (tenant_id, order_id) DO UPDATE
SET carrier_account_id = EXCLUDED.carrier_account_id, service = EXCLUDED.service, weight_grams = EXCLUDED.weight_grams,
    length_cm = EXCLUDED.length_cm, width_cm = EXCLUDED.width_cm, height_cm = EXCLUDED.height_cm,
    declared_value = EXCLUDED.declared_value, fee_on_refuse = EXCLUDED.fee_on_refuse,
    partial_delivery = EXCLUDED.partial_delivery, updated_at = now();

-- name: GetShippingDraft :one
SELECT carrier_account_id, service, weight_grams, length_cm, width_cm, height_cm, declared_value, fee_on_refuse,
       partial_delivery
FROM fulfillment.order_shipping_drafts
WHERE order_id = @order_id;
