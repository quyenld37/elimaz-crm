-- CTV-3: xóa CTV là gắn cờ erased_at, dữ liệu giữ nguyên (chủ shop 24/12). SĐT và tài khoản web chỉ còn duy nhất trong
-- số CTV chưa xóa, để người đã xóa đăng ký lại được thành hồ sơ mới. Giữ nguyên tên hai ràng buộc: mã Go nhận lỗi trùng
-- theo tên. Không CONCURRENTLY: lý do ở 0603, bảng CTV nhỏ. Dòng ERASED-… của cách xóa cũ để nguyên.
--
-- Đường lùi:
-- - Lùi bản ứng dụng: không cần lùi migration. Bản cũ vẫn chạy, chỉ khác là ai đã đăng ký lại thì bản cũ có thể đọc
--   nhầm hồ sơ đã xóa của tài khoản web đó; vì vậy nên lùi trước khi có người đăng ký lại.
-- - Phần Down (CRM không tự chạy, Migrate chỉ đi lên): khi đã có hai hồ sơ cùng SĐT hay cùng tài khoản web, Down báo lỗi
--   trùng (23505) và cả transaction lùi trọn, không mất dữ liệu, hai chỉ mục mới còn nguyên. Muốn lùi tiếp thì chủ shop
--   phải quyết giữ hồ sơ nào trước; Down không tự sửa hay xóa dòng nào.

-- +goose Up
ALTER TABLE affiliate.affiliates DROP CONSTRAINT affiliates_phone_key;
CREATE UNIQUE INDEX affiliates_phone_key ON affiliate.affiliates (tenant_id, phone) WHERE erased_at IS NULL;

DROP INDEX affiliate.affiliates_web_account_key;
CREATE UNIQUE INDEX affiliates_web_account_key ON affiliate.affiliates (tenant_id, web_account_id)
    WHERE web_account_id IS NOT NULL AND erased_at IS NULL;

-- +goose Down
DROP INDEX affiliate.affiliates_web_account_key;
CREATE UNIQUE INDEX affiliates_web_account_key ON affiliate.affiliates (tenant_id, web_account_id)
    WHERE web_account_id IS NOT NULL;

DROP INDEX affiliate.affiliates_phone_key;
ALTER TABLE affiliate.affiliates ADD CONSTRAINT affiliates_phone_key UNIQUE (tenant_id, phone);
