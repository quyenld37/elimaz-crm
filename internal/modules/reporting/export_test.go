package reporting

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Cửa cho test gói reporting_test (EXPLAIN của câu dựng lúc chạy, Task 234): dựng câu một trang của báo cáo tồn và xuất
// nhập tồn như lúc chạy thật.

// StockQuery dựng câu của báo cáo tồn (day rỗng: hôm nay) với phạm vi s, phần lọc pg.
func StockQuery(s DataScope, pg StockPage, day string) (string, []any, error) {
	a, err := pg.resolve()
	if err != nil {
		return "", nil, err
	}
	b := &sqlBuilder{}
	q, err := stockSQL(s, a, day, b)
	return q, b.args, err
}

// StockMatchQuery dựng câu của báo cáo tồn hôm nay với chữ tìm, mức tồn m.
func StockMatchQuery(s DataScope, m StockMatch) (string, []any, error) {
	a, err := StockPage{}.resolve()
	if err != nil {
		return "", nil, err
	}
	if err := m.apply(&a); err != nil {
		return "", nil, err
	}
	b := &sqlBuilder{}
	q, err := stockSQL(s, a, "", b)
	return q, b.args, err
}

// MovementsQuery dựng câu xuất nhập tồn kỳ p với phạm vi s.
func MovementsQuery(s DataScope, p MovementsParams) (string, []any, error) {
	period, a, err := p.resolve()
	if err != nil {
		return "", nil, err
	}
	b := &sqlBuilder{}
	q, err := movementsSQL(s, a, period, b)
	return q, b.args, err
}

// HoldRunSlots chiếm mọi chỗ chạy của h (test hết chỗ); hàm trả về nhả lại.
func HoldRunSlots(h *RunHandler) (release func()) {
	n := cap(h.slots)
	for range n {
		h.slots <- struct{}{}
	}
	return func() {
		for range n {
			<-h.slots
		}
	}
}

// RateText là rateText (tỷ lệ phần vạn ra chữ của tệp xuất) cho test gói reporting_test.
func RateText(bp *int32) string { return rateText(bp) }

// StockExportRowsAt là stockExportRowsAt (dòng của tệp tồn với đồng hồ clock; Task 244).
func StockExportRowsAt(ctx context.Context, tx pgx.Tx, s DataScope, p *StockParams, clock func() time.Time, emit func([]xlsx.Cell) error) error {
	return stockExportRowsAt(ctx, tx, s, p, clock, emit)
}
