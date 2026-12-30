-- Pháp nhân xuất hóa đơn và tài khoản hãng (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-1). Chạy trong
-- tenancy.WithTenant (RLS của invoice.*): mỗi shop một dòng nên không câu nào lọc theo id, trừ câu ghi kết quả kiểm.

-- name: GetEntity :one
SELECT id, tenant_id, kind, name, tax_code, address, place, active, provider, username, credential_enc,
       credential_key_id, credential_updated_at, series, status, last_check_at, version
FROM invoice.entities;

-- name: ShareEntity :one
-- Giữ dòng pháp nhân không cho sửa tới hết transaction (ADR-46 nhóm 12e, trước mọi dòng hóa đơn): đường đưa hóa đơn sang
-- Đang phát hành gọi trước, để lệnh lưu pháp nhân (LockEntity) chờ rồi mới xét còn hóa đơn Đang phát hành không. Nhiều
-- lệnh phát hành giữ cùng lúc được.
SELECT id, tenant_id, kind, name, tax_code, address, place, active, provider, username, credential_enc,
       credential_key_id, credential_updated_at, series, status, last_check_at, version
FROM invoice.entities
FOR SHARE;

-- name: LockEntity :one
-- Khóa dòng pháp nhân (ADR-46 nhóm 12e): lệnh sửa và lệnh xếp việc kiểm gọi trước tiên.
SELECT id, tenant_id, kind, name, tax_code, address, place, active, provider, username, credential_enc,
       credential_key_id, credential_updated_at, series, status, last_check_at, version
FROM invoice.entities
FOR UPDATE;

-- name: InsertEntity :one
-- Thêm pháp nhân kèm mật khẩu đã niêm, trạng thái checking (bên gọi xếp lệnh kiểm). Shop đã có pháp nhân (kể cả máy
-- khác vừa thêm song song) thì không chèn và trả 0 dòng.
INSERT INTO invoice.entities (id, tenant_id, name, tax_code, address, place, active, provider, username, credential_enc,
                              credential_key_id, credential_updated_at, series, status)
VALUES (@id, @tenant_id, @name, @tax_code, @address, @place, @active, @provider, @username, @credential_enc,
        @credential_key_id, now(), @series, 'checking')
ON CONFLICT (tenant_id) DO NOTHING
RETURNING id;

-- name: UpdateEntity :exec
-- Sửa thông tin pháp nhân, không chạm tài khoản hãng (bên gọi đã khóa dòng và so version).
UPDATE invoice.entities
SET name = @name, tax_code = @tax_code, address = @address, place = @place, active = @active, series = @series,
    version = version + 1, updated_at = now()
WHERE id = @id;

-- name: UpdateEntityAccount :exec
-- Sửa pháp nhân kèm tài khoản hãng (hãng, tên đăng nhập hoặc mật khẩu đổi): mốc credential_updated_at mới, về checking.
UPDATE invoice.entities
SET name = @name, tax_code = @tax_code, address = @address, place = @place, active = @active, series = @series,
    provider = @provider, username = @username, credential_enc = @credential_enc,
    credential_key_id = @credential_key_id, credential_updated_at = now(), status = 'checking',
    version = version + 1, updated_at = now()
WHERE id = @id;

-- name: ApplyEntityCheck :execrows
-- Kết quả lệnh kiểm: chỉ ghi khi tài khoản chưa đổi từ lúc lệnh đọc (credential_updated_at). 0 dòng: tài khoản đã đổi,
-- lệnh kiểm mới hơn sẽ quyết định.
UPDATE invoice.entities
SET status = @status, last_check_at = now(), version = version + 1, updated_at = now()
WHERE id = @id AND credential_updated_at = @credential_updated_at;

-- name: MarkEntityAuthFailed :execrows
-- Hãng không nhận tài khoản lúc phát hành (PR HD-4): chỉ ghi khi tài khoản chưa đổi từ lúc lệnh đọc và pháp nhân chưa ở
-- auth_failed. 1 dòng: vừa chuyển, bên gọi ghi lệnh cảnh báo.
UPDATE invoice.entities
SET status = 'auth_failed', last_check_at = now(), version = version + 1, updated_at = now()
WHERE id = @id AND credential_updated_at = @credential_updated_at AND status <> 'auth_failed';
