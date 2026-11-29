package statement_test

import (
	"fmt"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash/internal/postings"
	"elimaz.com.vn/crm/internal/modules/cash/internal/statement"
)

// Mutation M3 (gremlins): phí trừ vào tiền về shop là phí + phí khác (cả hai dương).
func TestMutM3_EntriesOtherFee(t *testing.T) {
	t.Parallel()
	kind, es := statement.Entries(statement.Fact{COD: 630000, Fee: 32000, OtherFee: 3000}, statement.MatchMatched)
	want := []statement.Entry{
		{Account: postings.AccountCarrierHolding, Amount: -630000},
		{Account: postings.AccountShopReceived, Amount: 595000},
		{Account: postings.AccountCarrierFee, Amount: 35000},
	}
	if kind != postings.KindRemitted || fmt.Sprint(es) != fmt.Sprint(want) {
		t.Errorf("remitted: %s %v; muốn %v", kind, es, want)
	}
	if _, es := statement.Entries(statement.Fact{Fee: 20000, OtherFee: 5000}, statement.MatchFeeOnly); fmt.Sprint(es) !=
		fmt.Sprint([]statement.Entry{{Account: postings.AccountCarrierFee, Amount: 25000}, {Account: postings.AccountShopReceived, Amount: -25000}}) {
		t.Errorf("fee_only: %v", es)
	}
}

// exact là giới hạn vừa khít tệp elimaz_v1 4 cột (tiêu đề dài nhất "phi_van_chuyen" 14 ký tự).
func exact(content []byte, rows int) statement.Limits {
	return statement.Limits{MaxBytes: int64(len(content)), MaxRows: rows, MaxCols: 4, MaxCellLen: 14}
}

// Mutation M3 (gremlins): mỗi giới hạn đọc tệp (byte, số cột CSV và .xlsx, độ dài ô tiêu đề, số dòng .xlsx) cho qua
// đúng bằng giới hạn; chỉ vượt mới lỗi.
func TestMutM3_ParseLimitsExact(t *testing.T) {
	t.Parallel()
	csv := []byte("ma_van_don,tien_cod,phi_van_chuyen,thuc_nhan\nFK1,1000,0,1000\nFK2,2000,0,2000\n")
	xlsx := book(t, [][]string{
		{"ma_van_don", "tien_cod", "phi_van_chuyen", "thuc_nhan"}, {"FK1", "1000", "0", "1000"}, {"FK2", "2000", "0", "2000"},
	})
	for name, content := range map[string][]byte{"csv": csv, "xlsx": xlsx} {
		lines, err := statement.Parse(content, elimaz(), exact(content, 2))
		if err != nil || len(lines) != 2 {
			t.Errorf("%s vừa khít giới hạn: %d dòng, %v", name, len(lines), err)
		}
	}
	// Vượt một đơn vị mỗi giới hạn → lỗi (đối chứng: giới hạn thật sự được áp).
	for name, c := range map[string]struct {
		content []byte
		lim     statement.Limits
		code    string
	}{
		"byte":      {csv, statement.Limits{MaxBytes: int64(len(csv)) - 1, MaxRows: 2, MaxCols: 4, MaxCellLen: 14}, "too_large"},
		"cột csv":   {csv, statement.Limits{MaxBytes: 1 << 20, MaxRows: 2, MaxCols: 3, MaxCellLen: 14}, "too_many_columns"},
		"ô":         {csv, statement.Limits{MaxBytes: 1 << 20, MaxRows: 2, MaxCols: 4, MaxCellLen: 13}, "cell_too_long"},
		"dòng xlsx": {xlsx, statement.Limits{MaxBytes: 1 << 20, MaxRows: 1, MaxCols: 4, MaxCellLen: 14}, "too_many_rows"},
	} {
		if _, err := statement.Parse(c.content, elimaz(), c.lim); parseErr(t, err).Code != c.code {
			t.Errorf("%s vượt: %v; muốn %s", name, err, c.code)
		}
	}
}

// Mutation M3 (gremlins): dòng chỉ có ô đầu (mã vận đơn) không phải dòng trống; ô trống ở cuối dòng không làm hỏng
// việc đếm cột; số 18 chữ số (số 0 đứng đầu) vẫn đọc; ngày Excel nhận đúng 1…2.958.465.
func TestMutM3_ParseWidthAndDates(t *testing.T) {
	t.Parallel()
	head := "ma_van_don,tien_cod,phi_van_chuyen,thuc_nhan\n"
	if _, err := parse(t, []byte(head+"FK1,1000,0,1000\nFK2\n")); *parseErr(t, err) !=
		(statement.ParseError{Code: "missing_value", Column: "tien_cod", Line: 3}) {
		t.Errorf("dòng chỉ có mã: %v; muốn missing_value tien_cod dòng 3", err)
	}
	if lines, err := parse(t, []byte(head+"FK1,1000,0,1000,,\n")); err != nil || len(lines) != 1 || lines[0].COD != 1000 {
		t.Errorf("ô trống cuối dòng: %v, %v", lines, err)
	}
	if n, err := statement.ParseAmount("000000000000000007"); err != nil || n != 7 {
		t.Errorf("18 chữ số: %d, %v", n, err)
	}
	dateHead := []string{"ma_van_don", "tien_cod", "phi_van_chuyen", "thuc_nhan", "ngay_chuyen"}
	for serial, want := range map[string]time.Time{
		"1": time.Date(1899, 12, 31, 0, 0, 0, 0, time.UTC), "2958465": time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC),
		"0": {}, "2958466": {},
	} {
		lines, err := statement.Parse(book(t, [][]string{dateHead, {"FK1", "1000", "0", "1000", serial}}), elimaz(),
			statement.DefaultLimits())
		if want.IsZero() {
			if pe := parseErr(t, err); pe.Code != "bad_date" || pe.Line != 2 {
				t.Errorf("ngày Excel %s: %v; muốn bad_date", serial, err)
			}
			continue
		}
		if err != nil || len(lines) != 1 || !lines[0].PaidOn.Equal(want) {
			t.Errorf("ngày Excel %s: %v, %v; muốn %s", serial, lines, err, want)
		}
	}
}
