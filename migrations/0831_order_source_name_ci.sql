-- Tên nguồn đơn không được chỉ khác nhau chữ hoa, chữ thường (chủ shop chốt: "Facebook" và "facebook" là một). Khác dấu
-- vẫn là tên khác. Hạ chữ bằng collation dựng sẵn pg_c_utf8: đúng với Đ, Ơ… dù collation của database là gì (kể cả C),
-- và không đổi theo phiên bản libc hay ICU của máy chủ nên chỉ mục không hỏng khi nâng hệ điều hành.
-- - Dữ liệu đã trùng: giữ dòng có key hệ thống, rồi dòng tạo trước; dòng còn lại thêm " (2)", " (3)"… chưa ai dùng
--   (cắt bớt tên gốc để còn trong 100 ký tự), tăng version. Không xóa, không gộp: đơn vẫn trỏ đúng dòng.
-- - RLS bị ép cả với chủ bảng (FORCE): tạm bỏ ép trong transaction của migration để chủ bảng thấy mọi tenant, rồi ép
--   lại ngay (như 0533). ALTER TABLE giữ khóa ACCESS EXCLUSIVE tới lúc commit, nên không ai chen dòng trùng vào giữa.
-- - Không CONCURRENTLY: lý do ở 0603, bảng nguồn đơn nhỏ.
-- - Ràng buộc traffic_sources_name_key của 0204 giữ nguyên (pha mở rộng).
--
-- Đường lùi: không cần lùi migration khi lùi bản ứng dụng; bản cũ vẫn chạy, chỉ khác là thêm tên trùng khác hoa thường
-- thì bản cũ trả lỗi 500 thay vì 409. Phần Down (CRM không tự chạy) chỉ bỏ chỉ mục; tên đã thêm hậu tố giữ nguyên.

-- +goose Up
ALTER TABLE ord.traffic_sources NO FORCE ROW LEVEL SECURITY;

-- +goose StatementBegin
DO $$
DECLARE
    dup       record;
    n         int;
    suffix    text;
    candidate text;
BEGIN
    FOR dup IN
        SELECT id, tenant_id, name
        FROM (SELECT id, tenant_id, name, created_at,
                     row_number() OVER (PARTITION BY tenant_id, lower(name COLLATE pg_c_utf8)
                                        ORDER BY (key IS NULL), created_at, id) AS rank
              FROM ord.traffic_sources) s
        WHERE rank > 1
        ORDER BY tenant_id, created_at, id
    LOOP
        n := 2;
        LOOP
            suffix := ' (' || n || ')';
            candidate := rtrim(left(dup.name, 100 - length(suffix))) || suffix;
            EXIT WHEN NOT EXISTS (SELECT FROM ord.traffic_sources
                                  WHERE tenant_id = dup.tenant_id
                                    AND lower(name COLLATE pg_c_utf8) = lower(candidate COLLATE pg_c_utf8));
            n := n + 1;
        END LOOP;
        UPDATE ord.traffic_sources
        SET name = candidate, version = version + 1, updated_at = now()
        WHERE id = dup.id;
    END LOOP;
END
$$;
-- +goose StatementEnd

ALTER TABLE ord.traffic_sources FORCE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX traffic_sources_name_ci_key
    ON ord.traffic_sources (tenant_id, lower(name COLLATE pg_c_utf8));

-- +goose Down
DROP INDEX ord.traffic_sources_name_ci_key;
