package customer

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Hạng khách (docs/plan/tich-diem.md, TD-2): mỗi tenant năm hạng cố định, khách vào hạng theo tiền hàng thực trả trong 365
// ngày gần nhất. Hạng và spent_12m nằm ở hồ sơ gốc, tính cho cả nhóm hồ sơ. Lên hạng ngay ở RecomputeStats (đơn giao thành
// công); tụt hạng do việc nền LevelsNightlySchedule vì đơn trôi khỏi cửa sổ mà không có sự kiện nào.

const (
	// LevelsNightlySchedule là tên lịch tính lại hạng (platform.schedules), theo tenant, mỗi 24 giờ.
	LevelsNightlySchedule = "customer.levels_nightly"
	levelWindowDays       = 365
	levelsBatch           = 1000

	maxLevelNameRunes = 50
	minMultiplierPct  = 100
	maxMultiplierPct  = 1000

	aggregateLevel = "customer_level"
)

// Level là một hạng khách. Position 1 thấp nhất. MultiplierPct là hệ số tích điểm theo phần trăm: 150 = ×1,5. Customers là
// số khách gốc đang ở hạng, chỉ có ở ListLevels.
type Level struct {
	ID            uuid.UUID
	Position      int
	Name          string
	MinSpent      int64
	MultiplierPct int
	Customers     int64
	Version       int64
}

// LevelInput là phần sửa của một hạng; nil là giữ nguyên.
type LevelInput struct {
	Name          *string
	MinSpent      *int64
	MultiplierPct *int
}

// Standing là hạng đang lưu của một khách gốc. Level nil: chưa có đơn giao thành công. ToNext: số tiền còn thiếu để lên hạng
// kế; nil khi chưa có hạng hay đã ở hạng cao nhất.
type Standing struct {
	Level    *Level
	Spent12m int64
	ToNext   *int64
}

// PickLevel trả hạng cao nhất mà MinSpent không vượt spent12m; delivered (số đơn giao thành công từ trước tới nay) bằng 0 thì
// nil. levels xếp theo Position tăng dần.
func PickLevel(levels []Level, spent12m, delivered int64) *Level {
	if delivered <= 0 {
		return nil
	}
	var best *Level
	for i := range levels {
		if levels[i].MinSpent <= spent12m {
			best = &levels[i]
		}
	}
	return best
}

func levelOf(r store.ListLevelsRow) Level {
	return Level{
		ID: r.ID, Position: int(r.Position), Name: r.Name, MinSpent: r.MinSpent, MultiplierPct: int(r.MultiplierPct),
		Version: r.Version,
	}
}

func readLevels(ctx context.Context, tx pgx.Tx) ([]Level, error) {
	rows, err := store.New(tx).ListLevels(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc hạng khách: %w", err)
	}
	out := make([]Level, 0, len(rows))
	for _, r := range rows {
		out = append(out, levelOf(r))
	}
	return out, nil
}

// EnsureLevels tạo năm hạng mặc định cho tenant của tx khi chưa có; chạy lại được, không đụng hạng đã có.
func EnsureLevels(ctx context.Context, tx pgx.Tx) error {
	if err := store.New(tx).SeedLevels(ctx); err != nil {
		return fmt.Errorf("tạo hạng khách mặc định: %w", err)
	}
	return nil
}

// levelsForWrite đọc các hạng, tạo hạng mặc định nếu tenant chưa có. tx phải ghi được.
func levelsForWrite(ctx context.Context, tx pgx.Tx) ([]Level, error) {
	levels, err := readLevels(ctx, tx)
	if err != nil || len(levels) > 0 {
		return levels, err
	}
	if err := EnsureLevels(ctx, tx); err != nil {
		return nil, err
	}
	return readLevels(ctx, tx)
}

// ListLevels trả các hạng theo Position tăng dần, kèm số khách đang ở mỗi hạng. Chỉ đọc: migration 0883 và EnsureLevels tạo
// hạng, nên chạy được trong transaction chỉ đọc của API.
func ListLevels(ctx context.Context, tx pgx.Tx) ([]Level, error) {
	levels, err := readLevels(ctx, tx)
	if err != nil {
		return nil, err
	}
	rows, err := store.New(tx).CountByLevel(ctx)
	if err != nil {
		return nil, fmt.Errorf("đếm khách theo hạng: %w", err)
	}
	n := make(map[uuid.UUID]int64, len(rows))
	for _, r := range rows {
		n[r.LevelID] = r.Customers
	}
	for i := range levels {
		levels[i].Customers = n[levels[i].ID]
	}
	return levels, nil
}

// apply trả hạng l sau khi sửa theo in; tên, hệ số ngoài khoảng → ErrInvalidInput.
func (in LevelInput) apply(l Level) (Level, error) {
	if in.Name != nil {
		l.Name = strings.TrimSpace(*in.Name)
	}
	if in.MinSpent != nil {
		l.MinSpent = *in.MinSpent
	}
	if in.MultiplierPct != nil {
		l.MultiplierPct = *in.MultiplierPct
	}
	if n := utf8.RuneCountInString(l.Name); n < 1 || n > maxLevelNameRunes || strings.ContainsFunc(l.Name, isControl) ||
		l.MultiplierPct < minMultiplierPct || l.MultiplierPct > maxMultiplierPct {
		return Level{}, ErrInvalidInput
	}
	return l, nil
}

// levelsAscending: hạng 1 bắt đầu từ 0, các hạng sau có mức tiền tăng dần.
func levelsAscending(levels []Level) bool {
	for i, l := range levels {
		if i == 0 && l.MinSpent != 0 || i > 0 && l.MinSpent <= levels[i-1].MinSpent {
			return false
		}
	}
	return true
}

// UpdateLevel sửa hạng id khi version còn khớp (lệch → ErrVersionConflict; không có → ErrNotFound; mức tiền không tăng dần
// theo hạng hay hạng 1 khác 0 → ErrLevelOrder). Đổi mức tiền thì xếp luôn việc tính lại hạng cho mọi khách; đổi tên, hệ số
// không làm ai đổi hạng. Ghi audit customer_level.update đủ số cũ và mới.
func (w Writer) UpdateLevel(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in LevelInput, a Actor, now time.Time,
) error {
	q := store.New(tx)
	rows, err := q.LockLevels(ctx)
	if err != nil {
		return fmt.Errorf("khóa hạng khách: %w", err)
	}
	levels, at := make([]Level, len(rows)), -1
	for i, r := range rows {
		levels[i] = levelOf(store.ListLevelsRow(r))
		if r.ID == id {
			at = i
		}
	}
	if at < 0 {
		return ErrNotFound
	}
	before := levels[at]
	if before.Version != version {
		return ErrVersionConflict
	}
	next, err := in.apply(before)
	if err != nil {
		return err
	}
	levels[at] = next
	if !levelsAscending(levels) {
		return ErrLevelOrder
	}
	if err := q.UpdateLevel(ctx, store.UpdateLevelParams{
		Name: next.Name, MinSpent: next.MinSpent, MultiplierPct: int32(next.MultiplierPct), Now: now.UTC(), ID: id, //nolint:gosec // đã chặn ở apply
	}); err != nil {
		return fmt.Errorf("sửa hạng khách: %w", err)
	}
	next.Version++
	tenantID := rows[at].TenantID
	if err := w.auditEntity(ctx, tx, tenantID, a, "customer_level.update", aggregateLevel, id, before.auditFields(),
		next.auditFields()); err != nil {
		return err
	}
	if next.MinSpent != before.MinSpent {
		if _, err := w.runNightlySoon(ctx, tx, LevelsNightlySchedule, tenantID, now); err != nil {
			return err
		}
	}
	return nil
}

func (l Level) auditFields() map[string]any {
	return map[string]any{"name": l.Name, "minSpent": l.MinSpent, "multiplierPct": l.MultiplierPct, "version": l.Version}
}

// RecalcLevels xếp việc tính lại hạng cho mọi khách của tenant và trả mã việc; đang có lượt chờ hay chạy thì trả lượt đó.
// Khóa các hạng nên hai lần bấm cùng lúc chỉ ra một lượt.
func (w Writer) RecalcLevels(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, now time.Time) (uuid.UUID, error) {
	if _, err := store.New(tx).LockLevels(ctx); err != nil {
		return uuid.Nil, fmt.Errorf("khóa hạng khách: %w", err)
	}
	id, running, err := activeLevelsJob(ctx, tx, tenantID)
	if err != nil || running {
		return id, err
	}
	return w.runNightlySoon(ctx, tx, LevelsNightlySchedule, tenantID, now)
}

// LevelsRecalcRunning báo tenant đang có lượt tính lại hạng chờ hay chạy (lịch đêm, sửa mức tiền hay bấm tay).
func LevelsRecalcRunning(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (bool, error) {
	_, running, err := activeLevelsJob(ctx, tx, tenantID)
	return running, err
}

func activeLevelsJob(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (uuid.UUID, bool, error) {
	id, ok, err := queue.ActiveJob(ctx, tx, tenantID, nightlyKind(LevelsNightlySchedule))
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("tìm lượt tính lại hạng: %w", err)
	}
	return id, ok, nil
}

// spending là phần đơn hàng quyết định hạng của một nhóm hồ sơ.
type spending struct{ spent12m, delivered int64 }

// spendingOf tính tươi từ đơn và phiếu trả cho các gốc roots; mỗi gốc luôn có một dòng.
func spendingOf(ctx context.Context, tx pgx.Tx, roots []uuid.UUID, now time.Time) (map[uuid.UUID]spending, error) {
	rows, err := store.New(tx).SpentSince(ctx, store.SpentSinceParams{
		RootIds: roots, Since: now.UTC().AddDate(0, 0, -levelWindowDays),
	})
	if err != nil {
		return nil, fmt.Errorf("tính tiền mua 12 tháng: %w", err)
	}
	out := make(map[uuid.UUID]spending, len(rows))
	for _, r := range rows {
		out[r.RootID] = spending{spent12m: r.Spent, delivered: r.Delivered}
	}
	return out, nil
}

// CurrentLevel tính tươi hạng của khách customerID (gốc hay hồ sơ con) từ đơn đã commit và đơn của chính tx, không đọc cột
// lưu sẵn: bên gọi không phụ thuộc consumer customer_stats chạy trước hay sau. nil: chưa có đơn giao thành công. Không có
// khách → ErrNotFound. tx phải ghi được (tenant chưa có hạng thì tạo hạng mặc định).
func CurrentLevel(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, now time.Time) (*Level, error) {
	root, err := RootOf(ctx, tx, customerID)
	if err != nil {
		return nil, err
	}
	levels, err := levelsForWrite(ctx, tx)
	if err != nil {
		return nil, err
	}
	s, err := spendingOf(ctx, tx, []uuid.UUID{root}, now)
	if err != nil {
		return nil, err
	}
	return PickLevel(levels, s[root].spent12m, s[root].delivered), nil
}

// StoredLevel trả hạng đang lưu của khách customerID (gốc hay hồ sơ con), kèm hệ số tích; nil khi chưa có hạng. Chỉ đọc, dùng
// để hiện hay ước tính; cộng điểm thật dùng CurrentLevel. Không có khách → ErrNotFound.
func StoredLevel(ctx context.Context, tx pgx.Tx, customerID uuid.UUID) (*Level, error) {
	root, err := RootOf(ctx, tx, customerID)
	if err != nil {
		return nil, err
	}
	s, err := standings(ctx, tx, []uuid.UUID{root})
	if err != nil || s[root].Level == nil {
		return nil, err
	}
	levels, err := readLevels(ctx, tx)
	if err != nil {
		return nil, err
	}
	for i := range levels {
		if levels[i].ID == s[root].Level.ID {
			return &levels[i], nil
		}
	}
	return nil, nil
}

func levelID(l *Level) pgtype.UUID {
	if l == nil {
		return pgtype.UUID{}
	}
	return pgtype.UUID{Bytes: l.ID, Valid: true}
}

// RecalcLevelsBatch tính lại spent_12m và hạng cho tối đa limit khách gốc có id > after, theo id tăng dần, trong tx của bên
// gọi; chỉ ghi và báo hiệu khách có đổi nên chạy lại không đổi gì. Khóa từng gốc trong một câu (ADR-46 nhóm 5) rồi mới đọc
// hạng và đơn. Trả gốc cuối đã xử lý và số gốc. limit ngoài 1 … 2^31−1 → ErrInvalidInput.
func (w Writer) RecalcLevelsBatch(ctx context.Context, tx pgx.Tx, after uuid.UUID, limit int, now time.Time,
) (uuid.UUID, int, error) {
	q := store.New(tx)
	size, err := batchSize(limit)
	if err != nil {
		return uuid.Nil, 0, err
	}
	rows, err := q.LockLevelRootsAfter(ctx, store.LockLevelRootsAfterParams{After: after, MaxRows: size})
	if err != nil {
		return uuid.Nil, 0, fmt.Errorf("khóa lô khách tính hạng: %w", err)
	}
	if len(rows) == 0 {
		return uuid.Nil, 0, nil
	}
	levels, err := levelsForWrite(ctx, tx)
	if err != nil {
		return uuid.Nil, 0, err
	}
	roots := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		roots[i] = r.ID
	}
	spent, err := spendingOf(ctx, tx, roots, now)
	if err != nil {
		return uuid.Nil, 0, err
	}
	for _, r := range rows {
		s := spent[r.ID]
		level := levelID(PickLevel(levels, s.spent12m, s.delivered))
		if level == r.LevelID && s.spent12m == r.Spent12m {
			continue
		}
		if err := q.SetRootLevel(ctx, store.SetRootLevelParams{LevelID: level, Spent12m: s.spent12m, ID: r.ID}); err != nil {
			return uuid.Nil, 0, fmt.Errorf("ghi hạng khách: %w", err)
		}
		if err := w.signal(ctx, tx, r.TenantID, r.ID); err != nil {
			return uuid.Nil, 0, err
		}
	}
	return rows[len(rows)-1].ID, len(rows), nil
}

// standings trả hạng đang lưu của các gốc roots.
func standings(ctx context.Context, tx pgx.Tx, roots []uuid.UUID) (map[uuid.UUID]Standing, error) {
	rows, err := store.New(tx).RootLevels(ctx, roots)
	if err != nil {
		return nil, fmt.Errorf("đọc hạng của khách: %w", err)
	}
	out := make(map[uuid.UUID]Standing, len(rows))
	for _, r := range rows {
		s := Standing{Spent12m: r.Spent12m}
		if r.LevelID.Valid {
			s.Level = &Level{ID: r.LevelID.Bytes, Position: int(r.Position.Int16), Name: r.Name.String}
		}
		if r.NextMin.Valid {
			// Mức vừa hạ mà khách chưa được tính lại: còn 0 đồng, không âm.
			left := max(r.NextMin.Int64-r.Spent12m, 0)
			s.ToNext = &left
		}
		out[r.ID] = s
	}
	return out, nil
}
