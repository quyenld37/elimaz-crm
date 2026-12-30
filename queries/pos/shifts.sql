-- Sổ ca bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-2). Chạy trong tenancy.WithTenant (RLS của pos.*).

-- name: OpenShift :one
-- Mở ca. Đang có ca mở (index shifts_one_open), kể cả máy khác vừa mở song song, thì không chèn và trả 0 dòng.
WITH ins AS (
    INSERT INTO pos.shifts (tenant_id, opened_at, opened_by, opening_cash)
    VALUES (@tenant_id, @opened_at, @opened_by, @opening_cash)
    ON CONFLICT (tenant_id) WHERE closed_at IS NULL DO NOTHING
    RETURNING id, opened_at, opened_by, opening_cash
)
SELECT ins.id, ins.opened_at, ins.opening_cash, coalesce(u.display_name, '')::text AS opened_by_name
FROM ins
LEFT JOIN identity.users_v AS u ON u.id = ins.opened_by;

-- name: GetOpenShift :one
-- Ca đang mở của cửa hàng; có @id thì phải đúng ca đó.
SELECT s.id, s.opened_at, s.opening_cash, coalesce(u.display_name, '')::text AS opened_by_name
FROM pos.shifts AS s
LEFT JOIN identity.users_v AS u ON u.id = s.opened_by
WHERE s.closed_at IS NULL AND (sqlc.narg('id')::uuid IS NULL OR s.id = sqlc.narg('id')::uuid);

-- name: LockShift :one
-- Khóa dòng ca (ADR-46 nhóm 4a): lệnh ghi nào của quầy cũng gọi trước mọi khóa khác.
SELECT s.id, s.opened_at, s.opening_cash, s.closed_at, coalesce(u.display_name, '')::text AS opened_by_name
FROM pos.shifts AS s
LEFT JOIN identity.users_v AS u ON u.id = s.opened_by
WHERE s.id = @id
FOR UPDATE OF s;

-- name: LockOpenShift :one
-- Khóa ca đang mở của cửa hàng (lệnh bán không nêu ca). Ca vừa kết song song thì trả 0 dòng.
SELECT s.id, s.opened_at, s.opening_cash, coalesce(u.display_name, '')::text AS opened_by_name
FROM pos.shifts AS s
LEFT JOIN identity.users_v AS u ON u.id = s.opened_by
WHERE s.closed_at IS NULL
FOR UPDATE OF s;

-- name: ShiftTotals :one
-- Các khoản của một ca, tính lúc đọc. Doanh thu của một hóa đơn là tiền mặt + chuyển khoản + tiền trừ từ phiếu trả.
-- Tiền trừ từ phiếu trả tính là thu theo hình thức của phiếu đó, còn phiếu tính đủ vào tiền trả hàng: đổi hàng chỉ làm tiền
-- trong ca đổi đúng phần chênh.
WITH sales AS (
    SELECT s.cash + s.bank_transfer + s.return_credit AS total,
           s.cash + CASE WHEN c.method = 'cash' THEN s.return_credit ELSE 0 END AS cash,
           s.bank_transfer + CASE WHEN c.method = 'bank_transfer' THEN s.return_credit ELSE 0 END AS bank
    FROM pos.sales AS s
    LEFT JOIN pos.returns AS c ON c.credit_used_by = s.order_id
    WHERE s.shift_id = @shift_id
), refunds AS (
    SELECT CASE WHEN r.method = 'cash' THEN r.refund_amount ELSE 0 END AS cash,
           CASE WHEN r.method = 'bank_transfer' THEN r.refund_amount ELSE 0 END AS bank
    FROM pos.returns AS r
    WHERE r.shift_id = @shift_id
)
SELECT (SELECT count(*) FROM sales)::bigint AS sale_count,
       (SELECT coalesce(sum(sales.total), 0) FROM sales)::bigint AS revenue,
       (SELECT coalesce(sum(sales.cash), 0) FROM sales)::bigint AS cash_sales,
       (SELECT coalesce(sum(sales.bank), 0) FROM sales)::bigint AS bank_sales,
       (SELECT coalesce(sum(refunds.cash), 0) FROM refunds)::bigint AS cash_refunds,
       (SELECT coalesce(sum(refunds.bank), 0) FROM refunds)::bigint AS bank_refunds,
       (SELECT coalesce(sum(e.amount), 0) FROM pos.shift_expenses AS e WHERE e.shift_id = @shift_id)::bigint AS expenses;

-- name: InsertExpense :one
WITH ins AS (
    INSERT INTO pos.shift_expenses (tenant_id, shift_id, spent_at, spent_by, amount, reason)
    VALUES (@tenant_id, @shift_id, @spent_at, @spent_by, @amount, @reason)
    RETURNING id, spent_at, spent_by, amount, reason
)
SELECT ins.id, ins.spent_at, ins.amount, ins.reason, coalesce(u.display_name, '')::text AS spent_by_name
FROM ins
LEFT JOIN identity.users_v AS u ON u.id = ins.spent_by;

-- name: ListExpenses :many
SELECT e.id, e.spent_at, e.amount, e.reason, coalesce(u.display_name, '')::text AS spent_by_name
FROM pos.shift_expenses AS e
LEFT JOIN identity.users_v AS u ON u.id = e.spent_by
WHERE e.shift_id = @shift_id
ORDER BY e.spent_at, e.id;

-- name: CloseShift :execrows
UPDATE pos.shifts
SET closed_at = @closed_at::timestamptz, closed_by = @closed_by::uuid, counted_cash = @counted_cash::bigint,
    close_note = @close_note::text, sale_count = @sale_count::bigint, revenue = @revenue::bigint,
    cash_sales = @cash_sales::bigint, bank_sales = @bank_sales::bigint, cash_refunds = @cash_refunds::bigint,
    bank_refunds = @bank_refunds::bigint, expenses = @expenses::bigint
WHERE id = @id AND closed_at IS NULL;

-- name: ListClosedShifts :many
-- Các ca đã kết trong [@closed_from, @closed_until), mới nhất trước (index shifts_closed_recent), sau con trỏ
-- (@after_at, @after_id).
SELECT s.id, s.opened_at, s.closed_at, s.opening_cash, s.counted_cash, s.close_note, s.sale_count, s.revenue, s.cash_sales,
       s.bank_sales, s.cash_refunds, s.bank_refunds, s.expenses, coalesce(u.display_name, '')::text AS opened_by_name
FROM pos.shifts AS s
LEFT JOIN identity.users_v AS u ON u.id = s.opened_by
WHERE s.closed_at IS NOT NULL
  AND (sqlc.narg('closed_from')::timestamptz IS NULL OR s.closed_at >= sqlc.narg('closed_from')::timestamptz)
  AND (sqlc.narg('closed_until')::timestamptz IS NULL OR s.closed_at < sqlc.narg('closed_until')::timestamptz)
  AND (sqlc.narg('after_at')::timestamptz IS NULL
       OR (s.closed_at, s.id) < (sqlc.narg('after_at')::timestamptz, sqlc.narg('after_id')::uuid))
ORDER BY s.closed_at DESC, s.id DESC
LIMIT @lim;

-- name: SummarizeClosedShifts :one
-- Tổng của mọi ca khớp bộ lọc, không theo trang. variance cùng công thức với pos.Totals.ClosingCash.
SELECT count(*)::bigint AS shift_count,
       coalesce(sum(s.sale_count), 0)::bigint AS sale_count,
       coalesce(sum(s.revenue), 0)::bigint AS revenue,
       coalesce(sum(s.cash_sales), 0)::bigint AS cash_sales,
       coalesce(sum(s.bank_sales), 0)::bigint AS bank_sales,
       coalesce(sum(s.cash_refunds), 0)::bigint AS cash_refunds,
       coalesce(sum(s.bank_refunds), 0)::bigint AS bank_refunds,
       coalesce(sum(s.expenses), 0)::bigint AS expenses,
       coalesce(sum(s.counted_cash - (s.opening_cash + s.cash_sales - s.cash_refunds - s.expenses)), 0)::bigint AS variance
FROM pos.shifts AS s
WHERE s.closed_at IS NOT NULL
  AND (sqlc.narg('closed_from')::timestamptz IS NULL OR s.closed_at >= sqlc.narg('closed_from')::timestamptz)
  AND (sqlc.narg('closed_until')::timestamptz IS NULL OR s.closed_at < sqlc.narg('closed_until')::timestamptz);
