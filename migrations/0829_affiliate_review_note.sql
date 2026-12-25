-- CTV-5: giữ nguyên văn lý do nhân viên nhập khi xử lý hay đổi ghi nhận đơn của CTV (chủ shop 25/12/2026). review_reason
-- vẫn là mã; review_note là chữ tự do, có thể chứa dữ liệu cá nhân nên chỉ trả cho nhân viên, không vào log hay audit.
-- Pha mở rộng: chỉ thêm cột. Ghi nhận cũ để trống vì lý do chưa từng được lưu. Bản máy chủ cũ không nhắc cột này vẫn chạy.
-- Độ dài khớp maxLength của reason trong openapi.yaml và reviewNoteMax (internal/modules/affiliate/orders.go).

-- +goose Up
ALTER TABLE affiliate.affiliate_attributions
    ADD COLUMN review_note text NOT NULL DEFAULT '' CHECK (length(review_note) <= 500);
