-- Mẫu in "Hóa đơn bán lẻ" của quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-5). Pha mở rộng: chỉ nới CHECK loại
-- phiếu của fulfillment.print_template_versions (0822), giữ đủ sáu loại cũ. CHECK mới thêm NOT VALID rồi VALIDATE như 0885.

-- +goose Up
ALTER TABLE fulfillment.print_template_versions
    DROP CONSTRAINT print_template_versions_kind_check,
    ADD CONSTRAINT print_template_versions_kind_check
        CHECK (kind IN ('a4', 'a5', 'a4x4', 'k80', 'nhan', 'tra', 'hoadon')) NOT VALID;
ALTER TABLE fulfillment.print_template_versions VALIDATE CONSTRAINT print_template_versions_kind_check;
