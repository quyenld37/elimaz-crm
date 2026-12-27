-- Ghi nhận đơn và hoa hồng theo dòng (Task 293–298). Đơn, phiếu trả, khách, COD chỉ đọc qua view công bố.

-- name: LockOrder :exec
-- Khóa tư vấn theo đơn gốc ngoài cùng (ExchangeRoots), lấy trước mọi khóa dòng: sự kiện đơn, nhân viên đổi ghi nhận và
-- lượt duyệt của cùng một họ đơn đổi chạy lần lượt.
SELECT pg_advisory_xact_lock(hashtextextended('affiliate.order:' || (@order_id::uuid)::text, 0));

-- name: GetOrder :one
SELECT id, code, seller_id, customer_id, status, channel, order_type, coalesce(ship_phone, '')::text AS ship_phone,
       cod_amount, current_shipment_id, created_at, referral_ref, (deleted_at IS NOT NULL)::boolean AS deleted
FROM ord.orders_v
WHERE id = @id;

-- name: OrderItems :many
SELECT id, variant_id, quantity, net_amount FROM ord.order_items_v WHERE order_id = @order_id ORDER BY position, id;

-- name: OrderDeliveredAt :one
SELECT occurred_at FROM ord.order_status_history_v
WHERE order_id = @order_id AND to_status = 'delivered'
ORDER BY occurred_at DESC, id DESC
LIMIT 1;

-- name: ReturnedQuantities :many
-- Số chiếc khách đã trả theo dòng đơn, chỉ phiếu kho đã nhận. Khách trả, đổi: chiếc tốt và hỏng (thiếu là khách chưa
-- trả); giao một phần: cả dòng phiếu (khách không nhận thì không có doanh thu, QĐ24).
SELECT i.order_item_id,
       sum(CASE WHEN r.kind = 'partial_delivery' THEN i.quantity ELSE i.sellable_qty + i.damaged_qty END)::int AS qty
FROM ord.returns_v AS r
JOIN ord.return_items_v AS i ON i.tenant_id = r.tenant_id AND i.return_id = r.id
WHERE r.order_id = @order_id AND r.status IN ('restocked', 'closed')
  AND r.kind IN ('customer_return', 'exchange', 'partial_delivery')
GROUP BY i.order_item_id;

-- name: OriginalOfExchange :one
-- Ghi nhận của đơn gốc mà đơn này thay thế (đơn đổi hàng).
SELECT sqlc.embed(a)
FROM ord.returns_v AS r
JOIN affiliate.affiliate_attributions AS a ON a.tenant_id = r.tenant_id AND a.order_id = r.order_id
WHERE r.replacement_order_id = @order_id::uuid
ORDER BY r.id
LIMIT 1;

-- name: SellerKind :one
SELECT kind FROM catalog.sellers_v WHERE seller_id = @seller_id;

-- name: ExchangeRoots :many
-- Đơn gốc ngoài cùng của từng đơn (đơn không phải đơn đổi là gốc của chính nó), theo mã tăng dần để khóa.
WITH RECURSIVE up AS (
    SELECT d.id AS order_id, 0 AS depth
    FROM unnest(@order_ids::uuid[]) AS d (id)
    UNION ALL
    SELECT r.order_id, up.depth + 1
    FROM up
    JOIN ord.returns_v AS r ON r.replacement_order_id = up.order_id
    WHERE up.depth < 100
)
SELECT DISTINCT up.order_id::uuid AS order_id
FROM up
WHERE NOT EXISTS (SELECT 1 FROM ord.returns_v AS r WHERE r.replacement_order_id = up.order_id)
ORDER BY 1;

-- name: ExchangeFamilies :many
-- Mọi đơn của các họ có gốc @roots, đơn gốc trước đơn đổi; parent_id là đơn bị đổi (uuid 0 ở gốc).
WITH RECURSIVE down AS (
    SELECT d.id AS order_id, '00000000-0000-0000-0000-000000000000'::uuid AS parent_id, 0 AS depth
    FROM unnest(@roots::uuid[]) AS d (id)
    UNION ALL
    SELECT r.replacement_order_id, r.order_id, down.depth + 1
    FROM down
    JOIN ord.returns_v AS r ON r.order_id = down.order_id AND r.replacement_order_id IS NOT NULL
    WHERE down.depth < 100
)
SELECT down.order_id::uuid AS order_id, down.parent_id::uuid AS parent_id
FROM down
ORDER BY down.depth, down.order_id;

-- name: BuyerFacts :one
-- Khách gốc và địa chỉ nhận của đơn. Địa chỉ chỉ để so trong bộ nhớ, không ghi đâu.
SELECT coalesce((SELECT c.root_id FROM customer.customers_v AS c WHERE c.id = @customer_id::uuid), @customer_id::uuid)::uuid AS root_id,
       s.province_code::text AS province_code, s.ward_code::text AS ward_code, s.street::text AS street
FROM ord.order_ship_addresses_v AS s
WHERE s.order_id = @order_id;

-- name: BuyerAffiliates :many
-- CTV chính là người mua: SĐT của CTV là SĐT nhận hay SĐT của khách (mọi hồ sơ cùng gốc @root_id), hoặc hồ sơ khách gắn
-- với CTV cùng gốc. Tìm theo SĐT lúc xét vì affiliates.customer_id chỉ gắn lúc đăng ký.
SELECT f.id, f.status, f.approved_at, (f.erased_at IS NOT NULL)::bool AS erased
FROM affiliate.affiliates AS f
WHERE f.phone = nullif(@ship_phone::text, '')
   OR f.phone IN (SELECT i.value FROM customer.customer_identities_v AS i
                  JOIN customer.customers_v AS c ON c.id = i.customer_id
                  WHERE i.kind = 'phone' AND c.root_id = @root_id::uuid)
   OR f.customer_id IN (SELECT c.id FROM customer.customers_v AS c WHERE c.root_id = @root_id::uuid)
ORDER BY f.id;

-- name: BuyerOrders :many
-- Đơn đang xét (kể cả chưa ghi nhận) và các đơn đã ghi nhận cho CTV đặt từ @since tới đơn đang xét (cùng lúc thì theo mã
-- đơn), cùng SĐT nhận hoặc cùng xã; bên gọi so tiếp khóa địa chỉ. goods: tiền hàng sau giảm giá, không phí giao, trừ
-- hàng khách đã trả (cùng luật ReturnedQuantities). Không tính đơn hủy, hoàn hết, trả hàng, đã xóa, bị từ chối. visible:
-- đơn trong giới hạn xem của người gọi, chỉ màn xem người mua dùng; tổng luôn cộng mọi đơn.
WITH picked AS (
    SELECT @order_id::uuid AS order_id
    UNION ALL
    SELECT a.order_id
    FROM affiliate.affiliate_attributions AS a
    WHERE a.affiliate_id = @affiliate_id AND a.order_id <> @order_id::uuid AND a.review_status <> 'rejected'
      AND a.attributed_at >= @since::timestamptz
      AND (a.attributed_at < @at::timestamptz OR (a.attributed_at = @at::timestamptz AND a.order_id < @order_id::uuid))
)
SELECT o.id, o.ship_phone, s.province_code::text AS province_code, s.ward_code::text AS ward_code, s.street::text AS street,
       o.code, o.created_at, ord.order_visible(o.id)::bool AS visible,
       coalesce((SELECT a.review_status FROM affiliate.affiliate_attributions AS a WHERE a.order_id = o.id), '')::text AS review_status,
       (SELECT coalesce(sum(i.net_amount - i.net_amount * least(coalesce(t.qty, 0), i.quantity) / i.quantity), 0)
        FROM ord.order_items_v AS i
        LEFT JOIN (
            SELECT ri.order_item_id,
                   sum(CASE WHEN r.kind = 'partial_delivery' THEN ri.quantity ELSE ri.sellable_qty + ri.damaged_qty END) AS qty
            FROM ord.returns_v AS r
            JOIN ord.return_items_v AS ri ON ri.tenant_id = r.tenant_id AND ri.return_id = r.id
            WHERE r.order_id = o.id AND r.status IN ('restocked', 'closed')
              AND r.kind IN ('customer_return', 'exchange', 'partial_delivery')
            GROUP BY ri.order_item_id
        ) AS t ON t.order_item_id = i.id
        WHERE i.order_id = o.id)::bigint AS goods
FROM picked AS p
JOIN ord.orders_v AS o ON o.id = p.order_id
JOIN ord.order_ship_addresses_v AS s ON s.order_id = o.id
WHERE o.deleted_at IS NULL AND o.status NOT IN ('cancelled', 'returned') AND o.order_type <> 'customer_return'
  AND (o.id = @order_id::uuid
       OR (@ship_phone::text <> '' AND o.ship_phone = @ship_phone::text)
       OR (@ward_code::text <> '' AND s.ward_code = @ward_code::text AND s.province_code = @province_code::text));

-- name: OrderSettled :one
-- Đơn có hoa hồng đã duyệt hay đã trả: máy không đổi kết quả xét nữa.
SELECT EXISTS (SELECT 1 FROM affiliate.commissions WHERE order_id = @order_id AND status IN ('approved', 'paid'))::bool;

-- name: InsertAttribution :one
INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type, click_id, evidence,
                                              model, window_days, review_status, review_reason, attributed_at, rule_at,
                                              updated_at, review_note, reviewed_by, reviewed_at, judged_key,
                                              judged_amount)
VALUES (current_setting('app.tenant_id')::uuid, @seller_id, @order_id, @affiliate_id, @source_type,
        sqlc.narg(click_id)::uuid, @evidence, @model, @window_days, @review_status, @review_reason, @attributed_at,
        @rule_at, @now, @review_note, sqlc.narg(reviewed_by)::uuid, sqlc.narg(reviewed_at)::timestamptz,
        sqlc.narg(judged_key)::bytea, sqlc.narg(judged_amount)::bigint)
RETURNING *;

-- name: GetAttributionByOrder :one
SELECT * FROM affiliate.affiliate_attributions WHERE order_id = @order_id;

-- name: GetAttribution :one
SELECT * FROM affiliate.affiliate_attributions WHERE id = @id;

-- name: UpdateAttribution :one
-- Người đổi ghi nhận. judged_key, judged_amount chỉ có khi bấm Cho tính hay duyệt gắn CTV: dữ kiện người đó đã xem.
UPDATE affiliate.affiliate_attributions
SET affiliate_id  = @affiliate_id,
    source_type   = @source_type,
    review_status = @review_status,
    review_reason = @review_reason,
    review_note   = @review_note,
    reviewed_by   = sqlc.narg(reviewed_by)::uuid,
    reviewed_at   = sqlc.narg(reviewed_at)::timestamptz,
    judged_key    = sqlc.narg(judged_key)::bytea,
    judged_amount = sqlc.narg(judged_amount)::bigint,
    from_original = false,
    updated_at    = @now,
    version       = version + 1
WHERE id = @id AND version = @version
RETURNING *;

-- name: RejudgeAttribution :one
-- Máy đổi kết quả xét, bỏ người xử lý vì lần này là máy. judged_key, judged_amount: đơn đang giữ thì là lần xét gần nhất
-- (số người duyệt đang xem); đơn người đã Cho tính thì vẫn là dữ kiện người đó đã xem; còn lại rỗng.
UPDATE affiliate.affiliate_attributions
SET review_status = @review_status,
    review_reason = @review_reason,
    from_original = @from_original,
    judged_key    = sqlc.narg(judged_key)::bytea,
    judged_amount = sqlc.narg(judged_amount)::bigint,
    reviewed_by   = NULL,
    reviewed_at   = NULL,
    updated_at    = @now,
    version       = version + 1
WHERE id = @id
RETURNING *;

-- name: MarkJudged :exec
UPDATE affiliate.affiliate_attributions SET judged_at = @now::timestamptz WHERE order_id = ANY (@order_ids::uuid[]);

-- name: ListAttributions :many
SELECT sqlc.embed(a), f.code AS affiliate_code, f.full_name AS affiliate_name, o.code AS order_code, o.status AS order_status,
       o.grand_total,
       (SELECT coalesce(sum(c.amount - c.reversed_amount), 0) FROM affiliate.commissions AS c
        WHERE c.tenant_id = a.tenant_id AND c.attribution_id = a.id AND c.affiliate_id = a.affiliate_id
          AND c.status <> 'cancelled')::bigint AS commission,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = a.reviewed_by), '')::text AS reviewed_by_name
FROM affiliate.affiliate_attributions AS a
JOIN affiliate.affiliates AS f ON f.tenant_id = a.tenant_id AND f.id = a.affiliate_id
JOIN ord.orders_v AS o ON o.id = a.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id)
WHERE (sqlc.narg(review_status)::text IS NULL OR a.review_status = sqlc.narg(review_status)::text)
  AND (sqlc.narg(affiliate_id)::uuid IS NULL OR a.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(order_id)::uuid IS NULL OR a.order_id = sqlc.narg(order_id)::uuid)
  AND (sqlc.narg(before)::uuid IS NULL OR a.id < sqlc.narg(before)::uuid)
ORDER BY a.id DESC
LIMIT @lim::int;

-- name: OrderAffiliateIDs :many
-- Mọi CTV được ghi nhận hay có hoa hồng ở các đơn (kể cả CTV cũ sau khi đổi ghi nhận).
SELECT a.affiliate_id FROM affiliate.affiliate_attributions AS a WHERE a.order_id = ANY (@order_ids::uuid[])
UNION
SELECT c.affiliate_id FROM affiliate.commissions AS c WHERE c.order_id = ANY (@order_ids::uuid[]);

-- name: LockOrderCommissions :many
SELECT * FROM affiliate.commissions WHERE order_id = @order_id ORDER BY id FOR UPDATE;

-- name: InsertCommission :one
INSERT INTO affiliate.commissions (tenant_id, seller_id, order_id, order_item_id, affiliate_id, attribution_id, rule_id,
                                   quantity, eligible_amount, rate_bp, amount, created_at, updated_at)
VALUES (current_setting('app.tenant_id')::uuid, @seller_id, @order_id, @order_item_id, @affiliate_id, @attribution_id,
        sqlc.narg(rule_id)::uuid, @quantity, @eligible_amount, sqlc.narg(rate_bp)::int, sqlc.narg(amount)::bigint, @now,
        @now)
RETURNING *;

-- name: SaveCommission :execrows
-- Ghi trạng thái mới của hoa hồng đã khóa; điều kiện trên trạng thái và số đã đảo cũ chặn ghi đè (05 mục 4 điểm 4).
UPDATE affiliate.commissions
SET quantity        = @quantity,
    eligible_amount = @eligible_amount,
    amount          = sqlc.narg(amount)::bigint,
    reversed_amount = @reversed_amount,
    returned_qty    = @returned_qty,
    accrual_seq     = @accrual_seq,
    status          = @status,
    cancel_reason   = @cancel_reason,
    delivered_at    = sqlc.narg(delivered_at)::timestamptz,
    approve_after   = sqlc.narg(approve_after)::timestamptz,
    approved_at     = sqlc.narg(approved_at)::timestamptz,
    paid_at         = sqlc.narg(paid_at)::timestamptz,
    updated_at      = @now
WHERE id = @id AND status = @old_status AND reversed_amount = @old_reversed;

-- name: DueOrders :many
-- Đơn có hoa hồng đến hạn: @counted là đơn đang được tính, không thì đơn đang giữ. Đơn lâu chưa xét đứng trước, nên phần
-- vượt trần tới lượt ở lần sau.
SELECT a.order_id FROM affiliate.affiliate_attributions AS a
WHERE (a.review_status = 'ok') = @counted::bool
  AND a.order_id IN (SELECT c.order_id FROM affiliate.commissions AS c
                     WHERE c.status = 'pending' AND c.approve_after <= @now::timestamptz)
ORDER BY a.judged_at NULLS FIRST, a.order_id
LIMIT @lim::int;

-- name: LockDueCommissions :many
-- Một trang hoa hồng đến hạn của CTV ở các đơn vừa xét, sau mã @after: đơn chưa đạt vẫn pending nên phải đi tiếp qua chúng.
SELECT * FROM affiliate.commissions
WHERE affiliate_id = @affiliate_id AND status = 'pending' AND approve_after <= @now::timestamptz AND id > @after::uuid
  AND order_id = ANY (@order_ids::uuid[])
ORDER BY id
LIMIT @lim::int
FOR UPDATE;

-- name: OrderApprovable :one
-- Điều kiện duyệt của đơn: ghi nhận ổn, đơn đang Thành công (hãng có thể vừa đảo "đã giao" mà sự kiện chưa chạy tới hoa
-- hồng), không phiếu trả mở, không có đề nghị đổi CTV đang chờ, tiền COD đã về shop (chỉ xét khi cài đặt bật).
SELECT (a.review_status = 'ok')::bool AS review_ok,
       (o.status = 'delivered' AND o.deleted_at IS NULL)::bool AS delivered,
       EXISTS (SELECT 1 FROM ord.returns_v AS r
               WHERE r.order_id = a.order_id AND r.status IN ('requested', 'received'))::bool AS return_open,
       EXISTS (SELECT 1 FROM affiliate.change_requests AS q
               WHERE q.order_id = a.order_id AND q.status = 'open')::bool AS request_open,
       (o.cod_amount = 0 OR coalesce(
           (SELECT s.shop_received > 0 AND s.carrier_holding = 0 AND s.to_collect = 0
            FROM cash.shipment_cod_v AS s WHERE s.shipment_id = o.current_shipment_id), false))::bool AS cod_settled
FROM affiliate.affiliate_attributions AS a
JOIN ord.orders_v AS o ON o.id = a.order_id
WHERE a.order_id = @order_id;

-- name: ListCommissions :many
SELECT sqlc.embed(c), f.code AS affiliate_code, f.full_name AS affiliate_name, o.code AS order_code,
       a.review_status, coalesce(i.sku_snapshot, '')::text AS sku, coalesce(i.name_snapshot, '')::text AS product_name
FROM affiliate.commissions AS c
JOIN affiliate.affiliates AS f ON f.tenant_id = c.tenant_id AND f.id = c.affiliate_id
JOIN affiliate.affiliate_attributions AS a ON a.tenant_id = c.tenant_id AND a.id = c.attribution_id
JOIN ord.orders_v AS o ON o.id = c.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id)
LEFT JOIN ord.order_items_v AS i ON i.id = c.order_item_id
WHERE (sqlc.narg(status)::text IS NULL OR c.status = sqlc.narg(status)::text)
  AND (NOT @missing_rule::bool OR (c.amount IS NULL AND c.status <> 'cancelled'))
  AND (sqlc.narg(affiliate_id)::uuid IS NULL OR c.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(order_id)::uuid IS NULL OR c.order_id = sqlc.narg(order_id)::uuid)
  AND (sqlc.narg(id)::uuid IS NULL OR c.id = sqlc.narg(id)::uuid)
  AND (@search::text = '' OR f.code ILIKE '%' || @search::text || '%' OR o.code ILIKE '%' || @search::text || '%')
  AND (sqlc.narg(before)::uuid IS NULL OR c.id < sqlc.narg(before)::uuid)
ORDER BY c.id DESC
LIMIT @lim::int;

-- name: CountCommissions :one
-- Tổng số dòng của ListCommissions với cùng bộ lọc, không kể con trỏ trang.
SELECT count(*)::int
FROM affiliate.commissions AS c
JOIN affiliate.affiliates AS f ON f.tenant_id = c.tenant_id AND f.id = c.affiliate_id
JOIN ord.orders_v AS o ON o.id = c.order_id AND o.deleted_at IS NULL AND ord.order_visible(o.id)
WHERE (sqlc.narg(status)::text IS NULL OR c.status = sqlc.narg(status)::text)
  AND (NOT @missing_rule::bool OR (c.amount IS NULL AND c.status <> 'cancelled'))
  AND (sqlc.narg(affiliate_id)::uuid IS NULL OR c.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(order_id)::uuid IS NULL OR c.order_id = sqlc.narg(order_id)::uuid)
  AND (@search::text = '' OR f.code ILIKE '%' || @search::text || '%' OR o.code ILIKE '%' || @search::text || '%');

-- name: CommissionSummary :one
-- Ô số đầu màn Sổ hoa hồng: tiền và số món ở từng giai đoạn; đã trả tính theo ngày trả từ @month_start.
SELECT coalesce(sum(coalesce(c.amount, 0) - c.reversed_amount) FILTER (WHERE c.status = 'estimated'), 0)::bigint AS estimated,
       (count(*) FILTER (WHERE c.status = 'estimated'))::int                                                    AS estimated_items,
       coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'pending'), 0)::bigint               AS pending,
       (count(*) FILTER (WHERE c.status = 'pending'))::int                                                      AS pending_items,
       coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'approved'), 0)::bigint              AS approved,
       (count(*) FILTER (WHERE c.status = 'approved'))::int                                                     AS approved_items,
       coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'paid' AND c.paid_at >= @month_start::timestamptz), 0)::bigint AS paid_month,
       (count(DISTINCT c.affiliate_id) FILTER (WHERE c.status = 'paid' AND c.paid_at >= @month_start::timestamptz))::int AS paid_month_affiliates
FROM affiliate.commissions AS c
WHERE ord.order_visible(c.order_id);

-- name: PortalOrders :many
-- Đơn của một CTV cho trang CTV: gộp theo đơn, không có dữ liệu khách.
SELECT a.id, o.code AS order_code, a.attributed_at, a.review_status, a.review_reason,
       coalesce(sum(c.eligible_amount) FILTER (WHERE c.status <> 'cancelled'), 0)::bigint           AS eligible_amount,
       coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status <> 'cancelled'), 0)::bigint AS commission,
       count(*) FILTER (WHERE c.status = 'estimated')::int AS estimated,
       count(*) FILTER (WHERE c.status = 'pending')::int   AS pending,
       count(*) FILTER (WHERE c.status = 'approved')::int  AS approved,
       count(*) FILTER (WHERE c.status = 'paid')::int      AS paid,
       coalesce(max(c.cancel_reason), '')::text            AS cancel_reason,
       max(c.approve_after)                                AS approve_after
FROM affiliate.affiliate_attributions AS a
JOIN ord.orders_v AS o ON o.id = a.order_id AND o.deleted_at IS NULL
LEFT JOIN affiliate.commissions AS c
       ON c.tenant_id = a.tenant_id AND c.attribution_id = a.id AND c.affiliate_id = a.affiliate_id
WHERE a.affiliate_id = @affiliate_id
  AND (sqlc.narg(before)::uuid IS NULL OR a.id < sqlc.narg(before)::uuid)
GROUP BY a.id, o.code, a.attributed_at, a.review_status, a.review_reason
ORDER BY a.id DESC
LIMIT @lim::int;

-- name: ScopeOrders :many
-- Đơn của hoa hồng, ghi nhận hay đề nghị gọi theo mã (giới hạn xem đơn, PR PQ-5). Mã uuid duy nhất nên không cần nói loại.
SELECT c.order_id FROM affiliate.commissions AS c WHERE c.id = @id
UNION
SELECT a.order_id FROM affiliate.affiliate_attributions AS a WHERE a.id = @id
UNION
SELECT r.order_id FROM affiliate.change_requests AS r WHERE r.id = @id AND r.order_id IS NOT NULL;
