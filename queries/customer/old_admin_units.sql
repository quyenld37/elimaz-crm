-- Danh mục ba cấp trước 01/07/2025 và xã hiện hành nhận từng xã cũ (migration 0847). Chỉ đọc.

-- name: ListOldAdminUnits :many
-- Đơn vị cũ ngay dưới parent_code; NULL là các tỉnh cũ.
SELECT code, name
FROM customer.old_admin_units
WHERE parent_code IS NOT DISTINCT FROM sqlc.narg(parent_code)::text
ORDER BY code;

-- name: ListOldWardSuccessors :many
-- Xã đang dùng nhận các xã cũ của một quận, huyện cũ.
SELECT s.old_code, w.code AS ward_code, w.name AS ward_name, p.code AS province_code, p.name AS province_name
FROM customer.old_admin_units o
JOIN customer.admin_unit_successors s ON s.old_code = o.code
JOIN customer.admin_units w ON w.code = s.new_code AND w.retired_on IS NULL
JOIN customer.admin_units p ON p.code = w.parent_code
WHERE o.parent_code = @district_code::text
ORDER BY s.old_code, w.code;

-- name: OldWardBecame :one
SELECT EXISTS (
    SELECT 1 FROM customer.admin_unit_successors WHERE old_code = @old_code AND new_code = @new_code
);

-- name: GetOldAreas :many
SELECT w.code AS ward_code, w.name AS ward_name, d.code AS district_code, d.name AS district_name,
       p.code AS province_code, p.name AS province_name
FROM customer.old_admin_units w
JOIN customer.old_admin_units d ON d.code = w.parent_code
JOIN customer.old_admin_units p ON p.code = d.parent_code
WHERE w.level = 'ward'
  AND w.code = ANY (@codes::text[]);
