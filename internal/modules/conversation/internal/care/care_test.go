package care

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
)

// vn là giờ Việt Nam của tháng 12/2026; 28/12/2026 là thứ Hai.
func vn(day, hh, mm int) time.Time { return time.Date(2026, 12, day, hh, mm, 0, 0, vnZone()) }

func TestDays(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct{ got, want time.Time }{
		"cuối ngày, giờ UTC còn hôm trước": {dayEnd(vn(29, 6, 0).UTC(), 0), vn(29, 23, 59)},
		"sang năm mới":         {dayEnd(vn(31, 9, 0), 1), time.Date(2027, 1, 1, 23, 59, 0, 0, vnZone())},
		"thứ Hai của Chủ nhật": {weekStart(vn(27, 23, 0)), vn(21, 0, 0)},
		"thứ Hai của chính nó": {weekStart(vn(28, 0, 0)), vn(28, 0, 0)},
	} {
		if !c.got.Equal(c.want) {
			t.Errorf("%s: %v, muốn %v", name, c.got, c.want)
		}
	}
}

// Danh sách: quá hạn, hôm nay, bảy ngày tới; trong nhóm thì không hài lòng, đơn hoàn, rồi hạn gần nhất. Trang sau nối
// đúng trang trước, số đếm không đổi.
func TestPickPage(t *testing.T) {
	t.Parallel()
	now := vn(29, 10, 0)
	ids := make([]uuid.UUID, 7)
	for i := range ids {
		ids[i] = uuid.UUID{15: byte(i + 1)}
	}
	rows := []store.ListOpenCareTasksRow{
		{ID: ids[4], Kind: KindAsk, DueAt: vn(30, 23, 59)},
		{ID: ids[1], Kind: KindAsk, DueAt: vn(28, 23, 59)},
		{ID: ids[3], Kind: KindAsk, DueAt: vn(29, 23, 59)},
		{ID: ids[2], Kind: KindUnhappy, DueAt: vn(29, 23, 59)},
		{ID: ids[0], Kind: KindReturned, DueAt: vn(29, 9, 0)},
		{ID: ids[5], Kind: KindSell, DueAt: time.Date(2027, 1, 5, 23, 59, 0, 0, vnZone())},
		{ID: ids[6], Kind: KindSell, DueAt: time.Date(2027, 1, 6, 23, 59, 0, 0, vnZone())},
	}
	c, after := cursor{Now: now}, false
	var got []uuid.UUID
	for range 4 {
		page, n, last := pickPage(rows, c, after, 2)
		if n != (Counts{Overdue: 2, Today: 2, Week: 2}) {
			t.Fatalf("số đếm %+v", n)
		}
		got = append(got, page...)
		if last == nil {
			break
		}
		s, err := cursor{Now: now, Last: *last}.encode()
		if err != nil {
			t.Fatal(err)
		}
		if c, err = parseCursor(s); err != nil {
			t.Fatal(err)
		}
		after = true
	}
	if !slices.Equal(got, ids[:6]) {
		t.Errorf("thứ tự %v, muốn %v", got, ids[:6])
	}
	for _, bad := range []string{"x", "e30"} {
		if _, err := parseCursor(bad); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("con trỏ %q: %v", bad, err)
		}
	}
}

func TestResultInputCheck(t *testing.T) {
	t.Parallel()
	now := vn(29, 10, 0)
	soon, past, far := now.Add(time.Hour), now, now.Add(maxAhead+time.Hour)
	for name, c := range map[string]struct {
		in ResultInput
		ok bool
	}{
		"gặp có phản hồi":         {ResultInput{Contact: Reached, Method: ByCall, ReasonID: "khac"}, true},
		"gặp thiếu phản hồi":      {ResultInput{Contact: Reached, Method: ByCall}, false},
		"không nghe có phản hồi":  {ResultInput{Contact: NoAnswer, Method: ByCall, ReasonID: "khac"}, false},
		"hẹn lại":                 {ResultInput{Contact: Callback, Method: ByMessage, CallbackAt: &soon}, true},
		"hẹn lại thiếu giờ":       {ResultInput{Contact: Callback, Method: ByMessage}, false},
		"hẹn lại lúc này":         {ResultInput{Contact: Callback, Method: ByMessage, CallbackAt: &past}, false},
		"hẹn lại quá xa":          {ResultInput{Contact: Callback, Method: ByMessage, CallbackAt: &far}, false},
		"sai số có giờ hẹn":       {ResultInput{Contact: WrongNumber, Method: ByCall, CallbackAt: &soon}, false},
		"cách lạ":                 {ResultInput{Contact: Declined, Method: "fax"}, false},
		"ghi chú 1000 chữ có dấu": {ResultInput{Contact: Declined, Method: ByCall, Note: strings.Repeat("ế", 1000)}, true},
		"ghi chú quá dài":         {ResultInput{Contact: Declined, Method: ByCall, Note: strings.Repeat("a", 1001)}, false},
	} {
		if err := c.in.check(now); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// tasksOf dựng các việc mở của một khách; mã là thứ tự.
func tasksOf(kinds ...string) (map[uuid.UUID]*taskState, []uuid.UUID) {
	out := map[uuid.UUID]*taskState{}
	ids := make([]uuid.UUID, len(kinds))
	for i, k := range kinds {
		ids[i] = uuid.UUID{15: byte(i + 1)}
		out[ids[i]] = &taskState{ID: ids[i], Kind: k, Status: statusOpen, DueAt: vn(29, 23, 59), AllDay: true}
	}
	return out, ids
}

func TestApply(t *testing.T) {
	t.Parallel()
	now, call := vn(29, 10, 0), vn(30, 15, 0)
	yes, no := true, false
	for name, c := range map[string]struct {
		kinds   []string // việc đầu là việc đang làm
		missed  int32
		contact string
		happy   *bool
		status  string
		due     time.Time
		add     string
		decline bool
	}{
		"hài lòng thì xong":                   {[]string{KindAsk}, 0, Reached, &yes, statusDone, vn(29, 23, 59), "", false},
		"không ưng thì thêm việc xử lý":       {[]string{KindAsk}, 0, Reached, &no, statusDone, vn(29, 23, 59), KindUnhappy, false},
		"đã có việc xử lý thì không thêm":     {[]string{KindAsk, KindUnhappy}, 0, Reached, &no, statusDone, vn(29, 23, 59), "", false},
		"việc xử lý chưa ổn thì còn hôm sau":  {[]string{KindUnhappy}, 0, Reached, &no, statusOpen, vn(30, 23, 59), "", false},
		"không nghe lần đầu":                  {[]string{KindAsk}, 0, NoAnswer, nil, statusOpen, vn(30, 23, 59), "", false},
		"không nghe lần hai":                  {[]string{KindAsk}, 1, NoAnswer, nil, statusOpen, vn(30, 23, 59), "", false},
		"đã gọi lại đủ hai lần thì thôi":      {[]string{KindAsk}, 2, NoAnswer, nil, statusDone, vn(29, 23, 59), "", false},
		"hẹn lại":                             {[]string{KindAsk}, 0, Callback, nil, statusOpen, call, "", false},
		"sai số thì xong":                     {[]string{KindAsk}, 0, WrongNumber, nil, statusDone, vn(29, 23, 59), "", false},
		"không muốn liên hệ thì đóng mọi thứ": {[]string{KindAsk, KindSell}, 0, Declined, nil, statusDone, vn(29, 23, 59), "", true},
	} {
		tasks, ids := tasksOf(c.kinds...)
		tasks[ids[0]].Missed = c.missed
		result := uuid.New()
		var at *time.Time
		if c.contact == Callback {
			at = &call
		}
		e := apply(tasks, ids[0], result, c.contact, at, c.happy, now)
		got := tasks[ids[0]]
		add := ""
		if e.Add != nil {
			add = e.Add.Kind
		}
		if got.Status != c.status || !got.DueAt.Equal(c.due) || add != c.add || e.Decline != c.decline || *got.LastResult != result ||
			(got.Status == statusOpen) != (got.ClosedAt == nil) {
			t.Errorf("%s: %+v, thêm %q", name, got, add)
		}
		if c.decline && (tasks[ids[1]].Status != statusClosed || tasks[ids[1]].CloseReason != closeDoNotContact) {
			t.Errorf("%s: việc khác %+v", name, tasks[ids[1]])
		}
	}
	// Ghi từ hồ sơ, không thuộc việc nào: hẹn lại thì thành việc mới, không ưng thì có việc xử lý.
	if e := apply(nil, uuid.Nil, uuid.New(), Callback, &call, nil, now); e.Add == nil || e.Add.Kind != KindOther || !e.Add.DueAt.Equal(call) {
		t.Errorf("hẹn lại từ hồ sơ: %+v", e)
	}
	if e := apply(nil, uuid.Nil, uuid.New(), Reached, nil, &no, now); e.Add == nil || e.Add.Kind != KindUnhappy {
		t.Errorf("không ưng từ hồ sơ: %+v", e)
	}
}

// Hoàn một lần ghi: việc cũ về đúng trạng thái trước, việc lần đó thêm thì đóng.
func TestUndo(t *testing.T) {
	t.Parallel()
	now := vn(29, 10, 0)
	tasks, ids := tasksOf(KindAsk, KindSell)
	b := before{Tasks: []taskState{*tasks[ids[0]], *tasks[ids[1]]}}
	b.Tasks[0].Kind, b.Tasks[1].Kind = "", "" // không nằm trong JSON
	was := *tasks[ids[0]]
	apply(tasks, ids[0], uuid.New(), Declined, nil, nil, now)
	added := uuid.New()
	tasks[added] = &taskState{ID: added, Kind: KindUnhappy, Status: statusOpen}
	b.Added = []uuid.UUID{added}
	undo(tasks, b, now)
	if got := *tasks[ids[0]]; !same(got, was) || got.Kind != KindAsk || tasks[ids[1]].Status != statusOpen {
		t.Errorf("sau khi hoàn: %+v, %+v", got, tasks[ids[1]])
	}
	if got := tasks[added]; got.Status != statusClosed || got.CloseReason != closeUndone {
		t.Errorf("việc đã thêm: %+v", got)
	}
}

func TestDedupe(t *testing.T) {
	t.Parallel()
	tasks, ids := tasksOf(KindAsk, KindAsk, KindSell, KindSell, KindUnhappy)
	dedupe(tasks, ids[1], vn(29, 10, 0))
	var open []uuid.UUID
	for _, id := range ids {
		if tasks[id].Status == statusOpen {
			open = append(open, id)
		}
	}
	if !slices.Equal(open, ids[1:]) || tasks[ids[0]].CloseReason != closeMerged {
		t.Errorf("còn mở %v, muốn %v", open, ids[1:])
	}
	tasks, ids = tasksOf(KindAsk, KindAsk)
	tasks[ids[1]].finish(statusDone, "", vn(29, 10, 0))
	if dedupe(tasks, ids[1], vn(29, 10, 0)); tasks[ids[0]].Status != statusOpen {
		t.Error("việc đang sửa đã xong thì không được đóng việc mới cùng loại")
	}
}

func TestStart(t *testing.T) {
	t.Parallel()
	now := vn(29, 10, 0)
	c := defaultConfig()
	if !start(c, now) || !c.Rules[KindAsk].Since.Equal(now) || !c.Rules[KindSecond].Since.IsZero() {
		t.Errorf("lượt đầu: %+v", c.Rules)
	}
	if start(c, now.Add(time.Hour)) {
		t.Error("lượt sau vẫn ghi lại lúc bật")
	}
	if c.Rules[KindSecond].Enabled || c.Rules[KindWinback].Enabled || c.Rules[KindAsk].Days != 3 {
		t.Error("mặc định: hai kịch bản mời mua tắt, hỏi thăm sau 3 ngày")
	}
}

func TestWithReason(t *testing.T) {
	t.Parallel()
	list := []Reason{{ID: "a", Name: "Hài lòng", Happy: true, Active: true}, {ID: "b", Name: "Hàng lỗi"}}
	next, saved, err := withReason(list, Reason{Name: "  Giao   chậm ", Active: true})
	if err != nil || len(next) != 3 || saved.Name != "Giao chậm" || saved.ID == "" || len(list) != 2 {
		t.Errorf("thêm: %+v %+v %v", next, saved, err)
	}
	if next, _, err = withReason(list, Reason{ID: "b", Name: "hàng LỖI", Active: true}); err != nil || !next[1].Active || list[1].Active {
		t.Errorf("sửa chính nó: %+v %v", next, err)
	}
	for name, c := range map[string]struct {
		in   Reason
		want error
	}{
		"trùng tên":       {Reason{Name: "HÀI  lòng"}, ErrReasonExists},
		"rỗng":            {Reason{Name: " "}, ErrInvalidInput},
		"quá dài":         {Reason{Name: strings.Repeat("ế", 61)}, ErrInvalidInput},
		"không có":        {Reason{ID: "z", Name: "Mới"}, ErrNotFound},
		"quá nhiều":       {Reason{Name: "Mới"}, ErrInvalidInput},
		"sửa thành trùng": {Reason{ID: "b", Name: "hài lòng"}, ErrReasonExists},
	} {
		l := list
		if name == "quá nhiều" {
			l = make([]Reason, maxReasons)
		}
		if _, _, err := withReason(l, c.in); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, muốn %v", name, err, c.want)
		}
	}
}
