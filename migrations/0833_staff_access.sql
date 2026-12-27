-- Mỗi người một nhóm quyền (PR PQ-3, ADR-50): một dòng cho mỗi nhân viên thay cho nhiều dòng user_role_grants, và view là
-- chỗ duy nhất tính quyền hiệu lực. Dữ liệu cũ chuyển bằng identity.ConvertAccess ngay sau migrate, không ở đây: cần loại
-- phạm vi của từng khóa (mã Go). Pha mở rộng: user_role_grants giữ nguyên làm đường lui. Khóa: ADR-46 nhóm 2.

-- +goose Up
CREATE TABLE identity.staff_access (
    tenant_id       uuid NOT NULL,
    user_id         uuid NOT NULL,
    -- NULL: chưa xếp nhóm.
    role_id         uuid,
    -- NULL: toàn shop.
    warehouse_ids   uuid[] CHECK (cardinality(warehouse_ids) > 0),
    -- NULL: mọi Page. Chỉ người chuyển từ mô hình cũ còn giới hạn Page mới có; xếp nhóm là về mọi Page.
    page_ids        text[] CHECK (cardinality(page_ids) > 0),
    -- NULL: theo nhóm; '{}': không quyền nào.
    own_permissions text[],
    updated_by      uuid,
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id),
    CONSTRAINT staff_access_page_ids_unassigned CHECK (page_ids IS NULL OR role_id IS NULL),
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, role_id) REFERENCES identity.roles (tenant_id, id)
);
SELECT platform.enable_tenant_rls('identity.staff_access');
CREATE INDEX staff_access_role ON identity.staff_access (tenant_id, role_id);
GRANT SELECT, INSERT, UPDATE ON identity.staff_access TO crm_app;

-- Quyền hiệu lực. Nhóm Chủ luôn theo nhóm (đủ mọi khóa), không theo quyền riêng. Không xét trạng thái nhân viên: bên đọc
-- tự lọc người bị khóa.
CREATE VIEW identity.staff_permissions_v WITH (security_invoker = true) AS
SELECT a.user_id, own.permission::text AS permission, a.warehouse_ids, a.page_ids
FROM identity.staff_access AS a
LEFT JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id
CROSS JOIN LATERAL unnest(a.own_permissions) AS own (permission)
WHERE r.key IS DISTINCT FROM 'owner'
UNION ALL
SELECT a.user_id, rp.permission, a.warehouse_ids, a.page_ids
FROM identity.staff_access AS a
JOIN identity.roles AS r ON r.tenant_id = a.tenant_id AND r.id = a.role_id AND r.status = 'active'
JOIN identity.role_permissions AS rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
WHERE a.own_permissions IS NULL OR r.key = 'owner';
GRANT SELECT ON identity.staff_permissions_v TO crm_app;
