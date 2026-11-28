-- Đối chiếu tin nhắn mỗi giờ khi Page chạy chỉ xem (kế hoạch M7, Task 266 / M7-21; MO03, T2). Pha mở rộng: chỉ CREATE
-- TABLE, index, RLS, GRANT; không chạm bảng cũ.
-- - Mỗi dòng là một khung một giờ [window_start, window_end) của một Page: lịch conversation.delivery_audit ghi dòng
--   pending (UNIQUE (tenant, Page, window_start) nên chạy hai lần trong giờ vẫn một dòng), lệnh đối chiếu đổi sang done
--   (checked = số tin Meta có trong khung, missing = số tin chưa có trong CRM, truncated khi quá 20.000) hay failed
--   (lệnh hết hạn, chết).
-- - Chỉ số đếm, mốc giờ, mã Page; không nội dung tin, không mã người dùng.
-- - Thứ tự khóa: nhóm 6 ADR-46, bảng cuối nhóm (sau mọi bảng conversation khác); ghi trong transaction của lệnh.

-- +goose Up
CREATE TABLE conversation.delivery_audits (
    id                 uuid        PRIMARY KEY DEFAULT uuidv7(),
    tenant_id          uuid        NOT NULL REFERENCES platform.tenants (id),
    channel_account_id uuid        NOT NULL,
    window_start       timestamptz NOT NULL,
    window_end         timestamptz NOT NULL,
    status             text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
    checked            int         NOT NULL DEFAULT 0 CHECK (checked >= 0),
    missing            int         NOT NULL DEFAULT 0 CHECK (missing >= 0),
    truncated          boolean     NOT NULL DEFAULT false,
    created_at         timestamptz NOT NULL DEFAULT now(),
    finished_at        timestamptz,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, channel_account_id, window_start),
    FOREIGN KEY (tenant_id, channel_account_id) REFERENCES channel.channel_accounts (tenant_id, id),
    CHECK (window_start < window_end),
    CHECK (missing <= checked),
    CHECK ((status = 'pending') = (finished_at IS NULL))
);
-- Báo cáo T2 theo Page và khoảng ngày.
CREATE INDEX delivery_audits_window ON conversation.delivery_audits (tenant_id, channel_account_id, window_start);
SELECT platform.enable_tenant_rls('conversation.delivery_audits');

GRANT SELECT, INSERT ON conversation.delivery_audits TO crm_app;
GRANT UPDATE (status, checked, missing, truncated, finished_at) ON conversation.delivery_audits TO crm_app;
