-- Theo dõi sát 14 ngày sau mở bán (kế hoạch M7, Task 271 = M7-26; Q15). Pha mở rộng: chỉ CREATE, GRANT.
-- - reporting.watch_days: một dòng mỗi (shop, ngày giờ Việt Nam), lịch reporting.watch_day ghi sau khi ngày kết thúc;
--   tính lại cùng ngày thì UPSERT (số mới nhất). stock_ok, cod_ok NULL = không có dòng đối chiếu trong ngày (thiếu số
--   liệu, không xanh). green = stock_ok ∧ cod_ok ∧ in_doubt_over_24h = 0 (NULL → false). Chỉ số đếm và cờ, không dữ liệu
--   khách. Thứ tự khóa: ADR-46 nhóm 12a, sau launch_checkpoints (đã ghi ở ADR).
-- - Ba view công bố cho các số đếm của ngày (docs/views.md; mỗi view ở schema của module chủ, security_invoker):
--   fulfillment.unmatched_carrier_events_v (Task 265), inventory.legacy_returns_v (Task 264),
--   conversation.delivery_audits_v (Task 266). inventory.reconcile_runs_v (0122) và cash.reconcile_runs_v (0303) đã có.

-- +goose Up
CREATE TABLE reporting.watch_days (
    id                         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id                  uuid NOT NULL REFERENCES platform.tenants (id),
    day                        date NOT NULL,
    computed_at                timestamptz NOT NULL,
    stock_ok                   boolean,
    cod_ok                     boolean,
    in_doubt_over_24h          int NOT NULL CHECK (in_doubt_over_24h >= 0),
    dead_open                  int NOT NULL CHECK (dead_open >= 0),
    urgent_alerts              int NOT NULL CHECK (urgent_alerts >= 0),
    inbox_p95_ms               int CHECK (inbox_p95_ms >= 0),
    msg_missing                int NOT NULL CHECK (msg_missing >= 0),
    unmatched_carrier_events   int NOT NULL CHECK (unmatched_carrier_events >= 0),
    legacy_returns             int NOT NULL CHECK (legacy_returns >= 0),
    adjustments_since_opening  int NOT NULL CHECK (adjustments_since_opening >= 0),
    orders                     int NOT NULL CHECK (orders >= 0),
    green                      boolean NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, day),
    CONSTRAINT watch_days_green_check CHECK (
        NOT green OR (stock_ok IS TRUE AND cod_ok IS TRUE AND in_doubt_over_24h = 0))
);
SELECT platform.enable_tenant_rls('reporting.watch_days');

GRANT SELECT, INSERT ON reporting.watch_days TO crm_app;
GRANT UPDATE (computed_at, stock_ok, cod_ok, in_doubt_over_24h, dead_open, urgent_alerts, inbox_p95_ms, msg_missing,
              unmatched_carrier_events, legacy_returns, adjustments_since_opening, orders, green)
    ON reporting.watch_days TO crm_app;

CREATE VIEW fulfillment.unmatched_carrier_events_v WITH (security_invoker = true) AS
SELECT id, carrier_key, tracking_code, first_seen_at, last_seen_at, event_count
FROM fulfillment.unmatched_carrier_events;

CREATE VIEW inventory.legacy_returns_v WITH (security_invoker = true) AS
SELECT id, warehouse_id, stock_document_id, created_at
FROM inventory.legacy_returns;

CREATE VIEW conversation.delivery_audits_v WITH (security_invoker = true) AS
SELECT id, channel_account_id, window_start, window_end, status, checked, missing, truncated
FROM conversation.delivery_audits;

GRANT SELECT ON fulfillment.unmatched_carrier_events_v, inventory.legacy_returns_v, conversation.delivery_audits_v
    TO crm_app;
