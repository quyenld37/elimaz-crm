-- Mã lỗi Meta của tin gửi bị từ chối (Task 589). Pha mở rộng: chỉ ADD COLUMN, không thu hẹp.
-- fail_detail là "<mã>/<subcode>" của lỗi Graph (hai số, vd "100/2018108"); không message gốc, không dữ liệu khách,
-- không token. fail_reason vẫn là mã lý do để tra câu tiếng Việt.

-- +goose Up
ALTER TABLE conversation.messages ADD COLUMN fail_detail text;

