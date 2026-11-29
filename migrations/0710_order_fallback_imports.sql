-- Bảng tính đơn dự phòng và nhập lại (kế hoạch M7, Task 268 = M7-23; 06 mục 6). Pha mở rộng: chỉ CREATE TABLE, GRANT,
-- một dòng danh mục mục đích tệp (R5, G06; cùng mẫu với 0604, 0705, không đụng CHECK hay bảng platform.files). Go đăng
-- ký cùng khóa bằng order.RegisterFallbackPurpose() lúc khởi động.
-- - ord.fallback_imports: một lần nhập một tệp bảng tính (băm SHA-256 nội dung: cùng tệp chỉ nhập một lần). Lệnh nền
--   order.fallback_import đặt running ở transaction đầu, tạo từng đơn ở transaction riêng, rồi đặt bộ đếm và done ở
--   transaction cuối. warnings: cảnh báo của cả lô (fallback_source_inactive).
-- - ord.fallback_import_rows: kết quả một Mã dòng (một đơn): created/duplicate (kèm đơn) hay error (mã lỗi). Chỉ Mã dòng,
--   số dòng Excel, mã lỗi; không dữ liệu người nhận. Chèn cùng transaction với đơn (cuối transaction), ON CONFLICT
--   (tenant_id, import_id, row_code) DO NOTHING; không khóa hay sửa dòng ord.fallback_imports.
-- Thứ tự khóa: docs/adr/0046-thu-tu-khoa.md nhóm 7 (… → web_intake → fallback_imports → fallback_import_rows).

-- +goose Up
CREATE TABLE ord.fallback_imports (
    id               uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id        uuid NOT NULL REFERENCES platform.tenants (id),
    file_id          uuid NOT NULL,
    file_sha256      text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
    status           text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    orders_total     int NOT NULL DEFAULT 0 CHECK (orders_total >= 0),
    orders_created   int NOT NULL DEFAULT 0 CHECK (orders_created >= 0),
    orders_duplicate int NOT NULL DEFAULT 0 CHECK (orders_duplicate >= 0),
    orders_failed    int NOT NULL DEFAULT 0 CHECK (orders_failed >= 0),
    warnings         text[] NOT NULL DEFAULT '{}',
    created_by       uuid NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    finished_at      timestamptz,
    UNIQUE (tenant_id, id),
    CONSTRAINT fallback_imports_file_key UNIQUE (tenant_id, file_sha256),
    FOREIGN KEY (tenant_id, file_id) REFERENCES platform.files (tenant_id, id)
);
SELECT platform.enable_tenant_rls('ord.fallback_imports');

CREATE TABLE ord.fallback_import_rows (
    id                  uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id           uuid NOT NULL REFERENCES platform.tenants (id),
    import_id           uuid NOT NULL,
    row_code            text NOT NULL CHECK (length(row_code) BETWEEN 1 AND 80),
    first_row           int NOT NULL CHECK (first_row >= 2),
    outcome             text NOT NULL CHECK (outcome IN ('created', 'duplicate', 'error')),
    order_id            uuid,
    variant_id          uuid,
    error_codes         text[] NOT NULL DEFAULT '{}',
    needs_tracking_code boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT fallback_import_rows_code_key UNIQUE (tenant_id, import_id, row_code),
    CONSTRAINT fallback_import_rows_outcome CHECK ((outcome = 'error') = (order_id IS NULL)),
    FOREIGN KEY (tenant_id, import_id) REFERENCES ord.fallback_imports (tenant_id, id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id)
);
SELECT platform.enable_tenant_rls('ord.fallback_import_rows');

GRANT SELECT, INSERT ON ord.fallback_imports, ord.fallback_import_rows TO crm_app;
GRANT UPDATE (status, orders_total, orders_created, orders_duplicate, orders_failed, warnings, finished_at)
    ON ord.fallback_imports TO crm_app;

INSERT INTO platform.file_purposes (key, bucket)
VALUES ('order_fallback_import', 'private')
ON CONFLICT DO NOTHING;

