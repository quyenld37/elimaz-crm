-- Tự kiểm kết nối nhà cung cấp thanh toán (chủ shop 31/12/2026). Pha mở rộng: chỉ thêm cột vào
-- cash.payment_provider_accounts và điền một lần; không bảng mới, thứ tự khóa không đổi (ADR-46 nhóm 9).
-- - check_fail_streak, check_fail_since: số lần kiểm lỗi liên tiếp và lúc lỗi đầu tiên của chuỗi đó.
-- - lost_since: khác NULL là đang mất kết nối (băng đầu màn Xác nhận thanh toán), giá trị là lúc lỗi đầu tiên của chuỗi.
-- - lost_alerted_since: lost_since của đợt mất đã gửi cảnh báo; NULL là chưa gửi hoặc đã gửi tin nối lại.
-- - pull_pending_since: còn phải tự tải bù giao dịch từ mốc này (đặt khi nối lại, bỏ khi tải xong).
-- Điền một lần: tài khoản có lần bấm kiểm gần nhất báo lỗi đang hiện băng thì giữ băng (lost_since = last_check_at).
-- Bảng ép RLS nên chạy từng tenant (như 0912).

-- +goose Up
ALTER TABLE cash.payment_provider_accounts
    ADD COLUMN check_fail_streak integer NOT NULL DEFAULT 0 CHECK (check_fail_streak >= 0),
    ADD COLUMN check_fail_since timestamptz,
    ADD COLUMN lost_since timestamptz,
    ADD COLUMN lost_alerted_since timestamptz,
    ADD COLUMN pull_pending_since timestamptz;

-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.payment_provider_accounts
        SET check_fail_streak = 1, check_fail_since = last_check_at, lost_since = last_check_at
        WHERE last_check_at IS NOT NULL AND COALESCE(last_check_result, 'ok') <> 'ok';
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd
