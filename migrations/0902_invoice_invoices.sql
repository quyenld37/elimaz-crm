-- Hóa đơn nháp (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-3). Pha mở rộng: thêm bốn bảng.
-- - invoice.invoices: hóa đơn sinh từ đơn hàng. ref là mã tham chiếu gửi hãng và là khóa chống trùng: hóa đơn bán của
--   đơn DH1001 có ref DH1001; hóa đơn điều chỉnh (HD-5) là DH1001-DC1, -DC2 (origin_id, seq). Mỗi đơn tối đa một hóa đơn
--   bán. status: todo (Cần xử lý, kèm reason) | draft | issuing | issued | skipped (Không xuất hóa đơn). HD-3 chỉ ghi
--   todo, draft, skipped; issuing, issued, number, tax_auth_code, issued_at, issue_attempt để sẵn cho HD-4.
--   buyer_* là tên, SĐT, địa chỉ, mã số thuế người mua: dữ liệu cá nhân, không vào log, audit. channel là kênh của đơn
--   lúc lập. Không có khóa ngoại sang schema khác (module chỉ nhắc schema của mình).
--   Không có cột seller_id: ref duy nhất theo cả shop (ADR-29 đòi mọi unique của bảng có seller_id phải mang nó); người
--   bán đọc từ đơn.
-- - invoice.invoice_lines: dòng đã dựng (hàm thuần build). kind: item (dòng hàng) | shipping (dòng "Phí vận chuyển") |
--   discount (dòng chiết khấu của kiểu "Xuất nguyên giá"). Tổng amount các dòng bằng đúng invoices.total.
-- - invoice.invoice_events: lịch sử của hóa đơn, chỉ chèn; mất theo hóa đơn khi xóa nháp.
-- - invoice.order_buyers: thông tin xuất hóa đơn nhân viên điền cho một đơn (tab Xuất hóa đơn của form đơn).
-- - Thứ tự khóa: ADR-46 nhóm 12e, invoice.invoices → invoice_lines → invoice_events → order_buyers.

-- +goose Up
CREATE TABLE invoice.invoices (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    entity_id      uuid NOT NULL,
    ref            text NOT NULL CHECK (char_length(ref) BETWEEN 1 AND 64),
    order_id       uuid NOT NULL,
    order_code     text NOT NULL,
    channel        text NOT NULL DEFAULT '',
    kind           text NOT NULL DEFAULT 'sale' CHECK (kind IN ('sale', 'adjust')),
    origin_id      uuid,
    seq            integer CHECK (seq > 0),
    status         text NOT NULL CHECK (status IN ('todo', 'draft', 'issuing', 'issued', 'skipped')),
    action         text NOT NULL DEFAULT 'draft' CHECK (action IN ('draft', 'issue', 'adjust')),
    reason         text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 40),
    error_text     text NOT NULL DEFAULT '' CHECK (char_length(error_text) <= 1000),
    buyer_name     text NOT NULL DEFAULT '' CHECK (char_length(buyer_name) <= 500),
    buyer_phone    text NOT NULL DEFAULT '' CHECK (char_length(buyer_phone) <= 500),
    buyer_address  text NOT NULL DEFAULT '' CHECK (char_length(buyer_address) <= 1000),
    buyer_tax_code text NOT NULL DEFAULT '' CHECK (char_length(buyer_tax_code) <= 20),
    pay_method     text NOT NULL DEFAULT '' CHECK (char_length(pay_method) <= 20),
    total          bigint NOT NULL DEFAULT 0,
    sold_at        timestamptz NOT NULL,
    number         text,
    tax_auth_code  text,
    issued_at      timestamptz,
    issue_attempt  integer NOT NULL DEFAULT 0 CHECK (issue_attempt >= 0),
    version        bigint NOT NULL DEFAULT 1,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, ref),
    FOREIGN KEY (tenant_id, entity_id) REFERENCES invoice.entities (tenant_id, id),
    FOREIGN KEY (tenant_id, origin_id) REFERENCES invoice.invoices (tenant_id, id),
    CONSTRAINT invoices_adjust_origin CHECK ((kind = 'adjust') = (origin_id IS NOT NULL AND seq IS NOT NULL)),
    CONSTRAINT invoices_todo_reason CHECK (status = 'todo' OR reason = '')
);
CREATE UNIQUE INDEX invoices_sale_order ON invoice.invoices (tenant_id, order_id) WHERE kind = 'sale';
CREATE INDEX invoices_order ON invoice.invoices (tenant_id, order_id);
CREATE INDEX invoices_status ON invoice.invoices (tenant_id, status, id DESC);
SELECT platform.enable_tenant_rls('invoice.invoices');
GRANT SELECT, INSERT, UPDATE, DELETE ON invoice.invoices TO crm_app;

CREATE TABLE invoice.invoice_lines (
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    invoice_id uuid NOT NULL,
    line_no    integer NOT NULL CHECK (line_no > 0),
    kind       text NOT NULL DEFAULT 'item' CHECK (kind IN ('item', 'shipping', 'discount')),
    variant_id uuid,
    code       text NOT NULL DEFAULT '',
    name       text NOT NULL,
    unit       text NOT NULL DEFAULT '',
    qty        integer NOT NULL,
    unit_price bigint NOT NULL,
    amount     bigint NOT NULL,
    PRIMARY KEY (tenant_id, invoice_id, line_no),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice.invoices (tenant_id, id)
);
SELECT platform.enable_tenant_rls('invoice.invoice_lines');
GRANT SELECT, INSERT, DELETE ON invoice.invoice_lines TO crm_app;

CREATE TABLE invoice.invoice_events (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    invoice_id uuid NOT NULL,
    at         timestamptz NOT NULL DEFAULT now(),
    kind       text NOT NULL CHECK (kind ~ '^[a-z_]{1,40}$'),
    by         uuid,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice.invoices (tenant_id, id)
);
CREATE INDEX invoice_events_invoice ON invoice.invoice_events (tenant_id, invoice_id, id);
SELECT platform.enable_tenant_rls('invoice.invoice_events');
GRANT SELECT, INSERT, DELETE ON invoice.invoice_events TO crm_app;

CREATE TABLE invoice.order_buyers (
    tenant_id     uuid NOT NULL REFERENCES platform.tenants (id),
    order_id      uuid NOT NULL,
    wants_invoice boolean NOT NULL DEFAULT false,
    kind          text NOT NULL DEFAULT 'company' CHECK (kind IN ('company', 'household', 'person', 'sole')),
    name          text NOT NULL DEFAULT '' CHECK (char_length(name) <= 200),
    tax_code      text NOT NULL DEFAULT '' CHECK (tax_code ~ '^([0-9]{10}|[0-9]{13})?$'),
    address       text NOT NULL DEFAULT '' CHECK (char_length(address) <= 500),
    receiver      text NOT NULL DEFAULT '' CHECK (char_length(receiver) <= 200),
    phone         text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 20),
    email         text NOT NULL DEFAULT '' CHECK (char_length(email) <= 254),
    updated_by    uuid,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, order_id)
);
SELECT platform.enable_tenant_rls('invoice.order_buyers');
GRANT SELECT, INSERT, UPDATE ON invoice.order_buyers TO crm_app;
