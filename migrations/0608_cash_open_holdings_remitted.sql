-- Cờ "đã có lần trả" trên số dư hãng giữ (Task 613, việc sau của Task 139; 04 mục 1: API đọc p95 < 200 ms). Đo ở Task
-- 139 (200.000 vận đơn): "Lệch đối soát" (ListDiscrepancies) 190–800 ms vì nhánh "phần còn mở" duyệt MỌI vận đơn hãng
-- còn giữ tiền (cash.cod_open_holdings, ~10% vận đơn đã giao, phần lớn chưa trả lần nào) rồi dò cod_transfers từng vận đơn
-- để tìm vài vận đơn đã trả một phần.
--
-- has_remitted = vận đơn đã có bút toán remitted (kể cả đã bị đảo: câu danh sách vẫn kiểm lần trả chưa đảo, cờ chỉ thu
-- hẹp tập phải xét). Bút toán chỉ ghi thêm nên cờ chỉ đổi từ false sang true:
-- - trigger của sổ (cod_open_holdings_apply) đặt cờ theo cod_transfers khi chèn dòng số dư (cả khi dòng dựng lại sau
--   khi về 0);
-- - trigger mới AFTER INSERT trên cod_transfers (kind = 'remitted') bật cờ của dòng đang có (bắt cả lần trả không có vế
--   carrier_holding, vd COD 0 chỉ có phí).
-- Thứ tự khóa (ADR-46 nhóm 9): dòng số dư của vận đơn nay có thể bị khóa ngay sau khi chèn bút toán remitted, trước dòng
-- sổ của chính bút toán đó; bên ghi đã giữ khóa tư vấn sổ COD của vận đơn (LockShipmentCOD) nên không có thứ tự chéo mới.
-- Pha mở rộng: thêm cột có mặc định, index một phần, hàm, trigger; điền cờ cho dòng hiện có.

-- +goose Up
ALTER TABLE cash.cod_open_holdings ADD COLUMN has_remitted boolean NOT NULL DEFAULT false;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cash.cod_open_holdings_apply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
    INSERT INTO cash.cod_open_holdings AS h (tenant_id, shipment_id, carrier_holding, has_remitted)
    VALUES (NEW.tenant_id, NEW.shipment_id, NEW.amount,
            EXISTS (SELECT 1
                    FROM cash.cod_transfers t
                    WHERE t.tenant_id = NEW.tenant_id AND t.shipment_id = NEW.shipment_id AND t.kind = 'remitted'))
    ON CONFLICT (tenant_id, shipment_id)
    DO UPDATE SET carrier_holding = h.carrier_holding + EXCLUDED.carrier_holding,
                  has_remitted = h.has_remitted OR EXCLUDED.has_remitted,
                  updated_at = pg_catalog.now();
    DELETE FROM cash.cod_open_holdings h
    WHERE h.tenant_id = NEW.tenant_id AND h.shipment_id = NEW.shipment_id AND h.carrier_holding = 0;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION cash.cod_open_holdings_mark_remitted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
    UPDATE cash.cod_open_holdings h
    SET has_remitted = true, updated_at = pg_catalog.now()
    WHERE h.tenant_id = NEW.tenant_id AND h.shipment_id = NEW.shipment_id AND NOT h.has_remitted;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION cash.cod_open_holdings_mark_remitted() FROM PUBLIC;

CREATE TRIGGER cod_transfers_open_holdings_remitted
AFTER INSERT ON cash.cod_transfers
FOR EACH ROW WHEN (NEW.kind = 'remitted')
EXECUTE FUNCTION cash.cod_open_holdings_mark_remitted();

-- Điền cờ cho dòng hiện có, từng tenant trong ngữ cảnh của tenant đó (RLS ép cả chủ bảng; như 0332).
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        UPDATE cash.cod_open_holdings h
        SET has_remitted = true
        WHERE EXISTS (SELECT 1
                      FROM cash.cod_transfers tr
                      WHERE tr.tenant_id = h.tenant_id AND tr.shipment_id = h.shipment_id AND tr.kind = 'remitted');
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd

CREATE INDEX IF NOT EXISTS cod_open_holdings_remitted ON cash.cod_open_holdings (tenant_id, shipment_id)
    WHERE has_remitted;
