-- Tự gửi hãng, Task C (Task 582): trạng thái tự gửi của từng đơn và nhật ký quyết định. Pha mở rộng: chỉ CREATE
-- TABLE, INDEX, RLS, GRANT.
-- - fulfillment.auto_dispatch_orders: một dòng mỗi đơn đã được việc nền tự gửi chấm (fulfillment.auto_dispatch).
--   state: excluded (LOẠI, chấm lại khi version đơn đổi), review ("Cần duyệt trước khi gửi"; việc nền không đụng nữa),
--   queued (chờ lô), shadow_sent (chạy thử bóng: lẽ ra đã gửi ở lô batch_at), sent (đã gọi Ship, vận đơn shipment_id
--   đang chờ hãng), done (hãng đã nhận vận đơn). decided_version là version đơn lúc chấm; reason là mã lý do của lần
--   chuyển gần nhất (stale, carrier_rejected…). Chỉ việc nền ghi; khóa sau ord.orders (ADR-46 nhóm 7), trước
--   fulfillment.carrier_accounts (nhóm 8).
-- - fulfillment.auto_dispatch_decisions: sổ chỉ ghi thêm, mỗi lần chấm (stage evaluate), kiểm lại trước khi gửi
--   (recheck) hay kết quả gửi (send) một dòng: phiên bản cài đặt, version đơn, chạy bóng hay thật, kết quả từng luật
--   (results: mã luật, mức, trạng thái, giá trị đo, lý do — không SĐT, địa chỉ, nội dung ghi chú). Không UPDATE,
--   DELETE.

-- +goose Up
CREATE TABLE fulfillment.auto_dispatch_orders (
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    order_id        uuid NOT NULL,
    seller_id       uuid NOT NULL,
    state           text NOT NULL
        CHECK (state IN ('excluded', 'review', 'queued', 'shadow_sent', 'sent', 'done')),
    decided_version bigint NOT NULL CHECK (decided_version > 0),
    decision_id     uuid NOT NULL,
    reason          text CHECK (reason ~ '^[a-z][a-z0-9_]*$'),
    queued_at       timestamptz,
    batch_at        timestamptz,
    shipment_id     uuid,
    resent          boolean NOT NULL DEFAULT false,
    sent_at         timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, order_id),
    FOREIGN KEY (tenant_id, shipment_id) REFERENCES fulfillment.shipments (tenant_id, id),
    CHECK (state <> 'queued' OR queued_at IS NOT NULL),
    CHECK (state NOT IN ('sent', 'done') OR shipment_id IS NOT NULL)
);
SELECT platform.enable_tenant_rls('fulfillment.auto_dispatch_orders');

-- Lô: đơn chờ theo lúc vào hàng; theo dõi vận đơn vừa gửi.
CREATE INDEX auto_dispatch_orders_queued ON fulfillment.auto_dispatch_orders (tenant_id, queued_at)
    WHERE state = 'queued';
CREATE INDEX auto_dispatch_orders_sent ON fulfillment.auto_dispatch_orders (tenant_id, sent_at)
    WHERE state = 'sent';

GRANT SELECT, INSERT, UPDATE ON fulfillment.auto_dispatch_orders TO crm_app;

CREATE TABLE fulfillment.auto_dispatch_decisions (
    tenant_id        uuid NOT NULL REFERENCES platform.tenants (id),
    id               uuid NOT NULL DEFAULT gen_random_uuid(),
    order_id         uuid NOT NULL,
    seller_id        uuid NOT NULL,
    stage            text NOT NULL CHECK (stage IN ('evaluate', 'recheck', 'send')),
    outcome          text NOT NULL CHECK (outcome ~ '^[a-z][a-z0-9_]*$'),
    exclude_reason   text CHECK (exclude_reason ~ '^[a-z][a-z0-9_]*$'),
    shadow           boolean NOT NULL,
    settings_version bigint NOT NULL CHECK (settings_version >= 0),
    order_version    bigint NOT NULL CHECK (order_version > 0),
    hold_minutes     integer NOT NULL CHECK (hold_minutes >= 0),
    batch_at         timestamptz,
    shipment_id      uuid,
    results          jsonb NOT NULL CHECK (jsonb_typeof(results) = 'array'),
    decided_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (tenant_id, id)
);
SELECT platform.enable_tenant_rls('fulfillment.auto_dispatch_decisions');

CREATE INDEX auto_dispatch_decisions_order ON fulfillment.auto_dispatch_decisions (tenant_id, order_id, decided_at);
CREATE INDEX auto_dispatch_decisions_time ON fulfillment.auto_dispatch_decisions (tenant_id, decided_at);

GRANT SELECT, INSERT ON fulfillment.auto_dispatch_decisions TO crm_app;
