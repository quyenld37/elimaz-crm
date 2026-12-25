-- Bảng phí ship báo khách (plan cai-dat-may-chu, CD-2): mỗi dòng là một mức phí kèm điều kiện; form đơn hỏi mức phí hợp
-- đơn để gợi ý, đơn vẫn lưu đúng phí người dùng gửi nên sửa bảng này không đổi đơn đã lên. Chủ dữ liệu: module
-- fulfillment. Luật chọn: internal/modules/fulfillment/fee_pick.go. Ngày là ngày lịch giờ Việt Nam, tính cả hai đầu; cận
-- Từ, Đến đều tính cả; NULL là không giới hạn. province_codes, ward_codes là một điều kiện địa chỉ (khớp một tỉnh hoặc
-- một xã là đủ; cả hai rỗng là mọi nơi). Xóa mềm (deleted_at). Khóa: ADR-46 nhóm 8.
-- Pha mở rộng: chỉ thêm bảng mới.

-- +goose Up
CREATE TABLE fulfillment.customer_fee_rules (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    name           text NOT NULL CHECK (name <> '' AND char_length(name) <= 100),
    priority       smallint NOT NULL CHECK (priority BETWEEN 1 AND 30),
    active         boolean NOT NULL,
    starts_on      date NOT NULL,
    ends_on        date,
    value_from     bigint CHECK (value_from >= 0),
    value_to       bigint CHECK (value_to >= 0),
    qty_from       integer CHECK (qty_from >= 0),
    qty_to         integer CHECK (qty_to >= 0),
    weight_from    integer CHECK (weight_from >= 0),
    weight_to      integer CHECK (weight_to >= 0),
    province_codes text[] NOT NULL DEFAULT '{}',
    ward_codes     text[] NOT NULL DEFAULT '{}',
    fee            bigint NOT NULL CHECK (fee BETWEEN 0 AND 10000000),
    version        bigint NOT NULL DEFAULT 1,
    created_by     uuid,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz,
    UNIQUE (tenant_id, id),
    CHECK (ends_on >= starts_on),
    CHECK (value_from <= value_to),
    CHECK (qty_from <= qty_to),
    CHECK (weight_from <= weight_to)
);
SELECT platform.enable_tenant_rls('fulfillment.customer_fee_rules');

GRANT SELECT, INSERT, UPDATE ON fulfillment.customer_fee_rules TO crm_app;
