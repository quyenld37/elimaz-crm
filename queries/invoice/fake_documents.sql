-- Sổ chứng từ của hãng giả (internal/adapters/invoice/fake; PR HD-1). Chạy trong tenancy.WithTenant. Chỉ hãng giả gọi.

-- name: LockFakeNumbers :exec
-- Khóa tư vấn theo tenant để số hóa đơn giả tăng dần, không trùng khi hai lệnh phát hành chạy song song.
SELECT pg_advisory_xact_lock(hashtextextended('invoice.fake_documents:' || current_setting('app.tenant_id'), 0));

-- name: InsertFakeDocument :one
-- Ghi chứng từ với số kế tiếp của tenant (gọi sau LockFakeNumbers). Mã tham chiếu đã có thì không chèn và trả 0 dòng.
INSERT INTO invoice.fake_documents (tenant_id, ref, kind, number, tax_auth_code, issued_at, payload)
SELECT @tenant_id::uuid, @ref::text, @kind::text, coalesce(max(d.number), 0) + 1, sqlc.narg('tax_auth_code')::text,
       @issued_at::timestamptz, @payload::jsonb
FROM invoice.fake_documents d
ON CONFLICT (tenant_id, ref) DO NOTHING
RETURNING ref, kind, number, tax_auth_code, issued_at;

-- name: GetFakeDocument :one
SELECT ref, kind, number, tax_auth_code, issued_at
FROM invoice.fake_documents
WHERE ref = @ref;

-- name: SetFakeTaxAuthCode :execrows
-- Cấp mã cơ quan thuế cho chứng từ chưa có (ca no_tax_code rồi hỏi lại).
UPDATE invoice.fake_documents
SET tax_auth_code = @tax_auth_code
WHERE ref = @ref AND tax_auth_code IS NULL;
