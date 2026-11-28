package automation

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
)

// ErrRuleNotConfigured là lỗi: một loại quy tắc trong yêu cầu mở gửi chưa có dòng cấu hình cho Page (422
// rule_not_configured).
var ErrRuleNotConfigured = errors.New("conversation: quy tắc tự động chưa cấu hình cho Page")

// EnableConfigured khóa (id tăng dần, ADR-46 nhóm 6) rồi bật các quy tắc loại kinds của Page pageID (Task 267: mở gửi);
// loại nào chưa có dòng → ErrRuleNotConfigured (bên gọi lùi transaction). Loại lạ → ErrInvalidRule. Trả các loại đã
// bật theo thứ tự Kinds(). kinds rỗng: không làm gì. Bên gọi đã khóa tài khoản kênh (nhóm 3) trước.
func EnableConfigured(ctx context.Context, tx pgx.Tx, pageID uuid.UUID, kinds []string, by uuid.UUID, now time.Time) ([]string, error) {
	want := slices.Clone(kinds)
	slices.Sort(want)
	want = slices.Compact(want)
	for _, k := range want {
		if !slices.Contains(Kinds(), k) {
			return nil, ErrInvalidRule
		}
	}
	if len(want) == 0 {
		return []string{}, nil
	}
	q := store.New(tx)
	rows, err := q.LockRulesByKinds(ctx, store.LockRulesByKindsParams{ChannelAccountID: pageID, Kinds: want})
	if err != nil {
		return nil, fmt.Errorf("khóa quy tắc tự động để mở gửi: %w", err)
	}
	if len(rows) != len(want) {
		return nil, ErrRuleNotConfigured
	}
	if err := setEnabled(ctx, q, ruleIDs(rows), true, by, now); err != nil {
		return nil, err
	}
	out := make([]string, 0, len(want))
	for _, k := range Kinds() {
		if slices.Contains(want, k) {
			out = append(out, k)
		}
	}
	return out, nil
}

// DisableAll khóa (id tăng dần) rồi tắt mọi quy tắc đang bật của Page pageID (Task 267: trả về chỉ xem); trả các loại
// vừa tắt theo thứ tự Kinds(). Bên gọi đã khóa tài khoản kênh (nhóm 3) trước.
func DisableAll(ctx context.Context, tx pgx.Tx, pageID uuid.UUID, by uuid.UUID, now time.Time) ([]string, error) {
	q := store.New(tx)
	rows, err := q.LockEnabledRules(ctx, pageID)
	if err != nil {
		return nil, fmt.Errorf("khóa quy tắc tự động đang bật: %w", err)
	}
	out := make([]string, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	if err := setEnabled(ctx, q, ruleIDs(rows), false, by, now); err != nil {
		return nil, err
	}
	for _, k := range Kinds() {
		if slices.ContainsFunc(rows, func(r store.LockEnabledRulesRow) bool { return r.Kind == k }) {
			out = append(out, k)
		}
	}
	return out, nil
}

// lockedRule là dòng quy tắc đã khóa (cả hai câu khóa trả cùng hai cột id, kind).
type lockedRule interface {
	store.LockRulesByKindsRow | store.LockEnabledRulesRow
}

func ruleIDs[R lockedRule](rows []R) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, store.LockRulesByKindsRow(r).ID)
	}
	return ids
}

// setEnabled bật hay tắt các quy tắc đã khóa ids (version + 1, người sửa by, mốc now).
func setEnabled(ctx context.Context, q *store.Queries, ids []uuid.UUID, enabled bool, by uuid.UUID, now time.Time) error {
	if err := q.SetRulesEnabled(ctx, store.SetRulesEnabledParams{
		Enabled: enabled, UpdatedBy: pgtype.UUID{Bytes: by, Valid: by != uuid.Nil}, Now: now.UTC(), Ids: ids,
	}); err != nil {
		return fmt.Errorf("đổi cờ bật của quy tắc tự động (bật=%t): %w", enabled, err)
	}
	return nil
}
