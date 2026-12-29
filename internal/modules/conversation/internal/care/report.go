package care

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
)

// maxReportRows: danh sách dưới báo cáo chỉ hiện chừng này việc gần nhất.
const maxReportRows = 50

// Số trên báo cáo mà bấm vào thì có danh sách.
const (
	MetricTotal   = "total"
	MetricLate    = "late"
	MetricMissed  = "missed"
	MetricUnhappy = "unhappy"
	MetricRebuy   = "rebuy"
)

// Goods là mẫu và size của một biến thể. Tên mẫu, size không phải dữ liệu cá nhân.
type Goods struct{ Product, Size string }

// Catalog tra mẫu, size của các biến thể; mã không tra được thì không có trong kết quả.
type Catalog = func(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) (map[uuid.UUID]Goods, error)

// Share là count trên tổng of.
type Share struct{ Count, Of int }

// Count là số khách của một size hay một lý do.
type Count struct {
	Name string
	N    int
}

// UnhappyProduct là một mẫu có khách chưa hài lòng. Customers đếm mỗi khách một lần; đơn nhiều món thì tính cho mọi món.
type UnhappyProduct struct {
	Product        string
	Customers      int
	Sizes, Reasons []Count
}

// Rebuy là khách mua lại sau khi được chăm sóc theo một kịch bản.
type Rebuy struct {
	Kind string
	Share
}

// Report là báo cáo của một kỳ.
type Report struct {
	Total           int
	OnTime, Reached Share
	Unhappy         []UnhappyProduct
	Rebuy           []Rebuy
}

// ReportRow là một dòng của danh sách dưới báo cáo. Contact rỗng: việc quá hạn chưa ai làm. LateDays: số ngày trễ so với
// hạn; RebuyDays: mua lại sau mấy ngày; nil khi không phải danh sách đó.
type ReportRow struct {
	ID                  uuid.UUID
	Customer            Customer
	Kind                string
	At                  time.Time
	Done                bool
	Contact, ReasonName string
	LateDays, RebuyDays *int
}

func since(now time.Time, days int) (time.Time, error) {
	if days < 1 || days > maxDays {
		return time.Time{}, ErrInvalidInput
	}
	return dayStart(now, 1-days), nil
}

// GetReport trả báo cáo của days ngày tới nay, tính cả hôm nay.
func GetReport(ctx context.Context, tx pgx.Tx, days int, goods Catalog, now time.Time) (Report, error) {
	from, err := since(now, days)
	if err != nil {
		return Report{}, err
	}
	q := store.New(tx)
	t, err := q.CareReportTotals(ctx, store.CareReportTotalsParams{Since: from, Now: now})
	if err != nil {
		return Report{}, fmt.Errorf("đếm việc của kỳ: %w", err)
	}
	out := Report{
		Total: int(t.Total), OnTime: Share{int(t.OnTime), int(t.Total)}, Reached: Share{int(t.Reached), int(t.Done)}, Rebuy: []Rebuy{},
	}
	rebuy, err := q.CareReportRebuy(ctx, store.CareReportRebuyParams{Since: from, Now: now})
	if err != nil {
		return Report{}, fmt.Errorf("đếm khách mua lại: %w", err)
	}
	for _, k := range ruleKinds() {
		if i := slices.IndexFunc(rebuy, func(r store.CareReportRebuyRow) bool { return r.Kind == k }); i >= 0 {
			out.Rebuy = append(out.Rebuy, Rebuy{Kind: k, Share: Share{int(rebuy[i].Bought), int(rebuy[i].Customers)}})
		}
	}
	list, err := unhappyOf(ctx, tx, from, now, goods)
	if err != nil {
		return Report{}, err
	}
	out.Unhappy = groupUnhappy(list)
	return out, nil
}

// complaint là một lần khách chưa hài lòng về một món.
type complaint struct {
	store.CareReportUnhappyRow

	goods  Goods
	reason string
}

func unhappyOf(ctx context.Context, tx pgx.Tx, from, now time.Time, goods Catalog) ([]complaint, error) {
	rows, err := store.New(tx).CareReportUnhappy(ctx, store.CareReportUnhappyParams{Since: from, Now: now})
	if err != nil {
		return nil, fmt.Errorf("đọc khách chưa hài lòng: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.VariantID
	}
	known, err := goods(ctx, tx, ids)
	if err != nil {
		return nil, fmt.Errorf("tra món khách chưa hài lòng: %w", err)
	}
	reasons, err := ListReasons(ctx, tx)
	if err != nil {
		return nil, err
	}
	out := make([]complaint, len(rows))
	for i, r := range rows {
		c := complaint{CareReportUnhappyRow: r, goods: known[r.VariantID]}
		if c.goods.Product == "" {
			c.goods.Product = r.NameSnapshot
		}
		c.reason = reasonName(reasons, r.ReasonID.String)
		out[i] = c
	}
	return out, nil
}

func reasonName(list []Reason, id string) string {
	if r := reasonByID(list, id); r != nil {
		return r.Name
	}
	return ""
}

// people đếm khách khác nhau theo tên.
type people map[string]map[uuid.UUID]bool

func (p people) add(name string, root uuid.UUID) {
	if name == "" {
		return
	}
	if p[name] == nil {
		p[name] = map[uuid.UUID]bool{}
	}
	p[name][root] = true
}

// counts trả số khách, nhiều trước.
func (p people) counts() []Count {
	out := make([]Count, 0, len(p))
	for name, roots := range p {
		out = append(out, Count{Name: name, N: len(roots)})
	}
	slices.SortFunc(out, func(a, b Count) int { return cmp.Or(cmp.Compare(b.N, a.N), cmp.Compare(a.Name, b.Name)) })
	return out
}

func groupUnhappy(list []complaint) []UnhappyProduct {
	products, sizes, reasons := people{}, map[string]people{}, map[string]people{}
	for _, c := range list {
		name := c.goods.Product
		if products[name] == nil {
			sizes[name], reasons[name] = people{}, people{}
		}
		products.add(name, c.RootID)
		sizes[name].add(c.goods.Size, c.RootID)
		reasons[name].add(c.reason, c.RootID)
	}
	out := make([]UnhappyProduct, 0, len(products))
	for _, p := range products.counts() {
		out = append(out, UnhappyProduct{
			Product: p.Name, Customers: p.N, Sizes: sizes[p.Name].counts(), Reasons: reasons[p.Name].counts(),
		})
	}
	return out
}

// ListReportRows trả tối đa 50 dòng gần nhất của một số trên báo cáo. key: tên mẫu của MetricUnhappy, kịch bản của
// MetricRebuy; các số khác để rỗng.
func ListReportRows(ctx context.Context, tx pgx.Tx, days int, metric, key string, goods Catalog, now time.Time) ([]ReportRow, error) {
	from, err := since(now, days)
	if err != nil {
		return nil, err
	}
	var rows []ReportRow
	var roots []uuid.UUID
	switch metric {
	case MetricUnhappy:
		rows, roots, err = unhappyRows(ctx, tx, from, key, goods, now)
	case MetricTotal, MetricLate, MetricMissed, MetricRebuy:
		rows, roots, err = taskRows(ctx, tx, from, metric, key, now)
	default:
		return nil, ErrInvalidInput
	}
	if err != nil {
		return nil, err
	}
	who, err := customersOf(ctx, store.New(tx), roots)
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].Customer = who[roots[i]]
	}
	return rows, nil
}

func unhappyRows(ctx context.Context, tx pgx.Tx, from time.Time, product string, goods Catalog, now time.Time,
) (rows []ReportRow, roots []uuid.UUID, err error) {
	list, err := unhappyOf(ctx, tx, from, now, goods)
	if err != nil {
		return nil, nil, err
	}
	for _, c := range list {
		// Mỗi khách một dòng, lần gần nhất, để khớp số đã bấm.
		if c.goods.Product != product || slices.Contains(roots, c.RootID) || len(rows) == maxReportRows {
			continue
		}
		roots = append(roots, c.RootID)
		rows = append(rows, ReportRow{
			ID: c.ID, Kind: cmp.Or(c.Kind.String, KindOther), At: c.CreatedAt, Done: true, Contact: c.Contact, ReasonName: c.reason,
		})
	}
	return rows, roots, nil
}

func taskRows(ctx context.Context, tx pgx.Tx, from time.Time, metric, kind string, now time.Time,
) (rows []ReportRow, roots []uuid.UUID, err error) {
	list, err := store.New(tx).CareReportTasks(ctx, store.CareReportTasksParams{
		Metric: metric, Kind: kind, Since: from, Now: now, Lim: maxReportRows,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc việc của báo cáo: %w", err)
	}
	reasons, err := ListReasons(ctx, tx)
	if err != nil {
		return nil, nil, err
	}
	for _, r := range list {
		row := ReportRow{ID: r.ID, Kind: r.Kind, At: r.At, Done: r.Done}
		if r.Done { // việc quá hạn còn mở: kết quả cũ (không nghe máy, hẹn lại) chưa phải kết quả của việc
			row.Contact, row.ReasonName = r.Contact, reasonName(reasons, r.ReasonID.String)
		}
		switch metric {
		case MetricLate:
			end := now
			if r.Done {
				end = r.At
			}
			row.LateDays = new(daysBetween(r.DueAt, end))
		case MetricRebuy:
			row.RebuyDays = new(daysBetween(r.At, r.BoughtAt))
		}
		roots, rows = append(roots, r.RootID), append(rows, row)
	}
	return rows, roots, nil
}

// daysBetween là số ngày lịch (giờ Việt Nam) từ a tới b.
func daysBetween(a, b time.Time) int {
	return int(dayStart(b, 0).Sub(dayStart(a, 0)) / (24 * time.Hour))
}
