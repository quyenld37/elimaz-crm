package affiliate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Kỳ chi (Task 299–300): lập từ số dư sổ "được duyệt", không từ trạng thái hoa hồng (05 mục 4 điểm 6). Thứ tự khóa:
// payout_runs → affiliates (id tăng dần) → commissions → payouts → payout_items.

// Loại và trạng thái kỳ chi.
const (
	RunTrial = "trial"
	RunReal  = "real"

	RunDraft     = "draft"
	RunApproved  = "approved"
	RunClosed    = "closed"
	RunCancelled = "cancelled"

	PayoutDraft    = "draft"
	PayoutBlocked  = "blocked"
	PayoutCarried  = "carried"
	PayoutApproved = "approved"
	PayoutPaid     = "paid"
	PayoutFailed   = "failed"
)

type (
	// Run là một kỳ chi của shop.
	Run = store.AffiliatePayoutRun
	// Payout là khoản của một CTV trong kỳ.
	Payout = store.AffiliatePayout
	// RunRow là một dòng danh sách kỳ chi.
	RunRow = store.ListRunsRow
	// PayoutRow là một khoản kèm mã, tên CTV.
	PayoutRow = store.RunPayoutsRow
)

var vnZone = time.FixedZone("ICT", 7*3600) //nolint:gochecknoglobals // hằng múi giờ

// periodCutoff là 00:00 ngày đầu tháng sau của kỳ period (YYYY-MM) theo giờ Việt Nam.
func periodCutoff(period string) (time.Time, error) {
	t, err := time.ParseInLocation("2006-01", period, vnZone)
	if err != nil {
		return time.Time{}, invalid("period")
	}
	return t.AddDate(0, 1, 0), nil
}

// CreateRun lập kỳ chi tháng period (thật hay thử) và dựng ngay các khoản. Tháng chưa hết → ErrPeriodNotEnded; kỳ thật cần
// một kỳ thử đã đóng (QĐ33); sổ đang khóa → ErrPayoutsLocked.
func (w Writer) CreateRun(ctx context.Context, tx pgx.Tx, period, kind string, a Actor, now time.Time) (Run, error) {
	if kind != RunTrial && kind != RunReal {
		return Run{}, invalid("kind")
	}
	cutoff, err := periodCutoff(period)
	if err != nil {
		return Run{}, err
	}
	if now.Before(cutoff) {
		return Run{}, ErrPeriodNotEnded
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Run{}, err
	}
	if s.PayoutsLocked {
		return Run{}, ErrPayoutsLocked
	}
	q := store.New(tx)
	if kind == RunReal {
		closed, err := q.TrialClosed(ctx)
		if err != nil {
			return Run{}, fmt.Errorf("đọc kỳ thử: %w", err)
		}
		if !closed {
			return Run{}, ErrTrialRequired
		}
	}
	tax, _ := json.Marshal(s.Tax)
	r, err := q.InsertRun(ctx, store.InsertRunParams{
		Period: period, Kind: kind, CutoffAt: cutoff, Threshold: s.PayoutThreshold, TaxPolicy: tax, PreparedBy: a.StaffID, Now: now,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Run{}, ErrRunExists
	}
	if err != nil {
		return Run{}, fmt.Errorf("lập kỳ chi: %w", err)
	}
	if err := w.build(ctx, tx, r); err != nil {
		return Run{}, err
	}
	return r, w.signal(ctx, tx, a.TenantID)
}

// Lý do một khoản chưa chi được.
const (
	BlockIdentity   = "identity_unverified"
	BlockNoProfile  = "payout_profile_missing"
	BlockProfile    = "payout_profile_unverified"
	BlockTerms      = "terms_not_accepted"
	BlockSuspended  = "affiliate_suspended"
	BlockClosed     = "affiliate_closed"
	BlockTax        = "tax_policy_unconfirmed"
	BlockCommission = "commission"
)

// build gom dòng sổ của từng CTV vào khoản của kỳ r (kỳ đã khóa).
func (Writer) build(ctx context.Context, tx pgx.Tx, r Run) error { //nolint:gocognit,funlen // một luật nghiệp vụ đọc liền từ trên xuống; tách hàm chỉ thêm tham số
	q := store.New(tx)
	var tax TaxPolicy
	if err := json.Unmarshal(r.TaxPolicy, &tax); err != nil {
		return fmt.Errorf("đọc chính sách thuế của kỳ: %w", err)
	}
	terms, hasTerms, err := CurrentTerms(ctx, tx)
	if err != nil {
		return err
	}
	fs, err := q.LockPayoutCandidates(ctx)
	if err != nil {
		return fmt.Errorf("khóa CTV có số dư: %w", err)
	}
	trial := r.Kind == RunTrial
	for _, f := range fs {
		entries, err := q.OpenEntries(ctx, store.OpenEntriesParams{AffiliateID: f.ID, CutoffAt: r.CutoffAt})
		if err != nil {
			return fmt.Errorf("đọc dòng sổ chưa chi: %w", err)
		}
		var sum int64
		for _, e := range entries {
			sum += e.Amount
		}
		p, err := q.GetProfile(ctx, f.ID)
		hasProfile := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("đọc hồ sơ nhận tiền: %w", err)
		}
		var blocked []string
		if f.IdentityVerifiedAt == nil {
			blocked = append(blocked, BlockIdentity)
		}
		switch {
		case !hasProfile:
			blocked = append(blocked, BlockNoProfile)
		case p.VerifiedAt == nil:
			blocked = append(blocked, BlockProfile)
		}
		if !hasTerms || f.TermsVersionID == nil || *f.TermsVersionID != terms.ID {
			blocked = append(blocked, BlockTerms)
		}
		switch f.Status {
		case StatusActive:
		case StatusClosed:
			blocked = append(blocked, BlockClosed)
		default:
			blocked = append(blocked, BlockSuspended)
		}
		if !trial && tax.ConfirmedAt == nil {
			blocked = append(blocked, BlockTax)
		}
		pay := store.InsertPayoutParams{RunID: r.ID, AffiliateID: f.ID, Trial: trial, Gross: sum, Net: sum, BlockedReasons: []string{}}
		switch carry := calc.CarryReason(sum, r.Threshold); {
		case carry != "":
			pay.Status, pay.CarryReason = PayoutCarried, carry
		case len(blocked) > 0:
			pay.Status, pay.BlockedReasons = PayoutBlocked, blocked
		default:
			pay.Status = PayoutDraft
			if pay.TaxWithheld, err = calc.Tax(sum, tax, hasProfile && p.TaxCommitment); err != nil {
				return fmt.Errorf("tính thuế: %w", err)
			}
			pay.Net = sum - pay.TaxWithheld
		}
		id, err := q.InsertPayout(ctx, pay)
		if err != nil {
			return fmt.Errorf("ghi khoản chi: %w", err)
		}
		if pay.Status != PayoutDraft {
			continue
		}
		for _, e := range entries {
			if err := q.InsertItem(ctx, store.InsertItemParams{PayoutID: id, LedgerEntryID: e.ID, Amount: e.Amount, Trial: trial}); err != nil {
				return fmt.Errorf("ghi dòng mục: %w", err)
			}
		}
	}
	return nil
}

// lockRun khóa kỳ id ở đúng version, trả kèm bộ câu lệnh của tx; can (nil: mọi trạng thái) sai → ErrInvalidTransition.
func lockRun(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, can func(Run) bool) (*store.Queries, Run, error) {
	q := store.New(tx)
	r, err := q.LockRun(ctx, id)
	if err := found(err, ErrNotFound, "khóa kỳ chi"); err != nil {
		return q, Run{}, err
	}
	switch {
	case r.Version != version:
		return q, Run{}, ErrVersionConflict
	case can != nil && !can(r):
		return q, Run{}, ErrInvalidTransition
	}
	return q, r, nil
}

// lockApprovedPayout đọc khoản payoutID, khóa kỳ của nó (thứ tự ADR-46: kỳ trước khoản), và đòi khoản đang ở trạng
// thái đã duyệt của kỳ đã duyệt, đúng version.
func lockApprovedPayout(ctx context.Context, tx pgx.Tx, payoutID uuid.UUID, version int64) (*store.Queries, Payout, Run, error) {
	q := store.New(tx)
	p, err := q.GetPayout(ctx, payoutID)
	if err := found(err, ErrNotFound, "đọc khoản chi"); err != nil {
		return q, Payout{}, Run{}, err
	}
	r, err := q.LockRun(ctx, p.RunID)
	if err != nil {
		return q, Payout{}, Run{}, fmt.Errorf("khóa kỳ chi: %w", err)
	}
	if r.Status != RunApproved || p.Status != PayoutApproved || p.Trial {
		return q, Payout{}, Run{}, ErrInvalidTransition
	}
	if p.Version != version {
		return q, Payout{}, Run{}, ErrVersionConflict
	}
	return q, p, r, nil
}

func (w Writer) saveRun(ctx context.Context, tx pgx.Tx, r Run, a Actor) (Run, error) {
	out, err := store.New(tx).UpdateRun(ctx, store.UpdateRunParams{
		Status: r.Status, Threshold: r.Threshold, TaxPolicy: r.TaxPolicy, PreparedBy: r.PreparedBy, PreparedAt: r.PreparedAt,
		ApprovedBy: r.ApprovedBy, ApprovedAt: r.ApprovedAt, ExportedAt: r.ExportedAt, Note: r.Note, ClosedAt: r.ClosedAt, ID: r.ID,
	})
	if err != nil {
		return Run{}, fmt.Errorf("lưu kỳ chi: %w", err)
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

// RefreshRun dựng lại khoản của kỳ nháp theo sổ và cài đặt hiện tại (ngưỡng, thuế chụp lại).
func (w Writer) RefreshRun(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time) (Run, error) {
	q, r, err := lockRun(ctx, tx, id, version, func(r Run) bool { return r.Status == RunDraft })
	if err != nil {
		return Run{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Run{}, err
	}
	if s.PayoutsLocked {
		return Run{}, ErrPayoutsLocked
	}
	if err := q.ClearRun(ctx, r.ID); err != nil {
		return Run{}, fmt.Errorf("xóa khoản cũ: %w", err)
	}
	r.Threshold, r.PreparedBy, r.PreparedAt = s.PayoutThreshold, a.StaffID, now
	r.TaxPolicy, _ = json.Marshal(s.Tax)
	if err := w.build(ctx, tx, r); err != nil {
		return Run{}, err
	}
	return w.saveRun(ctx, tx, r, a)
}

// CancelRun hủy kỳ chưa có khoản nào đã trả: dòng sổ về lại cho kỳ sau; khoản đã ghi lỗi giữ lại cùng lý do.
func (w Writer) CancelRun(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time) (Run, error) {
	q, r, err := lockRun(ctx, tx, id, version, func(r Run) bool { return r.Status != RunClosed && r.Status != RunCancelled })
	if err != nil {
		return Run{}, err
	}
	ps, err := q.LockRunPayouts(ctx, r.ID)
	if err != nil {
		return Run{}, fmt.Errorf("khóa khoản chi: %w", err)
	}
	for _, p := range ps {
		if p.Status == PayoutPaid {
			return Run{}, ErrInvalidTransition
		}
	}
	if err := q.ClearCancelledRun(ctx, r.ID); err != nil {
		return Run{}, fmt.Errorf("xóa khoản: %w", err)
	}
	r.Status, r.ClosedAt = RunCancelled, &now
	return w.saveRun(ctx, tx, r, a)
}

// ApproveRun duyệt kỳ thật đang nháp: người duyệt khác người lập (nếu bật), thuế đã xác nhận, không khoản nào có số âm mới
// hay lệch tổng (→ ErrPayoutStale, bấm Làm mới), CTV của khoản còn hoạt động
// (→ ErrAffiliateSuspended) và đã xác thực danh tính (→ ErrIdentityUnverified). Kỳ thử không duyệt, chỉ đóng bằng CompleteTrial.
func (w Writer) ApproveRun(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time) (Run, error) {
	q, r, err := lockRun(ctx, tx, id, version, nil)
	if err != nil {
		return Run{}, err
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Run{}, err
	}
	var tax TaxPolicy
	_ = json.Unmarshal(r.TaxPolicy, &tax)
	switch {
	case r.Status != RunDraft || r.Kind != RunReal:
		return Run{}, ErrInvalidTransition
	case s.TwoPersonPayout && r.PreparedBy == a.StaffID:
		return Run{}, ErrSelfApproval
	case tax.ConfirmedAt == nil:
		return Run{}, ErrTaxUnconfirmed
	case s.PayoutsLocked:
		return Run{}, ErrPayoutsLocked
	}
	ps, err := q.LockRunPayouts(ctx, r.ID)
	if err != nil {
		return Run{}, fmt.Errorf("khóa khoản chi: %w", err)
	}
	ids := make([]uuid.UUID, 0, len(ps))
	for _, p := range ps {
		ids = append(ids, p.AffiliateID)
	}
	if _, err := q.LockAffiliates(ctx, ids); err != nil {
		return Run{}, fmt.Errorf("khóa CTV: %w", err)
	}
	// Sau khóa CTV: nhập lại hồ sơ hay tạm dừng CTV phải chờ, không lọt giữa lúc kiểm và lúc duyệt.
	// Lệnh tạm dừng, đóng, đổi họ tên chạy cùng lúc hoặc đã xong (thấy ở đây), hoặc chờ kỳ duyệt xong (Export chặn).
	if err := requirePayable(ctx, q, r.ID); err != nil {
		return Run{}, err
	}
	for _, p := range ps {
		if err := approveDraftPayout(ctx, q, p, r.CutoffAt); err != nil {
			return Run{}, err
		}
	}
	r.Status, r.ApprovedBy, r.ApprovedAt = RunApproved, staffID(a), &now
	return w.saveRun(ctx, tx, r, a)
}

// approveDraftPayout duyệt một khoản nháp của kỳ (khoản khác nháp bỏ qua): có số âm mới hay tổng dòng mục lệch → ErrPayoutStale.
func approveDraftPayout(ctx context.Context, q *store.Queries, p store.AffiliatePayout, cutoff time.Time) error {
	if p.Status != PayoutDraft {
		return nil
	}
	n, err := q.NewNegativeEntries(ctx, store.NewNegativeEntriesParams{AffiliateID: p.AffiliateID, CutoffAt: cutoff})
	if err != nil {
		return fmt.Errorf("kiểm khoản trừ mới: %w", err)
	}
	sum, err := q.ItemsSum(ctx, p.ID)
	if err != nil {
		return fmt.Errorf("cộng dòng mục: %w", err)
	}
	if n > 0 || sum != p.Gross {
		return ErrPayoutStale
	}
	if _, err := q.SetPayoutStatus(ctx, store.SetPayoutStatusParams{Status: PayoutApproved, ID: p.ID, OldStatus: PayoutDraft}); err != nil {
		return fmt.Errorf("duyệt khoản: %w", err)
	}
	return nil
}

// CompleteTrial đóng kỳ thử với ghi chú đối soát (≥ 10 ký tự); từ đó mới lập được kỳ thật.
func (w Writer) CompleteTrial(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, note string, a Actor, now time.Time) (Run, error) {
	if n := utf8.RuneCountInString(strings.TrimSpace(note)); n < 10 || n > 1000 {
		return Run{}, invalid("note")
	}
	_, r, err := lockRun(ctx, tx, id, version, nil)
	if err != nil {
		return Run{}, err
	}
	if r.Kind != RunTrial || r.Status != RunDraft {
		return Run{}, ErrInvalidTransition
	}
	r.Status, r.Note, r.ClosedAt = RunClosed, strings.TrimSpace(note), &now
	return w.saveRun(ctx, tx, r, a)
}

// RecordPaid ghi khoản payoutID đã chuyển khoản tay với mã giao dịch bankRef: bút toán payout (được duyệt → đã trả +
// thuế), hoa hồng trong khoản sang đã trả; mọi khoản của kỳ xong thì kỳ đóng.
func (w Writer) RecordPaid(ctx context.Context, tx pgx.Tx, payoutID uuid.UUID, version int64, bankRef string, paidAt time.Time,
	a Actor, now time.Time,
) (Payout, error) {
	bankRef = strings.TrimSpace(bankRef)
	if bankRef == "" || len(bankRef) > 64 {
		return Payout{}, invalid("bankReference")
	}
	q, p, r, err := lockApprovedPayout(ctx, tx, payoutID, version)
	if err != nil {
		return Payout{}, err
	}
	if _, err := q.LockAffiliates(ctx, []uuid.UUID{p.AffiliateID}); err != nil {
		return Payout{}, fmt.Errorf("khóa CTV: %w", err)
	}
	cs, err := q.LockPayoutCommissions(ctx, p.ID)
	if err != nil {
		return Payout{}, fmt.Errorf("khóa hoa hồng của khoản: %w", err)
	}
	legs := []Leg{{Account: calc.AccountApproved, Amount: -p.Gross}, {Account: calc.AccountPaid, Amount: p.Net}}
	if p.TaxWithheld > 0 {
		legs = append(legs, Leg{Account: calc.AccountTax, Amount: p.TaxWithheld})
	}
	if _, _, err := post(ctx, tx, Transfer{
		AffiliateID: p.AffiliateID, Kind: calc.KindPayout, PayoutID: &p.ID, Actor: a, IdempotencyKey: "payout:" + p.ID.String(), Legs: legs,
	}, now); err != nil {
		return Payout{}, err
	}
	for _, c := range cs {
		before := stateOf(c)
		after := before
		after.Status, after.PaidAt = calc.StatusPaid, &paidAt
		if err := saveState(ctx, tx, c, before, after, nil, a, now); err != nil {
			return Payout{}, err
		}
	}
	out, err := q.SetPayoutStatus(ctx, store.SetPayoutStatusParams{
		Status: PayoutPaid, BankReference: text(bankRef), PaidAt: &paidAt, RecordedBy: staffID(a), ID: p.ID, OldStatus: PayoutApproved,
	})
	if err != nil {
		return Payout{}, fmt.Errorf("ghi đã trả: %w", err)
	}
	return out, w.closeIfDone(ctx, tx, r, a, now)
}

// MarkFailed ghi khoản đã duyệt mà chuyển khoản không thành: dòng sổ về lại kỳ sau.
func (w Writer) MarkFailed(ctx context.Context, tx pgx.Tx, payoutID uuid.UUID, version int64, reason string, a Actor, now time.Time) (Payout, error) {
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n < 3 || n > 500 {
		return Payout{}, invalid("reason")
	}
	q, p, r, err := lockApprovedPayout(ctx, tx, payoutID, version)
	if err != nil {
		return Payout{}, err
	}
	if err := q.ReleaseItems(ctx, store.ReleaseItemsParams{Now: now, PayoutID: p.ID}); err != nil {
		return Payout{}, fmt.Errorf("nhả dòng mục: %w", err)
	}
	out, err := q.SetPayoutStatus(ctx, store.SetPayoutStatusParams{Status: PayoutFailed, FailedReason: reason, ID: p.ID, OldStatus: PayoutApproved})
	if err != nil {
		return Payout{}, fmt.Errorf("ghi khoản lỗi: %w", err)
	}
	return out, w.closeIfDone(ctx, tx, r, a, now)
}

func (w Writer) closeIfDone(ctx context.Context, tx pgx.Tx, r Run, a Actor, now time.Time) error {
	ps, err := store.New(tx).RunPayouts(ctx, r.ID)
	if err != nil {
		return fmt.Errorf("đọc khoản của kỳ: %w", err)
	}
	for _, p := range ps {
		if p.AffiliatePayout.Status == PayoutApproved || p.AffiliatePayout.Status == PayoutDraft {
			return w.signal(ctx, tx, a.TenantID)
		}
	}
	r.Status, r.ClosedAt = RunClosed, &now
	_, err = w.saveRun(ctx, tx, r, a)
	return err
}

// ListRuns trả các kỳ chi, mới nhất trước.
func ListRuns(ctx context.Context, tx pgx.Tx) ([]RunRow, error) {
	rows, err := store.New(tx).ListRuns(ctx)
	if err != nil {
		return nil, fmt.Errorf("danh sách kỳ chi: %w", err)
	}
	return rows, nil
}

// RunTotals là số khoản phải trả (nháp, đã duyệt, đã trả), đã trả và ba tổng tiền của các khoản phải trả của một kỳ:
// Gross - Tax = Net.
type RunTotals struct {
	Payable, Paid   int32
	Gross, Tax, Net int64
}

// SumPayouts cộng các khoản của một kỳ; phải khớp câu ListRuns.
func SumPayouts(ps []PayoutRow) RunTotals {
	var t RunTotals
	for _, r := range ps {
		p := r.AffiliatePayout
		switch p.Status {
		case PayoutPaid:
			t.Paid++
		case PayoutDraft, PayoutApproved:
		default: // bị chặn, dồn kỳ sau, chuyển lỗi: không trả trong kỳ này
			continue
		}
		t.Payable++
		t.Gross += p.Gross
		t.Tax += p.TaxWithheld
		t.Net += p.Net
	}
	return t
}

// GetRun đọc kỳ chi và các khoản của nó.
func GetRun(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Run, []PayoutRow, error) {
	q := store.New(tx)
	r, err := q.GetRun(ctx, id)
	if err := found(err, ErrNotFound, "đọc kỳ chi"); err != nil {
		return Run{}, nil, err
	}
	ps, err := q.RunPayouts(ctx, id)
	if err != nil {
		return Run{}, nil, fmt.Errorf("đọc khoản của kỳ: %w", err)
	}
	return r, ps, nil
}

// PortalPayouts trả khoản (kỳ thật) của CTV cho trang CTV.
func PortalPayouts(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID) ([]store.ListAffiliatePayoutsRow, error) {
	rows, err := store.New(tx).ListAffiliatePayouts(ctx, affiliateID)
	if err != nil {
		return nil, fmt.Errorf("khoản chi của CTV: %w", err)
	}
	return rows, nil
}

// Export dựng tệp Excel của kỳ đã duyệt (hay đã đóng): trang "Chuyển khoản" (số tài khoản đầy đủ) và "Bảng kê thuế".
// Kỳ thử ghi rõ BẢN THỬ. Bên gọi phải có quyền xem hồ sơ nhận tiền và ghi audit.
func (w Writer) Export(ctx context.Context, tx pgx.Tx, runID uuid.UUID, a Actor) ([]byte, string, error) { //nolint:gocognit // một luật nghiệp vụ đọc liền từ trên xuống; tách hàm chỉ thêm tham số
	if w.Keys == nil {
		return nil, "", ErrKeysMissing
	}
	q := store.New(tx)
	r, err := q.GetRun(ctx, runID)
	if err := found(err, ErrNotFound, "đọc kỳ chi"); err != nil {
		return nil, "", err
	}
	if r.Status == RunCancelled {
		return nil, "", ErrInvalidTransition
	}
	if err := requirePayable(ctx, q, r.ID); err != nil {
		return nil, "", err
	}
	var rows []store.ExportRowsRow
	for _, st := range []string{PayoutApproved, PayoutPaid, PayoutDraft} {
		if st == PayoutDraft && r.Kind != RunTrial {
			continue
		}
		part, err := q.ExportRows(ctx, store.ExportRowsParams{RunID: runID, Status: st})
		if err != nil {
			return nil, "", fmt.Errorf("đọc khoản để xuất: %w", err)
		}
		rows = append(rows, part...)
	}
	title := "ELIMAZ HH " + r.Period
	bank := xlsx.Sheet{Name: "Chuyển khoản", Header: []string{"STT", "Mã CTV", "Tên chủ tài khoản", "Ngân hàng", "Mã BIN", "Số tài khoản", "Số tiền", "Nội dung"}}
	taxs := xlsx.Sheet{Name: "Bảng kê thuế", Header: []string{"Mã CTV", "Họ tên", "Mã số thuế", "4 số cuối CCCD", "Tổng hoa hồng", "Thuế khấu trừ", "Thực nhận", "Có bản cam kết"}}
	if r.Kind == RunTrial {
		bank.Rows = append(bank.Rows, []any{"BẢN THỬ — KHÔNG CHUYỂN KHOẢN"})
		taxs.Rows = append(taxs.Rows, []any{"BẢN THỬ"})
	}
	open := func(col string, ct []byte, kid string, row uuid.UUID) (string, error) {
		if len(ct) == 0 {
			return "", nil
		}
		b, err := w.Keys.Open(ct, kid, fieldcrypt_aad(a.TenantID, col, row))
		if err != nil {
			return "", fmt.Errorf("giải mã %s: %w", col, err)
		}
		return string(b), nil
	}
	for i, x := range rows {
		acct, err := open("bank_account_enc", x.BankAccountEnc, x.BankAccountKid.String, x.AffiliateID)
		if err != nil {
			return nil, "", err
		}
		tax, err := open("tax_code_enc", x.TaxCodeEnc, x.TaxCodeKid.String, x.AffiliateID)
		if err != nil {
			return nil, "", err
		}
		commit := "Không"
		if x.TaxCommitment.Valid && x.TaxCommitment.Bool {
			commit = "Có"
		}
		bank.Rows = append(bank.Rows, []any{i + 1, x.Code.String, x.AccountHolder.String, x.BankName.String, x.BankBin.String, acct, xlsx.Number(x.Net), title + " " + x.Code.String})
		taxs.Rows = append(taxs.Rows, []any{
			x.Code.String, x.FullName, tax, x.IDNumberLast4.String,
			xlsx.Number(x.Gross), xlsx.Number(x.TaxWithheld), xlsx.Number(x.Net), commit,
		})
	}
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, []xlsx.Sheet{bank, taxs}); err != nil {
		return nil, "", fmt.Errorf("dựng tệp Excel: %w", err)
	}
	name := fmt.Sprintf("hoa-hong-ctv-%s-%s.xlsx", r.Period, r.Kind)
	return buf.Bytes(), name, nil
}

// BlockedLabel dịch lý do chặn sang chữ cho màn hình.
func BlockedLabel(code string) string {
	return map[string]string{
		BlockIdentity: "Chưa xác thực danh tính", BlockNoProfile: "Chưa có hồ sơ nhận tiền", BlockProfile: "Hồ sơ nhận tiền chưa duyệt",
		BlockTerms: "Chưa chấp nhận điều khoản hiện hành", BlockSuspended: "CTV đang tạm dừng", BlockClosed: "CTV đã đóng",
		BlockTax: "Chính sách thuế chưa xác nhận",
	}[code]
}

// YearPaid là đã chi, thuế đã khấu trừ, số kỳ có khoản đã trả từ đầu năm.
type YearPaid = store.PaidSinceRow

// PaidThisYear trả đã chi từ 0 giờ 1/1 của năm chứa now (giờ Việt Nam).
func PaidThisYear(ctx context.Context, tx pgx.Tx, now time.Time) (YearPaid, error) {
	t := now.In(vnZone)
	out, err := store.New(tx).PaidSince(ctx, time.Date(t.Year(), 1, 1, 0, 0, 0, 0, vnZone))
	if err != nil {
		return YearPaid{}, fmt.Errorf("đã chi trong năm: %w", err)
	}
	return out, nil
}

// requirePayable: mọi điều kiện của khoản thật chờ chuyển, kiểm lúc duyệt kỳ và lúc xuất bảng chuyển khoản.
func requirePayable(ctx context.Context, q *store.Queries, runID uuid.UUID) error {
	if err := requireVerifiedProfiles(ctx, q, runID); err != nil {
		return err
	}
	if err := requireActiveAffiliates(ctx, q, runID); err != nil {
		return err
	}
	return requireProvenIdentities(ctx, q, runID)
}

// requireVerifiedProfiles: hồ sơ nhận tiền của mọi khoản thật chờ chuyển phải đang được duyệt. CTV hay nhân viên sửa số
// tài khoản sau khi lập kỳ thì hồ sơ về chưa duyệt; kế toán duyệt lại hồ sơ rồi mới duyệt kỳ, xuất bảng chuyển khoản.
func requireVerifiedProfiles(ctx context.Context, q *store.Queries, runID uuid.UUID) error {
	n, err := q.UnverifiedPayouts(ctx, runID)
	if err != nil {
		return fmt.Errorf("kiểm hồ sơ nhận tiền của kỳ: %w", err)
	}
	if n > 0 {
		return ErrProfileUnverified
	}
	return nil
}

// requireActiveAffiliates: CTV của mọi khoản thật chờ chuyển phải đang hoạt động. Tạm dừng hay đóng CTV sau khi lập kỳ: kỳ
// nháp Làm mới (khoản sang bị chặn), kỳ đã duyệt ghi Chuyển lỗi cho khoản đó. RecordPaid không gọi: tiền có thể đã chuyển.
func requireActiveAffiliates(ctx context.Context, q *store.Queries, runID uuid.UUID) error {
	n, err := q.InactivePayouts(ctx, runID)
	if err != nil {
		return fmt.Errorf("kiểm trạng thái CTV của kỳ: %w", err)
	}
	if n > 0 {
		return ErrAffiliateSuspended
	}
	return nil
}

// requireProvenIdentities: CTV của mọi khoản thật chờ chuyển phải đang có dấu đã xác thực danh tính. Đổi họ tên hay SĐT sau
// khi lập kỳ xóa dấu này: xác thực lại rồi làm tiếp, hoặc gỡ như requireActiveAffiliates. RecordPaid không gọi.
func requireProvenIdentities(ctx context.Context, q *store.Queries, runID uuid.UUID) error {
	n, err := q.UnprovenPayouts(ctx, runID)
	if err != nil {
		return fmt.Errorf("kiểm danh tính CTV của kỳ: %w", err)
	}
	if n > 0 {
		return ErrIdentityUnverified
	}
	return nil
}
