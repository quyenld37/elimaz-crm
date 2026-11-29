-- contract: M3, sau khi mọi mã M3 đã gộp và không còn ghi giá trị cũ
-- Pha thu hẹp của M3 (kế hoạch M3, Task M3-49 / 140; Q-32). fulfillment.carrier_accounts.status bỏ giá trị cũ
-- 'disabled' của M1: 0300 đã đổi mọi dòng sang 'paused' và giữ giá trị trong CHECK tới đây; từ M3 không mã nào ghi
-- 'disabled' (đường đổi trạng thái chỉ nhận active, paused, revoked). Dòng nào còn sót (dữ liệu chèn tay giữa 0300 và
-- bản này) được đổi sang 'paused' như 0300, từng tenant trong ngữ cảnh của tenant đó (RLS ép cả chủ bảng), rồi mới đổi
-- CHECK — nên migration không thể hỏng vì dòng cũ (TestMigrate0308_ContractDisabled).
-- Không bỏ cột nào của cash.cod_transfers (actor_id đã là uuid, Q-T91-9). Giá trị 'disabled' của enum
-- CarrierAccountStatus trong openapi.yaml giữ lại: nó còn là kiểu của tham số lọc ?status= (bỏ là thay đổi phá vỡ cần
-- chủ shop duyệt); lọc theo nó trả danh sách rỗng.
-- Khóa: chỉ fulfillment.carrier_accounts (ADR-46 nhóm 8, bảng đầu nhóm).

-- +goose Up
-- +goose StatementBegin
DO $contract$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE fulfillment.carrier_accounts SET status = 'paused' WHERE status = 'disabled';
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$contract$;
-- +goose StatementEnd

-- contract: giá trị disabled (M1) đã ngừng dùng từ 0300; mã M3 không ghi
ALTER TABLE fulfillment.carrier_accounts
    DROP CONSTRAINT carrier_accounts_status_check,
    ADD CONSTRAINT carrier_accounts_status_check
        CHECK (status IN ('draft', 'checking', 'active', 'auth_failed', 'paused', 'revoked'));
