-- Tích điểm TD-5 (docs/plan/ky-thuat/tich-diem-may-chu.md): đơn giữ số điểm khách tiêu và tiền giảm của số điểm đó.
-- - points_discount là khoản giảm thứ tư, cạnh giảm dòng, chiết khấu, mã giảm giá: nằm trong discount_total và được chia về
--   allocated_order_discount của từng dòng.
-- - Hai cột giữ nguyên khi đơn hủy hay hãng hoàn (như coupon_discount); điểm đã trả khách nằm ở sổ điểm.
-- - Bản đang chạy không ghi hai cột nên points_discount = 0, công thức mới bằng công thức cũ.

-- +goose Up
ALTER TABLE ord.orders
    ADD COLUMN points_redeemed int NOT NULL DEFAULT 0 CHECK (points_redeemed >= 0),
    ADD COLUMN points_discount bigint NOT NULL DEFAULT 0 CHECK (points_discount BETWEEN 0 AND 9007199254740991);

-- Có điểm thì có tiền giảm và ngược lại (1 điểm đáng ít nhất 1 đồng).
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_points_pair_check CHECK ((points_redeemed = 0) = (points_discount = 0)) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_points_pair_check;

-- contract: công thức ba khoản giảm thành bốn khoản; đơn đang có points_discount = 0 nên vẫn đạt, bản đang chạy ghi được
ALTER TABLE ord.orders DROP CONSTRAINT orders_discount_sum_check;
ALTER TABLE ord.orders
    ADD CONSTRAINT orders_discount_sum_check
        CHECK (discount_total = line_discount_total + order_discount + coupon_discount + points_discount) NOT VALID;
ALTER TABLE ord.orders VALIDATE CONSTRAINT orders_discount_sum_check;

-- Như bản 0204, chỉ đổi: tổng allocated_order_discount gồm cả points_discount.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION ord.check_order_totals()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    v_tenant uuid;
    v_order  uuid;
    o        record;
    s        record;
BEGIN
    IF TG_TABLE_NAME = 'orders' THEN
        IF TG_OP = 'DELETE' THEN
            v_tenant := OLD.tenant_id; v_order := OLD.id;
        ELSE
            v_tenant := NEW.tenant_id; v_order := NEW.id;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        v_tenant := OLD.tenant_id; v_order := OLD.order_id;
    ELSE
        v_tenant := NEW.tenant_id; v_order := NEW.order_id;
    END IF;

    SELECT code, subtotal, line_discount_total, order_discount, coupon_discount, points_discount INTO o
    FROM ord.orders
    WHERE tenant_id = v_tenant AND id = v_order;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(sum(quantity::bigint * unit_price), 0) AS sub,
           COALESCE(sum(line_discount), 0) AS ld,
           COALESCE(sum(allocated_order_discount), 0) AS alloc
    INTO s
    FROM ord.order_items
    WHERE tenant_id = v_tenant AND order_id = v_order;

    IF s.sub <> o.subtotal THEN
        RAISE EXCEPTION 'đơn %: subtotal % khác tổng quantity × unit_price %', o.code, o.subtotal, s.sub
            USING ERRCODE = 'check_violation', CONSTRAINT = 'check_order_totals', COLUMN = 'subtotal';
    END IF;
    IF s.ld <> o.line_discount_total THEN
        RAISE EXCEPTION 'đơn %: line_discount_total % khác tổng line_discount %', o.code, o.line_discount_total, s.ld
            USING ERRCODE = 'check_violation', CONSTRAINT = 'check_order_totals', COLUMN = 'line_discount_total';
    END IF;
    IF s.alloc <> o.order_discount + o.coupon_discount + o.points_discount THEN
        RAISE EXCEPTION 'đơn %: tổng allocated_order_discount % khác order_discount + coupon_discount + points_discount %',
            o.code, s.alloc, o.order_discount + o.coupon_discount + o.points_discount
            USING ERRCODE = 'check_violation', CONSTRAINT = 'check_order_totals', COLUMN = 'allocated_order_discount';
    END IF;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd

GRANT UPDATE (points_redeemed, points_discount) ON ord.orders TO crm_app;
