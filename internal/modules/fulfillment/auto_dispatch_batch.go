package fulfillment

import "time"

// vietnamZone là giờ Việt Nam (UTC+7, không đổi giờ) của khung giờ làm và giờ chốt trong cài đặt tự gửi.
func vietnamZone() *time.Location { return time.FixedZone("ICT", 7*3600) }

// BatchBound trả mốc của lô gửi đang tới hạn lúc now theo cài đặt s (đề xuất tự gửi mục 1, 1.2; Task 582): lô chạy mỗi
// BatchEveryMinutes tính từ WorkStartMinute, chỉ trong khung [WorkStartMinute, WorkEndMinute) giờ Việt Nam, Chủ nhật
// chỉ khi WorkOnSunday. Đơn vào hàng TRƯỚC mốc thì đi lô này. Có giờ chốt (CutoffMinute) thì mốc không vượt giờ chốt
// của ngày: đơn vào hàng sau giờ chốt chờ lô đầu sáng hôm sau. ok = false: ngoài khung giờ, không lô nào.
func BatchBound(s AutoDispatchSettings, now time.Time) (bound time.Time, ok bool) {
	every := s.BatchEveryMinutes
	if every <= 0 || s.WorkEndMinute <= s.WorkStartMinute {
		return time.Time{}, false
	}
	l := now.In(vietnamZone())
	if l.Weekday() == time.Sunday && !s.WorkOnSunday {
		return time.Time{}, false
	}
	m := l.Hour()*60 + l.Minute()
	if m < s.WorkStartMinute || m >= s.WorkEndMinute {
		return time.Time{}, false
	}
	day := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, l.Location())
	slot := s.WorkStartMinute + (m-s.WorkStartMinute)/every*every
	bound = day.Add(time.Duration(slot) * time.Minute)
	if c := s.CutoffMinute; c != nil {
		if cutoff := day.Add(time.Duration(*c) * time.Minute); bound.After(cutoff) {
			bound = cutoff
		}
	}
	return bound.UTC(), true
}
