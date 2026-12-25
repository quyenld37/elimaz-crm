-- Bán âm (docs/yeu-cau/ban-am.md; plan docs/plan/ky-thuat/don-hang-may-chu.md, PR 10): đơn nhân viên lên được vượt tồn.
-- - stock_reservations.allow_negative: dòng giữ này được vượt tồn; ghi một lần lúc giữ hàng, mọi bước sau (hãng lấy, giao
--   xong, giao một phần, đổi số lượng) đọc lại. Dòng cũ, dòng của website, chốt live, flash sale: false, vẫn chặn như cũ.
-- - Bỏ CHECK on_hand >= 0 của stock_balances: giao xong khi tồn 0 thì tồn âm. held, in_transit, damaged vẫn >= 0; dòng
--   không có allow_negative vẫn bị điều kiện của câu ApplyDelta (queries/inventory/balances.sql) chặn.
-- - Bỏ CHECK expected_on_shelf >= 0 của stocktake_lines: kiểm kho mã đang âm (ca 7) chụp số âm.
-- - Bỏ CHECK on_hand >= 0 của stock_daily_snapshots: bản chụp hằng ngày giữ đúng số âm.
-- Bản cũ vẫn ghi được: cột mới có DEFAULT, bỏ CHECK chỉ nới. Không khóa thêm dòng nào (ADR-46 không đổi). DROP CONSTRAINT
-- và ADD COLUMN có DEFAULT hằng chỉ sửa danh mục hệ thống, không quét bảng.

-- +goose Up
ALTER TABLE inventory.stock_reservations ADD COLUMN allow_negative boolean NOT NULL DEFAULT false;
GRANT INSERT (allow_negative) ON inventory.stock_reservations TO crm_app;

-- contract: chỉ nới (mọi số cũ vẫn hợp lệ); bản cũ không dựa vào CHECK này, câu ApplyDelta của nó tự chặn
ALTER TABLE inventory.stock_balances DROP CONSTRAINT stock_balances_on_hand_check;
-- contract: chỉ nới (mọi số cũ vẫn hợp lệ)
ALTER TABLE inventory.stocktake_lines DROP CONSTRAINT stocktake_lines_expected_on_shelf_check;
-- contract: chỉ nới (mọi số cũ vẫn hợp lệ)
ALTER TABLE reporting.stock_daily_snapshots DROP CONSTRAINT stock_daily_snapshots_on_hand_check;
