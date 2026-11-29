-- Tự gửi hãng, Task A (Task 580): nhật ký đổi cài đặt tự gửi. Pha mở rộng: chỉ CREATE TABLE, RLS, GRANT.
-- - fulfillment.auto_dispatch_changes: sổ chỉ ghi thêm, một dòng mỗi lần lưu cài đặt thành công (khóa
--   platform.settings 'fulfillment_auto_dispatch'): ai (changed_by), khi nào, version trước/sau, danh sách trường đổi
--   kèm giá trị cũ/mới (changes). Ghi trong cùng transaction với lần lưu nên không có dòng cho lần lưu bị từ chối.
-- - (tenant_id, version_after) duy nhất: mỗi version của cài đặt chỉ có một dòng nhật ký.
-- - Không dữ liệu cá nhân: chỉ ngưỡng, công tắc, tên thẻ. Không UPDATE, DELETE.

-- +goose Up
CREATE TABLE fulfillment.auto_dispatch_changes (
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    id             uuid NOT NULL DEFAULT gen_random_uuid(),
    version_before bigint NOT NULL CHECK (version_before >= 0),
    version_after  bigint NOT NULL CHECK (version_after > version_before),
    changed_by     uuid,
    changed_at     timestamptz NOT NULL DEFAULT now(),
    changes        jsonb NOT NULL CHECK (jsonb_typeof(changes) = 'array'),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, version_after)
);
SELECT platform.enable_tenant_rls('fulfillment.auto_dispatch_changes');

GRANT SELECT, INSERT ON fulfillment.auto_dispatch_changes TO crm_app;
