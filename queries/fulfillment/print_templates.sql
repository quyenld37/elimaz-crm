-- Mẫu in của shop và lịch sử (plan cai-dat-may-chu, CD-3). Sổ chỉ ghi thêm; mọi câu trong tenancy.WithTenant (RLS).

-- name: CurrentPrintTemplates :many
-- Bản mới nhất của từng loại phiếu; loại chưa lưu lần nào không có dòng.
SELECT DISTINCT ON (kind) kind, version, body, copies
FROM fulfillment.print_template_versions
ORDER BY kind, version DESC;

-- name: CurrentPrintTemplate :one
SELECT kind, version, body, copies
FROM fulfillment.print_template_versions
WHERE kind = @kind
ORDER BY version DESC
LIMIT 1;

-- name: InsertPrintTemplateVersion :one
-- Người khác vừa lưu đúng version này (kể cả đang chờ commit) thì không chèn, không có dòng trả về.
INSERT INTO fulfillment.print_template_versions (tenant_id, kind, version, body, copies, created_by)
VALUES (@tenant_id, @kind, @version, sqlc.narg(body)::text, @copies, @created_by)
ON CONFLICT (tenant_id, kind, version) DO NOTHING
RETURNING id;

-- name: ListPrintTemplateVersions :many
-- Mới nhất trước; bộ lọc NULL là không lọc; khoảng giờ [from_at, to_at).
SELECT id, kind, version, copies, created_by, created_at
FROM fulfillment.print_template_versions
WHERE (sqlc.narg(kind)::text IS NULL OR kind = sqlc.narg(kind)::text)
  AND (sqlc.narg(created_by)::uuid IS NULL OR created_by = sqlc.narg(created_by)::uuid)
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR created_at < sqlc.narg(to_at)::timestamptz)
ORDER BY created_at DESC, id DESC
LIMIT @row_limit::int;

-- name: GetPrintTemplateVersion :one
-- Một bản kèm nội dung và nội dung của bản ngay trước (version 1: trước đó là mẫu gốc, 1 bản in).
SELECT v.id, v.kind, v.version, v.body, v.copies, v.created_by, v.created_at,
       p.body AS previous_body, coalesce(p.copies, 1)::smallint AS previous_copies
FROM fulfillment.print_template_versions AS v
LEFT JOIN fulfillment.print_template_versions AS p
    ON p.tenant_id = v.tenant_id AND p.kind = v.kind AND p.version = v.version - 1
WHERE v.id = @id;
