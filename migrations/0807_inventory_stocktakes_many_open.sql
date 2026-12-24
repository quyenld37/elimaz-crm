-- Nhiều phiên kiểm kho cùng mở ở một kho (KHO-6). Không CONCURRENTLY: lý do ở 0603, bảng phiên kiểm nhỏ.
-- - stocktakes_one_open (duy nhất) → stocktakes_open (thường). Mở sổ và kiểm thường loại trừ nhau bằng khóa dòng kho
--   trong StartStocktake, CreateOpening; stocktakes_one_opening giữ nguyên.
-- - stocktake_lines.applied_before: tổng bù trừ kiểm kho đã ghi vào sổ của mã ở kho đó lúc đếm, chụp cùng câu với tồn;
--   NULL: dòng đếm trước tệp này, chênh tính như cũ (counted − expected_on_shelf).

-- +goose Up
ALTER TABLE inventory.stocktake_lines ADD COLUMN applied_before bigint NULL;
GRANT UPDATE (applied_before) ON inventory.stocktake_lines TO crm_app;

CREATE INDEX stocktakes_open ON inventory.stocktakes (tenant_id, warehouse_id) WHERE status = 'open';
-- contract: KHO-6 (StartStocktake không còn dựa vào chỉ mục này để chặn phiên thứ hai)
DROP INDEX inventory.stocktakes_one_open;
