-- Tài khoản nhân viên tự sửa (PQ-8, ADR-53): SĐT của nhân viên, và đổi email kèm tuyến đăng nhập staff_email. Pha mở rộng:
-- chỉ thêm. Tên đăng nhập không đổi được nên crm_app vẫn không có UPDATE trên cột username.

-- +goose Up
ALTER TABLE identity.users
    ADD COLUMN phone text CHECK (phone ~ '^\+84[1-9][0-9]{8,9}$');
GRANT UPDATE (email, phone) ON identity.users TO crm_app;

-- Đổi tuyến email của một nhân viên trong tenant của ngữ cảnh (như platform.add_staff_route: không nhận tham số tenant).
-- p_old trống: người chưa có email; p_new trống: bỏ email. Tuyến cũ chỉ xóa khi thuộc đúng tenant này; email mới đã có
-- tuyến ở bất kỳ tenant nào → 23505.
-- +goose StatementBegin
CREATE FUNCTION platform.move_staff_route(p_old text, p_new text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
    tid uuid := NULLIF(pg_catalog.current_setting('app.tenant_id', true), '')::uuid;
BEGIN
    IF tid IS NULL THEN
        RAISE EXCEPTION 'move_staff_route: thiếu ngữ cảnh tenant' USING ERRCODE = '42501';
    END IF;
    IF pg_catalog.btrim(coalesce(p_old, '')) <> '' THEN
        DELETE FROM platform.tenant_routes AS r
        WHERE r.kind = 'staff_email' AND r.external_key = pg_catalog.lower(p_old) AND r.tenant_id = tid;
    END IF;
    IF pg_catalog.btrim(coalesce(p_new, '')) <> '' THEN
        INSERT INTO platform.tenant_routes (kind, external_key, tenant_id)
        VALUES ('staff_email', pg_catalog.lower(p_new), tid);
    END IF;
END
$fn$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION platform.move_staff_route(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.move_staff_route(text, text) TO crm_app;
