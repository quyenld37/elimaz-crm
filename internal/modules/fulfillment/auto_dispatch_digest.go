package fulfillment

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Tin tóm tắt chạy thử bóng 07:00 (đề xuất tự gửi 29/11/2026 mục 7; Task 599). Khi đang chạy bóng, mỗi lượt tự gửi từ
// 07:00 giờ Việt Nam ghi một lệnh cảnh báo mỗi (tenant, ngày) (DedupeKey: các lượt sau trong ngày trùng, không ghi
// thêm; cùng mẫu cảnh báo đơn kẹt). Lệnh dựng báo cáo khớp/lệch của ngày hôm trước và 14 ngày gần nhất bằng
// ShadowReportFor lúc gửi, rồi Notify qua kênh báo hiệu của CRM (Telegram của Chủ/Quản lý). Văn bản chỉ có số đếm.

const (
	// ShadowDigestAlertKind là tên loại lệnh gửi tin tóm tắt chạy thử bóng (khóa shadow-digest:<ngày>:<tenant>).
	ShadowDigestAlertKind = "fulfillment.shadow_digest_alert"
	shadowDigestKey       = "shadow-digest:"
	shadowDigestHour      = 7
	shadowDigestDayLayout = "20060102"
	shadowDigestTimeout   = 20 * time.Second
)

type shadowDigestPayload struct {
	Day string `json:"day"` // ngày gửi tin (giờ Việt Nam, yyyymmdd); tin nói về ngày liền trước
}

func shadowDigestKind() queue.Kind {
	return commands.CommandKind(ShadowDigestAlertKind, 0, shadowDigestTimeout)
}

// enqueueShadowDigest ghi lệnh tin ngày khi now từ 07:00 giờ Việt Nam.
func (r *adRun) enqueueShadowDigest(ctx context.Context) error {
	vn := r.now.In(vietnamZone())
	if vn.Hour() < shadowDigestHour {
		return nil
	}
	day := vn.Format(shadowDigestDayLayout)
	return r.tx(ctx, func(tx pgx.Tx) error {
		if _, _, err := r.s.queue().Enqueue(ctx, tx, shadowDigestKind(), queue.NewJob{
			TenantID: &r.tenant, Payload: shadowDigestPayload{Day: day}, DedupeKey: shadowDigestKey + day + ":" + r.tenant.String(),
		}); err != nil {
			return fmt.Errorf("ghi lệnh tin tóm tắt chạy thử bóng: %w", err)
		}
		return nil
	})
}

// ShadowDigestText là văn bản tin cho ngày date (yyyy-mm-dd, giờ Việt Nam) từ báo cáo rep của khoảng 14 ngày kết thúc
// ở cuối ngày đó; ngày không có kết luận bóng nào → "" (không gửi). Chỉ số đếm, không dữ liệu khách.
func ShadowDigestText(date string, rep ShadowReport) string {
	var day *ShadowDay
	for i := range rep.Days {
		if rep.Days[i].Date == date {
			day = &rep.Days[i]
		}
	}
	if day == nil {
		return ""
	}
	t, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Chạy thử tự gửi hãng ngày %s: ", t.Format("02/01"))
	if day.Rated {
		fmt.Fprintf(&b, "khớp %d/%d đơn đã rõ (%s), tự gửi nhầm %d, giữ nhầm %d", day.MatchSend+day.MatchHold, day.Resolved(),
			percentBP(day.MatchRateBP), day.WrongSend, day.OverHold)
	} else {
		b.WriteString("chưa có đơn nào rõ")
	}
	fmt.Fprintf(&b, ", chưa rõ %d. ", day.Pending)
	if rep.Sum.Rated {
		fmt.Fprintf(&b, "%d ngày gần nhất: khớp %s trên %d đơn rõ. ", ShadowDefaultDays, percentBP(rep.Sum.MatchRateBP), rep.Sum.Resolved())
	}
	if rep.Ready {
		b.WriteString("Đủ điều kiện bật gửi thật (chủ shop quyết định bật).")
	} else {
		b.WriteString("Chưa đủ điều kiện bật gửi thật: " + strings.Join(rep.Why, "; ") + ".")
	}
	return b.String()
}

func percentBP(bp int) string { return fmt.Sprintf("%d,%02d%%", bp/100, bp%100) }

// NewShadowDigestAlertCommand trả lệnh ShadowDigestAlertKind: đọc báo cáo bóng (transaction ngắn trên d), rồi
// Notify(key "shadow-digest:<ngày>:<tenant>", normal, ShadowDigestText); ngày hôm trước không có kết luận nào → không
// gửi. n nil → rejected alerter_missing; đọc lỗi hay Notify lỗi → not_sent (tự gửi lại; Notify lỗi log một lần ở đây,
// logger nil: không log). cmd/crm đăng ký cùng các lệnh cảnh báo khác (dùng chung Alerter).
func NewShadowDigestAlertCommand(d *db.DB, n Notifier, logger *slog.Logger) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return shadowDigestAlert{d: d, n: n, log: logger}
}

type shadowDigestAlert struct {
	d   *db.DB
	n   Notifier
	log *slog.Logger
}

func (shadowDigestAlert) Kind() queue.Kind       { return shadowDigestKind() }
func (shadowDigestAlert) AutoRetryNotSent() bool { return true }

func (a shadowDigestAlert) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p shadowDigestPayload
	if json.Unmarshal(j.Payload, &p) != nil || j.TenantID == nil {
		return rejected(reasonBadPayload), nil
	}
	today, err := time.ParseInLocation(shadowDigestDayLayout, p.Day, vietnamZone())
	if err != nil {
		return rejected(reasonBadPayload), nil //nolint:nilerr // payload hỏng không chạy lại
	}
	if a.n == nil {
		return rejected(reasonAlerter), nil
	}
	var rep ShadowReport
	if err := tenancy.WithTenant(ctx, a.d, *j.TenantID, func(tx pgx.Tx) (err error) {
		rep, err = ShadowReportFor(ctx, tx, today.AddDate(0, 0, -ShadowDefaultDays), today, time.Now(), 0)
		return err
	}, db.TxWorker); err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil //nolint:nilerr // đọc lại sau
	}
	text := ShadowDigestText(today.AddDate(0, 0, -1).Format(time.DateOnly), rep)
	if text == "" {
		return commands.Outcome{Status: commands.StatusDone}, nil
	}
	return notifyNormal(ctx, a.n, a.log, shadowDigestKey+p.Day+":"+j.TenantID.String(), text,
		"gửi tin tóm tắt chạy thử bóng lỗi", slog.String("day", p.Day)), nil
}
