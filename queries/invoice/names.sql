-- Tên xuất hóa đơn (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-2). Chạy trong tenancy.WithTenant (RLS của
-- invoice.*). Thứ tự khóa: ADR-46 nhóm 12e, invoice.names trước invoice.variant_names.

-- name: InsertName :one
-- Tên trùng (name_fold: viết thường, gộp khoảng trắng, giữ dấu) thì không chèn và trả 0 dòng.
INSERT INTO invoice.names (tenant_id, name, name_fold, active)
VALUES (@tenant_id, @name, @name_fold, @active)
ON CONFLICT (tenant_id, name_fold) DO NOTHING
RETURNING id, name, active, version;

-- name: LockName :one
-- Khóa dòng tên trước khi sửa, tắt (gỡ ghép sau khi giữ khóa này).
SELECT id, name, active, version
FROM invoice.names
WHERE id = @id
FOR UPDATE;

-- name: LockNameShared :one
-- Ghép sản phẩm vào tên: giữ FOR SHARE để lần tắt tên (LockName) chờ hoặc được thấy trước; nhiều lần ghép không chờ nhau.
SELECT id, name, active
FROM invoice.names
WHERE id = @id
FOR SHARE;

-- name: NameFoldTaken :one
-- Tên khác đang giữ name_fold này (đổi tên).
SELECT EXISTS (SELECT 1 FROM invoice.names WHERE name_fold = @name_fold AND id <> @id)::bool AS taken;

-- name: UpdateName :one
-- Bên gọi đã khóa dòng và so version.
UPDATE invoice.names
SET name = @name, name_fold = @name_fold, active = @active, version = version + 1
WHERE id = @id
RETURNING id, name, active, version;

-- name: ListNames :many
-- Tên mới trước (id là uuidv7). q đã bỏ dấu, viết thường (textnorm.Fold), đã thoát % và _ (rỗng: mọi tên); tìm không
-- phân biệt dấu (chủ shop 31/12/2026): name_fold (NFC, viết thường) bỏ dấu bằng translate rồi so, bảng chữ khớp
-- textnorm.Fold. Trùng tên vẫn phân biệt dấu (name_fold). matched: true chỉ tên đang
-- có sản phẩm ghép, false chỉ tên chưa có, NULL mọi tên. matched_count đếm như danh sách ghép: sản phẩm chưa xóa của
-- người bán. id khác NULL: chỉ tên đó (đọc lại một tên sau khi ghi).
SELECT n.id, n.name, n.active, n.version, c.matched_count
FROM invoice.names AS n
CROSS JOIN LATERAL (
    SELECT count(*) AS matched_count
    FROM invoice.variant_names AS m
    JOIN catalog.variants_v AS v ON v.variant_id = m.variant_id AND v.seller_id = @seller_id
    JOIN catalog.products_v AS p ON p.product_id = v.product_id AND p.seller_id = v.seller_id
    WHERE m.name_id = n.id AND p.deleted_at IS NULL
) AS c
WHERE (sqlc.narg(id)::uuid IS NULL OR n.id = sqlc.narg(id)::uuid)
  AND (@q::text = '' OR translate(n.name_fold, 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ',
                                  'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd') LIKE '%' || @q::text || '%' ESCAPE '\')
  AND (sqlc.narg(active)::bool IS NULL OR n.active = sqlc.narg(active)::bool)
  AND (sqlc.narg(matched)::bool IS NULL OR (c.matched_count > 0) = sqlc.narg(matched)::bool)
  AND (sqlc.narg(cursor)::uuid IS NULL OR n.id < sqlc.narg(cursor)::uuid)
ORDER BY n.id DESC
LIMIT @lim::int;
