-- CTV, mã, điều khoản, hồ sơ nhận tiền (Task 288–290). Chạy trong tenancy.WithTenant. Thứ tự khóa: ADR-46 nhóm 12.

-- name: LockActivation :exec
-- Khóa tư vấn theo tenant: duyệt, kích hoạt lại chạy lần lượt nên giới hạn số CTV của giai đoạn thử luôn đúng.
SELECT pg_advisory_xact_lock(hashtextextended('affiliate.activation:' || current_setting('app.tenant_id'), 0));

-- name: CountActive :one
SELECT count(*)::int FROM affiliate.affiliates WHERE status = 'active';

-- name: InsertAffiliate :one
INSERT INTO affiliate.affiliates (tenant_id, web_account_id, customer_id, full_name, phone, email, tier, channels,
                                  applied_via, created_at, updated_at)
VALUES (current_setting('app.tenant_id')::uuid, sqlc.narg(web_account_id)::text, sqlc.narg(customer_id)::uuid,
        @full_name, @phone, @email, @tier, @channels, @applied_via, @now, @now)
RETURNING *;

-- name: GetAffiliate :one
SELECT * FROM affiliate.affiliates WHERE id = @id;

-- name: GetAffiliateByWebAccount :one
-- Bỏ hồ sơ đã xóa: tài khoản đăng ký lại có hồ sơ mới.
SELECT * FROM affiliate.affiliates WHERE web_account_id = @web_account_id::text AND erased_at IS NULL;

-- name: LockAffiliate :one
SELECT * FROM affiliate.affiliates WHERE id = @id FOR UPDATE;

-- name: LockAffiliates :many
SELECT id FROM affiliate.affiliates WHERE id = ANY (@ids::uuid[]) ORDER BY id FOR UPDATE;

-- name: UpdateAffiliate :one
-- Ghi lại mọi trường sửa được của CTV đã khóa bằng LockAffiliate.
UPDATE affiliate.affiliates
SET code                 = sqlc.narg(code)::text,
    web_account_id       = sqlc.narg(web_account_id)::text,
    full_name            = @full_name,
    phone                = @phone,
    email                = @email,
    tier                 = @tier,
    channels             = @channels,
    status               = @status,
    status_reason        = @status_reason,
    terms_version_id     = sqlc.narg(terms_version_id)::uuid,
    terms_accepted_at    = sqlc.narg(terms_accepted_at)::timestamptz,
    identity_method      = sqlc.narg(identity_method)::text,
    identity_note        = @identity_note,
    identity_verified_at = sqlc.narg(identity_verified_at)::timestamptz,
    identity_verified_by = sqlc.narg(identity_verified_by)::uuid,
    approved_at          = sqlc.narg(approved_at)::timestamptz,
    approved_by          = sqlc.narg(approved_by)::uuid,
    erased_at            = sqlc.narg(erased_at)::timestamptz,
    updated_at           = @now,
    version              = version + 1
WHERE id = @id
RETURNING *;

-- name: ListAffiliates :many
-- Mới nhất trước; tìm theo mã hoặc họ tên (không theo SĐT); erased: chỉ hồ sơ đã xóa, không thì chỉ hồ sơ chưa xóa.
-- Điều kiện lọc phải khớp CountAffiliates. Kèm số dư chờ duyệt (không gồm đơn máy đang giữ), được duyệt.
SELECT sqlc.embed(a),
       (p.affiliate_id IS NOT NULL)::bool AS has_profile,
       (p.verified_at IS NOT NULL)::bool  AS profile_verified,
       (b.pending - h.amount)::bigint     AS pending,
       b.approved::bigint                 AS approved,
       r.orders::int                      AS orders_recent,
       r.delivered::bigint                AS delivered_recent
FROM affiliate.affiliates AS a
LEFT JOIN affiliate.affiliate_payout_profiles AS p ON p.tenant_id = a.tenant_id AND p.affiliate_id = a.id
CROSS JOIN LATERAL (
    SELECT coalesce(sum(e.amount) FILTER (WHERE e.account = 'pending'), 0)  AS pending,
           coalesce(sum(e.amount) FILTER (WHERE e.account = 'approved'), 0) AS approved
    FROM affiliate.affiliate_ledger_entries AS e
    WHERE e.tenant_id = a.tenant_id AND e.affiliate_id = a.id
) AS b
CROSS JOIN LATERAL (
    SELECT coalesce(sum(c.amount - c.reversed_amount), 0) AS amount
    FROM affiliate.commissions AS c
    JOIN affiliate.affiliate_attributions AS t ON t.tenant_id = c.tenant_id AND t.id = c.attribution_id
    WHERE c.tenant_id = a.tenant_id AND c.affiliate_id = a.id AND c.status = 'pending' AND t.review_status = 'held'
) AS h
CROSS JOIN LATERAL (
    -- Đơn được ghi nhận từ @since (không tính bị từ chối) và tiền tính hoa hồng của món đã giao xong trong các đơn đó.
    SELECT count(*) AS orders,
           coalesce(sum((SELECT coalesce(sum(c.eligible_amount), 0) FROM affiliate.commissions AS c
                         WHERE c.tenant_id = t.tenant_id AND c.attribution_id = t.id
                           AND c.status IN ('pending', 'approved', 'paid'))), 0) AS delivered
    FROM affiliate.affiliate_attributions AS t
    WHERE t.tenant_id = a.tenant_id AND t.affiliate_id = a.id AND t.review_status <> 'rejected'
      AND t.attributed_at >= @since::timestamptz
) AS r
WHERE (sqlc.narg(status)::text IS NULL OR a.status = sqlc.narg(status)::text)
  AND (a.erased_at IS NOT NULL) = @erased::bool
  AND (sqlc.narg(tier)::text IS NULL OR a.tier = sqlc.narg(tier)::text)
  AND (@search::text = '' OR a.full_name ILIKE '%' || @search::text || '%' OR a.code ILIKE '%' || @search::text || '%')
  AND (sqlc.narg(before)::uuid IS NULL OR a.id < sqlc.narg(before)::uuid)
ORDER BY a.id DESC
LIMIT @lim::int;

-- name: AffiliateListSummary :one
-- Ô số đầu màn Danh sách CTV: tổng chờ chi (số dư được duyệt, bỏ hồ sơ đã xóa), số CTV đủ ngưỡng, CTV có đơn từ @since, doanh thu đã giao
-- (tiền tính hoa hồng của món giao xong) của đơn ghi nhận trong tháng này và tháng trước.
WITH b AS (
    SELECT e.affiliate_id, sum(e.amount) AS approved
    FROM affiliate.affiliate_ledger_entries AS e
    JOIN affiliate.affiliates AS a ON a.tenant_id = e.tenant_id AND a.id = e.affiliate_id AND a.erased_at IS NULL
    WHERE e.account = 'approved' GROUP BY e.affiliate_id
), d AS (
    SELECT t.attributed_at, t.affiliate_id, coalesce(sum(c.eligible_amount), 0) AS delivered
    FROM affiliate.affiliate_attributions AS t
    LEFT JOIN affiliate.commissions AS c ON c.tenant_id = t.tenant_id AND c.attribution_id = t.id
        AND c.status IN ('pending', 'approved', 'paid')
    WHERE t.review_status <> 'rejected' AND t.attributed_at >= @prev_month_start::timestamptz
    GROUP BY t.id, t.attributed_at, t.affiliate_id
)
SELECT coalesce((SELECT sum(approved) FROM b), 0)::bigint                                   AS approved_total,
       (SELECT count(*) FROM b WHERE approved >= @threshold::bigint AND approved > 0)::int AS ready_count,
       (SELECT count(DISTINCT affiliate_id) FROM d WHERE attributed_at >= @since::timestamptz)::int AS active_recent,
       coalesce((SELECT sum(delivered) FROM d WHERE attributed_at >= @month_start::timestamptz), 0)::bigint AS month_delivered,
       coalesce((SELECT sum(delivered) FROM d WHERE attributed_at < @month_start::timestamptz), 0)::bigint  AS prev_month_delivered;

-- name: CountAffiliates :many
-- Số CTV theo trạng thái, cùng điều kiện lọc với ListAffiliates (trừ trạng thái).
SELECT a.status, count(*)::int AS n FROM affiliate.affiliates AS a
WHERE (a.erased_at IS NOT NULL) = @erased::bool
  AND (sqlc.narg(tier)::text IS NULL OR a.tier = sqlc.narg(tier)::text)
  AND (@search::text = '' OR a.full_name ILIKE '%' || @search::text || '%' OR a.code ILIKE '%' || @search::text || '%')
GROUP BY a.status;

-- name: PhoneOwner :one
-- Hồ sơ chưa xóa đang giữ SĐT, khác hồ sơ @self.
SELECT id FROM affiliate.affiliates WHERE phone = @phone AND erased_at IS NULL AND id <> @self::uuid;

-- name: FindCustomerByPhone :one
-- Hồ sơ khách giữ danh tính SĐT (để so địa chỉ, tự mua).
SELECT customer_id FROM customer.customer_identities_v WHERE kind = 'phone' AND value = @phone ORDER BY id LIMIT 1;

-- name: InsertCode :execrows
INSERT INTO affiliate.affiliate_codes (tenant_id, code, affiliate_id, active_from)
VALUES (current_setting('app.tenant_id')::uuid, @code, @affiliate_id, @now)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- name: RetireCode :exec
UPDATE affiliate.affiliate_codes SET retired_at = @now WHERE affiliate_id = @affiliate_id AND retired_at IS NULL;

-- name: ByCode :one
-- CTV giữ mã hiện hành này, kể cả đang tạm dừng (EarnsAt xét theo lúc đặt đơn).
SELECT a.* FROM affiliate.affiliates AS a WHERE a.code = @code::text;

-- name: ActiveByCode :one
-- CTV đang hoạt động giữ mã hiện hành này.
SELECT a.* FROM affiliate.affiliates AS a WHERE a.code = @code::text AND a.status = 'active';

-- name: EarnsAt :one
-- CTV nhận được đơn khách đặt lúc at: chưa đóng, và lúc đó không bị tạm dừng.
SELECT EXISTS (
    SELECT 1 FROM affiliate.affiliates AS a
    WHERE a.id = @id AND a.status IN ('active', 'suspended')
      AND NOT EXISTS (SELECT 1 FROM affiliate.affiliate_suspensions AS s
                      WHERE s.affiliate_id = a.id AND s.started_at <= @at::timestamptz
                        AND (s.ended_at IS NULL OR s.ended_at > @at::timestamptz)));

-- name: StartSuspension :exec
INSERT INTO affiliate.affiliate_suspensions (tenant_id, affiliate_id, started_at)
VALUES (current_setting('app.tenant_id')::uuid, @affiliate_id, @now);

-- name: EndSuspension :exec
UPDATE affiliate.affiliate_suspensions SET ended_at = @now::timestamptz
WHERE affiliate_id = @affiliate_id AND ended_at IS NULL;

-- name: InsertTerms :one
INSERT INTO affiliate.terms_versions (tenant_id, version, title, body, created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @version, @title, @body, @created_by, @now)
RETURNING *;

-- name: ListTerms :many
SELECT * FROM affiliate.terms_versions ORDER BY created_at DESC, id DESC LIMIT 100;

-- name: GetTerms :one
SELECT * FROM affiliate.terms_versions WHERE id = @id;

-- name: PublishTerms :one
UPDATE affiliate.terms_versions SET published_at = @now, published_by = @by
WHERE id = @id AND published_at IS NULL
RETURNING *;

-- name: CurrentTerms :one
SELECT * FROM affiliate.terms_versions WHERE published_at IS NOT NULL ORDER BY published_at DESC, id DESC LIMIT 1;

-- name: InsertAcceptance :exec
INSERT INTO affiliate.terms_acceptances (tenant_id, affiliate_id, terms_version_id, via, accepted_at)
VALUES (current_setting('app.tenant_id')::uuid, @affiliate_id, @terms_version_id, @via, @now)
ON CONFLICT (tenant_id, affiliate_id, terms_version_id) DO NOTHING;

-- name: GetProfile :one
SELECT * FROM affiliate.affiliate_payout_profiles WHERE affiliate_id = @affiliate_id;

-- name: GetStaffProfile :one
-- Kèm tên nhân viên đã duyệt.
SELECT sqlc.embed(p),
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = p.verified_by), '')::text AS verified_by_name
FROM affiliate.affiliate_payout_profiles AS p
WHERE p.affiliate_id = @affiliate_id;

-- name: PutProfile :one
-- Mọi lần sửa bỏ dấu đã duyệt cùng lý do duyệt: hồ sơ phải được duyệt lại. Bên gọi đang khóa dòng CTV.
INSERT INTO affiliate.affiliate_payout_profiles AS p
    (tenant_id, affiliate_id, id_number_enc, id_number_kid, id_number_last4, tax_code_enc, tax_code_kid, tax_code_last4,
     tax_commitment, bank_bin, bank_name, bank_account_enc, bank_account_kid, bank_account_last4, account_holder,
     holder_matches, updated_at, entered_by)
VALUES (current_setting('app.tenant_id')::uuid, @affiliate_id, @id_number_enc, @id_number_kid, @id_number_last4,
        @tax_code_enc, @tax_code_kid, @tax_code_last4, @tax_commitment, @bank_bin, @bank_name, @bank_account_enc,
        @bank_account_kid, @bank_account_last4, @account_holder, @holder_matches, @now, sqlc.narg(entered_by)::uuid)
ON CONFLICT (tenant_id, affiliate_id) DO UPDATE
SET id_number_enc      = excluded.id_number_enc,
    id_number_kid      = excluded.id_number_kid,
    id_number_last4    = excluded.id_number_last4,
    tax_code_enc       = excluded.tax_code_enc,
    tax_code_kid       = excluded.tax_code_kid,
    tax_code_last4     = excluded.tax_code_last4,
    tax_commitment     = excluded.tax_commitment,
    bank_bin           = excluded.bank_bin,
    bank_name          = excluded.bank_name,
    bank_account_enc   = excluded.bank_account_enc,
    bank_account_kid   = excluded.bank_account_kid,
    bank_account_last4 = excluded.bank_account_last4,
    account_holder     = excluded.account_holder,
    holder_matches     = excluded.holder_matches,
    verified_at        = NULL,
    verified_by        = NULL,
    approve_note       = '',
    updated_at         = excluded.updated_at,
    entered_by         = excluded.entered_by,
    version            = p.version + 1
RETURNING *;

-- name: VerifyProfile :one
UPDATE affiliate.affiliate_payout_profiles
SET verified_at = @now::timestamptz, verified_by = @by::uuid, approve_note = @approve_note, updated_at = @now::timestamptz,
    version = version + 1
WHERE affiliate_id = @affiliate_id AND version = @version
RETURNING *;

-- name: HasOpenPayout :one
SELECT EXISTS (
    SELECT 1 FROM affiliate.payouts AS p
    JOIN affiliate.payout_runs AS r ON r.tenant_id = p.tenant_id AND r.id = p.run_id
    WHERE p.affiliate_id = @affiliate_id AND r.status IN ('draft', 'approved') AND p.status IN ('draft', 'approved'));
