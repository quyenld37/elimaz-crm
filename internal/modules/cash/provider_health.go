package cash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Tự kiểm kết nối nhà cung cấp (chủ shop 31/12/2026): lịch cash.check_providers 2 phút một lần gọi Ping cho từng tài khoản đang
// dùng, ghi kết quả và chuỗi lỗi liên tiếp; mất kết nối (lost_since) bắt đầu khi 3 lần liền lỗi, hay ngay khi nhà cung cấp trả
// lời rõ là hỏng (khóa sai, không có tài khoản, ngân hàng tắt kết nối), hay khi người bấm Kiểm tra kết nối gặp lỗi. Một lần đạt
// là hết. Sau khi ghi: gửi cảnh báo một lần lúc mất, một lần lúc nối lại, và tự tải bù giao dịch của khoảng mất kết nối qua
// PullBank (Ingest chống ghi trùng). Mọi lời gọi mạng nằm ngoài transaction.

const (
	// CheckProvidersSchedule là tên lịch và tên loại lệnh tự kiểm kết nối.
	CheckProvidersSchedule = "cash.check_providers"
	// AuditBankAutoPull là hành động audit của một lần tự tải bù (người làm: hệ thống).
	AuditBankAutoPull = "cash.bank_transactions.auto_pull"

	checkProvidersEvery   = 2 * time.Minute
	checkProvidersTimeout = 25 * time.Second
	// healthPingTimeout: hạn một lần Ping của lịch; phần còn lại của kỳ để tải bù.
	healthPingTimeout = 10 * time.Second
	// healthMinGap: tài khoản vừa kiểm trong chừng này (bấm tay, lệnh chạy lại) thì kỳ này không Ping nữa, để 3 lần lỗi liền
	// luôn trải trên vài phút và không gọi nhà cung cấp dồn dập (SePay: 3 yêu cầu một giây mỗi IP).
	healthMinGap = time.Minute
	// lostAfterFailures: số lần lịch không gọi được liên tiếp thì mới coi là mất kết nối (một lần chập chờn không dựng băng).
	lostAfterFailures = 3
	// pullChunk: tải bù từng đoạn, xong đoạn nào dời mốc đoạn đó, để kỳ bị cắt giữa chừng vẫn tiến.
	pullChunk = 24 * time.Hour
	// detachedWriteTimeout: hạn riêng của việc phải ghi cho xong dù lệnh vừa hết giờ (mốc và audit của đoạn đã tải, tin báo
	// tải bù lỗi).
	detachedWriteTimeout = 5 * time.Second

	auditEntityBankTxns = "cash.bank_transactions"
)

// health là tình trạng nối của một tài khoản nhà cung cấp (bốn cột của migration 0914).
type health struct {
	streak                         int32
	failSince, lostSince, pullFrom pgtype.Timestamptz
}

// after trả tình trạng sau một lần kiểm ra mã code lúc now. manual: người bấm Kiểm tra kết nối, lỗi nào cũng có hiệu lực ngay.
// Đạt: hết chuỗi lỗi, hết mất kết nối; đang mất thì đặt mốc tải bù về lúc bắt đầu mất (giữ mốc cũ hơn nếu còn). Lỗi: lost_since
// là lúc lỗi đầu tiên của chuỗi.
func (h health) after(code string, now time.Time, manual bool) health {
	if code == checkOK {
		if h.lostSince.Valid && (!h.pullFrom.Valid || h.lostSince.Time.Before(h.pullFrom.Time)) {
			h.pullFrom = h.lostSince
		}
		h.streak, h.failSince, h.lostSince = 0, pgtype.Timestamptz{}, pgtype.Timestamptz{}
		return h
	}
	if h.streak < lostAfterFailures {
		h.streak++
	}
	if !h.failSince.Valid {
		h.failSince = pgtype.Timestamptz{Time: now, Valid: true}
	}
	if !h.lostSince.Valid && (manual || !strings.HasSuffix(code, checkUnavailable) || h.streak >= lostAfterFailures) {
		h.lostSince = h.failSince
	}
	return h
}

// recordCheck ghi kết quả code của một lần kiểm tài khoản id trong tx (khóa dòng, ADR-46 nhóm 9), chỉ khi tài khoản chưa đổi từ
// lúc kiểm (version khớp); tài khoản không còn hay đã đổi thì bỏ kết quả.
func (s *Service) recordCheck(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, code string, manual bool) error {
	q := store.New(tx)
	r, err := q.LockProviderHealth(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows), err == nil && r.Version != version:
		return nil
	case err != nil:
		return fmt.Errorf("đọc tình trạng nối của tài khoản nhà cung cấp: %w", err)
	}
	now := s.d.Now().UTC()
	h := health{streak: r.CheckFailStreak, failSince: r.CheckFailSince, lostSince: r.LostSince, pullFrom: r.PullPendingSince}.
		after(code, now, manual)
	if err := q.SetProviderHealth(ctx, store.SetProviderHealthParams{
		Now: now, Result: code, FailStreak: h.streak, FailSince: h.failSince, LostSince: h.lostSince, PullPendingSince: h.pullFrom,
		ID: id, Version: version,
	}); err != nil {
		return fmt.Errorf("ghi kết quả kiểm kết nối: %w", err)
	}
	return nil
}

// HealthRun là kết quả một kỳ tự kiểm (Outcome.Result của lệnh): số tài khoản đã Ping, số đang mất kết nối, số giao dịch tải bù
// ghi được, còn mốc tải bù chưa xong không, có cảnh báo gửi lỗi không (hai việc sau kỳ kế làm lại).
type HealthRun struct {
	Checked     int  `json:"checked"`
	Lost        int  `json:"lost"`
	Pulled      int  `json:"pulled"`
	PullPending bool `json:"pullPending"`
	AlertFailed bool `json:"alertFailed"`
}

// CheckProviders là một kỳ tự kiểm của tenantID: Ping từng tài khoản đang dùng có khóa API, ghi kết quả, rồi gửi cảnh báo còn
// nợ và tải bù. Chưa nối lớp nối → không làm gì. Lỗi trả về chỉ là lỗi đọc, ghi database (lệnh chạy lại); nhà cung cấp lỗi, cảnh
// báo hay tải bù lỗi nằm trong kết quả và kỳ sau làm lại.
func (s *Service) CheckProviders(ctx context.Context, tenantID uuid.UUID) (HealthRun, error) {
	var run HealthRun
	if len(s.d.Providers) == 0 {
		return run, nil
	}
	var err error
	if run.Checked, err = s.pingSources(ctx, tenantID); err != nil {
		return run, err
	}
	var rows []store.ProviderHealthRowsRow
	if err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		if rows, err = store.New(tx).ProviderHealthRows(ctx); err != nil {
			return fmt.Errorf("đọc tình trạng nối các tài khoản nhà cung cấp: %w", err)
		}
		return nil
	}); err != nil {
		return run, err //nolint:wrapcheck // đã bọc ở trên
	}
	for _, r := range rows {
		if err := s.settleHealth(ctx, tenantID, r, &run); err != nil {
			return run, err
		}
	}
	return run, nil
}

// pingSources gọi Ping cho từng tài khoản đang dùng có khóa API của tenantID (bỏ tài khoản vừa kiểm trong healthMinGap) và ghi
// kết quả; trả số tài khoản đã kiểm. Mỗi tài khoản một lời gọi, hạn healthPingTimeout, ngoài transaction.
func (s *Service) pingSources(ctx context.Context, tenantID uuid.UUID) (int, error) {
	srcs, err := s.bankSources(ctx, tenantID)
	if err != nil {
		return 0, err
	}
	checked := 0
	for _, src := range srcs {
		if !src.active || s.d.Now().Sub(src.checkedAt) < healthMinGap {
			continue
		}
		ping, cancel := context.WithTimeout(ctx, healthPingTimeout)
		code := s.pingCode(ping, src)
		cancel()
		if err := ctx.Err(); err != nil { // lệnh bị dừng (worker tắt, hết hạn) không phải là nhà cung cấp lỗi
			return checked, fmt.Errorf("kiểm kết nối nhà cung cấp: %w", err)
		}
		if err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
			return s.recordCheck(ctx, tx, src.id, src.version, code, false)
		}); err != nil {
			return checked, err //nolint:wrapcheck // recordCheck đã bọc
		}
		checked++
	}
	return checked, nil
}

// settleHealth làm việc còn nợ của tài khoản r sau khi kiểm: gửi cảnh báo, và tải bù khi tài khoản đang nối (lần kiểm gần nhất
// đạt) mà còn mốc; cộng kết quả vào run. Lỗi trả về là lỗi ghi database.
func (s *Service) settleHealth(ctx context.Context, tenantID uuid.UUID, r store.ProviderHealthRowsRow, run *HealthRun) error {
	if r.LostSince.Valid {
		run.Lost++
	}
	sent, err := s.alertHealth(ctx, tenantID, r)
	if err != nil {
		return err
	}
	run.AlertFailed = run.AlertFailed || !sent
	if !r.PullPendingSince.Valid {
		return nil
	}
	if r.LostSince.Valid || r.LastCheckResult.String != checkOK {
		run.PullPending = true
		return nil
	}
	added, done, err := s.catchUp(ctx, tenantID, r.ID, r.PullPendingSince.Time)
	if err != nil {
		return err
	}
	run.Pulled += added
	if !done {
		run.PullPending = true
		// Lệnh hết giờ giữa lúc tải là ca hay gặp nhất của nhánh này: tin vẫn phải đi.
		nctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), detachedWriteTimeout)
		defer cancel()
		s.notify(nctx, "payment-catchup-failed:"+tenantID.String(), alertSeverityUsual,
			"Đã nối lại với nhà cung cấp thanh toán nhưng tải bù giao dịch chưa xong; hệ thống tự thử lại mỗi 2 phút. "+
				"Còn báo thì vào Xác nhận thanh toán bấm Tải giao dịch cho khoảng ngày mất kết nối.")
	}
	return nil
}

// alertHealth gửi cảnh báo còn nợ của tài khoản r: tin mất kết nối khi đợt mất này chưa báo, tin nối lại khi đợt đã báo nay hết
// và lần kiểm gần nhất đạt. Gửi được mới ghi mốc đã báo, nên gửi lỗi thì kỳ sau gửi lại; mỗi lần chuyển trạng thái một tin.
// sent false: còn nợ tin. Lỗi trả về là lỗi ghi database.
func (s *Service) alertHealth(ctx context.Context, tenantID uuid.UUID, r store.ProviderHealthRowsRow) (bool, error) {
	var key, severity, text string
	switch {
	case r.LostSince.Valid && r.Status != ProviderAccountActive:
		return true, nil // tài khoản tạm dừng không được tự kiểm, băng cũng không tính nó: không báo mất
	case r.LostSince.Valid && (!r.LostAlertedSince.Valid || !r.LostAlertedSince.Time.Equal(r.LostSince.Time)):
		key, severity = "payment-provider-lost:", observability.SeverityUrgent
		text = fmt.Sprintf("Mất kết nối với nhà cung cấp thanh toán %s từ %s: %s", r.Provider,
			r.LostSince.Time.In(vnZone).Format("15:04 02/01"), lostCauseText(r.LastCheckResult.String))
	case !r.LostSince.Valid && r.LostAlertedSince.Valid && r.LastCheckResult.String == checkOK:
		key, severity = "payment-provider-recovered:", alertSeverityUsual
		text = fmt.Sprintf("Đã nối lại với nhà cung cấp thanh toán %s. Hệ thống tự tải bù giao dịch của khoảng mất kết nối.", r.Provider)
	default:
		return true, nil
	}
	// Khóa chống lặp mang mốc của đợt mất: mất, nối lại, mất lại trong 10 phút vẫn là các tin khác nhau.
	mark := r.LostSince
	if !mark.Valid {
		mark = r.LostAlertedSince
	}
	key += r.ID.String() + ":" + fmt.Sprint(mark.Time.Unix())
	if s.d.Alerter == nil { // tiến trình không nối cảnh báo: không có gì để gửi lại
		return true, nil
	}
	if s.d.Alerter.Notify(ctx, key, severity, text) != nil { // gửi lỗi: mốc chưa ghi, kỳ sau gửi lại; kết quả kỳ ghi alertFailed
		return false, nil
	}
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		return store.New(tx).SetProviderAlerted(ctx, store.SetProviderAlertedParams{Since: r.LostSince, ID: r.ID})
	})
	if err != nil {
		return false, fmt.Errorf("ghi mốc đã gửi cảnh báo kết nối: %w", err)
	}
	return true, nil
}

// lostCauseText là câu nguyên nhân của cảnh báo theo mã kết quả kiểm; không có khóa, số tài khoản.
func lostCauseText(code string) string {
	switch {
	case strings.HasSuffix(code, checkCredentials):
		return "nhà cung cấp không nhận khóa API (sai hoặc hết hạn). CRM không kiểm lại được tiền về; vào Cài đặt → Thanh toán nhập lại khóa."
	case strings.HasSuffix(code, checkAccountMissing):
		return "nhà cung cấp không có tài khoản nhận tiền của shop. Kiểm số tài khoản ở Cài đặt → Thanh toán và trên trang nhà cung cấp."
	case strings.HasSuffix(code, checkBankInactive):
		return "tài khoản ngân hàng đang mất kết nối bên nhà cung cấp. Tiền khách chuyển sẽ không được báo về cho tới khi nối lại " +
			"tài khoản trên trang nhà cung cấp."
	}
	return fmt.Sprintf("CRM không hỏi được nhà cung cấp %d lần kiểm liên tiếp. Webhook không đi đường này nên tiền vẫn có thể về, "+
		"nhưng CRM chưa kiểm lại được và tiền có thể ghi chậm.", lostAfterFailures)
}

// notify gửi một cảnh báo không cần ghi mốc; lỗi gửi bỏ qua (Alerter chống lặp, kỳ sau gọi lại).
func (s *Service) notify(ctx context.Context, key, severity, text string) {
	if s.d.Alerter != nil {
		_ = s.d.Alerter.Notify(ctx, key, severity, text)
	}
}

// catchUp tải bù giao dịch từ mốc since trừ pollLead tới giờ qua PullBank, từng đoạn pullChunk; xong đoạn nào thì trong một
// transaction dời mốc của tài khoản id tới cuối đoạn đó (xong hết thì bỏ mốc) và ghi một dòng audit AuditBankAutoPull, nên lần
// sau chỉ tải phần còn lại. Đoạn lỗi mà đã ghi được vài giao dịch: vẫn ghi audit, mốc giữ nguyên. Khoảng dài hơn
// MaxPullDays bị cắt còn MaxPullDays gần nhất (như nút Tải giao dịch). done false: một đoạn lỗi hay lệnh hết giờ, mốc còn đó
// cho kỳ sau. Lỗi trả về là lỗi ghi database.
func (s *Service) catchUp(ctx context.Context, tenantID, id uuid.UUID, since time.Time) (added int, done bool, err error) {
	now := s.d.Now().UTC()
	from := since.UTC().Add(-pollLead)
	if limit := now.Add(-MaxPullDays * 24 * time.Hour); from.Before(limit) {
		from = limit
	}
	for !done && ctx.Err() == nil {
		to := from.Add(pullChunk)
		if !to.Before(now) {
			to, done = now, true
		}
		res, pullErr := s.PullBank(ctx, tenantID, from, to)
		added += res.Added
		// Đoạn lỗi: mốc giữ nguyên, kỳ sau tải lại (bên gọi báo qua kết quả kỳ và cảnh báo); phần đã ghi tiền vẫn có audit.
		failed := pullErr != nil
		if !failed || res.Added > 0 {
			if err := s.chunkPulled(ctx, tenantID, id, since, from, to, pullMove(failed, done), res); err != nil {
				return added, false, err
			}
		}
		if failed {
			return added, false, nil
		}
		from, since = to, to
	}
	return added, done, nil
}

// Cách dời mốc sau một đoạn tải bù.
const (
	pullKeep  = iota // đoạn lỗi giữa chừng: giữ mốc, chỉ ghi audit phần đã ghi tiền
	pullNext         // đoạn xong, còn đoạn sau: mốc tới cuối đoạn
	pullClear        // đoạn cuối xong: bỏ mốc
)

func pullMove(failed, last bool) int {
	switch {
	case failed:
		return pullKeep
	case last:
		return pullClear
	}
	return pullNext
}

// chunkPulled ghi kết quả một đoạn tải bù [from, to]: dời mốc since của tài khoản id theo move và ghi audit, cùng một
// transaction. Tiền của đoạn đã vào sổ, nên lệnh vừa hết giờ vẫn ghi cho xong (context tách khỏi hạn của lệnh, hạn riêng).
func (s *Service) chunkPulled(ctx context.Context, tenantID, id uuid.UUID, since, from, to time.Time, move int, res SyncResult) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), detachedWriteTimeout)
	defer cancel()
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		if move != pullKeep {
			if err := store.New(tx).SetProviderPull(ctx, store.SetProviderPullParams{
				Next: pgtype.Timestamptz{Time: to, Valid: move == pullNext}, ID: id, Since: since,
			}); err != nil {
				return fmt.Errorf("dời mốc tải bù giao dịch: %w", err)
			}
		}
		if s.d.Audit == nil {
			return nil
		}
		return s.d.Audit(ctx, tx, AuditRecord{
			TenantID: tenantID, EntityID: id, Action: AuditBankAutoPull, EntityType: auditEntityBankTxns,
			After: map[string]any{
				"added": res.Added, "skipped": res.Skipped, "done": move == pullClear, "failed": move == pullKeep,
				"from": from.Format(time.RFC3339), "to": to.Format(time.RFC3339),
			},
		})
	})
	if err != nil {
		return fmt.Errorf("ghi một đoạn tự tải bù giao dịch: %w", err)
	}
	return nil
}

func checkProvidersKind() queue.Kind {
	return commands.CommandKind(CheckProvidersSchedule, checkProvidersEvery, checkProvidersTimeout)
}

func checkProvidersSchedule() schedules.Schedule {
	return schedules.Schedule{Name: CheckProvidersSchedule, Every: checkProvidersEvery, PerTenant: true, Kind: checkProvidersKind()}
}

// checkProvidersCommand là lệnh của lịch CheckProvidersSchedule; chỉ đọc ở nhà cung cấp, chạy lại lúc nào cũng an toàn.
type checkProvidersCommand struct{ s *Service }

func (checkProvidersCommand) Kind() queue.Kind       { return checkProvidersKind() }
func (checkProvidersCommand) AutoRetryNotSent() bool { return true }

// Lookup: lệnh dở dang luôn chạy lại được.
func (checkProvidersCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute chạy CheckProviders cho tenant của lệnh; kết quả là HealthRun. Lỗi database → not_sent (chạy lại trong kỳ; tài khoản
// vừa kiểm xong không bị Ping lại nhờ healthMinGap).
func (c checkProvidersCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	if j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	run, err := c.s.CheckProviders(ctx, *j.TenantID)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonHealthFailed}, nil //nolint:nilerr // chạy lại trong kỳ
	}
	b, err := json.Marshal(run)
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả tự kiểm kết nối: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}

const reasonHealthFailed = "check_providers_failed"
