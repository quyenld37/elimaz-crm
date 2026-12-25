-- CTV-2: duyệt hoa hồng không chờ tiền thu hộ về shop (chủ shop 24/12, docs/plan/ctv.md). Mặc định mới trong mã là tắt,
-- nhưng shop đã lưu cài đặt CTV một lần thì bản đã lưu thắng mặc định: tắt luôn ở bản đã lưu của mọi shop.
-- - Chỉ đổi khóa requireCodSettled trong value từ true sang false và version + 1 (màn hình đang mở bản cũ phải tải lại).
--   Cài đặt khác giữ nguyên; dòng không có khóa này hay đã tắt sẵn để nguyên.
-- - RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép trong transaction của migration để chủ bảng thấy mọi tenant, rồi ép
--   lại ngay (như 0541).
--
-- Đường lùi: lùi bản ứng dụng không cần lùi migration. Down không đổi dữ liệu (không biết shop nào từng bật); muốn đòi
-- lại tiền thu hộ thì bật ô đó ở Cài đặt CTV.

-- +goose Up
ALTER TABLE platform.settings NO FORCE ROW LEVEL SECURITY;
UPDATE platform.settings
SET value   = jsonb_set(value, '{requireCodSettled}', 'false'::jsonb),
    version = version + 1
WHERE key = 'affiliate' AND value -> 'requireCodSettled' = 'true'::jsonb;
ALTER TABLE platform.settings FORCE ROW LEVEL SECURITY;

-- +goose Down
SELECT 1;
