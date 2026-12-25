-- Danh sách chương trình khuyến mãi gộp mã lẻ với đợt mã (docs/plan/ky-thuat/khuyen-mai-may-chu.md, KM-3): đọc mã lẻ
-- không phải quét cả bảng mã, nơi hầu hết dòng là mã của đợt. Pha mở rộng: chỉ thêm một index; bảng mã của một shop còn
-- nhỏ nên tạo trong transaction của migration.

-- +goose Up
CREATE INDEX coupons_single ON promotion.coupons (tenant_id, created_at DESC, id DESC) WHERE batch_id IS NULL;
