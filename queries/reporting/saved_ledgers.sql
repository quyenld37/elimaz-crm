-- Sổ kế toán đã lưu (docs/plan/ke-toan.md việc 3). Chạy trong tenancy.WithTenant (RLS của saved_ledgers). Bảng chỉ ghi
-- thêm: không có câu sửa, xóa.

-- name: InsertSavedLedger :one
-- Chèn một sổ, trả mã và tên người lưu (identity.users_v) để trả lời ngay không phải đọc lại các dòng.
WITH ins AS (
    INSERT INTO reporting.saved_ledgers (tenant_id, seller_id, ledger, period_from, period_to, channels, vat_rate, pit_rate,
                                         industry, row_count, total_amount, total_vat, total_pit, result, full_scope,
                                         page_ids, saved_by, saved_at)
    VALUES (@tenant_id, @seller_id, @ledger, @period_from, @period_to, @channels, @vat_rate, @pit_rate, @industry,
            @row_count, @total_amount, @total_vat, @total_pit, @result, @full_scope, @page_ids, @saved_by, @saved_at)
    RETURNING id, saved_by
)
SELECT ins.id, coalesce(u.display_name, '')::text AS saved_by_name
FROM ins
LEFT JOIN identity.users_v AS u ON u.id = ins.saved_by;

-- name: ListSavedLedgers :many
-- Sổ đã lưu mà người xem mở được, mới nhất trước (chỉ mục saved_ledgers_recent): mọi sổ khi người xem thấy được mọi Page
-- (@see_all); không thì chỉ sổ theo Page do chính mình lưu mà các Page lúc lưu còn nằm trong @viewer_pages. Không kèm các dòng.
SELECT l.id, l.ledger, l.period_from, l.period_to, l.channels, l.vat_rate, l.pit_rate, l.industry, l.row_count,
       l.total_amount, l.total_vat, l.total_pit, l.full_scope, l.saved_by, l.saved_at,
       coalesce(u.display_name, '')::text AS saved_by_name
FROM reporting.saved_ledgers AS l
LEFT JOIN identity.users_v AS u ON u.id = l.saved_by
WHERE (@see_all::boolean OR (l.saved_by = @viewer AND NOT l.full_scope AND l.page_ids <@ @viewer_pages::uuid[]))
ORDER BY l.saved_at DESC, l.id DESC
LIMIT @lim;

-- name: GetSavedLedger :one
-- Một sổ đã lưu kèm các dòng; cùng luật xem với ListSavedLedgers.
SELECT l.id, l.ledger, l.period_from, l.period_to, l.channels, l.vat_rate, l.pit_rate, l.industry, l.row_count,
       l.total_amount, l.total_vat, l.total_pit, l.full_scope, l.saved_by, l.saved_at,
       coalesce(u.display_name, '')::text AS saved_by_name, l.result
FROM reporting.saved_ledgers AS l
LEFT JOIN identity.users_v AS u ON u.id = l.saved_by
WHERE l.id = @id AND (@see_all::boolean OR (l.saved_by = @viewer AND NOT l.full_scope AND l.page_ids <@ @viewer_pages::uuid[]));
