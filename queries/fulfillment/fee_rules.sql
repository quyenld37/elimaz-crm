-- Bảng phí ship báo khách (plan cai-dat-may-chu, CD-2). Mọi câu trong tenancy.WithTenant (RLS). Khóa: ADR-46 nhóm 8.

-- name: LockFeeRuleLimit :exec
-- Khóa tư vấn theo tenant cho thêm dòng (trần số dòng). Lấy trước mọi khóa dòng; chỉ đường thêm dòng lấy.
SELECT pg_advisory_xact_lock(hashtextextended('fulfillment.fee_rules:' || current_setting('app.tenant_id'), 0));

-- name: CountFeeRules :one
SELECT count(*) FROM fulfillment.customer_fee_rules WHERE deleted_at IS NULL;

-- name: ListFeeRules :many
-- Mọi dòng chưa xóa, theo đúng thứ tự được chọn (PickFee): ưu tiên nhỏ trước, rồi dòng tạo sau, rồi mã lớn hơn.
SELECT id, tenant_id, name, priority, active, starts_on, ends_on, value_from, value_to, qty_from, qty_to, weight_from,
       weight_to, province_codes, ward_codes, fee, version, created_by, created_at, updated_at, deleted_at
FROM fulfillment.customer_fee_rules
WHERE deleted_at IS NULL
ORDER BY priority, created_at DESC, id DESC;

-- name: LockFeeRule :one
SELECT id, tenant_id, name, priority, active, starts_on, ends_on, value_from, value_to, qty_from, qty_to, weight_from,
       weight_to, province_codes, ward_codes, fee, version, created_by, created_at, updated_at, deleted_at
FROM fulfillment.customer_fee_rules
WHERE id = @id AND deleted_at IS NULL
FOR UPDATE;

-- name: InsertFeeRule :one
INSERT INTO fulfillment.customer_fee_rules (tenant_id, name, priority, active, starts_on, ends_on, value_from, value_to,
    qty_from, qty_to, weight_from, weight_to, province_codes, ward_codes, fee, created_by)
VALUES (@tenant_id, @name, @priority, @active, @starts_on, @ends_on, @value_from, @value_to, @qty_from, @qty_to,
    @weight_from, @weight_to, @province_codes, @ward_codes, @fee, @created_by)
RETURNING id, tenant_id, name, priority, active, starts_on, ends_on, value_from, value_to, qty_from, qty_to, weight_from,
    weight_to, province_codes, ward_codes, fee, version, created_by, created_at, updated_at, deleted_at;

-- name: UpdateFeeRule :one
-- Bên gọi đã khóa dòng (LockFeeRule) và kiểm version.
UPDATE fulfillment.customer_fee_rules
SET name = @name, priority = @priority, active = @active, starts_on = @starts_on, ends_on = @ends_on,
    value_from = @value_from, value_to = @value_to, qty_from = @qty_from, qty_to = @qty_to, weight_from = @weight_from,
    weight_to = @weight_to, province_codes = @province_codes, ward_codes = @ward_codes, fee = @fee,
    version = version + 1, updated_at = now()
WHERE id = @id
RETURNING id, tenant_id, name, priority, active, starts_on, ends_on, value_from, value_to, qty_from, qty_to, weight_from,
    weight_to, province_codes, ward_codes, fee, version, created_by, created_at, updated_at, deleted_at;

-- name: DeleteFeeRule :exec
-- Xóa mềm; bên gọi đã khóa dòng (LockFeeRule) và kiểm version.
UPDATE fulfillment.customer_fee_rules
SET deleted_at = now(), updated_at = now(), version = version + 1
WHERE id = @id;

-- name: FeeRuleWardNames :many
-- Tên xã theo mã, đọc view công bố của danh mục địa giới (không tenant_id; ngoại lệ chỉ-đọc-view, docs/views.md).
SELECT code, name
FROM customer.admin_units_v
WHERE level = 'ward' AND code = ANY(@codes::text[]);
