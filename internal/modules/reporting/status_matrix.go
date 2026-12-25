package reporting

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Báo cáo Đơn hàng theo trạng thái (docs/plan/ky-thuat/bao-cao-may-chu.md, PR BC-4): đơn giao hàng chưa xóa của kỳ, mỗi
// đơn đúng một trong 17 cột của orderview.ReportColumns theo trạng thái hiện tại, chia dòng theo ngày, tháng, kho, nhân
// viên hay nguồn đơn.

// DateBasis là ngày xếp đơn vào kỳ: orderview.DateCreated, DateHandedOver, DateDelivered.
type DateBasis = orderview.DateBasis

// Cách chia dòng của ma trận. RowByChannel là tab Kênh bán của Nhanh: mỗi dòng một nguồn đơn (docs/plan/bao-cao.md việc
// 3).
const (
	RowByDay       = "day"
	RowByMonth     = "month"
	RowByWarehouse = "warehouse"
	RowByStaff     = "staff"
	RowByChannel   = "channel"
)

// rowBys trả mọi cách chia dòng.
func rowBys() []string {
	return []string{RowByDay, RowByMonth, RowByWarehouse, RowByStaff, RowByChannel}
}

// NoneKey là khóa của dòng đơn chưa gán nhân viên, không rõ nguồn.
const NoneKey = "none"

const noSourceLabel = "Không rõ nguồn"

// errUnknownColumn: đơn có trạng thái không thuộc cột báo cáo nào (thêm trạng thái mới mà quên bảng cột); lỗi hệ thống.
var errUnknownColumn = errors.New("reporting: đơn không thuộc cột báo cáo nào")

// MatrixParams là tham số của ma trận: kỳ, cơ sở ngày, cách chia dòng, các kho của đơn (rỗng: mọi kho).
type MatrixParams struct {
	Period       Period
	Basis        DateBasis
	RowBy        string
	WarehouseIDs []uuid.UUID
}

// StatusCell là số đơn và tiền hàng sau mọi giảm giá (không gồm phí ship) của một ô.
type StatusCell struct{ Orders, Amount int64 }

func (a StatusCell) add(b StatusCell) StatusCell {
	return StatusCell{a.Orders + b.Orders, a.Amount + b.Amount}
}

// MatrixRow là một dòng của ma trận: khóa (YYYY-MM-DD, YYYY-MM, mã kho, mã nhân viên, mã nguồn, NoneKey, TotalKey), nhãn,
// và đủ 17 ô theo khóa cột, kể cả ô 0.
type MatrixRow struct {
	Key, Label string
	Cells      map[string]StatusCell
}

// Sum cộng cả 17 ô của dòng.
func (r MatrixRow) Sum() StatusCell {
	var out StatusCell
	for _, c := range r.Cells {
		out = out.add(c)
	}
	return out
}

func newMatrixRow(key, label string) MatrixRow {
	r := MatrixRow{Key: key, Label: label, Cells: make(map[string]StatusCell, len(orderview.ReportColumns()))}
	for _, c := range orderview.ReportColumns() {
		r.Cells[string(c)] = StatusCell{}
	}
	return r
}

// StatusMatrix tính ma trận trạng thái cho phạm vi s bằng một câu, nên cộng các dòng luôn bằng Tổng. Chỉ có dòng có đơn:
// ngày, tháng mới nhất trước; kho, nhân viên, nguồn theo tên, dòng NoneKey đứng cuối. Thiếu người bán, thiếu kỳ, cơ sở
// ngày hay cách chia dòng lạ → ErrBadParams.
func StatusMatrix(ctx context.Context, tx pgx.Tx, s DataScope, p MatrixParams) (rows []MatrixRow, total MatrixRow, err error) {
	cells, err := matrixCells(ctx, tx, s, p)
	if err != nil {
		return nil, MatrixRow{}, err
	}
	return foldMatrix(p.RowBy, cells)
}

// matrixCell là một ô đọc từ database: khóa dòng, tên của khóa (rỗng khi không có), cột.
type matrixCell struct {
	Key, Name, Column string
	Cell              StatusCell
}

// foldMatrix gom các ô thành dòng và Tổng.
func foldMatrix(rowBy string, cells []matrixCell) (rows []MatrixRow, total MatrixRow, err error) {
	rows, total = []MatrixRow{}, newMatrixRow(TotalKey, totalLabel)
	at := map[string]int{}
	for _, c := range cells {
		if _, ok := total.Cells[c.Column]; !ok {
			return nil, MatrixRow{}, fmt.Errorf("cột %q: %w", c.Column, errUnknownColumn)
		}
		i, ok := at[c.Key]
		if !ok {
			i = len(rows)
			at[c.Key], rows = i, append(rows, newMatrixRow(c.Key, matrixLabel(rowBy, c.Key, c.Name)))
		}
		rows[i].Cells[c.Column] = rows[i].Cells[c.Column].add(c.Cell)
		total.Cells[c.Column] = total.Cells[c.Column].add(c.Cell)
	}
	slices.SortFunc(rows, func(a, b MatrixRow) int {
		if rowBy == RowByDay || rowBy == RowByMonth {
			return cmp.Compare(b.Key, a.Key)
		}
		return compareNamed(a.Key, a.Label, b.Key, b.Label)
	})
	return rows, total, nil
}

// compareNamed xếp theo tên không phân biệt hoa thường, cùng tên theo khóa; NoneKey đứng cuối.
func compareNamed(aKey, aLabel, bKey, bLabel string) int {
	if (aKey == NoneKey) != (bKey == NoneKey) {
		if aKey == NoneKey {
			return 1
		}
		return -1
	}
	return cmp.Or(cmp.Compare(strings.ToLower(aLabel), strings.ToLower(bLabel)), cmp.Compare(aKey, bKey))
}

// matrixLabel là nhãn của dòng có khóa key; name là tên đọc từ view, rỗng khi không có.
func matrixLabel(rowBy, key, name string) string {
	switch rowBy {
	case RowByDay:
		return rowLabel(DimDay, key, "")
	case RowByMonth:
		if t, err := time.Parse("2006-01", key); err == nil {
			return t.Format("01/2006")
		}
		return key
	case RowByStaff:
		if key == NoneKey {
			return "Chưa gán"
		}
	case RowByChannel:
		if key == NoneKey {
			return noSourceLabel
		}
	}
	return orDefault(name, unknownLabel)
}

// StatusMatrix tính ma trận trạng thái cho người gọi u. p.Period bị bỏ qua, kỳ đọc từ pp và trả lại; kỳ sai → lỗi của
// ParsePeriod. Như Overview: không lấy chỗ của báo cáo, câu vẫn bị hạn giờ của TxReport.
func (r *Interactive) StatusMatrix(ctx context.Context, u identity.AuthUser, pp PeriodParams, p MatrixParams,
) (period Period, rows []MatrixRow, total MatrixRow, err error) {
	if p.Period, err = pp.Period(); err != nil {
		return Period{}, nil, MatrixRow{}, err
	}
	if err = r.readScoped(ctx, u, func(tx pgx.Tx, s DataScope) (err error) {
		rows, total, err = StatusMatrix(ctx, tx, s, p)
		return err
	}); err != nil {
		return Period{}, nil, MatrixRow{}, fmt.Errorf("ma trận trạng thái: %w", err)
	}
	return p.Period, rows, total, nil
}
