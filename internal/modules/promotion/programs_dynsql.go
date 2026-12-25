package promotion

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// fromPrograms là mệnh đề FROM chung của danh sách, số đếm và chi tiết, nên ba nơi không lệch nhau: mọi chương trình của
// tenant kèm tab (state) tính tại $1. spent của đợt dừng ở mã đầu tiên còn lượt (index coupons_batch). Đợt chèn bởi bản
// cũ chưa có valid_from, valid_to thì đọc template; template cũng thiếu thì lấy lúc tạo, tức là đã hết hạn.
const fromPrograms = ` FROM (
    SELECT r.*, CASE WHEN r.status = 'disabled' THEN 'disabled'
                     WHEN r.valid_to <= $1::timestamptz THEN 'ended'
                     WHEN r.valid_from > $1::timestamptz THEN 'upcoming'
                     WHEN r.spent THEN 'ended'
                     ELSE 'running' END AS state
    FROM (
        SELECT 'coupon'::text AS kind, c.id, c.name, c.code::text AS code, ''::text AS prefix, 'manual'::text AS purpose,
               c.discount_kind, c.value, c.max_discount, c.min_subtotal, c.max_uses, c.valid_from, c.valid_to, c.status,
               c.version, c.created_at, coalesce(c.used_count >= c.max_uses, false) AS spent
        FROM promotion.coupons AS c
        WHERE c.batch_id IS NULL
        UNION ALL
        SELECT 'batch', b.id, b.name, '', b.code_prefix, b.purpose, coalesce(b.template ->> 'discount_kind', 'fixed'),
               coalesce((b.template ->> 'value')::bigint, 0), (b.template ->> 'max_discount')::bigint,
               coalesce((b.template ->> 'min_subtotal')::bigint, 0), coalesce((b.template ->> 'max_uses')::int, 1),
               coalesce(b.valid_from, (b.template ->> 'valid_from')::timestamptz, b.created_at),
               coalesce(b.valid_to, (b.template ->> 'valid_to')::timestamptz, b.created_at), b.status, b.version,
               b.created_at,
               NOT EXISTS (SELECT 1 FROM promotion.coupons AS k
                           WHERE k.batch_id = b.id AND (k.max_uses IS NULL OR k.used_count < k.max_uses))
        FROM promotion.coupon_batches AS b
    ) AS r
) AS programs`

const programCountSQL = `SELECT count(*), count(*) FILTER (WHERE state = 'running'), count(*) FILTER (WHERE state = 'upcoming'),
       count(*) FILTER (WHERE state = 'disabled'), count(*) FILTER (WHERE state = 'ended')` + fromPrograms

// programPageSQL ghép trang: số mã, số lượt chỉ cộng cho các dòng của trang. where bắt đầu bằng " WHERE " hoặc rỗng.
func programPageSQL(where, limit string) string {
	return `SELECT p.kind, p.id, p.name, p.code, p.prefix, p.purpose, p.discount_kind, p.value, p.max_discount,
       p.min_subtotal, p.max_uses, p.valid_from, p.valid_to, p.status, p.version, p.created_at, p.state,
       s.quantity, s.used, s.given, s.code_length, s.total_uses
FROM (SELECT *` + fromPrograms + where + `
      ORDER BY created_at DESC, id DESC LIMIT ` + limit + `) AS p
CROSS JOIN LATERAL (
    SELECT count(*) AS quantity, coalesce(sum(c.used_count), 0)::bigint AS used, count(c.given_at) AS given,
           coalesce(max(length(c.code::text)), 0) AS code_length,
           CASE WHEN bool_or(c.max_uses IS NULL) THEN NULL ELSE coalesce(sum(c.max_uses), 0)::bigint END AS total_uses
    FROM promotion.coupons AS c
    WHERE c.id = p.id OR c.batch_id = p.id
) AS s
ORDER BY p.created_at DESC, p.id DESC`
}

// accented và plain: chữ thường có dấu và chữ gốc cùng vị trí, như textnorm.Fold; hoa thường xử lý cả hai để không lệ
// thuộc lower() của locale.
const (
	accented = "àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ"
	plain    = "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd"
)

func programListSQL(f ProgramFilter) (string, []any, error) {
	args := []any{f.Now}
	arg := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	var conds []string
	if f.State != "" {
		conds = append(conds, "state = "+arg(f.State))
	}
	if q := textnorm.Fold(f.Q); q != "" {
		from, to := arg(accented+strings.ToUpper(accented)), arg(plain+plain)
		conds = append(conds, "strpos(regexp_replace(lower(translate(normalize(name, NFC), "+from+"::text, "+to+
			`::text)), '\s+', ' ', 'g'), `+arg(q)+"::text) > 0")
	}
	if code := strings.TrimSpace(f.Code); code != "" {
		conds = append(conds, "(id::text = "+arg(strings.ToLower(code))+`::text OR id IN (
        SELECT coalesce(k.batch_id, k.id) FROM promotion.coupons AS k
        WHERE starts_with(upper(k.code::text), `+arg(strings.ToUpper(code))+"::text)))")
	}
	if f.ActiveTo != nil {
		conds = append(conds, "valid_from < "+arg(*f.ActiveTo)+"::timestamptz")
	}
	if f.ActiveFrom != nil {
		conds = append(conds, "valid_to > "+arg(*f.ActiveFrom)+"::timestamptz")
	}
	if f.Cursor != "" {
		at, id, err := parseProgramCursor(f.Cursor)
		if err != nil {
			return "", nil, err
		}
		conds = append(conds, "(created_at, id) < ("+arg(at)+"::timestamptz, "+arg(id)+"::uuid)")
	}
	where := ""
	if len(conds) > 0 {
		where = " WHERE " + strings.Join(conds, " AND ")
	}
	return programPageSQL(where, arg(pageLimit(f.Limit)+1)), args, nil
}

func programOneSQL(kind string, id uuid.UUID, now time.Time) (string, []any) {
	return programPageSQL(" WHERE kind = $2 AND id = $3", "1"), []any{now, kind, id}
}

func queryPrograms(ctx context.Context, tx pgx.Tx, sql string, args []any) ([]Program, error) {
	rows, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, fmt.Errorf("đọc chương trình khuyến mãi: %w", err)
	}
	ps, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Program])
	if err != nil {
		return nil, fmt.Errorf("đọc chương trình khuyến mãi: %w", err)
	}
	return ps, nil
}

// CountPrograms đếm chương trình của từng tab lúc now, cùng điều kiện với ListPrograms. Chạy trong tenancy.WithTenant.
func CountPrograms(ctx context.Context, tx pgx.Tx, now time.Time) (ProgramCounts, error) {
	var c ProgramCounts
	if err := tx.QueryRow(ctx, programCountSQL, now).Scan(&c.All, &c.Running, &c.Upcoming, &c.Disabled, &c.Ended); err != nil {
		return ProgramCounts{}, fmt.Errorf("đếm chương trình khuyến mãi: %w", err)
	}
	return c, nil
}

// programCursor: "<lúc tạo, micro giây Unix>.<id>" của dòng cuối trang.
func programCursor(p Program) string {
	return strconv.FormatInt(p.CreatedAt.UnixMicro(), 10) + "." + p.ID.String()
}

func parseProgramCursor(c string) (time.Time, uuid.UUID, error) {
	micros, rest, _ := strings.Cut(c, ".")
	n, err := strconv.ParseInt(micros, 10, 64)
	id, idErr := uuid.Parse(rest)
	if err != nil || idErr != nil {
		return time.Time{}, uuid.Nil, fmt.Errorf("con trỏ danh sách chương trình: %w", ErrInvalidInput)
	}
	return time.UnixMicro(n).UTC(), id, nil
}
