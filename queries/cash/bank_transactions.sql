-- Giao dịch ngân hàng báo có (TT-5, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Chạy trong tenancy.WithTenant
-- (RLS của cash.bank_transactions).

-- name: InsertBankTransaction :one
-- Ghi giao dịch trước khi quyết (tạm là "không khớp"); đã có cùng tài khoản, cùng mã của nhà cung cấp → 0 dòng.
INSERT INTO cash.bank_transactions (tenant_id, account_id, provider, provider_txn_id, amount, occurred_at, content,
                                    payer_account, payer_name, bank_ref, provider_code, state, review_reason, source,
                                    created_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @account_id, @provider, @provider_txn_id, @amount,
        @occurred_at, @content, @payer_account, @payer_name, @bank_ref, @provider_code, 'review', 'unmatched', @source,
        @created_at)
ON CONFLICT (tenant_id, account_id, provider_txn_id) DO NOTHING
RETURNING id;

-- name: BankTransactionByProviderID :one
SELECT *
FROM cash.bank_transactions
WHERE account_id = @account_id AND provider_txn_id = @provider_txn_id;

-- name: LockBankTxnMatch :exec
-- Khóa tư vấn theo (tài khoản nhận, số tiền) đến hết transaction (ADR-46 mục advisory): webhook và lần hỏi lại của cùng một
-- khoản tiền mang hai mã khác nhau, phải lần lượt đi qua bước ghép mã. Lấy trước mọi khóa dòng.
SELECT pg_advisory_xact_lock(hashtextextended(
    'cash.bank_txn:' || sqlc.arg(account_id)::uuid::text || ':' || sqlc.arg(amount)::bigint::text, 0));

-- name: KnownBankTransaction :one
-- Dòng đã mang mã này: ghi theo chính mã đó, hoặc đã ghép với nó (mã của đường kia, TT-6).
SELECT *
FROM cash.bank_transactions
WHERE account_id = @account_id AND (provider_txn_id = @txn_id::text OR twin_txn_id = @txn_id::text)
ORDER BY id
LIMIT 1;

-- name: TwinCandidate :one
-- Dòng cùng khoản tiền do đường kia ghi trước (đọc, không khóa; bên gọi đang giữ khóa tư vấn LockBankTxnMatch): cùng tài khoản,
-- cùng số tiền, chưa ghép mã nào; cùng mã tham chiếu ngân hàng (so sau khi bỏ dấu cách hai đầu, không phân biệt hoa thường; bên
-- gọi chuẩn hóa bank_ref) và giờ trong khoảng [from_at, to_at], hoặc đúng giờ occurred_at và đúng nội dung (kể cả khi hai mã
-- tham chiếu khác nhau). Nhiều dòng khớp: ưu tiên dòng cùng mã tham chiếu, rồi dòng cũ nhất. Index bank_transactions_match.
SELECT b.id, b.provider_txn_id, b.state, b.review_reason, b.payment_id
FROM cash.bank_transactions AS b
WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
  AND (b.source = 'webhook') <> (@from_webhook::boolean)
  AND ((@bank_ref::text <> '' AND upper(btrim(b.bank_ref)) = @bank_ref::text
        AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz)
    OR (b.occurred_at = @occurred_at::timestamptz AND b.content = @content::text))
ORDER BY (@bank_ref::text <> '' AND upper(btrim(b.bank_ref)) = @bank_ref::text) DESC, b.occurred_at, b.id
LIMIT 1;

-- name: SetBankTransactionTwin :one
-- Ghi mã của đường kia vào dòng id (TwinCandidate); dòng đã có mã ghép → 0 dòng.
UPDATE cash.bank_transactions
SET twin_txn_id = @twin_txn_id::text
WHERE id = @id AND twin_txn_id IS NULL
RETURNING *;

-- name: PossibleBankTransactionTwin :one
-- Còn dòng do đường kia ghi, chưa ghép mã nào, cùng tài khoản, cùng số tiền, giờ trong [from_at, to_at], mang cùng mã chuyển
-- khoản hay cùng nội dung, mà TwinCandidate không ghép được? Có: chưa chứng minh được đây là khoản tiền khác, nên giao dịch
-- đang ghi không được tự vào đơn (possible_duplicate). Hướng an toàn cho tiền: thà giữ lại một khoản thật còn hơn ghi một
-- khoản hai lần. Dòng bị giữ được ghi tiền khi đường kia báo đúng giao dịch đó với một mã riêng (Ingest, matchTwin).
SELECT EXISTS (
    SELECT 1
    FROM cash.bank_transactions AS b
    WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
      AND (b.source = 'webhook') <> (@from_webhook::boolean)
      AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz
      AND (b.transfer_code = sqlc.narg(transfer_code)::text OR b.content = @content::text)
) AS found;

-- name: SetBankTransactionVerdict :one
-- Kết quả quyết của giao dịch. Vừa chèn trong cùng transaction thì không tăng version (chưa ai thấy bản trước); dòng đã có
-- người thấy (dòng bị giữ vì nghi trùng nay được ghi tiền) thì bump = true, để lệnh xử lý tay đang mở nhận 409.
UPDATE cash.bank_transactions
SET transfer_code = sqlc.narg(transfer_code)::text,
    attempt_id    = sqlc.narg(attempt_id)::uuid,
    order_id      = sqlc.narg(order_id)::uuid,
    payment_id    = sqlc.narg(payment_id)::uuid,
    state         = @state,
    review_reason = sqlc.narg(review_reason)::text,
    version       = version + CASE WHEN @bump::boolean THEN 1 ELSE 0 END
WHERE id = @id
RETURNING *;

-- ---- Xử lý tay ở tab Cần xử lý (TT-7). Thứ tự khóa: LockBankTxnMatch, đơn (ADR-46 nhóm 7), lượt, rồi mới tới dòng giao dịch.

-- name: GetBankTransaction :one
SELECT *
FROM cash.bank_transactions
WHERE id = @id;

-- name: LockBankTransaction :one
-- Khóa dòng giao dịch id; bên gọi đã giữ khóa tư vấn LockBankTxnMatch và khóa đơn (nếu có).
SELECT *
FROM cash.bank_transactions
WHERE id = @id
FOR UPDATE;

-- name: ResolveBankTransaction :one
-- Đóng dòng đang ở Cần xử lý (đã khóa, đã kiểm version).
UPDATE cash.bank_transactions
SET state        = 'resolved',
    resolution   = @resolution,
    resolved_by  = @resolved_by::uuid,
    resolved_at  = @now::timestamptz,
    resolve_note = @note,
    version      = version + 1
WHERE id = @id AND state = 'review'
RETURNING *;

-- name: CloseUnderpaidOfOrder :many
-- Mọi dòng chuyển thiếu còn ở Cần xử lý của đơn order_id (bên gọi đang giữ khóa đơn, ADR-46 nhóm 7) tự đóng với resolution,
-- không có người đóng (hệ thống): paid_later khi đơn vừa đủ tiền, to_cod khi đơn vừa gửi hãng (phần còn lại đã là thu hộ).
-- Dòng có mã trong refunded (RefundedTxnsOfOrder: tiền của nó đã hoàn hết cho khách) đóng với refunded, không vào Đã thanh
-- toán. version tăng để lệnh xử lý tay đang mở nhận 409. Index bank_transactions_order.
UPDATE cash.bank_transactions
SET state       = 'resolved',
    resolution  = CASE WHEN id = ANY (@refunded::uuid[]) THEN 'refunded' ELSE @resolution::text END,
    resolved_at = @now::timestamptz,
    version     = version + 1
WHERE order_id = @order_id::uuid AND state = 'review' AND review_reason = 'underpaid'
RETURNING id, resolution::text AS resolution;

-- name: OpenRefundTxnsOfOrder :many
-- Dòng còn ở Cần xử lý của đơn order_id (bên gọi đang giữ khóa đơn, ADR-46 nhóm 7) mà việc còn lại là hoàn tiền khách: chuyển thừa,
-- đơn đã gửi hãng, đơn đã hủy; chuyển thiếu cũng vậy khi đơn đã hủy. Index bank_transactions_order.
SELECT id, review_reason::text AS review_reason
FROM cash.bank_transactions
WHERE order_id = @order_id::uuid AND state = 'review'
  AND review_reason IN ('overpaid', 'order_shipped', 'order_cancelled', 'underpaid')
ORDER BY id;

-- name: ShippedMoneyOfOrder :one
-- Tổng tiền đã về lúc đơn order_id ở hãng (mọi dòng order_shipped của đơn, đã đóng hay chưa).
SELECT coalesce(sum(amount), 0)::bigint AS total
FROM cash.bank_transactions
WHERE order_id = @order_id::uuid AND review_reason = 'order_shipped';

-- name: AutoCloseBankTransaction :exec
-- Dòng id còn ở Cần xử lý (bên gọi đang giữ khóa đơn của nó) tự đóng với resolution, không có người đóng (hệ thống). version
-- tăng để lệnh xử lý tay đang mở nhận 409.
UPDATE cash.bank_transactions
SET state       = 'resolved',
    resolution  = @resolution::text,
    resolved_at = @now::timestamptz,
    version     = version + 1
WHERE id = @id AND state = 'review';

-- name: RefundedTxnsOfOrder :many
-- Giao dịch của đơn order_id mà tiền của nó đã được hoàn hết cho khách qua khoản hoàn do hủy, rồi đơn được mở lại (ADR-51):
-- đơn mở lại không nhận tiền đó (ReopenOrder đẩy tổng phiếu đã trừ chi hoàn). Xét theo thứ tự ghi phiếu (mã uuidv7): tổng chi
-- hoàn của khoản order_cancel ghi sau phiếu thu của giao dịch phải đủ cho mọi phiếu thu của đơn ghi từ phiếu đó tới lần chi
-- cuối. Tiền về sau lần chi cuối, chi hoàn dở, khoản hoàn chưa chi: không tính (tiền còn trong đơn, hoặc không chắc). Bên gọi
-- chỉ dùng khi đơn đang không hủy.
SELECT b.id
FROM cash.bank_transactions AS b
JOIN cash.refund_obligations AS ob
     ON ob.order_id = b.order_id AND ob.source = 'order_cancel' AND ob.reopened_at IS NOT NULL
CROSS JOIN LATERAL (SELECT coalesce(-sum(p.amount), 0)::bigint AS paid
                    FROM cash.payments AS p
                    WHERE p.order_id = b.order_id AND p.refund_obligation_id = ob.id AND p.id > b.payment_id) AS spent
WHERE b.order_id = @order_id::uuid
  AND b.payment_id IS NOT NULL
  AND spent.paid > 0
  AND spent.paid >= (SELECT coalesce(sum(r.amount), 0)
                     FROM cash.payments AS r
                     WHERE r.order_id = b.order_id AND r.amount > 0 AND r.method <> 'exchange_credit' AND r.id >= b.payment_id
                       AND EXISTS (SELECT 1 FROM cash.payments AS x
                                   WHERE x.order_id = b.order_id AND x.refund_obligation_id = ob.id AND x.id > r.id));

-- name: SetBankTransactionOrder :one
-- Gắn dòng không khớp vào đơn sau khi đã ghi phiếu thu (đã khóa, đã kiểm version). state resolved thì resolution là attached;
-- còn lệch thì ở lại Cần xử lý với lý do mới.
UPDATE cash.bank_transactions
SET order_id      = @order_id::uuid,
    payment_id    = @payment_id::uuid,
    attempt_id    = sqlc.narg(attempt_id)::uuid,
    state         = @state,
    review_reason = @review_reason,
    resolution    = sqlc.narg(resolution)::text,
    resolved_by   = sqlc.narg(resolved_by)::uuid,
    resolved_at   = sqlc.narg(resolved_at)::timestamptz,
    version       = version + 1
WHERE id = @id AND state = 'review'
RETURNING *;

-- name: OrderRefundState :one
-- Khoản phải hoàn của đơn: còn khoản đang mở không, và có khoản đã trả xong sau mốc since không (khoản hoàn của chính lần
-- tiền về này đã được ghi trả trước khi nhân viên bấm Hoàn tiền khách).
SELECT count(*) FILTER (WHERE status = 'open') > 0                                    AS has_open,
       count(*) FILTER (WHERE status = 'paid' AND updated_at >= @since::timestamptz) > 0 AS paid_since
FROM cash.refund_obligations
WHERE order_id = @order_id;

-- name: ListBankTxnRows :many
-- Dòng của màn Xác nhận thanh toán: giao dịch tiền vào và lượt đang chờ khách chuyển (kind attempt, state waiting). tab: all |
-- waiting | paid | review; paid là tiền đã nằm trong đơn (chuyển thừa mà chỉ hoàn phần thừa cũng vậy). refund_remaining: dòng còn
-- ở Cần xử lý vì chuyển thừa, chuyển thiếu, đơn đã hủy, đã gửi hãng: số tiền của đơn còn phải hoàn khách. Mới nhất trước theo (at, id); trang sau: dòng đứng sau (before_at,
-- before_id). only_id: chỉ đọc một dòng (câu trả lời của lệnh ghi). Đơn ngoài phạm vi xem của người gọi thì không có dòng
-- (ord.order_visible, PQ-5); dòng chưa có đơn nhưng mã chuyển khoản tra ra lượt của một đơn (nghi trùng, đang giữ) thì xét
-- theo đơn đó (scope_order_id). Dòng thật sự không dẫn tới đơn nào thì ai có quyền cũng thấy. Tên người xác nhận do lớp HTTP tra.
WITH rows AS (
    SELECT b.id, b.occurred_at AS at, b.amount, 'txn'::text AS kind, b.state, COALESCE(b.review_reason, '')::text AS review_reason,
           COALESCE(b.resolution, '')::text AS resolution, b.order_id, b.provider_txn_id, b.content, b.payer_account,
           b.payer_name, COALESCE(b.transfer_code, '')::text AS transfer_code, b.resolved_by, b.version,
           COALESCE(a.amount, 0)::bigint AS expected, 'epoch'::timestamptz AS expires_at,
           COALESCE(b.order_id, (SELECT x.order_id FROM cash.payment_attempts AS x
                                 WHERE x.transfer_code = b.transfer_code)) AS scope_order_id
    FROM cash.bank_transactions AS b
    LEFT JOIN cash.payment_attempts AS a ON a.id = b.attempt_id
    WHERE @tab::text <> 'waiting'
      AND (@tab::text <> 'review' OR b.state = 'review')
      AND (@tab::text <> 'paid' OR b.state = 'matched'
           OR (b.state = 'resolved' AND (b.resolution IN ('attached', 'order_restored', 'to_cod', 'acknowledged', 'paid_later',
                                                                    'excess_refunded', 'excess_not_due')
                                                OR (b.resolution = 'refund_opened' AND b.review_reason = 'overpaid'))))
    UNION ALL
    SELECT p.id, p.created_at AS at, p.amount, 'attempt'::text AS kind, 'waiting'::text AS state, ''::text AS review_reason,
           ''::text AS resolution, p.order_id, ''::text AS provider_txn_id, ''::text AS content, ''::text AS payer_account,
           ''::text AS payer_name, p.transfer_code, NULL::uuid AS resolved_by, p.version, p.amount AS expected, p.expires_at,
           p.order_id AS scope_order_id
    FROM cash.payment_attempts AS p
    WHERE p.status = 'pending' AND @tab::text IN ('all', 'waiting')
)
SELECT r.id, r.at, r.amount, r.kind, r.state, r.review_reason, r.resolution, r.order_id, r.provider_txn_id, r.content,
       r.payer_account, r.payer_name, r.transfer_code, r.resolved_by, r.version, r.expected, r.expires_at,
       COALESCE(o.code, '')::text AS order_code, COALESCE(o.status, '')::text AS order_status,
       CASE WHEN r.state = 'review' AND r.review_reason IN ('overpaid', 'underpaid', 'order_cancelled', 'order_shipped')
            THEN (SELECT COALESCE(sum(ob.amount - ob.paid_amount), 0)
                  FROM cash.refund_obligations AS ob
                  WHERE ob.order_id = r.order_id AND ob.status = 'open'
                    AND (ob.source IN ('order_excess', 'order_cancel')
                         OR (r.review_reason <> 'overpaid' AND ob.source IN ('partial_delivery', 'customer_return'))))
            ELSE 0 END::bigint AS refund_remaining
FROM rows AS r
LEFT JOIN ord.orders_v AS o ON o.id = r.order_id
WHERE (r.scope_order_id IS NULL OR ord.order_visible(r.scope_order_id))
  AND (sqlc.narg(only_id)::uuid IS NULL OR r.id = sqlc.narg(only_id)::uuid)
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR r.at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR r.at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(amount_from)::bigint IS NULL OR r.amount >= sqlc.narg(amount_from)::bigint)
  AND (sqlc.narg(amount_to)::bigint IS NULL OR r.amount <= sqlc.narg(amount_to)::bigint)
  AND (@q::text = '' OR strpos(lower(r.provider_txn_id), lower(@q::text)) > 0
       OR strpos(lower(r.content), lower(@q::text)) > 0 OR strpos(lower(r.transfer_code), lower(@q::text)) > 0)
  AND (@order_code::text = '' OR strpos(lower(COALESCE(o.code, '')), lower(@order_code::text)) > 0)
  AND (@account::text = '' OR strpos(r.payer_account, @account::text) > 0)
  AND (sqlc.narg(before_at)::timestamptz IS NULL
       OR (r.at, r.id) < (sqlc.narg(before_at)::timestamptz, sqlc.narg(before_id)::uuid))
ORDER BY r.at DESC, r.id DESC
LIMIT @lim;

-- name: CountBankTxnRows :one
-- Số dòng của bốn tab theo cùng bộ lọc với ListBankTxnRows (không tab, không trang).
WITH rows AS (
    SELECT b.id, b.occurred_at AS at, b.amount, b.state, COALESCE(b.resolution, '')::text AS resolution,
           COALESCE(b.review_reason, '')::text AS review_reason, b.order_id,
           b.provider_txn_id, b.content, b.payer_account, COALESCE(b.transfer_code, '')::text AS transfer_code,
           COALESCE(b.order_id, (SELECT x.order_id FROM cash.payment_attempts AS x
                                 WHERE x.transfer_code = b.transfer_code)) AS scope_order_id
    FROM cash.bank_transactions AS b
    UNION ALL
    SELECT p.id, p.created_at AS at, p.amount, 'waiting'::text AS state, ''::text AS resolution, ''::text AS review_reason,
           p.order_id,
           ''::text AS provider_txn_id, ''::text AS content, ''::text AS payer_account, p.transfer_code,
           p.order_id AS scope_order_id
    FROM cash.payment_attempts AS p
    WHERE p.status = 'pending'
)
SELECT count(*)                                    AS total,
       count(*) FILTER (WHERE r.state = 'waiting') AS waiting,
       count(*) FILTER (WHERE r.state = 'matched' OR (r.state = 'resolved'
                              AND (r.resolution IN ('attached', 'order_restored', 'to_cod', 'acknowledged', 'paid_later',
                                                    'excess_refunded', 'excess_not_due')
                                   OR (r.resolution = 'refund_opened' AND r.review_reason = 'overpaid')))) AS paid,
       count(*) FILTER (WHERE r.state = 'review')  AS review
FROM rows AS r
LEFT JOIN ord.orders_v AS o ON o.id = r.order_id
WHERE (r.scope_order_id IS NULL OR ord.order_visible(r.scope_order_id))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR r.at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR r.at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(amount_from)::bigint IS NULL OR r.amount >= sqlc.narg(amount_from)::bigint)
  AND (sqlc.narg(amount_to)::bigint IS NULL OR r.amount <= sqlc.narg(amount_to)::bigint)
  AND (@q::text = '' OR strpos(lower(r.provider_txn_id), lower(@q::text)) > 0
       OR strpos(lower(r.content), lower(@q::text)) > 0 OR strpos(lower(r.transfer_code), lower(@q::text)) > 0)
  AND (@order_code::text = '' OR strpos(lower(COALESCE(o.code, '')), lower(@order_code::text)) > 0)
  AND (@account::text = '' OR strpos(r.payer_account, @account::text) > 0);

-- name: PaymentConnection :one
-- Tình trạng nối với nhà cung cấp cho băng đầu màn Xác nhận thanh toán: tài khoản đang dùng mất kết nối lâu nhất (lost_since,
-- do lịch cash.check_providers và nút Kiểm tra kết nối ghi) từ lúc nào, mã kết quả lần kiểm gần nhất của nó, và lúc ghi giao
-- dịch gần nhất (epoch: không có). Không trả số tài khoản, khóa.
SELECT COALESCE((SELECT a.lost_since FROM cash.payment_provider_accounts AS a
                 WHERE a.status = 'active' AND a.lost_since IS NOT NULL
                 ORDER BY a.lost_since, a.id LIMIT 1), 'epoch')::timestamptz                AS since,
       COALESCE((SELECT a.last_check_result FROM cash.payment_provider_accounts AS a
                 WHERE a.status = 'active' AND a.lost_since IS NOT NULL
                 ORDER BY a.lost_since, a.id LIMIT 1), '')::text                             AS result,
       COALESCE((SELECT max(created_at) FROM cash.bank_transactions), 'epoch')::timestamptz AS last_txn_at;

-- name: BankTxnVisibleToCaller :one
-- Giao dịch @id có trong giới hạn xem đơn của người gọi không: xét đơn của dòng, dòng chưa có đơn thì xét đơn của lượt mang
-- mã chuyển khoản của dòng (cùng luật với ListBankTxnRows). Không dẫn tới đơn nào → thấy.
SELECT COALESCE(NOT EXISTS (
    SELECT 1
    FROM cash.bank_transactions AS b
    LEFT JOIN cash.payment_attempts AS x ON x.transfer_code = b.transfer_code
    WHERE b.id = @id
      AND COALESCE(b.order_id, x.order_id) IS NOT NULL
      AND NOT COALESCE(ord.order_visible(COALESCE(b.order_id, x.order_id)), false)
), false)::boolean AS visible;

-- name: OrderVisibleToCaller :one
-- Đơn @order_id có trong giới hạn xem đơn của người gọi không (ord.order_visible, PQ-5): gắn tay giao dịch chỉ vào đơn nhìn thấy.
SELECT coalesce(ord.order_visible(@order_id::uuid), false)::boolean AS visible;
