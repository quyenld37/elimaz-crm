-- Tự gửi hãng, Task E (Task 584): cầu dao theo hãng và đếm lỗi lạ theo đơn của việc nền fulfillment.auto_dispatch.
-- Pha mở rộng: chỉ CREATE TABLE, RLS, GRANT.
-- - fulfillment.auto_dispatch_breakers: một dòng mỗi hãng (carrier_key). failures là số lỗi LIÊN TIẾP của hãng mà việc
--   nền thấy (báo phí quá hạn/5xx/429/khóa sai; vận đơn hãng chắc chưa nhận; không rõ đã tạo); một lần hãng trả lời
--   được thì về 0. failures ≥ 3 → mở: open_until là hết lúc dừng (10 phút), opened_at là lúc mở lần đầu của đợt lỗi;
--   hết dừng → nửa mở: probe_at là lúc một lượt nhận thử một đơn (lượt khác chờ tới khi probe_at quá 10 phút).
--   last_failure là mã lỗi cuối (chữ thường, không thông điệp của hãng). Mốc giờ theo đồng hồ của việc nền.
-- - fulfillment.auto_dispatch_failures: một dòng mỗi đơn gặp lỗi lạ khi việc nền xử lý (đọc dữ kiện, ghi, gửi lỗi
--   không phải lỗi nghiệp vụ); failures ≥ 3 → đơn được tách sang "Cần duyệt" (reason auto_failed) để không nằm lại
--   trong lô. last_stage là bước lỗi cuối; last_failed_at theo đồng hồ của việc nền.
-- Khóa (ADR-46 nhóm 8): sau fulfillment.auto_dispatch_orders, trước fulfillment.carrier_accounts; failures trước
-- breakers. Không dữ liệu cá nhân.

-- +goose Up
CREATE TABLE fulfillment.auto_dispatch_breakers (
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    carrier_key  text NOT NULL CHECK (carrier_key ~ '^[a-z][a-z0-9_]*$'),
    failures     integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
    opened_at    timestamptz,
    open_until   timestamptz,
    probe_at     timestamptz,
    last_failure text CHECK (last_failure ~ '^[a-z][a-z0-9_]*$'),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, carrier_key),
    CHECK ((open_until IS NULL) = (opened_at IS NULL))
);
SELECT platform.enable_tenant_rls('fulfillment.auto_dispatch_breakers');

GRANT SELECT, INSERT, UPDATE ON fulfillment.auto_dispatch_breakers TO crm_app;

CREATE TABLE fulfillment.auto_dispatch_failures (
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    order_id       uuid NOT NULL,
    seller_id      uuid NOT NULL,
    failures       integer NOT NULL CHECK (failures > 0),
    last_stage     text NOT NULL CHECK (last_stage IN ('evaluate', 'recheck', 'send')),
    last_failed_at timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, order_id)
);
SELECT platform.enable_tenant_rls('fulfillment.auto_dispatch_failures');

-- Đơn rơi: đếm đơn vừa tách theo lúc lỗi cuối.
CREATE INDEX auto_dispatch_failures_time ON fulfillment.auto_dispatch_failures (tenant_id, last_failed_at);

GRANT SELECT, INSERT, UPDATE ON fulfillment.auto_dispatch_failures TO crm_app;

