-- Giới hạn xem đơn (PR PQ-5, docs/plan/ky-thuat/phan-quyen-may-chu.md). Pha mở rộng: chỉ CREATE FUNCTION.
--
-- ord.order_visible(mã đơn): đơn có trong phạm vi xem của người gọi không. Phạm vi là JSON ở tham số app.order_view của
-- transaction (queries.OrderView.SettingValue; tenancy.WithSetting đặt cho mọi transaction của yêu cầu); không đặt (việc nền,
-- website, hãng, người không bị giới hạn) thì luôn đúng. Trường vắng là không lọc: createdBy, careBy, since, warehouses.
--
-- Đơn trả hàng (order_type customer_return): người tạo, người phụ trách, ngày thỏa ở chính nó HOẶC ở đơn gốc; kho luôn là
-- kho của chính nó. Điều kiện này viết lại bằng Go ở queries.orderViewConds cho danh sách đơn (để đi index); hai chỗ phải
-- cùng nghĩa: TestOrderView_SQLMatchesList.
--
-- order_visible không SET search_path để planner mở được hàm ngay trong câu gọi: khi không giới hạn, mỗi dòng chỉ tốn một
-- phép so chuỗi. Mọi tên viết đủ schema. Quyền của người gọi (không SECURITY DEFINER) nên RLS vẫn áp.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION ord.order_in_view(p_order uuid, p_view jsonb) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $fn$
    SELECT EXISTS (
        SELECT 1
        FROM ord.orders AS o
        WHERE o.id = p_order
          AND (p_view -> 'warehouses' IS NULL
               OR o.warehouse_id::text IN (SELECT jsonb_array_elements_text(p_view -> 'warehouses')))
          AND EXISTS (
              SELECT 1
              FROM (SELECT o.created_by, o.care_by, o.created_at
                    UNION ALL
                    SELECT src.created_by, src.care_by, src.created_at
                    FROM ord.returns AS r
                    JOIN ord.orders AS src ON src.tenant_id = r.tenant_id AND src.id = r.order_id
                    WHERE o.order_type = 'customer_return' AND r.tenant_id = o.tenant_id AND r.return_order_id = o.id
              ) AS f
              WHERE (p_view -> 'createdBy' IS NULL OR f.created_by = (p_view ->> 'createdBy')::uuid)
                AND (p_view -> 'careBy' IS NULL OR f.care_by = (p_view ->> 'careBy')::uuid)
                AND (p_view -> 'since' IS NULL OR f.created_at >= (p_view ->> 'since')::timestamptz)
          )
    )
$fn$;

CREATE FUNCTION ord.order_visible(p_order uuid) RETURNS boolean
LANGUAGE sql STABLE
AS $fn$
    SELECT coalesce(current_setting('app.order_view', true), '') = ''
        OR ord.order_in_view(p_order, nullif(current_setting('app.order_view', true), '')::jsonb)
$fn$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION ord.order_in_view(uuid, jsonb), ord.order_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ord.order_in_view(uuid, jsonb), ord.order_visible(uuid) TO crm_app;
