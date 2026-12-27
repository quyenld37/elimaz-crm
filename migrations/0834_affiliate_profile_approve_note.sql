-- CTV-6: giữ nguyên văn lý do nhân viên nhập khi duyệt hồ sơ nhận tiền có tên chủ tài khoản khác tên CTV (chủ shop
-- 26/12/2026). Chữ tự do, có thể chứa dữ liệu cá nhân nên chỉ trả cho nhân viên, không vào log hay audit.
-- Pha mở rộng: chỉ thêm cột. Hồ sơ đã duyệt từ trước để trống vì lý do chưa từng được lưu. Bản máy chủ cũ không nhắc cột
-- này vẫn chạy. Độ dài khớp maxLength của reason trong openapi.yaml và reviewNoteMax (internal/modules/affiliate/orders.go).

-- +goose Up
ALTER TABLE affiliate.affiliate_payout_profiles
    ADD COLUMN approve_note text NOT NULL DEFAULT '' CHECK (length(approve_note) <= 500);
