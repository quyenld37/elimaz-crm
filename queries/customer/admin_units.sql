-- Danh mục đơn vị hành chính hai cấp (kế hoạch M2, Task M2-04). Bảng không có tenant_id; chạy được trong transaction
-- tenant của bên gọi. retired_on khác NULL: đơn vị đã ngừng dùng, không cho chọn mới, chỉ còn để tra tên địa chỉ cũ.

-- name: ListAdminProvinces :many
SELECT code, name
FROM customer.admin_units
WHERE level = 'province'
  AND retired_on IS NULL
ORDER BY code;

-- name: ListAdminWards :many
-- q đã bỏ dấu và thoát \ % _ (dùng ESCAPE '\').
SELECT code, name
FROM customer.admin_units
WHERE level = 'ward'
  AND retired_on IS NULL
  AND parent_code = @province_code::text
  AND (@q::text = '' OR name_search LIKE '%' || @q::text || '%' ESCAPE '\')
ORDER BY name_search, code
LIMIT @max_rows::int;

-- name: GetAdminUnits :many
SELECT code, level, parent_code, name, retired_on
FROM customer.admin_units
WHERE code = ANY (@codes::text[]);

-- name: ListAllAdminWards :many
-- Mọi xã của mọi tỉnh (danh mục địa giới cho website, kế hoạch M5 Task 191), theo tỉnh rồi tên.
SELECT code, parent_code::text AS parent_code, name
FROM customer.admin_units
WHERE level = 'ward'
  AND retired_on IS NULL
ORDER BY parent_code, name_search, code;

-- name: InsertFixtureAdminUnit :execrows
-- Đơn vị hành chính thử của e2e website (lệnh seed-web-fixture, Task 218): chỉ chủ bảng ghi được (crm_app chỉ SELECT);
-- mã đang dùng thì không đổi gì, mã đã ngừng dùng thì dùng lại (bên gọi đã kiểm tên, cấp, cha).
INSERT INTO customer.admin_units (code, level, parent_code, name, name_search, effective_from, source)
VALUES (@code, @level, sqlc.narg(parent_code), @name, @name_search, DATE '2025-07-01', 'web-fixture')
ON CONFLICT (code) DO UPDATE SET retired_on = NULL
WHERE admin_units.retired_on IS NOT NULL;
