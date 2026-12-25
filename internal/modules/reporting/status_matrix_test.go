package reporting

import (
	"errors"
	"testing"
)

// Gom các ô (dòng, cột) thành bảng, không cần database: đủ 17 khóa kể cả ô 0; ngày, tháng mới nhất trước; tên theo chữ
// cái, dòng chưa gán đứng cuối; Tổng cộng mọi dòng; cột lạ là lỗi, không lặng lẽ bỏ đơn.
func TestStatusMatrix_Fold(t *testing.T) {
	t.Parallel()
	rows, total, err := foldMatrix(RowByStaff, []matrixCell{
		{Key: "none", Column: "new", Cell: StatusCell{1, 10}},
		{Key: "u2", Name: "bình", Column: "new", Cell: StatusCell{2, 20}},
		{Key: "u1", Name: "An", Column: "delivered", Cell: StatusCell{3, 30}},
		{Key: "u1", Name: "An", Column: "new", Cell: StatusCell{4, 40}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got, want := matrixText(rows), "u1 An: delivered=3 new=4; u2 bình: new=2; none Chưa gán: new=1"; got != want {
		t.Errorf("dòng %q, mong %q", got, want)
	}
	if total.Key != TotalKey || total.Label != "Tổng" || len(total.Cells) != 17 || total.Cells["new"] != (StatusCell{7, 70}) ||
		total.Sum() != (StatusCell{10, 100}) {
		t.Errorf("Tổng %+v", total)
	}
	days, _, err := foldMatrix(RowByDay, []matrixCell{
		{Key: "2026-11-16", Column: "new", Cell: StatusCell{1, 1}}, {Key: "2026-11-17", Column: "new", Cell: StatusCell{1, 1}},
	})
	if got, want := matrixText(days), "2026-11-17 17/11/2026: new=1; 2026-11-16 16/11/2026: new=1"; err != nil || got != want {
		t.Errorf("ngày %q (lỗi %v), mong %q", got, err, want)
	}
	empty, zero, err := foldMatrix(RowByMonth, nil)
	if err != nil || empty == nil || len(empty) != 0 || len(zero.Cells) != 17 {
		t.Errorf("rỗng: %v %+v (lỗi %v)", empty, zero, err)
	}
	if _, _, err := foldMatrix(RowByDay, []matrixCell{{Key: "2026-11-16", Cell: StatusCell{1, 1}}}); !errors.Is(err, errUnknownColumn) {
		t.Errorf("cột lạ: lỗi %v", err)
	}
}
