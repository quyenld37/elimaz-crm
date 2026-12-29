-- Chăm sóc khách, đợt 2 (docs/plan/cham-soc-khach.md, việc 8 và kịch bản VIP lâu chưa mua). Pha mở rộng: thêm bảng, index,
-- GRANT; nới CHECK loại việc thêm 'vip'.
-- - care_waits: khách đang chờ một biến thể. variant_id tham chiếu mềm (module catalog); item, sku chụp lúc ghi.
-- - Trạng thái suy ra: bought_at có → đã mua; chưa có task_id → đang chờ; việc còn mở → đã về; việc xong → đã báo.
-- - Thứ tự khóa: nhóm 6 ADR-46, ngay trước care_tasks (call_logs → care_waits → care_tasks).

-- +goose Up
CREATE TABLE conversation.care_waits (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    variant_id  uuid NOT NULL,
    item        text NOT NULL,
    sku         text NOT NULL,
    -- textnorm.Fold của item và sku, để tìm không dấu.
    item_search text NOT NULL,
    -- Việc báo khách, có khi hàng về.
    task_id     uuid,
    bought_at   timestamptz,
    created_by  uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id),
    FOREIGN KEY (tenant_id, task_id) REFERENCES conversation.care_tasks (tenant_id, id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES identity.users (tenant_id, id)
);
SELECT platform.enable_tenant_rls('conversation.care_waits');
CREATE INDEX care_waits_pending ON conversation.care_waits (tenant_id, variant_id, created_at, id) WHERE bought_at IS NULL;
CREATE INDEX care_waits_customer ON conversation.care_waits (tenant_id, customer_id);
CREATE INDEX care_waits_task ON conversation.care_waits (tenant_id, task_id) WHERE task_id IS NOT NULL;
GRANT SELECT, INSERT, DELETE ON conversation.care_waits TO crm_app;
GRANT UPDATE (task_id, bought_at) ON conversation.care_waits TO crm_app;

-- Báo cáo đọc việc đóng trong kỳ.
CREATE INDEX care_tasks_closed_at ON conversation.care_tasks (tenant_id, closed_at) WHERE status = 'done';

-- contract: chỉ mở rộng danh sách (các giá trị cũ giữ nguyên, thêm 'vip')
ALTER TABLE conversation.care_tasks DROP CONSTRAINT care_tasks_kind_check;
ALTER TABLE conversation.care_tasks ADD CONSTRAINT care_tasks_kind_check
    CHECK (kind IN ('ask', 'returned', 'unhappy', 'second', 'winback', 'vip', 'sell', 'other'));
