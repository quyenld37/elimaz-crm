package reporting

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting/internal/store"
)

// Sổ kế toán đã lưu (docs/plan/ke-toan.md việc 3): lưu là máy chủ tự tính lại sổ theo bộ lọc rồi ghi cả các dòng, nên số đã
// lưu luôn là số của máy chủ lúc lưu và không đổi khi đơn đổi sau đó (bảng chỉ ghi thêm). Ai xem, xét theo quyền lúc mở:
// người xem được mọi Page (report.sales.read toàn shop) mở được mọi sổ; người chỉ có vài Page chỉ mở được sổ do chính mình
// lưu khi các Page lúc lưu còn nằm trong quyền hiện tại (sổ cả shop thì không mở lại được sau khi bị thu quyền).

// Ba sổ doanh thu của Thông tư 152/2025/TT-BTC. S1a không có thuế, S2a có GTGT và TNCN, S2b chỉ có GTGT.
const (
	LedgerS1a = "s1a"
	LedgerS2a = "s2a"
	LedgerS2b = "s2b"
)

const (
	// maxSavedLedgerRows là số dòng tối đa của một sổ đã lưu; quá thì thu hẹp kỳ (ErrRangeTooLong).
	maxSavedLedgerRows = 20_000
	// maxLedgerIndustry là số ký tự tối đa của tên nhóm ngành nghề.
	maxLedgerIndustry = 200
	// savedLedgerListLimit là số sổ đã lưu trả về, mới nhất trước.
	savedLedgerListLimit = 100
)

// SaveLedgerInput là sổ cần lưu: loại sổ, bộ lọc như GET sổ, và tên nhóm ngành nghề in trên sổ có thuế.
type SaveLedgerInput struct {
	Kind     string
	Params   LedgerReportParams
	Industry string
}

// SavedLedger là một sổ đã lưu. VatRate, PitRate nil khi sổ không có cột đó. Ledger chỉ có khi đọc một sổ (GetSavedLedger);
// Total.Shipping chỉ có khi lưu và khi đọc một sổ, danh sách không kèm.
type SavedLedger struct {
	ID               uuid.UUID
	Kind             string
	Period           Period
	Channels         []string
	VatRate, PitRate *int
	Industry         string
	RowCount         int
	Total            LedgerTotal
	SavedBy          uuid.UUID
	SavedByName      string
	SavedAt          time.Time
	// FullScope: lúc lưu người lưu xem được mọi Page; false là sổ chỉ gồm đơn của một số Page.
	FullScope bool
	Ledger    *Ledger
}

// checkSavedLedger kiểm loại sổ khớp thuế suất và tên ngành nghề; trả kỳ đã đọc.
func checkSavedLedger(in SaveLedgerInput) (Period, error) {
	if err := in.Params.Validate(); err != nil {
		return Period{}, err
	}
	vat, pit := in.Params.VatRate != nil, in.Params.PitRate != nil
	var ok bool
	switch in.Kind {
	case LedgerS1a:
		ok = !vat && !pit
	case LedgerS2a:
		ok = vat && pit
	case LedgerS2b:
		ok = vat && !pit
	default:
		return Period{}, fmt.Errorf("sổ %q: %w", in.Kind, ErrBadParams)
	}
	if !ok {
		return Period{}, fmt.Errorf("sổ %s không khớp thuế suất: %w", in.Kind, ErrBadParams)
	}
	if n := utf8.RuneCountInString(in.Industry); n > maxLedgerIndustry || (in.Kind != LedgerS1a) != (n > 0) {
		return Period{}, fmt.Errorf("ngành nghề của sổ %s dài %d ký tự: %w", in.Kind, n, ErrBadParams)
	}
	return in.Params.Period()
}

// salesPages là phạm vi bán hàng hiện tại của u: all khi xem được đơn của mọi Page, không thì các Page được xem (không nil,
// để so với cột page_ids).
func salesPages(u identity.AuthUser) (all bool, pages []uuid.UUID) {
	all, ids := scopeIDs(u.Grants, permSalesRead, identity.ScopePage)
	if all || ids == nil {
		return all, []uuid.UUID{}
	}
	return false, ids
}

// SaveLedger tính sổ theo in trong phạm vi của u rồi lưu kèm các dòng, trong tx của bên gọi (ngữ cảnh tenant). Loại sổ lạ,
// thuế suất không khớp loại sổ, thiếu hay thừa ngành nghề → ErrBadParams; u không xem được Page nào → ErrForbidden; quá
// maxSavedLedgerRows dòng → ErrRangeTooLong.
func SaveLedger(ctx context.Context, tx pgx.Tx, u identity.AuthUser, in SaveLedgerInput, now time.Time) (SavedLedger, error) {
	period, err := checkSavedLedger(in)
	if err != nil {
		return SavedLedger{}, err
	}
	seller, err := OwnSeller(ctx, tx)
	if err != nil {
		return SavedLedger{}, err
	}
	scope := ScopeFor(u, seller)
	if scope.NoSales() {
		return SavedLedger{}, fmt.Errorf("lưu sổ: %w", ErrForbidden)
	}
	p := in.Params
	l, err := SalesLedger(ctx, tx, scope, LedgerParams{Period: period, Channels: p.Channels, VatRate: p.VatRate, PitRate: p.PitRate})
	if err != nil {
		return SavedLedger{}, err
	}
	if len(l.Rows) > maxSavedLedgerRows {
		return SavedLedger{}, fmt.Errorf("sổ %d dòng, lưu tối đa %d: %w", len(l.Rows), maxSavedLedgerRows, ErrRangeTooLong)
	}
	body, err := json.Marshal(l)
	if err != nil {
		return SavedLedger{}, fmt.Errorf("ghi sổ ra JSON: %w", err)
	}
	channels := p.Channels
	if channels == nil {
		channels = []string{}
	}
	pageIDs := []uuid.UUID{}
	if !scope.AllPages {
		pageIDs = scope.PageIDs
	}
	out := SavedLedger{
		Kind: in.Kind, Period: period, Channels: channels, VatRate: p.VatRate, PitRate: p.PitRate, Industry: in.Industry,
		RowCount: len(l.Rows), Total: l.Total, SavedBy: u.UserID, SavedAt: now.UTC(), FullScope: scope.AllPages,
	}
	ins, err := store.New(tx).InsertSavedLedger(ctx, store.InsertSavedLedgerParams{
		TenantID: u.TenantID, SellerID: seller, Ledger: in.Kind,
		PeriodFrom: pgDay(period.Start), PeriodTo: pgDay(period.End.AddDate(0, 0, -1)),
		Channels: channels, VatRate: pgRate(p.VatRate), PitRate: pgRate(p.PitRate), Industry: in.Industry,
		RowCount:    int32(len(l.Rows)), //nolint:gosec // đã chặn ở maxSavedLedgerRows
		TotalAmount: l.Total.Amount, TotalVat: pgTax(p.VatRate, l.Total.Vat), TotalPit: pgTax(p.PitRate, l.Total.Pit),
		Result: body, FullScope: scope.AllPages, PageIds: pageIDs, SavedBy: u.UserID, SavedAt: out.SavedAt,
	})
	if err != nil {
		return SavedLedger{}, fmt.Errorf("lưu sổ: %w", err)
	}
	out.ID, out.SavedByName = ins.ID, ins.SavedByName
	return out, nil
}

// pgDay là ngày giờ Việt Nam của mốc t cho cột date.
func pgDay(t time.Time) pgtype.Date {
	d := t.In(VN)
	return pgtype.Date{Time: time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, time.UTC), Valid: true}
}

// pgRate: thuế suất đã qua checkLedger (0 tới 10.000) nên vừa int32.
func pgRate(r *int) pgtype.Int4 {
	var v int
	if r != nil {
		v = *r
	}
	return pgtype.Int4{Int32: int32(v), Valid: r != nil}
}

func pgTax(rate *int, v int64) pgtype.Int8 {
	return pgtype.Int8{Int64: v, Valid: rate != nil}
}

// ListSavedLedgers liệt kê tối đa 100 sổ đã lưu mà u mở được, mới nhất trước, không kèm các dòng.
func ListSavedLedgers(ctx context.Context, tx pgx.Tx, u identity.AuthUser) ([]SavedLedger, error) {
	all, pages := salesPages(u)
	rows, err := store.New(tx).ListSavedLedgers(ctx, store.ListSavedLedgersParams{
		SeeAll: all, Viewer: u.UserID, ViewerPages: pages, Lim: savedLedgerListLimit,
	})
	if err != nil {
		return nil, fmt.Errorf("liệt kê sổ đã lưu: %w", err)
	}
	out := make([]SavedLedger, 0, len(rows))
	for _, r := range rows {
		s, err := savedLedgerOf(r)
		if err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, nil
}

// GetSavedLedger đọc sổ đã lưu id kèm các dòng. Không có, của tenant khác, hay u không mở được theo quyền hiện tại (xem đầu
// tệp) → ErrSavedLedgerNotFound.
func GetSavedLedger(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID) (SavedLedger, error) {
	all, pages := salesPages(u)
	r, err := store.New(tx).GetSavedLedger(ctx, store.GetSavedLedgerParams{ID: id, SeeAll: all, Viewer: u.UserID, ViewerPages: pages})
	if errors.Is(err, pgx.ErrNoRows) {
		return SavedLedger{}, fmt.Errorf("sổ đã lưu %s: %w", id, ErrSavedLedgerNotFound)
	}
	if err != nil {
		return SavedLedger{}, fmt.Errorf("đọc sổ đã lưu: %w", err)
	}
	out, err := savedLedgerOf(store.ListSavedLedgersRow{
		ID: r.ID, Ledger: r.Ledger, PeriodFrom: r.PeriodFrom, PeriodTo: r.PeriodTo, Channels: r.Channels, VatRate: r.VatRate,
		PitRate: r.PitRate, Industry: r.Industry, RowCount: r.RowCount, TotalAmount: r.TotalAmount, TotalVat: r.TotalVat,
		TotalPit: r.TotalPit, FullScope: r.FullScope, SavedBy: r.SavedBy, SavedAt: r.SavedAt, SavedByName: r.SavedByName,
	})
	if err != nil {
		return SavedLedger{}, err
	}
	var l Ledger
	if err := json.Unmarshal(r.Result, &l); err != nil {
		return SavedLedger{}, fmt.Errorf("đọc các dòng của sổ đã lưu %s: %w", id, err)
	}
	out.Ledger, out.Total = &l, l.Total
	return out, nil
}

func savedLedgerOf(r store.ListSavedLedgersRow) (SavedLedger, error) {
	period, err := ParsePeriod(r.PeriodFrom.Time.Format(dayLayout), r.PeriodTo.Time.Format(dayLayout), MaxDays)
	if err != nil {
		return SavedLedger{}, fmt.Errorf("kỳ của sổ đã lưu %s: %w", r.ID, err)
	}
	rate := func(v pgtype.Int4) *int {
		if !v.Valid {
			return nil
		}
		return new(int(v.Int32))
	}
	return SavedLedger{
		ID: r.ID, Kind: r.Ledger, Period: period, Channels: r.Channels, VatRate: rate(r.VatRate), PitRate: rate(r.PitRate),
		Industry: r.Industry, RowCount: int(r.RowCount),
		Total:   LedgerTotal{Amount: r.TotalAmount, Vat: r.TotalVat.Int64, Pit: r.TotalPit.Int64},
		SavedBy: r.SavedBy, SavedByName: r.SavedByName, SavedAt: r.SavedAt, FullScope: r.FullScope,
	}, nil
}
