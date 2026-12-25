-- View và chỉ mục cho danh sách gộp mọi phiếu kho (plan docs/plan/ky-thuat/kho-hang-may-chu.md, KHO-3). Mỗi lần
-- nhập, xuất tồn thực là một phiếu đọc từ sổ kho và phiếu kho; câu ghép nguồn ở internal/queries/stock_moves_dynsql.go.
-- - Bốn view chỉ đọc, security_invoker: phiếu kho, dòng phiếu, giữ hàng (dòng sổ của đơn trỏ tới mã giữ hàng), phiên kiểm.
-- - Chỉ mục: dòng sổ tồn thực theo loại chứng từ và giờ ghi; phiếu đã ghi sổ theo giờ; dòng theo phiếu (khóa duy nhất
--   của bảng dòng bắt đầu bằng người bán nên không tìm theo phiếu được); hàng hoàn của đơn cũ theo phiếu nhập.
-- Không CONCURRENTLY, có IF NOT EXISTS: như 0603 (QĐ-226-1). Pha mở rộng: chỉ CREATE, GRANT.

-- +goose Up
CREATE VIEW inventory.stock_documents_v WITH (security_invoker = true) AS
SELECT id AS document_id, warehouse_id, code, kind, status, party, note, created_by, posted_by, posted_at, version
FROM inventory.stock_documents;

CREATE VIEW inventory.stock_document_lines_v WITH (security_invoker = true) AS
SELECT document_id, variant_id, seller_id, quantity, unit_cost
FROM inventory.stock_document_lines;

CREATE VIEW inventory.stock_reservations_v WITH (security_invoker = true) AS
SELECT id AS reservation_id, order_item_id, warehouse_id
FROM inventory.stock_reservations;

CREATE VIEW inventory.stocktakes_v WITH (security_invoker = true) AS
SELECT id AS stocktake_id, warehouse_id, code, status, kind, applied_by, applied_at, created_at
FROM inventory.stocktakes;

GRANT SELECT ON inventory.stock_documents_v, inventory.stock_document_lines_v, inventory.stock_reservations_v,
    inventory.stocktakes_v TO crm_app;

CREATE INDEX IF NOT EXISTS stock_ledger_on_hand_doc ON inventory.stock_ledger (tenant_id, doc_type, created_at)
    WHERE bucket = 'on_hand';
CREATE INDEX IF NOT EXISTS stock_documents_posted ON inventory.stock_documents (tenant_id, posted_at)
    WHERE status = 'posted';
CREATE INDEX IF NOT EXISTS stock_document_lines_document ON inventory.stock_document_lines (tenant_id, document_id);
CREATE INDEX IF NOT EXISTS legacy_returns_document ON inventory.legacy_returns (tenant_id, stock_document_id);
