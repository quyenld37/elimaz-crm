-- Hóa đơn nháp (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-3). Chạy trong tenancy.WithTenant (RLS của
-- invoice.*). Thứ tự khóa: ADR-46 nhóm 12e, invoice.invoices → invoice_lines → invoice_events → order_buyers. Đơn đọc
-- qua order.Get, không câu nào ở đây chạm bảng đơn; danh sách, số đếm lọc phạm vi xem đơn bằng ord.order_visible (PQ-5).

-- name: LockOrderInvoice :exec
-- Khóa tư vấn theo đơn, lấy trước mọi khóa dòng của nhóm 12e: lập hóa đơn của đơn (consumer, tạo tay) và lưu thông tin
-- xuất hóa đơn của đơn chạy lần lượt, nên nháp không mang người mua cũ.
SELECT pg_advisory_xact_lock(hashtextextended('invoice.order:' || current_setting('app.tenant_id') || ':'
                                              || (@order_id::uuid)::text, 0));

-- name: InsertInvoice :one
-- Chèn hóa đơn bán của một đơn. Đơn đã có hóa đơn (trùng ref hoặc trùng đơn, kể cả máy khác vừa chèn song song) thì
-- không chèn và trả 0 dòng.
INSERT INTO invoice.invoices (tenant_id, entity_id, ref, order_id, order_code, channel, status, reason,
                              error_text, buyer_name, buyer_phone, buyer_address, buyer_tax_code, pay_method, total,
                              sold_at)
VALUES (@tenant_id, @entity_id, @ref, @order_id, @order_code, @channel, @status, @reason,
        @error_text, @buyer_name, @buyer_phone, @buyer_address, @buyer_tax_code, @pay_method, @total,
        @sold_at)
ON CONFLICT DO NOTHING
RETURNING id;

-- name: SaleInvoiceOfOrder :one
-- Hóa đơn bán của đơn (mỗi đơn tối đa một).
SELECT id, status
FROM invoice.invoices
WHERE order_id = @order_id AND kind = 'sale';

-- name: LockSaleInvoiceOfOrder :one
-- Khóa hóa đơn bán của đơn trước khi ghi thông tin người mua của đơn.
SELECT id, ref, order_id, kind, status
FROM invoice.invoices
WHERE order_id = @order_id AND kind = 'sale'
FOR UPDATE;

-- name: LockInvoices :many
-- Khóa các hóa đơn được chọn theo mã tăng dần (ADR-46: trong một bảng theo khóa chính).
SELECT id, ref, order_id, kind, status
FROM invoice.invoices
WHERE id = ANY (@ids::uuid[])
ORDER BY id
FOR UPDATE;

-- name: UpdateRebuiltInvoice :exec
-- Ghi kết quả dựng lại (bên gọi đã khóa dòng và thấy hóa đơn chưa gửi hãng).
UPDATE invoice.invoices
SET status = @status, reason = @reason, error_text = @error_text, buyer_name = @buyer_name,
    buyer_phone = @buyer_phone, buyer_address = @buyer_address, buyer_tax_code = @buyer_tax_code,
    pay_method = @pay_method, total = @total, sold_at = @sold_at, channel = @channel,
    version = version + 1, updated_at = now()
WHERE id = @id AND status IN ('todo', 'draft', 'skipped');

-- name: DeleteInvoiceLines :exec
DELETE FROM invoice.invoice_lines
WHERE invoice_id = ANY (@invoice_ids::uuid[]);

-- name: DeleteInvoiceEvents :exec
DELETE FROM invoice.invoice_events
WHERE invoice_id = ANY (@invoice_ids::uuid[]);

-- name: DeleteInvoices :execrows
-- Xóa hóa đơn nháp, cần xử lý (bên gọi đã khóa dòng, đã xóa dòng hàng và lịch sử).
DELETE FROM invoice.invoices
WHERE id = ANY (@ids::uuid[]) AND status IN ('todo', 'draft');

-- name: InsertInvoiceLines :exec
-- Chèn các dòng đã dựng của một hóa đơn; variant_ids, order_item_ids là uuid toàn số 0 ở dòng phí vận chuyển, chiết
-- khấu (lưu NULL).
INSERT INTO invoice.invoice_lines (tenant_id, invoice_id, line_no, kind, variant_id, code, name, unit, qty,
                                   unit_price, amount, order_item_id)
SELECT @tenant_id::uuid, @invoice_id::uuid, unnest(@line_nos::int[]), unnest(@kinds::text[]),
       NULLIF(unnest(@variant_ids::uuid[]), '00000000-0000-0000-0000-000000000000'::uuid), unnest(@codes::text[]),
       unnest(@names::text[]), unnest(@units::text[]), unnest(@qtys::int[]), unnest(@unit_prices::bigint[]),
       unnest(@amounts::bigint[]),
       NULLIF(unnest(@order_item_ids::uuid[]), '00000000-0000-0000-0000-000000000000'::uuid);

-- name: InsertInvoiceEvent :exec
INSERT INTO invoice.invoice_events (tenant_id, invoice_id, kind, by)
VALUES (@tenant_id, @invoice_id, @kind, sqlc.narg(by));

-- name: ListInvoices :many
-- Hóa đơn mới trước (id là uuidv7); cursor là mã hóa đơn cuối của trang trước. Ô lọc NULL hay rỗng: không lọc. ref,
-- number đã thoát % và _, khớp theo tiền tố. Ngày là khoảng [từ, tới). ids khác NULL: chỉ các hóa đơn đó (chi tiết,
-- đọc lại sau khi ghi). Số, mã tham chiếu hóa đơn gốc của hóa đơn điều chỉnh lấy từ chính bảng này.
SELECT i.id, i.ref, i.order_id, i.order_code, i.channel, i.kind, i.status, i.action, i.reason, i.error_text,
       i.buyer_name, i.buyer_phone, i.buyer_address, i.buyer_tax_code, i.pay_method, i.total, i.sold_at, i.number,
       i.tax_auth_code, i.issued_at, i.version, i.created_at, i.updated_at, i.entity_id,
       coalesce(o.ref, '') AS origin_ref, coalesce(o.number, '') AS origin_number
FROM invoice.invoices AS i
LEFT JOIN invoice.invoices AS o ON o.id = i.origin_id
WHERE ord.order_visible(i.order_id)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR i.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (sqlc.narg(order_id)::uuid IS NULL OR i.order_id = sqlc.narg(order_id)::uuid)
  AND (@status::text = '' OR i.status = @status::text)
  AND (@ref::text = '' OR i.ref LIKE @ref::text || '%' ESCAPE '\')
  AND (@number::text = '' OR i.number LIKE @number::text || '%' ESCAPE '\')
  AND (@action::text = '' OR i.action = @action::text)
  AND (sqlc.narg(reasons)::text[] IS NULL OR i.reason = ANY (sqlc.narg(reasons)::text[]))
  AND (sqlc.narg(sold_from)::timestamptz IS NULL OR i.sold_at >= sqlc.narg(sold_from)::timestamptz)
  AND (sqlc.narg(sold_to)::timestamptz IS NULL OR i.sold_at < sqlc.narg(sold_to)::timestamptz)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR i.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR i.created_at < sqlc.narg(created_to)::timestamptz)
  AND (sqlc.narg(issued_from)::timestamptz IS NULL OR i.issued_at >= sqlc.narg(issued_from)::timestamptz)
  AND (sqlc.narg(issued_to)::timestamptz IS NULL OR i.issued_at < sqlc.narg(issued_to)::timestamptz)
  AND (sqlc.narg(cursor)::uuid IS NULL OR i.id < sqlc.narg(cursor)::uuid)
ORDER BY i.id DESC
LIMIT @lim::int;

-- name: CountInvoices :one
-- Số hóa đơn theo trạng thái, cho số trên tab.
SELECT count(*) FILTER (WHERE i.status = 'todo') AS todo, count(*) FILTER (WHERE i.status = 'draft') AS draft,
       count(*) FILTER (WHERE i.status = 'issuing') AS issuing, count(*) FILTER (WHERE i.status = 'issued') AS issued,
       count(*) FILTER (WHERE i.status = 'skipped') AS skipped
FROM invoice.invoices AS i
WHERE ord.order_visible(i.order_id);

-- name: ListInvoiceLines :many
SELECT invoice_id, line_no, kind, variant_id, code, name, unit, qty, unit_price, amount, order_item_id
FROM invoice.invoice_lines
WHERE invoice_id = ANY (@invoice_ids::uuid[])
ORDER BY invoice_id, line_no;

-- name: ListInvoiceEvents :many
-- Lịch sử của một hóa đơn, cũ trước, kèm tên người làm (rỗng: máy tự làm hoặc người đã mất).
SELECT e.at, e.kind, e.by, coalesce(u.display_name, '') AS by_name
FROM invoice.invoice_events AS e
LEFT JOIN identity.users_v AS u ON u.id = e.by
WHERE e.invoice_id = @invoice_id
ORDER BY e.id;

-- name: InvoiceOrders :many
-- Đơn của các hóa đơn, để cổng giới hạn xem đơn xét (không lọc phạm vi: chính cổng đang hỏi).
SELECT DISTINCT order_id
FROM invoice.invoices
WHERE id = ANY (@ids::uuid[]);

-- name: DraftVariants :many
-- Điều hàm dựng hóa đơn cần biết về các sản phẩm (màu, size) của đơn: tên xuất hóa đơn đang ghép (tên đã tắt thì coi
-- như chưa ghép), tên và mã mẫu, đơn vị tính, giá nhập, có kho nào đang tồn âm. Đọc catalog, tồn qua view đã công bố.
SELECT v.variant_id, v.product_name, v.product_code, v.unit, coalesce(v.cost_price, 0)::bigint AS cost_price,
       coalesce(n.name, '') AS invoice_name,
       EXISTS (SELECT 1 FROM inventory.stock_available_v AS s
               WHERE s.variant_id = v.variant_id AND s.seller_id = v.seller_id AND s.on_hand < 0)::bool AS negative_stock
FROM catalog.variants_v AS v
LEFT JOIN invoice.variant_names AS m ON m.variant_id = v.variant_id
LEFT JOIN invoice.names AS n ON n.id = m.name_id AND n.active
WHERE v.seller_id = @seller_id AND v.variant_id = ANY (@variant_ids::uuid[]);

-- name: GetOrderBuyer :one
SELECT wants_invoice, kind, name, tax_code, address, receiver, phone, email
FROM invoice.order_buyers
WHERE order_id = @order_id;

-- name: UpsertOrderBuyer :exec
INSERT INTO invoice.order_buyers (tenant_id, order_id, wants_invoice, kind, name, tax_code, address, receiver, phone,
                                  email, updated_by)
VALUES (@tenant_id, @order_id, @wants_invoice, @kind, @name, @tax_code, @address, @receiver, @phone,
        @email, sqlc.narg(updated_by))
ON CONFLICT (tenant_id, order_id)
DO UPDATE SET wants_invoice = excluded.wants_invoice, kind = excluded.kind, name = excluded.name,
              tax_code = excluded.tax_code, address = excluded.address, receiver = excluded.receiver,
              phone = excluded.phone, email = excluded.email, updated_by = excluded.updated_by, updated_at = now();

-- Phát hành (PR HD-4). Mọi câu đổi trạng thái có điều kiện trạng thái (và lần phát hành): lệnh cũ, lệnh chạy lại không
-- đổi được hóa đơn đã sang bước khác.

-- name: StartIssue :one
-- Nháp → Đang phát hành, lần phát hành + 1 (bên gọi đã khóa dòng). 0 dòng: hóa đơn không còn là nháp.
UPDATE invoice.invoices
SET status = 'issuing', action = CASE WHEN kind = 'adjust' THEN 'adjust' ELSE 'issue' END, error_text = '',
    issue_attempt = issue_attempt + 1, version = version + 1, updated_at = now()
WHERE id = @id AND status = 'draft'
RETURNING issue_attempt;

-- name: HasIssuingInvoices :one
-- Shop còn hóa đơn Đang phát hành (kể cả lần phát hành chưa rõ kết quả): chưa được đổi tài khoản hãng.
SELECT EXISTS (SELECT 1 FROM invoice.invoices WHERE status = 'issuing');

-- name: IssueTarget :one
-- Hóa đơn cho lệnh gửi hãng, hỏi hãng (không lọc phạm vi xem: lệnh nền). origin_ref là mã tham chiếu hóa đơn gốc của
-- hóa đơn điều chỉnh.
SELECT i.id, i.ref, i.kind, i.status, i.issue_attempt, i.buyer_name, i.buyer_phone, i.buyer_address, i.buyer_tax_code,
       i.pay_method, i.total, i.sold_at, i.error_text, coalesce(o.ref, '') AS origin_ref
FROM invoice.invoices AS i
LEFT JOIN invoice.invoices AS o ON o.id = i.origin_id
WHERE i.id = @id;

-- name: SettleIssue :execrows
-- Kết thúc (hoặc ghi chú) lần phát hành @attempt của hóa đơn còn Đang phát hành: về draft (chưa gửi được), về todo (hãng
-- từ chối), hoặc giữ issuing kèm câu "chưa rõ kết quả". 0 dòng: hóa đơn đã sang bước khác, không đổi gì.
UPDATE invoice.invoices
SET status = @status,
    action = CASE WHEN kind = 'adjust' THEN 'adjust' WHEN @status::text = 'issuing' THEN 'issue' ELSE 'draft' END,
    error_text = @error_text, version = version + 1, updated_at = now()
WHERE id = @id AND status = 'issuing' AND issue_attempt = @attempt;

-- name: MarkInvoiceIssued :execrows
-- Hãng đã cấp số: Nháp hoặc Đang phát hành → Đã phát hành. tax_auth_code rỗng: chưa có mã cơ quan thuế (hỏi lại sau).
-- 0 dòng: hóa đơn đã phát hành từ trước hoặc không còn.
UPDATE invoice.invoices
SET status = 'issued', action = CASE WHEN kind = 'adjust' THEN 'adjust' ELSE 'issue' END, number = @number,
    tax_auth_code = NULLIF(@tax_auth_code::text, ''), issued_at = @issued_at, error_text = '',
    version = version + 1, updated_at = now()
WHERE id = @id AND status IN ('draft', 'issuing');

-- name: SetInvoiceTaxAuthCode :execrows
-- Điền mã cơ quan thuế cho hóa đơn đã phát hành chưa có mã.
UPDATE invoice.invoices
SET tax_auth_code = @tax_auth_code, version = version + 1, updated_at = now()
WHERE id = @id AND status = 'issued' AND tax_auth_code IS NULL AND @tax_auth_code::text <> '';

-- name: PollInvoices :many
-- Hóa đơn cần hỏi lại hãng: Đang phát hành mà không đổi gì từ trước @stuck_before, và Đã phát hành chưa có mã cơ quan
-- thuế. Chưa từng được chọn hoặc được chọn lâu nhất đi trước; câu này ghi luôn mốc đã chọn (polled_at) nên lượt sau tới
-- phần còn lại. Dòng đang bị khóa thì bỏ qua lượt này (không chờ, không khóa ngược thứ tự mã).
WITH picked AS MATERIALIZED (
    SELECT p.id
    FROM invoice.invoices AS p
    WHERE (p.status = 'issuing' AND p.updated_at < @stuck_before)
       OR (p.status = 'issued' AND p.tax_auth_code IS NULL)
    ORDER BY p.polled_at NULLS FIRST, p.updated_at, p.id
    LIMIT @lim::int
    FOR UPDATE SKIP LOCKED
)
UPDATE invoice.invoices AS i
SET polled_at = now()
FROM picked
WHERE i.id = picked.id
RETURNING i.id;

-- Hóa đơn điều chỉnh (PR HD-5). Mọi đường lập, dựng lại hóa đơn điều chỉnh giữ khóa theo đơn (LockOrderInvoice) rồi khóa
-- dòng hóa đơn gốc FOR UPDATE trước khi đọc các hóa đơn điều chỉnh đã có: hai phiếu trả về cùng lúc xếp hàng ở đó, nên
-- số thứ tự DC không trùng và tổng điều chỉnh không vượt hóa đơn gốc.

-- name: LockAdjustOrigin :one
-- Khóa hóa đơn bán của đơn trước khi lập hóa đơn điều chỉnh hoặc đổi, xóa nháp theo phiếu trả.
SELECT id, status, total, (tax_auth_code IS NOT NULL)::bool AS has_tax_code
FROM invoice.invoices
WHERE order_id = @order_id AND kind = 'sale'
FOR UPDATE;

-- name: AdjustOrigins :many
-- Hóa đơn gốc của các hóa đơn điều chỉnh trong ids (origin_id không đổi sau khi chèn): lệnh Tạo lại khóa chúng cùng
-- lượt, theo mã tăng dần.
SELECT DISTINCT origin_id::uuid AS origin_id
FROM invoice.invoices
WHERE id = ANY (@ids::uuid[]) AND origin_id IS NOT NULL;

-- name: AdjustFacts :one
-- Hóa đơn điều chỉnh và hóa đơn gốc của nó, cho lệnh Tạo lại (bên gọi đã khóa cả hai dòng).
SELECT a.status, a.return_id, a.order_id, o.id AS origin_id, o.status AS origin_status, o.total AS origin_total,
       (o.tax_auth_code IS NOT NULL)::bool AS origin_has_tax_code
FROM invoice.invoices AS a
JOIN invoice.invoices AS o ON o.id = a.origin_id
WHERE a.id = @id AND a.kind = 'adjust';

-- name: PriorAdjustLines :many
-- Dòng của các hóa đơn điều chỉnh khác (trừ @except_id) của hóa đơn gốc, mọi trạng thái trừ Không xuất hóa đơn: phần đã
-- giảm trên từng dòng của hóa đơn gốc. Bên gọi đã khóa hóa đơn gốc.
SELECT l.line_no, l.qty, l.amount
FROM invoice.invoice_lines AS l
JOIN invoice.invoices AS a ON a.id = l.invoice_id
WHERE a.origin_id = @origin_id::uuid AND a.status <> 'skipped' AND a.id <> @except_id::uuid;

-- name: ReturnAdjust :one
-- Hóa đơn điều chỉnh đã lập cho phiếu trả (mỗi phiếu tối đa một).
SELECT id
FROM invoice.invoices
WHERE return_id = @return_id::uuid;

-- name: LockPendingAdjusts :many
-- Khóa các hóa đơn điều chỉnh chưa gửi hãng của các hóa đơn gốc, theo mã tăng dần. reversal_only: chỉ hóa đơn lập lúc
-- đơn bị lùi Thành công (chưa gắn phiếu trả).
SELECT id, status
FROM invoice.invoices
WHERE origin_id = ANY (@origin_ids::uuid[]) AND status IN ('todo', 'draft', 'skipped')
  AND (NOT @reversal_only::bool OR return_id IS NULL)
ORDER BY id
FOR UPDATE;

-- name: DeleteAdjustInvoices :exec
-- Xóa hóa đơn điều chỉnh chưa gửi hãng (bên gọi đã khóa dòng, đã xóa dòng hàng và lịch sử).
DELETE FROM invoice.invoices
WHERE id = ANY (@ids::uuid[]) AND kind = 'adjust' AND status IN ('todo', 'draft', 'skipped');

-- name: InsertAdjustInvoice :one
-- Chèn hóa đơn điều chỉnh của hóa đơn gốc (đã khóa): số thứ tự kế tiếp, mã tham chiếu <mã gốc>-DC<số>, người mua, hình
-- thức thanh toán, ngày bán chép từ hóa đơn gốc. Phiếu trả đã có hóa đơn điều chỉnh (sự kiện tới lần hai) thì không
-- chèn và trả 0 dòng.
INSERT INTO invoice.invoices (tenant_id, entity_id, ref, order_id, order_code, channel, kind, origin_id, seq, return_id,
                              status, action, reason, error_text, buyer_name, buyer_phone, buyer_address,
                              buyer_tax_code, pay_method, total, sold_at)
SELECT o.tenant_id, o.entity_id, o.ref || '-DC' || n.seq, o.order_id, o.order_code, o.channel, 'adjust', o.id, n.seq,
       sqlc.narg(return_id)::uuid, @status, 'adjust', @reason, @error_text, o.buyer_name, o.buyer_phone,
       o.buyer_address, o.buyer_tax_code, o.pay_method, @total, o.sold_at
FROM invoice.invoices AS o
CROSS JOIN LATERAL (SELECT coalesce(max(a.seq), 0) + 1 AS seq
                    FROM invoice.invoices AS a
                    WHERE a.origin_id = o.id) AS n
WHERE o.id = @origin_id::uuid AND o.kind = 'sale'
ON CONFLICT DO NOTHING
RETURNING id;

-- name: UpdateAdjustInvoice :exec
-- Ghi kết quả dựng lại hóa đơn điều chỉnh chưa gửi hãng (bên gọi đã khóa dòng); return_id khác NULL: gắn phiếu trả.
UPDATE invoice.invoices
SET status = @status, reason = @reason, error_text = @error_text, total = @total,
    return_id = coalesce(sqlc.narg(return_id)::uuid, return_id), version = version + 1, updated_at = now()
WHERE id = @id AND kind = 'adjust' AND status IN ('todo', 'draft', 'skipped');

-- name: PromoteAdjusts :exec
-- Hóa đơn gốc vừa phát hành hoặc vừa có mã cơ quan thuế: các hóa đơn điều chỉnh của nó đang chờ (lập lúc hóa đơn gốc
-- còn Đang phát hành, hoặc chờ mã cơ quan thuế) sang nháp; hóa đơn gốc chưa có mã thì sang chờ mã. Khóa theo mã tăng dần.
WITH waiting AS MATERIALIZED (
    SELECT a.id
    FROM invoice.invoices AS a
    WHERE a.origin_id = @origin_id::uuid AND a.status = 'todo' AND a.return_id IS NOT NULL
      AND (a.reason = 'noTaxCode' OR a.error_text = @waiting_text::text)
    ORDER BY a.id
    FOR UPDATE
)
UPDATE invoice.invoices AS i
SET status = CASE WHEN o.tax_auth_code IS NULL THEN 'todo' ELSE 'draft' END,
    reason = CASE WHEN o.tax_auth_code IS NULL THEN 'noTaxCode' ELSE '' END,
    error_text = CASE WHEN o.tax_auth_code IS NULL THEN @no_tax_text::text ELSE '' END,
    version = i.version + 1, updated_at = now()
FROM waiting, invoice.invoices AS o
WHERE i.id = waiting.id AND o.id = @origin_id::uuid AND o.status = 'issued';

-- name: BlockSaleWithAdjusts :execrows
-- Hóa đơn bán vừa về nháp sau một lần phát hành không xong mà trong lúc đó đã có hóa đơn điều chỉnh chờ (hàng trả, đơn
-- lùi trạng thái): đưa về Cần xử lý, để không phát hành lại nội dung cũ trước khi Tạo lại.
UPDATE invoice.invoices AS i
SET status = 'todo', error_text = @error_text, version = i.version + 1, updated_at = now()
WHERE i.id = @id AND i.kind = 'sale' AND i.status = 'draft'
  AND EXISTS (SELECT 1 FROM invoice.invoices AS a WHERE a.origin_id = i.id AND a.status IN ('todo', 'draft'));
