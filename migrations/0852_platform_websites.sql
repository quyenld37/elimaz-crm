-- Website của shop (WS-1, docs/plan/ky-thuat/website-may-chu.md). Mỗi khóa dịch vụ thuộc đúng một website; WS-2, WS-4 gắn
-- banner, bộ phối, hãng giao, nhận đơn và cài đặt vào website này.
-- - platform.websites: blocks là các khối màn Website được mở cho website đó. Đúng một website mặc định mỗi shop. Chưa có
--   API thêm, sửa, xóa: crm_app chỉ đọc; shop tạo sau migration nhận website mặc định ở tenancy.SeedTenant (chủ bảng).
-- - Mọi shop đang có nhận website `elimaz`; mọi khóa dịch vụ (kể cả đã thu hồi) gắn vào website đó, rồi cột thành NOT NULL.
--   RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép ở service_keys trong transaction của migration, rồi ép lại (như 0541).
-- - Thứ tự khóa: nhóm 1 ADR-46, sau tenant_routes. Không đường nào khóa dòng website; chèn khóa dịch vụ chỉ tham chiếu.
--
-- Đường lùi: bản ứng dụng cũ vẫn đọc, kiểm và thu hồi khóa được; chỉ việc tạo khóa mới lỗi (thiếu website_id) tới khi lên
-- lại bản này.

-- +goose Up
CREATE TABLE platform.websites (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    code       text NOT NULL CHECK (code ~ '^[a-z0-9-]{2,32}$'),
    name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    domain     text NOT NULL CHECK (length(domain) BETWEEN 1 AND 253),
    blocks     text[] NOT NULL DEFAULT '{}'
        CHECK (blocks <@ ARRAY ['banners', 'looks', 'carriers', 'intake', 'settings', 'keys']),
    is_default boolean NOT NULL DEFAULT false,
    version    int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, code)
);
CREATE UNIQUE INDEX websites_one_default ON platform.websites (tenant_id) WHERE is_default;

-- Chèn trước khi bật RLS: chủ bảng còn ghi được cho mọi shop trong một câu.
INSERT INTO platform.websites (tenant_id, code, name, domain, blocks, is_default)
SELECT id, 'elimaz', 'ELIMAZ', 'elimaz.com.vn', ARRAY ['banners', 'looks', 'carriers', 'intake', 'settings', 'keys'], true
FROM platform.tenants;

ALTER TABLE identity.service_keys ADD COLUMN website_id uuid;
ALTER TABLE identity.service_keys NO FORCE ROW LEVEL SECURITY;
UPDATE identity.service_keys AS k
SET website_id = w.id
FROM platform.websites AS w
WHERE w.tenant_id = k.tenant_id AND w.is_default;
-- contract: cột mới thêm ngay trên, đã điền mọi dòng; CreateServiceKey ghi website_id từ bản này
ALTER TABLE identity.service_keys ALTER COLUMN website_id SET NOT NULL;
ALTER TABLE identity.service_keys
    ADD FOREIGN KEY (tenant_id, website_id) REFERENCES platform.websites (tenant_id, id);
ALTER TABLE identity.service_keys FORCE ROW LEVEL SECURITY;

SELECT platform.enable_tenant_rls('platform.websites');
GRANT SELECT ON platform.websites TO crm_app;
