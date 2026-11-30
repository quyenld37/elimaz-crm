-- Tìm khách theo tên nhanh với từ phổ biến và từ ngắn (Task 613, việc sau của Task 88; DH02: tìm bằng tên không dấu
-- dưới 0,3 giây; 04 mục 1: API đọc p95 < 200 ms). Pha mở rộng: thêm hàm n-gram, hai index, thay thân hàm
-- customer.search_by_name (cùng chữ ký, cùng chủ crm_search, cùng quyền, cùng kết quả). Index trigram
-- customers_name_search_trgm của 0201 không còn dùng ở đây; giữ lại (bỏ ở pha thu hẹp sau nếu không ai dùng).
--
-- Đo trên 1 triệu khách (docs/do-luong/m2.md, Task 88, Task 613): hàm 0542 lấy MỌI dòng khớp qua index trigram rồi
-- mới sắp theo lần mua gần nhất để cắt lim, đọc bảng từ đĩa cho từng dòng. (1) Từ phổ biến ("nguyen" ~38% khách) khớp
-- hàng trăm nghìn dòng. (2) Từ dưới 3 ký tự không có trigram ("my vy"): index không lọc được, đọc cả bảng (~0,8 s).
-- (3) "Từ dài phổ biến + từ ngắn" (vd "nguyen … my vy"): chỉ "nguyen" lọc được ở index (380.000 ứng viên).
--
-- Cách mới, hai bước, kết quả đúng như câu LIKE thẳng (search_explain_test TestSearchByName_SameAsDirectLike):
-- 1. Đọc tối đa 100.000 khách mua gần nhất theo index customers_last_order (đúng thứ tự kết quả; INCLUDE root_id,
--    name_search nên đọc index-only, không đọc bảng), giữ dòng khớp mọi từ. Đủ lim dòng thì đó đúng là lim dòng đầu của
--    cả bảng (mọi dòng khớp đứng trước đều nằm trong 100.000 dòng đầu): trả luôn. Từ phổ biến (khớp từ khoảng 0,5% khách
--    trở lên với lim 500) dừng ở đây.
-- 2. Không đủ (từ khớp ít): một điều kiện @> trên index GIN customers_name_grams (mọi cặp và bộ ba ký tự liền nhau của
--    tên): từ ≥ 3 ký tự đòi mọi bộ ba của nó, từ đúng 2 ký tự đòi chính nó (tên chứa từ ⇒ tên chứa các n-gram đó). GIN
--    lấy giao mọi n-gram của mọi từ trong một lần quét — không phụ thuộc bộ lập kế hoạch chọn giữa hai index. LIKE ALL
--    kiểm lại đúng nghĩa; CTE MATERIALIZED để kế hoạch lấy dòng theo index rồi mới sắp. Chỉ có từ 1 ký tự (vd "a b"):
--    không index nào lọc được, đọc cả bảng (chỉ khi bước 1 chưa đủ).
-- Giá: customers_last_order cập nhật khi lần mua gần nhất hay tên đổi (mỗi đơn mới của khách), ~100 byte mỗi khách;
-- customers_name_grams cập nhật khi tên đổi, ~40 khóa mỗi khách.

-- +goose Up
-- Các cặp và bộ ba ký tự liền nhau không chứa khoảng trắng của s (không trùng). Dùng cho index customers_name_grams;
-- IMMUTABLE vì chỉ phụ thuộc s.
CREATE FUNCTION customer.name_grams(s text)
RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
RETURN ARRAY(SELECT DISTINCT g
             FROM (SELECT substr(s, i, n) AS g
                   FROM generate_series(2, 3) AS n, generate_series(1, length(s) - n + 1) AS i) AS x
             WHERE position(' ' IN g) = 0);

CREATE INDEX IF NOT EXISTS customers_last_order
    ON customer.customers (tenant_id, last_order_at DESC NULLS LAST, id) INCLUDE (root_id, name_search);
CREATE INDEX IF NOT EXISTS customers_name_grams
    ON customer.customers USING gin (tenant_id, customer.name_grams(name_search));

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION customer.search_by_name(q_words text[], lim int)
RETURNS TABLE (id uuid, root_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
#variable_conflict use_column
DECLARE
    t     uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
    n     int := least(greatest(lim, 0), 500);
    -- Cỡ cửa sổ bước 1. Tham số crm.name_search_recent (mặc định 100.000; không phải số 1–7 chữ số thì dùng mặc định;
    -- kẹp trong [1.000, 1.000.000]) chỉ để test trên dữ liệu thử nhỏ kiểm được bước 2 (search_explain_test đặt 20.000
    -- cho crm_app); chỉ đổi tốc độ, không đổi kết quả.
    kset  text := current_setting('crm.name_search_recent', true);
    k     int := least(greatest(CASE WHEN kset ~ '^[0-9]{1,7}$' THEN kset::int ELSE 100000 END, 1000), 1000000);
    pats  text[]; -- '%từ%' (đã thoát \ % _) của mọi từ
    grams text[]; -- n-gram mà tên phải chứa: bộ ba của từ ≥ 3 ký tự, chính từ 2 ký tự
    ids   uuid[];
    roots uuid[];
BEGIN
    IF t IS NULL OR n = 0 THEN
        RETURN;
    END IF;
    SELECT coalesce(array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'), '{}')
    INTO pats
    FROM unnest(q_words) AS w
    WHERE w <> '';
    IF cardinality(pats) = 0 THEN
        RETURN;
    END IF;
    SELECT coalesce(array_agg(DISTINCT substr(w, i, least(length(w), 3))), '{}')
    INTO grams
    FROM unnest(q_words) AS w, generate_series(1, length(w) - least(length(w), 3) + 1) AS i
    WHERE length(w) >= 2;

    -- Bước 1: cửa sổ khách mua gần nhất (index-only trên customers_last_order).
    SELECT coalesce(array_agg(r.id ORDER BY r.ord), '{}'), coalesce(array_agg(r.root_id ORDER BY r.ord), '{}')
    INTO ids, roots
    FROM (SELECT x.id, x.root_id, row_number() OVER (ORDER BY x.last_order_at DESC NULLS LAST, x.id) AS ord
          FROM (SELECT c.id, c.root_id, c.name_search, c.last_order_at
                FROM customer.customers AS c
                WHERE c.tenant_id = t
                ORDER BY c.last_order_at DESC NULLS LAST, c.id
                LIMIT k) AS x
          WHERE x.name_search LIKE ALL (pats)
          ORDER BY x.last_order_at DESC NULLS LAST, x.id
          LIMIT n) AS r;
    IF cardinality(ids) = n THEN
        RETURN QUERY SELECT u.id, u.root_id FROM unnest(ids, roots) WITH ORDINALITY AS u (id, root_id, ord) ORDER BY u.ord;
        RETURN;
    END IF;

    -- Bước 2: theo index n-gram.
    IF cardinality(grams) > 0 THEN
        RETURN QUERY
            WITH m AS MATERIALIZED (
                SELECT c.id, c.root_id, c.last_order_at
                FROM customer.customers AS c
                WHERE c.tenant_id = t
                    AND customer.name_grams(c.name_search) @> grams
                    AND c.name_search LIKE ALL (pats))
            SELECT m.id, m.root_id FROM m ORDER BY m.last_order_at DESC NULLS LAST, m.id LIMIT n;
    ELSE
        RETURN QUERY
            SELECT c.id, c.root_id
            FROM customer.customers AS c
            WHERE c.tenant_id = t AND c.name_search LIKE ALL (pats)
            ORDER BY c.last_order_at DESC NULLS LAST, c.id
            LIMIT n;
    END IF;
END
$fn$;
-- +goose StatementEnd
