-- Giới hạn xem đơn (PR PQ-5): khai PARALLEL SAFE cho hai hàm của 0839. Mặc định PARALLEL UNSAFE làm mọi câu gọi
-- ord.order_visible mất kế hoạch song song, kể cả khi shop chưa cài giới hạn. Hai hàm an toàn: chỉ đọc bảng và đọc tham số
-- (app.order_view, app.tenant_id của RLS), Postgres chép tham số của transaction sang tiến trình song song; SET search_path
-- của order_in_view chỉ đổi trong lúc hàm chạy. Chạy lại không đổi.

-- +goose Up
ALTER FUNCTION ord.order_in_view(uuid, jsonb) PARALLEL SAFE;
ALTER FUNCTION ord.order_visible(uuid) PARALLEL SAFE;
