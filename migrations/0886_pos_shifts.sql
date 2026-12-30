-- Sổ ca bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-2). Pha mở rộng: thêm schema, hai bảng, index, GRANT.
-- - pos.shifts: một ca làm việc của quầy. Một cửa hàng một ca mở (index shifts_one_open). Lúc kết ca chép các tổng máy tính
--   vào dòng ca rồi không đổi nữa: crm_app chỉ được sửa các cột của lần kết ca, câu kết ca chỉ chạm ca còn mở.
-- - pos.shift_expenses: chi phí lấy tiền mặt trong ca. Chỉ chèn: crm_app không có UPDATE, DELETE.
-- - close_note, reason là chữ tự do của nhân viên: không vào log, audit.
-- - opened_by, closed_by, spent_by là bản ghi lịch sử, không khóa ngoại sang identity (như reporting.saved_ledgers).
-- - Thứ tự khóa: ADR-46 nhóm 4a. Mọi lệnh ghi của quầy khóa dòng ca trước tiên.

-- +goose Up
CREATE SCHEMA pos;
GRANT USAGE ON SCHEMA pos TO crm_app;

CREATE TABLE pos.shifts (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    opened_at    timestamptz NOT NULL,
    opened_by    uuid NOT NULL,
    opening_cash bigint NOT NULL CHECK (opening_cash >= 0),
    -- Ghi một lần lúc kết ca, NULL khi ca còn mở.
    closed_at    timestamptz,
    closed_by    uuid,
    counted_cash bigint CHECK (counted_cash >= 0),
    close_note   text CHECK (char_length(close_note) <= 500),
    sale_count   bigint,
    revenue      bigint,
    cash_sales   bigint,
    bank_sales   bigint,
    cash_refunds bigint,
    bank_refunds bigint,
    expenses     bigint,
    UNIQUE (tenant_id, id),
    CONSTRAINT shifts_closed_check CHECK (num_nonnulls(closed_at, closed_by, counted_cash, close_note, sale_count, revenue,
        cash_sales, bank_sales, cash_refunds, bank_refunds, expenses) IN (0, 11))
);
SELECT platform.enable_tenant_rls('pos.shifts');
CREATE UNIQUE INDEX shifts_one_open ON pos.shifts (tenant_id) WHERE closed_at IS NULL;
CREATE INDEX shifts_closed_recent ON pos.shifts (tenant_id, closed_at DESC, id DESC) WHERE closed_at IS NOT NULL;
GRANT SELECT, INSERT ON pos.shifts TO crm_app;
GRANT UPDATE (closed_at, closed_by, counted_cash, close_note, sale_count, revenue, cash_sales, bank_sales, cash_refunds,
    bank_refunds, expenses) ON pos.shifts TO crm_app;

CREATE TABLE pos.shift_expenses (
    id        uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id uuid NOT NULL REFERENCES platform.tenants (id),
    shift_id  uuid NOT NULL,
    spent_at  timestamptz NOT NULL,
    spent_by  uuid NOT NULL,
    amount    bigint NOT NULL CHECK (amount > 0),
    reason    text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, shift_id) REFERENCES pos.shifts (tenant_id, id)
);
SELECT platform.enable_tenant_rls('pos.shift_expenses');
CREATE INDEX shift_expenses_by_shift ON pos.shift_expenses (tenant_id, shift_id, spent_at, id);
GRANT SELECT, INSERT ON pos.shift_expenses TO crm_app;
