-- Tự gửi hãng, Task D (Task 583): danh sách "Cần duyệt trước khi gửi". Pha mở rộng: chỉ CREATE TABLE, index, RLS, GRANT.
-- - fulfillment.dispatch_reviews: MỘT dòng mỗi đơn đang bị bộ chấm luật (Task 581) chặn khỏi tự gửi, ghi bởi
--   fulfillment.RecordDispatchDecision (việc nền của Task 582 gọi mỗi lần chấm): quyết định đầy đủ (decision: mọi luật,
--   lý do, giá trị đo; không SĐT, địa chỉ, nội dung ghi chú), version đơn và version cài đặt lúc chấm, nhóm luật chặn
--   (groups: customer, order, address, stock) để lọc. Chấm lại ra "tự gửi" hay "loại" thì xóa dòng.
-- - Không ghi trạng thái "đã xử lý": danh sách nối ord.orders_v, đơn đã có vận đơn, đã hủy hay rời new/confirmed tự rời.
-- - Khác nhật ký quyết định của Task 582 (sổ chỉ thêm, mọi lần chấm): bảng này là trạng thái hiện hành, truy vấn nhanh.

-- +goose Up
CREATE TABLE fulfillment.dispatch_reviews (
    tenant_id        uuid NOT NULL REFERENCES platform.tenants (id),
    order_id         uuid NOT NULL,
    seller_id        uuid NOT NULL,
    warehouse_id     uuid,
    carrier_key      text NOT NULL DEFAULT '',
    order_version    bigint NOT NULL CHECK (order_version >= 0),
    settings_version bigint NOT NULL CHECK (settings_version >= 0),
    groups           text[] NOT NULL DEFAULT '{}',
    decision         jsonb NOT NULL CHECK (jsonb_typeof(decision) = 'object'),
    decided_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id)
);
SELECT platform.enable_tenant_rls('fulfillment.dispatch_reviews');
CREATE INDEX dispatch_reviews_seller_decided ON fulfillment.dispatch_reviews (tenant_id, seller_id, decided_at, order_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON fulfillment.dispatch_reviews TO crm_app;
