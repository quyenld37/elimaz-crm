-- Dọn dữ liệu cá nhân ở mọi module khi khách đã xóa quá 30 ngày (Task 607; ADR-49 mục 6; spec 04 dòng Audit log, 09
-- H11). Số 0745 (ngoài dải 06xx của M6): customers_v có bản mới nhất ở 0743, nên phải định nghĩa lại sau 0743. Pha mở
-- rộng: nối cột cuối view, INDEX, bảng mới, thay thân hàm trigger (chỉ nới), GRANT; không thu hẹp gì.
-- - customer.customers_v nối purged_at (đặt khi dọn 30 ngày, ADR-49 mục 5): conversation, order, fulfillment chọn khách
--   cần dọn bằng cột này (đọc qua view công bố, không JOIN bảng). Chép nguyên 19 cột của 0743.
-- - Ba bảng dấu "đã dọn khách này" (conversation, ord, fulfillment): mỗi module tự ghi dấu sau khi xóa dữ liệu của mình
--   trong cùng transaction; PK chặn làm hai lần. Chỉ chèn (không khóa dòng có sẵn, ADR-46 điểm 4).
-- - Cờ app.erasure (set_config cục bộ của transaction, chỉ việc dọn bật qua datadeletion.WithErasure): trigger chỉ ghi
--   thêm của các bảng có nội dung của khách cho UPDATE khi cờ bật; GRANT UPDATE chỉ đúng cột dữ liệu cá nhân, nên cờ
--   không mở được cột khác. DELETE, TRUNCATE vẫn bị chặn như cũ.

-- +goose Up
CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at
FROM customer.customers;

CREATE INDEX customers_purged ON customer.customers (tenant_id, id) WHERE purged_at IS NOT NULL;

CREATE TABLE conversation.erased_customers (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    erased_at   timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, customer_id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('conversation.erased_customers');
GRANT SELECT, INSERT ON conversation.erased_customers TO crm_app;

CREATE TABLE ord.erased_customers (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    erased_at   timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, customer_id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('ord.erased_customers');
GRANT SELECT, INSERT ON ord.erased_customers TO crm_app;

CREATE TABLE fulfillment.erased_customers (
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id uuid NOT NULL,
    erased_at   timestamptz NOT NULL,
    PRIMARY KEY (tenant_id, customer_id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('fulfillment.erased_customers');
GRANT SELECT, INSERT ON fulfillment.erased_customers TO crm_app;

-- Trigger chỉ ghi thêm: UPDATE được khi transaction đặt app.erasure = on (thân cũ + một nhánh).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION customer.customer_notes_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'customer_notes is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION ord.order_notes_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'order_notes is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION ord.order_request_messages_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'order_request_messages is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION conversation.call_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'call_logs is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fulfillment.callback_task_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'callback_task_logs is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fulfillment.shipment_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' AND current_setting('app.erasure', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'shipment_events is append-only (% bị chặn)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END
$fn$;
-- +goose StatementEnd

GRANT UPDATE (body) ON customer.customer_notes TO crm_app;
GRANT UPDATE (body, name, contact) ON customer.feedback TO crm_app;
GRANT UPDATE (body) ON ord.order_notes TO crm_app;
GRANT UPDATE (customer_note) ON ord.order_requests TO crm_app;
GRANT UPDATE (body) ON ord.order_request_messages TO crm_app;
GRANT UPDATE (note) ON conversation.call_logs TO crm_app;
GRANT UPDATE (note) ON fulfillment.callback_task_logs TO crm_app;
GRANT UPDATE (raw) ON fulfillment.shipment_events TO crm_app;
GRANT UPDATE (new_address, note) ON fulfillment.address_change_requests TO crm_app;
