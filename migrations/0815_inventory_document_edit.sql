-- Sửa, xóa phiếu nhập xuất đã ghi sổ (plan docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-5). Sổ kho không sửa: mỗi lần sửa
-- ghi bút toán bù bước edit_<revision>, xóa ghi bước delete (inventory/document_edit.go).
-- - stock_documents: số lần sửa, dấu đã xóa. stock_documents_v (KHO-3) không trả phiếu đã xóa.
-- - stock_document_revisions: ai sửa, xóa phiếu lúc nào, phiếu trước và sau; chỉ thêm. Có ghi chú và giá nhập nên bảng
--   không có view công bố; đường nào đọc ra API phải kiểm catalog.cost.read.
-- - Trigger dòng phiếu: phiếu đã ghi sổ chỉ đổi dòng được khi biến của transaction app.stock_document_edit bằng đúng id
--   phiếu đó.
-- - stock_balances.placeholder: dòng số dư 0 mà đường tính Giá vốn chèn ở mọi kho để có dòng mà khóa (không thì hàng lần
--   đầu vào kho khác, chưa commit, bị bỏ sót khỏi "tồn mọi kho"). stock_available_v ẩn dòng đó: mã chưa từng có ở kho
--   không hiện ở danh sách tồn, báo cáo của kho.
-- - Chỉ mục dòng phiếu theo biến thể: tính lại Giá vốn đọc mọi phiếu của vài mã.
-- Pha mở rộng: thêm cột có mặc định, bảng, chỉ mục, GRANT; thay thân hàm và hai view cùng cột. Bản cũ vẫn chạy: view tự
-- hiện dòng placeholder khi có số khác 0.
-- Không CONCURRENTLY, có IF NOT EXISTS: như 0603 (QĐ-226-1). Thứ tự khóa: ADR-46 nhóm 11.

-- +goose Up
ALTER TABLE inventory.stock_documents
    ADD COLUMN revision   int NOT NULL DEFAULT 0 CHECK (revision >= 0),
    ADD COLUMN deleted_at timestamptz NULL,
    ADD COLUMN deleted_by uuid NULL,
    ADD CONSTRAINT stock_documents_deleted_posted CHECK (deleted_at IS NULL OR status = 'posted'),
    ADD CONSTRAINT stock_documents_deleted_by_at CHECK (deleted_by IS NULL OR deleted_at IS NOT NULL);
GRANT UPDATE (revision, deleted_at, deleted_by, note, party) ON inventory.stock_documents TO crm_app;

CREATE OR REPLACE VIEW inventory.stock_documents_v WITH (security_invoker = true) AS
SELECT id AS document_id, warehouse_id, code, kind, status, party, note, created_by, posted_by, posted_at, version
FROM inventory.stock_documents
WHERE deleted_at IS NULL;

CREATE TABLE inventory.stock_document_revisions (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    document_id uuid NOT NULL,
    revision    int NOT NULL CHECK (revision > 0),
    action      text NOT NULL CHECK (action IN ('edit', 'delete')),
    actor_id    uuid NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    before      jsonb NOT NULL,
    after       jsonb NULL,
    PRIMARY KEY (tenant_id, document_id, revision),
    CHECK ((action = 'delete') = (after IS NULL)),
    FOREIGN KEY (tenant_id, document_id) REFERENCES inventory.stock_documents (tenant_id, id)
);
SELECT platform.enable_tenant_rls('inventory.stock_document_revisions');

-- +goose StatementBegin
CREATE FUNCTION inventory.stock_document_revisions_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    RAISE EXCEPTION 'stock_document_revisions is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

CREATE TRIGGER stock_document_revisions_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON inventory.stock_document_revisions
    FOR EACH STATEMENT EXECUTE FUNCTION inventory.stock_document_revisions_append_only();

REVOKE ALL ON inventory.stock_document_revisions FROM PUBLIC;
GRANT SELECT, INSERT ON inventory.stock_document_revisions TO crm_app;

-- Như 0116, thêm ngoại lệ của đường sửa phiếu. current_setting trả NULL (chưa đặt) hay '' (đã trả về) thì vẫn chặn.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION inventory.stock_document_lines_draft_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    doc         uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
    doc_status  text;
    doc_deleted timestamptz;
BEGIN
    SELECT d.status, d.deleted_at INTO doc_status, doc_deleted
    FROM inventory.stock_documents AS d
    WHERE d.tenant_id = (CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END)
      AND d.id = doc
    FOR SHARE;
    IF doc_status IS DISTINCT FROM 'draft'
       AND (doc_status IS DISTINCT FROM 'posted' OR doc_deleted IS NOT NULL
            OR current_setting('app.stock_document_edit', true) IS DISTINCT FROM doc::text
            OR (TG_OP = 'UPDATE' AND OLD.document_id IS DISTINCT FROM NEW.document_id)) THEN
        RAISE EXCEPTION 'stock_document_lines: phiếu không còn nháp (% bị chặn)', TG_OP
            USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END
$fn$;
-- +goose StatementEnd

ALTER TABLE inventory.stock_balances ADD COLUMN placeholder boolean NOT NULL DEFAULT false;
GRANT INSERT (placeholder), UPDATE (placeholder) ON inventory.stock_balances TO crm_app;

CREATE OR REPLACE VIEW inventory.stock_available_v WITH (security_invoker = true) AS
SELECT variant_id, warehouse_id, seller_id, on_hand, held, in_transit, damaged,
       on_hand - damaged - held - in_transit AS available, updated_at
FROM inventory.stock_balances
WHERE NOT placeholder OR on_hand <> 0 OR held <> 0 OR in_transit <> 0 OR damaged <> 0;

CREATE INDEX IF NOT EXISTS stock_document_lines_tenant_variant ON inventory.stock_document_lines (tenant_id, variant_id);
