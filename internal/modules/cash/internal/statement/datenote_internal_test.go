package statement

import (
	"errors"
	"strings"
	"testing"
	"time"
)

// Ngày đối soát so với "hôm nay" theo giờ Việt Nam, không theo UTC: lúc 18:00 UTC ngày 20/11 ở Việt Nam đã là 01:00
// ngày 21/11 nên ngày 21 được, ngày 22 bị từ chối; lúc 16:59 UTC ngày 20/11 (23:59 Việt Nam) thì ngày 21 còn là
// tương lai. Giờ trong ngày của giá trị gửi lên bị bỏ. Ghi chú đếm theo ký tự sau khi bỏ khoảng trắng đầu cuối.
func TestDateNote_VietnamDay(t *testing.T) {
	t.Parallel()
	day := func(d int) *time.Time { return new(time.Date(2026, 11, d, 0, 0, 0, 0, time.UTC)) }
	for _, c := range []struct {
		name string
		now  time.Time
		date *time.Time
		err  error
	}{
		{"không ngày", time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC), nil, nil},
		{"đã sang ngày 21 ở Việt Nam", time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC), day(21), nil},
		{"ngày mai ở Việt Nam", time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC), day(22), ErrDateInFuture},
		{"23:59 Việt Nam, hôm nay", time.Date(2026, 11, 20, 16, 59, 0, 0, time.UTC), day(20), nil},
		{"23:59 Việt Nam, ngày mai", time.Date(2026, 11, 20, 16, 59, 0, 0, time.UTC), day(21), ErrDateInFuture},
		{"ngày đã qua", time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC), day(1), nil},
	} {
		date, _, err := dateNote(ImportInput{StatementDate: c.date, Now: c.now})
		if !errors.Is(err, c.err) {
			t.Errorf("%s: lỗi %v, mong %v", c.name, err, c.err)
		}
		if err == nil && date.Valid != (c.date != nil) {
			t.Errorf("%s: cột ngày Valid = %v", c.name, date.Valid)
		}
	}
	late := time.Date(2026, 11, 20, 23, 30, 0, 0, time.UTC)
	if date, _, err := dateNote(ImportInput{StatementDate: &late, Now: late}); err != nil || !date.Time.Equal(*day(20)) {
		t.Errorf("giờ trong ngày phải bị bỏ: %v, %v", date.Time, err)
	}
	now := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)
	if _, note, err := dateNote(ImportInput{Note: "  " + strings.Repeat("ễ", MaxNoteLen) + " \n", Now: now}); err != nil || !note.Valid {
		t.Errorf("500 ký tự có khoảng trắng bao quanh: %v", err)
	}
	if _, _, err := dateNote(ImportInput{Note: strings.Repeat("ễ", MaxNoteLen+1), Now: now}); !errors.Is(err, ErrNoteTooLong) {
		t.Errorf("501 ký tự: %v", err)
	}
	if _, note, err := dateNote(ImportInput{Note: " \t ", Now: now}); err != nil || note.Valid {
		t.Errorf("ghi chú toàn khoảng trắng phải là NULL: %+v, %v", note, err)
	}
}
