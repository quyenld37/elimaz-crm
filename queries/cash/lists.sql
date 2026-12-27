-- Danh sách "Lệch đối soát", "Quá hạn chưa có tiền" (kế hoạch M3, Task M3-32). Chạy trong tenancy.WithTenant; chỉ đọc.
-- Người bị giới hạn xem đơn chỉ thấy, chỉ cộng mục của đơn trong phạm vi (ord.order_visible, PQ-5); dòng bảng kê không
-- khớp vận đơn nào vẫn hiện.

-- name: ListDiscrepancies :many
-- Hợp của: dòng duplicate, external của bảng kê đã chốt; dòng amount_mismatch của bảng kê đã chốt khi vận đơn còn
-- carrier_holding ≠ 0 (TI05: trả đủ phần còn lại thì rời danh sách); vận đơn đã có remitted chưa bị đảo mà
-- carrier_holding ≠ 0 và không có dòng amount_mismatch nào ở trên (phần còn mở, diff = −carrier_holding); phát hiện
-- remitted_then_returned. Mới nhất trước theo mã mục (uuidv7); trang sau bắt đầu sau mã mục cuối. Số dư khác 0 đọc ở
-- cash.cod_open_holdings; mỗi nhánh tự lọc trang và lấy tối đa @lim mục theo index của nó rồi mới hợp (Task M3-48: không
-- cộng sổ, không quét vận đơn của mọi mục). Phần còn mở chỉ xét số dư của vận đơn đã có lần trả (Task 613), đọc ở bảng
-- riêng cash.cod_open_remainders (Task 627: index một phần trên cod_open_holdings để PostgreSQL có lúc chọn quét cả bảng
-- số dư): mọi kế hoạch đều không duyệt vận đơn hãng giữ tiền mà chưa trả lần nào.
-- Chỉ mục của người bán @seller_id (ADR-29): dòng bảng kê theo tài khoản hãng của bảng kê (cả dòng ngoài hệ thống, không
-- vận đơn; câu con theo khóa chính), mục khác theo người bán của vận đơn.
-- Lọc (Task 636): @kind (một trong ba loại) và @carrier_key (hãng của bảng kê hay của vận đơn) nằm TRONG từng nhánh,
-- trước LIMIT của nhánh, để trang đủ mục và con trỏ đúng; NULL = không lọc.
-- Cột không có ở một loại mục: mã rỗng (uuid toàn 0), số 0, chuỗi rỗng (bên đọc bỏ qua).
SELECT kind, item_id, coalesce(statement_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS statement_id,
       coalesce(line_no, 0)::int AS line_no, shipment_id, order_id, coalesce(order_code, '')::text AS order_code,
       coalesce(carrier_key, '')::text AS carrier_key,
       coalesce(tracking_code, '')::text AS tracking_code, coalesce(cod_amount, 0)::bigint AS cod_amount,
       expected_amount, diff_amount, coalesce(match_status, '')::text AS match_status
FROM ((SELECT 'statement_line'::text AS kind, l.id AS item_id, l.statement_id::uuid AS statement_id,
             l.line_no::int AS line_no, l.shipment_id AS shipment_id, o.id AS order_id, o.code::text AS order_code,
             st.carrier_key::text AS carrier_key,
             l.tracking_code::text AS tracking_code, l.cod_amount::bigint AS cod_amount,
             l.expected_amount AS expected_amount, l.diff_amount AS diff_amount, l.match_status::text AS match_status
      FROM cash.cod_statement_lines l
      JOIN cash.cod_statements st ON st.id = l.statement_id AND st.status = 'confirmed'
      LEFT JOIN fulfillment.shipments_v s ON s.id = l.shipment_id
      LEFT JOIN ord.orders_v o ON o.id = s.order_id
      WHERE l.match_status IN ('duplicate', 'external', 'amount_mismatch')
        AND (SELECT a.seller_id FROM fulfillment.carrier_accounts_v a WHERE a.id = st.carrier_account_id) = @seller_id
        AND (s.order_id IS NULL OR ord.order_visible(s.order_id))
        AND (l.match_status <> 'amount_mismatch'
          OR EXISTS (SELECT 1 FROM cash.cod_open_holdings h WHERE h.shipment_id = l.shipment_id))
        AND (sqlc.narg(kind)::text IS NULL OR sqlc.narg(kind)::text = 'statement_line')
        AND (sqlc.narg(carrier_key)::text IS NULL OR st.carrier_key = sqlc.narg(carrier_key)::text)
        AND (sqlc.narg(before_id)::uuid IS NULL OR l.id < sqlc.narg(before_id)::uuid)
      ORDER BY l.id DESC
      LIMIT @lim)
      UNION ALL
      (SELECT 'open_remainder', b.shipment_id, NULL, NULL, b.shipment_id, o.id, o.code, s.carrier_key, s.tracking_code,
             s.cod_amount,
             b.carrier_holding, -b.carrier_holding, NULL
      FROM cash.cod_open_remainders b
      JOIN fulfillment.shipments_v s ON s.id = b.shipment_id
      LEFT JOIN ord.orders_v o ON o.id = s.order_id
      WHERE s.seller_id = @seller_id
        AND ord.order_visible(s.order_id)
        AND EXISTS (SELECT 1
                    FROM cash.cod_transfers t
                    WHERE t.shipment_id = b.shipment_id
                      AND t.kind = 'remitted'
                      AND NOT EXISTS (SELECT 1 FROM cash.cod_transfers r WHERE r.reverses_transfer_id = t.id))
        AND NOT EXISTS (SELECT 1
                        FROM cash.cod_statement_lines ml
                        JOIN cash.cod_statements mst ON mst.id = ml.statement_id AND mst.status = 'confirmed'
                        WHERE ml.shipment_id = b.shipment_id
                          AND ml.match_status = 'amount_mismatch')
        AND (sqlc.narg(kind)::text IS NULL OR sqlc.narg(kind)::text = 'open_remainder')
        AND (sqlc.narg(carrier_key)::text IS NULL OR s.carrier_key = sqlc.narg(carrier_key)::text)
        AND (sqlc.narg(before_id)::uuid IS NULL OR b.shipment_id < sqlc.narg(before_id)::uuid)
      ORDER BY b.shipment_id DESC
      LIMIT @lim)
      UNION ALL
      (SELECT 'remitted_then_returned', f.id, NULL, NULL, f.shipment_id, o.id, o.code, s.carrier_key, s.tracking_code,
             s.cod_amount, NULL,
             NULL, NULL
      FROM cash.reconcile_findings f
      JOIN fulfillment.shipments_v s ON s.id = f.shipment_id
      LEFT JOIN ord.orders_v o ON o.id = s.order_id
      WHERE f.kind = 'remitted_then_returned'
        AND s.seller_id = @seller_id
        AND ord.order_visible(s.order_id)
        AND (sqlc.narg(kind)::text IS NULL OR sqlc.narg(kind)::text = 'remitted_then_returned')
        AND (sqlc.narg(carrier_key)::text IS NULL OR s.carrier_key = sqlc.narg(carrier_key)::text)
        AND (sqlc.narg(before_id)::uuid IS NULL OR f.id < sqlc.narg(before_id)::uuid)
      ORDER BY f.id DESC
      LIMIT @lim)) d
ORDER BY item_id DESC
LIMIT @lim;

-- name: ListOverdue :many
-- Vận đơn delivered trước cutoff (now − CODOverdueDays) còn carrier_holding > 0 (hãng chưa trả tiền), theo mã vận đơn
-- tăng dần; trang sau bắt đầu sau mã vận đơn cuối. Đi từ cash.cod_open_holdings (chỉ vận đơn còn số dư, Task M3-48)
-- thay vì cộng sổ của mọi vận đơn đã giao. Chỉ vận đơn của người bán @seller_id (ADR-29).
SELECT s.id, s.order_id, o.code AS order_code, s.carrier_key, s.tracking_code, s.delivered_at::timestamptz AS delivered_at,
       b.carrier_holding
FROM cash.cod_open_holdings b
JOIN fulfillment.shipments_v s ON s.id = b.shipment_id
JOIN ord.orders_v o ON o.id = s.order_id
WHERE b.carrier_holding > 0
  AND s.seller_id = @seller_id
  AND ord.order_visible(s.order_id)
  AND s.status = 'delivered'
  AND s.delivered_at < @cutoff::timestamptz
  AND (sqlc.narg(carrier_key)::text IS NULL OR s.carrier_key = sqlc.narg(carrier_key)::text)
  AND (sqlc.narg(after_id)::uuid IS NULL OR b.shipment_id > sqlc.narg(after_id)::uuid)
ORDER BY b.shipment_id
LIMIT @lim;

-- name: DiscrepancySummary :many
-- Tổng của TOÀN BỘ "Lệch đối soát" theo (loại, hãng), cùng tập mục với ListDiscrepancies (Task 636): số mục, tiền thiếu
-- (số dư hãng giữ > 0 của vận đơn còn mở) và tiền dư (< 0, trị tuyệt đối), mỗi vận đơn tính tiền một lần (dòng
-- amount_mismatch của nhiều bảng kê cùng một vận đơn chỉ tính một lần). Mục không có tiền (trùng, ngoài hệ thống, tiền về
-- rồi hoàn): chỉ số mục. Chỉ mục của người bán @seller_id. Sắp theo loại rồi hãng.
WITH lines AS (
    SELECT l.id, l.shipment_id, l.match_status, st.carrier_key::text AS carrier_key
    FROM cash.cod_statement_lines l
    JOIN cash.cod_statements st ON st.id = l.statement_id AND st.status = 'confirmed'
    LEFT JOIN fulfillment.shipments_v s ON s.id = l.shipment_id
    WHERE l.match_status IN ('duplicate', 'external', 'amount_mismatch')
      AND (SELECT a.seller_id FROM fulfillment.carrier_accounts_v a WHERE a.id = st.carrier_account_id) = @seller_id
      AND (s.order_id IS NULL OR ord.order_visible(s.order_id))
      AND (l.match_status <> 'amount_mismatch'
        OR EXISTS (SELECT 1 FROM cash.cod_open_holdings h WHERE h.shipment_id = l.shipment_id))
), line_money AS (
    SELECT DISTINCT ON (ln.shipment_id) ln.carrier_key, h.carrier_holding
    FROM lines ln
    JOIN cash.cod_open_holdings h ON h.shipment_id = ln.shipment_id
    WHERE ln.match_status = 'amount_mismatch'
    ORDER BY ln.shipment_id, ln.id
)
SELECT 'statement_line'::text AS kind, c.carrier_key::text AS carrier_key, c.items::bigint AS items,
       coalesce(m.short_amount, 0)::bigint AS short_amount, coalesce(m.over_amount, 0)::bigint AS over_amount
FROM (SELECT carrier_key, count(*) AS items FROM lines GROUP BY carrier_key) c
LEFT JOIN (SELECT carrier_key,
                  sum(carrier_holding) FILTER (WHERE carrier_holding > 0) AS short_amount,
                  -sum(carrier_holding) FILTER (WHERE carrier_holding < 0) AS over_amount
           FROM line_money GROUP BY carrier_key) m ON m.carrier_key = c.carrier_key
UNION ALL
SELECT 'open_remainder', s.carrier_key::text, count(*)::bigint,
       coalesce(sum(b.carrier_holding) FILTER (WHERE b.carrier_holding > 0), 0)::bigint,
       coalesce(-sum(b.carrier_holding) FILTER (WHERE b.carrier_holding < 0), 0)::bigint
FROM cash.cod_open_remainders b
JOIN fulfillment.shipments_v s ON s.id = b.shipment_id
WHERE s.seller_id = @seller_id
  AND ord.order_visible(s.order_id)
  AND EXISTS (SELECT 1
              FROM cash.cod_transfers t
              WHERE t.shipment_id = b.shipment_id
                AND t.kind = 'remitted'
                AND NOT EXISTS (SELECT 1 FROM cash.cod_transfers r WHERE r.reverses_transfer_id = t.id))
  AND NOT EXISTS (SELECT 1
                  FROM cash.cod_statement_lines ml
                  JOIN cash.cod_statements mst ON mst.id = ml.statement_id AND mst.status = 'confirmed'
                  WHERE ml.shipment_id = b.shipment_id
                    AND ml.match_status = 'amount_mismatch')
GROUP BY s.carrier_key
UNION ALL
SELECT 'remitted_then_returned', s.carrier_key::text, count(*)::bigint, 0::bigint, 0::bigint
FROM cash.reconcile_findings f
JOIN fulfillment.shipments_v s ON s.id = f.shipment_id
WHERE f.kind = 'remitted_then_returned'
  AND s.seller_id = @seller_id
  AND ord.order_visible(s.order_id)
GROUP BY s.carrier_key
ORDER BY 1, 2;

-- name: OverdueSummary :many
-- Tổng tiền hãng đang giữ theo hãng của mọi vận đơn quá hạn (cùng tập với ListOverdue, không phân trang; Task 636).
SELECT s.carrier_key::text AS carrier_key, count(*)::bigint AS shipments,
       coalesce(sum(b.carrier_holding), 0)::bigint AS carrier_holding
FROM cash.cod_open_holdings b
JOIN fulfillment.shipments_v s ON s.id = b.shipment_id
JOIN ord.orders_v o ON o.id = s.order_id
WHERE b.carrier_holding > 0
  AND s.seller_id = @seller_id
  AND ord.order_visible(s.order_id)
  AND s.status = 'delivered'
  AND s.delivered_at < @cutoff::timestamptz
GROUP BY s.carrier_key
ORDER BY s.carrier_key;
