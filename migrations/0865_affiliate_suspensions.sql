-- Các khoảng CTV bị tạm dừng: đơn khách đặt trong khoảng đó không ghi nhận cho CTV, dù shop xác nhận đơn sau khi CTV hoạt
-- động lại (chủ shop chốt 28/12/2026, docs/plan/ctv.md việc 12). ended_at rỗng: đang tạm dừng, hay đã đóng khi đang tạm dừng.
-- CTV đang tạm dừng lúc nâng cấp: lấy lần sửa hồ sơ gần nhất làm lúc bắt đầu.

-- +goose Up
CREATE TABLE affiliate.affiliate_suspensions (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id uuid NOT NULL,
    started_at   timestamptz NOT NULL,
    ended_at     timestamptz CHECK (ended_at >= started_at),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id)
);
-- RLS ép cả chủ bảng: tạm bỏ ép để chép được mọi shop.
ALTER TABLE affiliate.affiliates NO FORCE ROW LEVEL SECURITY;
INSERT INTO affiliate.affiliate_suspensions (tenant_id, affiliate_id, started_at)
SELECT tenant_id, id, updated_at FROM affiliate.affiliates WHERE status = 'suspended';
ALTER TABLE affiliate.affiliates FORCE ROW LEVEL SECURITY;
SELECT platform.enable_tenant_rls('affiliate.affiliate_suspensions');
CREATE UNIQUE INDEX affiliate_suspensions_open_key ON affiliate.affiliate_suspensions (tenant_id, affiliate_id)
    WHERE ended_at IS NULL;
CREATE INDEX affiliate_suspensions_affiliate ON affiliate.affiliate_suspensions (tenant_id, affiliate_id, started_at);
GRANT SELECT, INSERT ON affiliate.affiliate_suspensions TO crm_app;
GRANT UPDATE (ended_at) ON affiliate.affiliate_suspensions TO crm_app;
