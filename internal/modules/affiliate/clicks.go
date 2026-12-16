package affiliate

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

// Loại trình duyệt của lượt bấm (chỉ để thống kê; user agent không lưu).
const (
	UABrowser  = "browser"
	UAFacebook = "inapp_facebook"
	UAZalo     = "inapp_zalo"
	UAInApp    = "inapp_other"
	UABot      = "bot"
)

const (
	maxLinks        = 200
	maxLandingPath  = 512
	clickDedupe     = 30 * time.Minute
	clickRateWindow = 10 * time.Minute
	clickRateMax    = 20
	clickMaxAge     = 24 * time.Hour
	clickMaxFuture  = 5 * time.Minute
)

var (
	botUA  = regexp.MustCompile(`(?i)bot|crawl|spider|facebookexternalhit|preview|slurp|headless|curl|python`)
	fbUA   = regexp.MustCompile(`FBAN|FBAV|FB_IAB`)
	zaloUA = regexp.MustCompile(`(?i)zalo`)
	appUA  = regexp.MustCompile(`(?i)instagram|tiktok|musical_ly`)
)

// ClassifyUA xếp user agent vào một loại; chuỗi không lưu.
func ClassifyUA(ua string) string {
	switch {
	case botUA.MatchString(ua):
		return UABot
	case fbUA.MatchString(ua):
		return UAFacebook
	case zaloUA.MatchString(ua):
		return UAZalo
	case appUA.MatchString(ua):
		return UAInApp
	}
	return UABrowser
}

// NormalizeLandingPath chỉ nhận đường dẫn nội bộ: bắt đầu bằng "/", không "//", không "\", không ký tự điều khiển, giải
// mã phần trăm một lần rồi kiểm lại; bỏ tham số ref, fbclid, utm_*. Sai → *InputError.
func NormalizeLandingPath(raw string) (string, error) {
	bad := invalid("landingPath")
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > maxLandingPath || !strings.HasPrefix(raw, "/") || strings.HasPrefix(raw, "//") {
		return "", bad
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "" || u.Host != "" || u.User != nil || u.Fragment != "" {
		return "", bad
	}
	path := u.Path
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.ContainsAny(path, `\`) ||
		strings.IndexFunc(path, unicode.IsControl) >= 0 || strings.Contains(path, "@") {
		return "", bad
	}
	q := u.Query()
	for k := range q {
		if k == "ref" || k == "fbclid" || strings.HasPrefix(k, "utm_") {
			q.Del(k)
		}
	}
	out := path
	if enc := q.Encode(); enc != "" {
		if strings.IndexFunc(enc, unicode.IsControl) >= 0 {
			return "", bad
		}
		out += "?" + enc
	}
	if len(out) > maxLandingPath {
		return "", bad
	}
	return out, nil
}

type (
	// Link là link CTV đã lưu.
	Link = store.AffiliateAffiliateLink
	// LinkRow là link kèm lượt bấm 30 ngày.
	LinkRow = store.ListLinksRow
)

// CreateLink lưu link của CTV đang hoạt động tới đường dẫn nội bộ path (cùng đường dẫn → trả link cũ).
func (Writer) CreateLink(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, path, label string, now time.Time) (Link, error) {
	path, err := NormalizeLandingPath(path)
	if err != nil {
		return Link{}, err
	}
	label = strings.TrimSpace(label)
	if len(label) > 80 {
		return Link{}, invalid("label")
	}
	q := store.New(tx)
	f, err := q.GetAffiliate(ctx, affiliateID)
	if err := found(err, ErrNotFound, "đọc CTV"); err != nil {
		return Link{}, err
	}
	if f.Status != StatusActive {
		return Link{}, ErrInvalidTransition
	}
	n, err := q.CountLinks(ctx, affiliateID)
	if err != nil {
		return Link{}, fmt.Errorf("đếm link: %w", err)
	}
	if n >= maxLinks {
		return Link{}, invalid("links")
	}
	l, err := q.InsertLink(ctx, store.InsertLinkParams{AffiliateID: affiliateID, LandingPath: path, Label: label, Now: now})
	if err != nil {
		return Link{}, fmt.Errorf("lưu link: %w", err)
	}
	return l, nil
}

// ArchiveLink cất link id của CTV.
func (Writer) ArchiveLink(ctx context.Context, tx pgx.Tx, affiliateID, id uuid.UUID, now time.Time) error {
	n, err := store.New(tx).ArchiveLink(ctx, store.ArchiveLinkParams{Now: now, ID: id, AffiliateID: affiliateID})
	if err != nil {
		return fmt.Errorf("cất link: %w", err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ListLinks trả link đang dùng của CTV kèm lượt bấm 30 ngày.
func ListLinks(ctx context.Context, tx pgx.Tx, affiliateID uuid.UUID, now time.Time) ([]LinkRow, error) {
	rows, err := store.New(tx).ListLinks(ctx, store.ListLinksParams{Since: now.AddDate(0, 0, -30), AffiliateID: affiliateID})
	if err != nil {
		return nil, fmt.Errorf("danh sách link: %w", err)
	}
	return rows, nil
}

// ResolveCode trả CTV đang hoạt động giữ mã code (ok false: không có).
func ResolveCode(ctx context.Context, tx pgx.Tx, code string) (Affiliate, bool, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !codePattern.MatchString(code) {
		return Affiliate{}, false, nil
	}
	f, err := store.New(tx).ActiveByCode(ctx, code)
	if errors.Is(err, pgx.ErrNoRows) {
		return Affiliate{}, false, nil
	}
	if err != nil {
		return Affiliate{}, false, fmt.Errorf("tra mã CTV: %w", err)
	}
	return f, true, nil
}

// ClickInput là lượt bấm website gửi: ClickID do website sinh (gửi lại không thành lượt thứ hai), SessionKey là băm 32
// byte của phiên trình duyệt, UserAgent chỉ để phân loại.
type ClickInput struct {
	ClickID           uuid.UUID
	Code, LandingPath string
	SessionKey        []byte
	UserAgent         string
	OccurredAt        time.Time
}

// ClickResult là kết quả ghi lượt bấm: Valid false → website không đặt cookie; Counted false → lượt lặp, bot hay quá dồn dập (vẫn ghi).
type ClickResult struct {
	Valid, Counted bool
	Code           string
	WindowDays     int
}

// RecordClick ghi lượt bấm. Chương trình đóng, mã không hiệu lực → Valid false (không nói lý do cho website). Lượt cũ hơn
// 24 giờ hay ở tương lai → ErrClickTooOld.
func (Writer) RecordClick(ctx context.Context, tx pgx.Tx, in ClickInput, now time.Time) (ClickResult, error) {
	switch {
	case in.ClickID == uuid.Nil:
		return ClickResult{}, invalid("clickId")
	case len(in.SessionKey) != 32:
		return ClickResult{}, invalid("sessionKey")
	case in.OccurredAt.Before(now.Add(-clickMaxAge)) || in.OccurredAt.After(now.Add(clickMaxFuture)):
		return ClickResult{}, ErrClickTooOld
	}
	path, err := NormalizeLandingPath(in.LandingPath)
	if err != nil {
		path = "/"
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return ClickResult{}, err
	}
	if s.Mode == ModeOff {
		return ClickResult{}, nil
	}
	f, ok, err := ResolveCode(ctx, tx, in.Code)
	if err != nil || !ok {
		return ClickResult{}, err
	}
	q := store.New(tx)
	reason, class := "", ClassifyUA(in.UserAgent)
	if class == UABot {
		reason = "bot"
	} else {
		c, err := q.SessionClicks(ctx, store.SessionClicksParams{
			AffiliateID: f.ID, DupSince: in.OccurredAt.Add(-clickDedupe), RateSince: in.OccurredAt.Add(-clickRateWindow),
			SessionKey: in.SessionKey,
		})
		if err != nil {
			return ClickResult{}, fmt.Errorf("đếm lượt bấm của phiên: %w", err)
		}
		switch {
		case c.Total >= clickRateMax:
			reason = "rate"
		case c.SameAffiliate > 0:
			reason = "duplicate"
		}
	}
	var linkID *uuid.UUID
	if id, err := q.LinkByPath(ctx, store.LinkByPathParams{AffiliateID: f.ID, LandingPath: path}); err == nil {
		linkID = &id
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return ClickResult{}, fmt.Errorf("tìm link: %w", err)
	}
	n, err := q.InsertClick(ctx, store.InsertClickParams{
		ID: in.ClickID, AffiliateID: f.ID, LinkID: linkID, CodeUsed: f.Code.String, SessionKey: in.SessionKey,
		LandingPath: path, UaClass: class, NotCountedReason: reason, ClickedAt: in.OccurredAt, ReceivedAt: now,
	})
	if err != nil {
		return ClickResult{}, fmt.Errorf("ghi lượt bấm: %w", err)
	}
	if n == 0 { // gửi lại: trả kết quả đã ghi
		old, err := q.GetClick(ctx, in.ClickID)
		if err != nil {
			return ClickResult{}, fmt.Errorf("đọc lượt bấm đã ghi: %w", err)
		}
		reason = old.NotCountedReason
	}
	return ClickResult{Valid: true, Counted: reason == "", Code: f.Code.String, WindowDays: s.WindowDays}, nil
}
