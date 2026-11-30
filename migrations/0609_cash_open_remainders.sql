-- Số dư hãng giữ của vận đơn đã có lần trả (Task 627, sửa test chập chờn của Task 613). Nhánh "phần còn mở" của "Lệch
-- đối soát" (ListDiscrepancies) đọc cash.cod_open_holdings WHERE has_remitted qua index một phần
-- cod_open_holdings_remitted (0608). Khi bảng số dư nhỏ (vài trăm, vài nghìn dòng) chi phí Seq Scan cả bảng và index
-- một phần gần bằng nhau, PostgreSQL chọn lúc này lúc kia theo thống kê, số trang, dòng chết: lượt chọn Seq Scan đọc mọi
-- vận đơn hãng giữ tiền (EXPLAIN của lượt đỏ: Seq Scan cod_open_holdings, 3 dòng giữ, 1.018 dòng bị lọc bỏ). PostgreSQL
-- không có gợi ý kế hoạch, nên tập phải xét được tách thành bảng riêng: mọi kế hoạch (Seq Scan hay index) của nhánh đó chỉ
-- đọc vận đơn đã có lần trả.
--
-- cash.cod_open_remainders = đúng các dòng cash.cod_open_holdings có has_remitted, cùng carrier_holding. Chỉ trigger
-- AFTER ROW trên cod_open_holdings ghi (dòng số dư lại chỉ do trigger của sổ, của cod_transfers ghi): chèn hay đổi dòng có
-- cờ → chèn hay đặt lại số dư của bản sao; xóa dòng (số dư về 0) → bản sao bị xóa theo khóa ngoại ON DELETE CASCADE. Cờ chỉ đổi từ false sang true (0608) nên không có
-- trường hợp bỏ cờ; nhánh xóa khi NEW không có cờ vẫn giữ cho đúng định nghĩa. crm_app chỉ đọc.
-- Thứ tự khóa (ADR-46 nhóm 9): dòng bảng này bị khóa ngay sau dòng cod_open_holdings của cùng vận đơn, trong cùng câu
-- lệnh, khi bên ghi đã giữ khóa tư vấn sổ COD của vận đơn (LockShipmentCOD): không có thứ tự chéo mới.
-- Pha mở rộng: bảng, RLS, quyền, hàm, trigger, điền dữ liệu. Thu hẹp: bỏ index một phần cod_open_holdings_remitted (câu
-- danh sách không còn đọc; cột has_remitted giữ, là nguồn của bảng này).

-- +goose Up
CREATE TABLE cash.cod_open_remainders (
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    shipment_id     uuid NOT NULL,
    carrier_holding bigint NOT NULL, -- bằng carrier_holding của dòng cod_open_holdings cùng vận đơn
    PRIMARY KEY (tenant_id, shipment_id),
    FOREIGN KEY (tenant_id, shipment_id) REFERENCES cash.cod_open_holdings (tenant_id, shipment_id) ON DELETE CASCADE
);
SELECT platform.enable_tenant_rls('cash.cod_open_remainders');
GRANT SELECT ON cash.cod_open_remainders TO crm_app;

-- +goose StatementBegin
CREATE FUNCTION cash.cod_open_remainders_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
    IF NEW.has_remitted THEN
        INSERT INTO cash.cod_open_remainders AS r (tenant_id, shipment_id, carrier_holding)
        VALUES (NEW.tenant_id, NEW.shipment_id, NEW.carrier_holding)
        ON CONFLICT (tenant_id, shipment_id) DO UPDATE SET carrier_holding = EXCLUDED.carrier_holding;
    ELSE
        DELETE FROM cash.cod_open_remainders r WHERE r.tenant_id = NEW.tenant_id AND r.shipment_id = NEW.shipment_id;
    END IF;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION cash.cod_open_remainders_sync() FROM PUBLIC;

CREATE TRIGGER cod_open_holdings_remainders
AFTER INSERT OR UPDATE ON cash.cod_open_holdings
FOR EACH ROW
EXECUTE FUNCTION cash.cod_open_remainders_sync();

-- Điền từ dòng có cờ hiện có, từng tenant trong ngữ cảnh của tenant đó (RLS ép cả chủ bảng; như 0332, 0608).
-- +goose StatementBegin
DO $backfill$
DECLARE
    t uuid;
BEGIN
    FOR t IN SELECT id FROM platform.tenants LOOP
        PERFORM set_config('app.tenant_id', t::text, true);
        INSERT INTO cash.cod_open_remainders (tenant_id, shipment_id, carrier_holding)
        SELECT h.tenant_id, h.shipment_id, h.carrier_holding
        FROM cash.cod_open_holdings h
        WHERE h.has_remitted;
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END
$backfill$;
-- +goose StatementEnd

-- contract: Task 613 (ListDiscrepancies đọc cod_open_holdings WHERE has_remitted; từ Task 627 đọc cod_open_remainders)
DROP INDEX IF EXISTS cash.cod_open_holdings_remitted;
