-- Chăm sóc khách, đợt 1 (docs/plan/cham-soc-khach.md, việc 1–5): việc cần làm, kết quả từng lần liên hệ, ai đang mở việc.
-- Pha mở rộng: thêm bảng, cột có mặc định, index, view, GRANT; không thu hẹp gì.
-- - note là dữ liệu cá nhân: không vào log, audit, báo hiệu; view call_logs_v không có note.
-- - customer_id là hồ sơ lúc ghi; gộp khách chỉ đổi gốc nên mọi câu đọc đi qua root_id của customer.customers_v.
-- - Một lần gọi chỉ ghi một chỗ: gọi ở Hộp chat vào call_logs, gọi khi chăm sóc vào care_results; call_logs_v gồm cả hai.
-- - Kịch bản, số lần mỗi tuần, lý do nằm ở platform.settings (khóa care, care.reasons).
-- - Thứ tự khóa: nhóm 6 ADR-46 (… call_logs → care_tasks → care_results → care_viewers …), sau khách (nhóm 5).

-- +goose Up
CREATE TABLE conversation.care_tasks (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id    uuid NOT NULL,
    kind           text NOT NULL CHECK (kind IN ('ask', 'returned', 'unhappy', 'second', 'winback', 'sell', 'other')),
    -- Tham chiếu mềm như call_logs.order_id.
    order_id       uuid,
    note           text CHECK (length(note) <= 1000),
    due_at         timestamptz NOT NULL,
    all_day        boolean NOT NULL,
    missed         int NOT NULL DEFAULT 0 CHECK (missed >= 0),
    status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'closed')),
    -- Vì sao máy đóng việc (chỉ khi closed).
    close_reason   text,
    closed_at      timestamptz,
    -- Kết quả gần nhất của việc, hay kết quả đã sinh ra việc.
    last_result_id uuid,
    -- NULL: máy sinh theo kịch bản.
    created_by     uuid,
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT care_tasks_closed CHECK ((status = 'open') = (closed_at IS NULL) AND (status = 'closed') = (close_reason IS NOT NULL)),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES identity.users (tenant_id, id)
);
SELECT platform.enable_tenant_rls('conversation.care_tasks');
CREATE INDEX care_tasks_due ON conversation.care_tasks (tenant_id, due_at) WHERE status = 'open';
CREATE INDEX care_tasks_customer ON conversation.care_tasks (tenant_id, customer_id, created_at DESC);
-- Mỗi khách một việc đang mở cho mỗi kịch bản; việc nhân viên tự thêm (sell, other) không giới hạn.
CREATE UNIQUE INDEX care_tasks_one_open ON conversation.care_tasks (tenant_id, customer_id, kind)
    WHERE status = 'open' AND kind NOT IN ('sell', 'other');

CREATE TABLE conversation.care_results (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    -- NULL: ghi từ hồ sơ khách, không thuộc việc nào.
    task_id     uuid,
    kind        text,
    order_id    uuid,
    missed      int NOT NULL DEFAULT 0,
    contact     text NOT NULL CHECK (contact IN ('reached', 'no_answer', 'callback', 'wrong_number', 'declined')),
    method      text NOT NULL CHECK (method IN ('call', 'message', 'visit')),
    reason_id   text,
    happy       boolean,
    callback_at timestamptz,
    note        text CHECK (length(note) <= 1000),
    -- Trạng thái việc, cờ của khách ngay trước lần ghi này, để sửa kết quả trong ngày; chỉ mã, mốc, cờ.
    before      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(before) = 'object'),
    created_by  uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT care_results_reason CHECK ((contact = 'reached') = (reason_id IS NOT NULL) AND (reason_id IS NULL) = (happy IS NULL)),
    CONSTRAINT care_results_callback CHECK ((contact = 'callback') = (callback_at IS NOT NULL)),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id),
    FOREIGN KEY (tenant_id, task_id) REFERENCES conversation.care_tasks (tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES identity.users (tenant_id, id)
);
SELECT platform.enable_tenant_rls('conversation.care_results');
CREATE INDEX care_results_created ON conversation.care_results (tenant_id, created_at DESC, id DESC);
CREATE INDEX care_results_customer ON conversation.care_results (tenant_id, customer_id, created_at DESC, id DESC);
CREATE INDEX care_results_task ON conversation.care_results (tenant_id, task_id) WHERE task_id IS NOT NULL;
-- Lịch sử chăm sóc cả shop gộp cuộc gọi ở Hộp chat.
CREATE INDEX call_logs_created ON conversation.call_logs (tenant_id, created_at DESC, id DESC);

-- Ai đang mở việc (được phép mất, như conversation.presence).
CREATE UNLOGGED TABLE conversation.care_viewers (
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    task_id    uuid NOT NULL,
    user_id    uuid NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, task_id, user_id)
);
SELECT platform.enable_tenant_rls('conversation.care_viewers');

GRANT SELECT, INSERT, UPDATE ON conversation.care_tasks, conversation.care_results TO crm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON conversation.care_viewers TO crm_app;

CREATE OR REPLACE VIEW conversation.call_logs_v WITH (security_invoker = true) AS
SELECT tenant_id, id, customer_id, conversation_id, order_id, outcome, callback_at, created_by, created_at
FROM conversation.call_logs
UNION ALL
SELECT tenant_id, id, customer_id, NULL::uuid, order_id, CASE contact WHEN 'reached' THEN 'closed' ELSE contact END,
       callback_at, created_by, created_at
FROM conversation.care_results
WHERE method = 'call';

-- Không nhận quảng cáo: chỉ chặn việc mời mua; do_not_contact chặn mọi liên hệ.
ALTER TABLE customer.customers ADD COLUMN no_ads boolean NOT NULL DEFAULT false;

CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at,
       first_purchase_at,
       last_purchase_at,
       name_search,
       no_ads
FROM customer.customers;

-- Khách đã gửi yêu cầu đổi trả thì việc hỏi thăm tự đóng. Không có lời khách.
CREATE VIEW ord.order_requests_v WITH (security_invoker = true) AS
SELECT id, tenant_id, order_id, kind, status, created_at
FROM ord.order_requests;
GRANT SELECT ON ord.order_requests_v TO crm_app;

-- Quyền: ai đang trả lời Hộp chat thì xem, làm việc chăm sóc; ai đang cài đặt Hộp chat thì sửa kịch bản, lý do. Điền từng
-- tenant như 0870 vì SyncDefaultRoles chỉ thêm cho nhóm chưa bị sửa.
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
    m record;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        FOR m IN
            SELECT * FROM (VALUES
                ('conversation.reply', 'customer.care.read'),
                ('conversation.reply', 'customer.care.work'),
                ('conversation.settings', 'customer.care.read'),
                ('conversation.settings', 'customer.care.manage')
            ) AS v (main, extra)
        LOOP
            UPDATE identity.staff_access
            SET own_permissions = array_append(own_permissions, m.extra)
            WHERE tenant_id = t
              AND m.main = ANY (own_permissions)
              AND NOT m.extra = ANY (own_permissions);
            INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
            SELECT p.tenant_id, p.role_id, m.extra
            FROM identity.role_permissions AS p
            WHERE p.tenant_id = t
              AND p.permission = m.main
            ON CONFLICT DO NOTHING;
        END LOOP;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
