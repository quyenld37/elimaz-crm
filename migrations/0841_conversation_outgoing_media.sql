-- Mã tệp nhân viên đã tải thẳng lên kênh để gửi khách (HC-5, ADR-54). Pha mở rộng: CREATE TABLE, INDEX, GRANT.
-- - CRM không giữ tệp: bảng chỉ có mã của kênh, loại và cỡ; không nội dung, tên tệp, link.
-- - Mã dùng được tới expires_at; dòng cũ quá 7 ngày bị lịch conversation.media_cleanup xóa.
-- - Thứ tự khóa: nhóm 6 ADR-46, sau conversation.presence.

-- +goose Up
CREATE TABLE conversation.outgoing_media (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id          uuid NOT NULL REFERENCES platform.tenants (id),
    conversation_id    uuid NOT NULL,
    channel_account_id uuid NOT NULL,
    content_id         text NOT NULL CHECK (content_id <> ''),
    kind               text NOT NULL CHECK (kind IN ('image', 'video')),
    size               bigint NOT NULL CHECK (size > 0),
    created_by         uuid NOT NULL,
    created_at         timestamptz NOT NULL,
    expires_at         timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversation.conversations (tenant_id, id) ON DELETE CASCADE
);
SELECT platform.enable_tenant_rls('conversation.outgoing_media');
CREATE INDEX outgoing_media_conversation ON conversation.outgoing_media (tenant_id, conversation_id);
CREATE INDEX outgoing_media_created ON conversation.outgoing_media (tenant_id, created_at);

REVOKE ALL ON conversation.outgoing_media FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON conversation.outgoing_media TO crm_app;
