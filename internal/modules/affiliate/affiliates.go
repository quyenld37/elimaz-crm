package affiliate

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Trạng thái CTV.
const (
	StatusPending   = "pending"
	StatusActive    = "active"
	StatusSuspended = "suspended"
	StatusClosed    = "closed"
	StatusRejected  = "rejected"
)

// Nguồn đăng ký.
const (
	ViaWeb   = "web"
	ViaStaff = "staff"
)

type (
	// Affiliate là một CTV. Phone là SĐT chuẩn +84…; không ghi log, không đưa vào audit.
	Affiliate = store.AffiliateAffiliate
	// Terms là một phiên bản điều khoản.
	Terms = store.AffiliateTermsVersion
	// Row là một dòng danh sách CTV.
	Row = store.ListAffiliatesRow
)

var (
	codePattern    = regexp.MustCompile(`^[A-Z0-9]{4,12}$`)
	accountPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	idNumberInText = regexp.MustCompile(`\d{9,}`)
	termsVersion   = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$`)
)

// Input là thông tin CTV khi đăng ký, tạo hay sửa. Phone đã chuẩn hóa (customer.NormalizePhone ở lớp HTTP).
type Input struct {
	FullName, Email, Tier, Channels, WebAccountID string
	Phone                                         logging.Phone
}

func (in *Input) normalize() error {
	in.FullName = strings.Join(strings.Fields(in.FullName), " ")
	in.Email, in.Channels = strings.TrimSpace(in.Email), strings.TrimSpace(in.Channels)
	if in.Tier == "" {
		in.Tier = TierCTV
	}
	if n := utf8.RuneCountInString(in.FullName); n < 2 || n > 120 {
		return invalid("fullName")
	}
	if in.Email != "" {
		if a, err := mail.ParseAddress(in.Email); err != nil || a.Address != in.Email || len(in.Email) > 200 {
			return invalid("email")
		}
	}
	switch {
	case utf8.RuneCountInString(in.Channels) > 1000:
		return invalid("channels")
	case !isTier(in.Tier):
		return invalid("tier")
	case in.Phone == "":
		return invalid("phone")
	case in.WebAccountID != "" && !accountPattern.MatchString(in.WebAccountID):
		return invalid("webAccountId")
	}
	return nil
}

// Apply nhận đăng ký CTV từ website: chương trình phải mở, điều khoản chấp nhận phải là bản hiện hành. CTV chờ duyệt.
func (w Writer) Apply(ctx context.Context, tx pgx.Tx, in Input, termsID uuid.UUID, a Actor, now time.Time) (Affiliate, error) {
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return Affiliate{}, err
	}
	if s.Mode == ModeOff {
		return Affiliate{}, ErrProgramClosed
	}
	in.Tier = TierCTV // nhân viên xếp nhóm khi duyệt
	if in.WebAccountID == "" {
		return Affiliate{}, invalid("webAccountId")
	}
	// Đăng ký bị từ chối thì được nộp lại bằng chính tài khoản đó.
	old, err := store.New(tx).GetAffiliateByWebAccount(ctx, in.WebAccountID)
	switch {
	case err == nil && old.Status == StatusRejected:
		return w.reapply(ctx, tx, old.ID, in, termsID, a, now)
	case err == nil:
		return Affiliate{}, ErrAlreadyApplied
	case !errors.Is(err, pgx.ErrNoRows):
		return Affiliate{}, fmt.Errorf("đọc CTV của tài khoản: %w", err)
	}
	f, err := w.insert(ctx, tx, in, ViaWeb, now)
	if err != nil {
		return Affiliate{}, err
	}
	return w.accept(ctx, tx, f, termsID, ViaWeb, a, now)
}

func (w Writer) reapply(ctx context.Context, tx pgx.Tx, id uuid.UUID, in Input, termsID uuid.UUID, a Actor, now time.Time) (Affiliate, error) {
	if err := in.normalize(); err != nil {
		return Affiliate{}, err
	}
	f, err := store.New(tx).LockAffiliate(ctx, id)
	if err != nil {
		return Affiliate{}, fmt.Errorf("khóa CTV: %w", err)
	}
	if f.ErasedAt != nil { // vừa bị xóa giữa lúc đọc và lúc khóa
		return Affiliate{}, ErrInvalidTransition
	}
	if f.Status != StatusRejected {
		return Affiliate{}, ErrAlreadyApplied
	}
	f.FullName, f.Phone, f.Email, f.Channels = in.FullName, string(in.Phone), in.Email, in.Channels
	f.Status, f.StatusReason = StatusPending, ""
	f.IdentityMethod, f.IdentityNote, f.IdentityVerifiedAt, f.IdentityVerifiedBy = text(""), "", nil, nil
	// Lúc bị từ chối, CCCD của hồ sơ này không tính là trùng: người khác có thể đã dùng, nên phải duyệt lại.
	if err := store.New(tx).UnverifyProfile(ctx, store.UnverifyProfileParams{Now: now, AffiliateID: f.ID}); err != nil {
		return Affiliate{}, fmt.Errorf("bỏ duyệt hồ sơ nhận tiền: %w", err)
	}
	return w.accept(ctx, tx, f, termsID, ViaWeb, a, now)
}

// Create tạo CTV do nhân viên nhập, chờ xác thực và duyệt như đơn từ website.
func (w Writer) Create(ctx context.Context, tx pgx.Tx, in Input, a Actor, now time.Time) (Affiliate, error) {
	f, err := w.insert(ctx, tx, in, ViaStaff, now)
	if err != nil {
		return Affiliate{}, err
	}
	return f, w.signal(ctx, tx, a.TenantID)
}

func (w Writer) insert(ctx context.Context, tx pgx.Tx, in Input, via string, now time.Time) (Affiliate, error) {
	if err := in.normalize(); err != nil {
		return Affiliate{}, err
	}
	q := store.New(tx)
	if via == ViaStaff { // website không được biết mã hồ sơ của người khác
		if err := checkPhoneFree(ctx, q, string(in.Phone), uuid.Nil); err != nil {
			return Affiliate{}, err
		}
	}
	var customerID *uuid.UUID
	c, err := q.FindCustomerByPhone(ctx, string(in.Phone))
	switch {
	case err == nil:
		customerID = &c
	case !errors.Is(err, pgx.ErrNoRows):
		return Affiliate{}, fmt.Errorf("tìm khách theo SĐT: %w", err)
	}
	f, err := q.InsertAffiliate(ctx, store.InsertAffiliateParams{
		WebAccountID: text(in.WebAccountID), CustomerID: customerID, FullName: in.FullName, Phone: string(in.Phone),
		Email: in.Email, Tier: in.Tier, Channels: in.Channels, AppliedVia: via, Now: now,
	})
	return f, affiliateConflict(err, "tạo CTV")
}

func affiliateConflict(err error, what string) error {
	switch {
	case err == nil:
		return nil
	case violates(err, "affiliates_phone_key"):
		return ErrPhoneTaken
	case violates(err, "affiliates_web_account_key"):
		return ErrAlreadyApplied
	}
	return fmt.Errorf("%s: %w", what, err)
}

// checkPhoneFree trả *PhoneTakenError khi hồ sơ khác self đang giữ SĐT, để màn có đường mở hồ sơ đó. Hai người ghi cùng
// lúc thì index duy nhất vẫn chặn (ErrPhoneTaken, không kèm mã).
func checkPhoneFree(ctx context.Context, q *store.Queries, phone string, self uuid.UUID) error {
	id, err := q.PhoneOwner(ctx, store.PhoneOwnerParams{Phone: phone, Self: self})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return fmt.Errorf("tìm CTV theo SĐT: %w", err)
	}
	return &PhoneTakenError{AffiliateID: id}
}

// save ghi mọi trường sửa được của f (đã khóa) và báo màn hình.
func (w Writer) save(ctx context.Context, tx pgx.Tx, f Affiliate, a Actor, now time.Time) (Affiliate, error) {
	out, err := store.New(tx).UpdateAffiliate(ctx, store.UpdateAffiliateParams{
		ID: f.ID, Code: f.Code, WebAccountID: f.WebAccountID, FullName: f.FullName, Phone: f.Phone, Email: f.Email,
		Tier: f.Tier, Channels: f.Channels, Status: f.Status, StatusReason: f.StatusReason,
		TermsVersionID: f.TermsVersionID, TermsAcceptedAt: f.TermsAcceptedAt, IdentityMethod: f.IdentityMethod,
		IdentityNote: f.IdentityNote, IdentityVerifiedAt: f.IdentityVerifiedAt, IdentityVerifiedBy: f.IdentityVerifiedBy,
		ApprovedAt: f.ApprovedAt, ApprovedBy: f.ApprovedBy, ErasedAt: f.ErasedAt, Now: now,
	})
	if err != nil {
		return Affiliate{}, affiliateConflict(err, "lưu CTV")
	}
	return out, w.signal(ctx, tx, a.TenantID)
}

// lockAny khóa CTV id, không kiểm version.
func lockAny(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Affiliate, error) {
	f, err := store.New(tx).LockAffiliate(ctx, id)
	return f, found(err, ErrNotFound, "khóa CTV")
}

// lock khóa CTV id ở đúng version để ghi; hồ sơ đã xóa chỉ còn đọc → ErrInvalidTransition.
func lock(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64) (Affiliate, error) {
	f, err := lockAny(ctx, tx, id)
	switch {
	case err != nil:
	case f.Version != version:
		err = ErrVersionConflict
	case f.ErasedAt != nil:
		err = ErrInvalidTransition
	}
	return f, err
}

// Update sửa thông tin CTV.
func (w Writer) Update(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in Input, a Actor, now time.Time) (Affiliate, error) {
	if err := in.normalize(); err != nil {
		return Affiliate{}, err
	}
	f, err := lock(ctx, tx, id, version)
	if err != nil {
		return Affiliate{}, err
	}
	if f.Phone != string(in.Phone) {
		if err := checkPhoneFree(ctx, store.New(tx), string(in.Phone), f.ID); err != nil {
			return Affiliate{}, err
		}
	}
	if f.FullName != in.FullName || f.Phone != string(in.Phone) {
		// Đổi tên hay SĐT là đổi người: phải xác thực lại trước khi chi.
		f.IdentityMethod, f.IdentityNote, f.IdentityVerifiedAt, f.IdentityVerifiedBy = text(""), "", nil, nil
	}
	f.FullName, f.Phone, f.Email, f.Tier, f.Channels = in.FullName, string(in.Phone), in.Email, in.Tier, in.Channels
	if in.WebAccountID != "" {
		f.WebAccountID = text(in.WebAccountID)
	}
	return w.save(ctx, tx, f, a, now)
}

// hasLongNumber: s có dãy từ 9 chữ số, kể cả viết cách nhau bằng khoảng trắng, chấm hay gạch: số giấy tờ, số tài khoản, SĐT.
func hasLongNumber(s string) bool {
	return idNumberInText.MatchString(strings.Map(func(r rune) rune {
		if r == '.' || unicode.IsSpace(r) || unicode.Is(unicode.Pd, r) {
			return -1
		}
		return r
	}, s))
}

// VerifyIdentity ghi nhân viên đã xác thực danh tính CTV bằng cách method. note không được chứa số giấy tờ (QĐ12).
func (w Writer) VerifyIdentity(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, method, note string, a Actor,
	now time.Time,
) (Affiliate, error) {
	if !slices.Contains([]string{"in_person", "video_call", "vneid", "other"}, method) {
		return Affiliate{}, invalid("method")
	}
	note = strings.TrimSpace(note)
	if utf8.RuneCountInString(note) > 200 || hasLongNumber(note) {
		return Affiliate{}, invalid("note")
	}
	f, err := lock(ctx, tx, id, version)
	if err != nil {
		return Affiliate{}, err
	}
	if f.Status == StatusClosed || f.Status == StatusRejected {
		return Affiliate{}, ErrInvalidTransition
	}
	f.IdentityMethod, f.IdentityNote, f.IdentityVerifiedAt, f.IdentityVerifiedBy = text(method), note, &now, staffID(a)
	return w.save(ctx, tx, f, a, now)
}

// Approve duyệt CTV đang chờ, xếp nhóm tier và cấp mã code (rỗng: tự sinh từ tên).
func (w Writer) Approve(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, tier, code string, a Actor, now time.Time,
) (Affiliate, error) {
	if err := w.checkRoom(ctx, tx); err != nil {
		return Affiliate{}, err
	}
	f, err := lock(ctx, tx, id, version)
	if err != nil {
		return Affiliate{}, err
	}
	if f.Status != StatusPending {
		return Affiliate{}, ErrInvalidTransition
	}
	if f.IdentityVerifiedAt == nil {
		return Affiliate{}, ErrIdentityUnverified
	}
	if tier != "" {
		f.Tier = tier
	}
	if err := checkTier(ctx, tx, f.Tier); err != nil {
		return Affiliate{}, err
	}
	if f.Code.String, err = assignCode(ctx, tx, f, code, now); err != nil {
		return Affiliate{}, err
	}
	f.Code.Valid = true
	f.Status, f.StatusReason, f.ApprovedAt, f.ApprovedBy = StatusActive, "", &now, staffID(a)
	return w.save(ctx, tx, f, a, now)
}

func checkTier(ctx context.Context, tx pgx.Tx, tier string) error {
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	if !slices.Contains(s.OpenTiers, tier) {
		return ErrTierClosed
	}
	return nil
}

// checkRoom giữ khóa tư vấn của việc duyệt rồi kiểm giới hạn số CTV đang hoạt động của giai đoạn thử.
func (Writer) checkRoom(ctx context.Context, tx pgx.Tx) error {
	q := store.New(tx)
	if err := q.LockActivation(ctx); err != nil {
		return fmt.Errorf("khóa duyệt CTV: %w", err)
	}
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return err
	}
	n, err := q.CountActive(ctx)
	if err != nil {
		return fmt.Errorf("đếm CTV đang hoạt động: %w", err)
	}
	if s.Mode != ModeOn && int(n) >= s.PilotMaxActive {
		return ErrPilotFull
	}
	return nil
}

// assignCode cấp mã cho f: code do nhân viên đặt, hay tự sinh TÊN + 3 số. Mã đã từng dùng không cấp lại.
func assignCode(ctx context.Context, tx pgx.Tx, f Affiliate, code string, now time.Time) (string, error) {
	q := store.New(tx)
	try := func(c string) (bool, error) {
		n, err := q.InsertCode(ctx, store.InsertCodeParams{Code: c, AffiliateID: f.ID, Now: now})
		if err != nil {
			return false, fmt.Errorf("cấp mã CTV: %w", err)
		}
		return n == 1, nil
	}
	if code = strings.ToUpper(strings.TrimSpace(code)); code != "" {
		if !codePattern.MatchString(code) {
			return "", invalid("code")
		}
		ok, err := try(code)
		if err == nil && !ok {
			err = ErrCodeTaken
		}
		return code, err
	}
	prefix := CodePrefix(f.FullName)
	for i := 1; i <= 999; i++ {
		c := fmt.Sprintf("%s%03d", prefix, i)
		if ok, err := try(c); ok || err != nil {
			return c, err
		}
	}
	return "", ErrCodeTaken
}

// CodePrefix là phần chữ của mã tự sinh: tên gọi bỏ dấu, tối đa 6 chữ ("Nguyễn Văn Nam" → NAM); không có chữ Latin → CTV.
func CodePrefix(fullName string) string {
	words := strings.Fields(textnorm.Fold(fullName))
	if len(words) == 0 {
		return "CTV"
	}
	p := strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' {
			return r - 'a' + 'A'
		}
		return -1
	}, words[len(words)-1])
	if p == "" {
		return "CTV"
	}
	return p[:min(len(p), 6)]
}

// SetStatus đổi trạng thái CTV sang to kèm lý do (bắt buộc, trừ khi kích hoạt lại).
func (w Writer) SetStatus(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, to, reason string, a Actor, now time.Time,
) (Affiliate, error) {
	reason = strings.TrimSpace(reason)
	if n := utf8.RuneCountInString(reason); n > 500 || (to != StatusActive && n < 3) {
		return Affiliate{}, invalid("reason")
	}
	if to == StatusActive {
		if err := w.checkRoom(ctx, tx); err != nil {
			return Affiliate{}, err
		}
	}
	f, err := lock(ctx, tx, id, version)
	if err != nil {
		return Affiliate{}, err
	}
	from := map[string][]string{
		StatusRejected: {StatusPending}, StatusSuspended: {StatusActive}, StatusActive: {StatusSuspended},
		StatusClosed: {StatusPending, StatusActive, StatusSuspended},
	}
	if !slices.Contains(from[to], f.Status) {
		return Affiliate{}, ErrInvalidTransition
	}
	f.Status, f.StatusReason = to, reason
	switch to {
	case StatusSuspended:
		err = store.New(tx).StartSuspension(ctx, store.StartSuspensionParams{AffiliateID: f.ID, Now: now})
	case StatusActive:
		err = store.New(tx).EndSuspension(ctx, store.EndSuspensionParams{AffiliateID: f.ID, Now: now})
	}
	if err != nil {
		return Affiliate{}, fmt.Errorf("ghi khoảng tạm dừng: %w", err)
	}
	if to == StatusClosed {
		if err := store.New(tx).RetireCode(ctx, store.RetireCodeParams{Now: &now, AffiliateID: f.ID}); err != nil {
			return Affiliate{}, fmt.Errorf("nghỉ mã CTV: %w", err)
		}
	}
	return w.save(ctx, tx, f, a, now)
}

// ChangeCode thay mã của CTV (lộ mã): mã cũ hết hiệu lực ngay và không cấp lại.
func (w Writer) ChangeCode(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, code string, a Actor, now time.Time) (Affiliate, error) {
	f, err := lock(ctx, tx, id, version)
	if err != nil {
		return Affiliate{}, err
	}
	if f.Status != StatusActive && f.Status != StatusSuspended {
		return Affiliate{}, ErrInvalidTransition
	}
	if err := store.New(tx).RetireCode(ctx, store.RetireCodeParams{Now: &now, AffiliateID: f.ID}); err != nil {
		return Affiliate{}, fmt.Errorf("nghỉ mã CTV: %w", err)
	}
	if f.Code.String, err = assignCode(ctx, tx, f, code, now); err != nil {
		return Affiliate{}, err
	}
	return w.save(ctx, tx, f, a, now)
}

// ErasePersonalData gắn cờ đã xóa (erased_at) cho CTV đã đóng hay bị từ chối, hết số dư, không có kỳ chi mở. Dữ liệu,
// kể cả hồ sơ nhận tiền, giữ nguyên (chủ shop 24/12); từ đó hồ sơ chỉ đọc, SĐT và tài khoản web đăng ký lại được. Gọi
// lại trên hồ sơ đã xóa thì không đổi gì.
func (w Writer) ErasePersonalData(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time) (Affiliate, error) {
	f, err := lockAny(ctx, tx, id)
	switch {
	case err != nil:
		return Affiliate{}, err
	case f.ErasedAt != nil:
		return f, nil
	case f.Version != version:
		return Affiliate{}, ErrVersionConflict
	case f.Status != StatusClosed && f.Status != StatusRejected:
		return Affiliate{}, ErrInvalidTransition
	}
	b, err := GetBalances(ctx, tx, id)
	if err != nil {
		return Affiliate{}, err
	}
	open, err := store.New(tx).HasOpenPayout(ctx, id)
	if err != nil {
		return Affiliate{}, fmt.Errorf("đọc kỳ chi mở: %w", err)
	}
	if b.Pending != 0 || b.Approved != 0 || b.Estimated != 0 || open {
		return Affiliate{}, ErrBalanceOpen
	}
	f.ErasedAt = &now
	return w.save(ctx, tx, f, a, now)
}

// Get đọc một CTV.
func Get(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Affiliate, error) {
	f, err := store.New(tx).GetAffiliate(ctx, id)
	return f, found(err, ErrNotFound, "đọc CTV")
}

// ByWebAccount đọc CTV của tài khoản người mua; chưa đăng ký hay hồ sơ đã xóa → ErrNotAffiliate.
func ByWebAccount(ctx context.Context, tx pgx.Tx, account string) (Affiliate, error) {
	f, err := store.New(tx).GetAffiliateByWebAccount(ctx, account)
	return f, found(err, ErrNotAffiliate, "đọc CTV của tài khoản")
}

// RecentDays là cửa sổ "gần đây" của số đơn, doanh thu mỗi CTV ở danh sách (ô "Đơn 30 ngày").
const RecentDays = 30

// ListFilter là bộ lọc danh sách CTV: trạng thái, chữ tìm (mã, họ tên), nhóm; Erased: chỉ hồ sơ đã xóa (không thì chỉ
// hồ sơ chưa xóa).
type ListFilter struct {
	Status, Search, Tier string
	Erased               bool
}

// likeText đổi chữ người dùng gõ thành phần giữa của mẫu ILIKE: %, _ và \ là chữ thường.
func likeText(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.TrimSpace(s))
}

// List trả một trang CTV (mới nhất trước) theo f; before: mã dòng cuối trang trước. Số đơn, doanh thu đã giao của mỗi CTV
// tính từ now − RecentDays.
func List(ctx context.Context, tx pgx.Tx, f ListFilter, before *uuid.UUID, limit int, now time.Time) ([]Row, error) {
	rows, err := store.New(tx).ListAffiliates(ctx, store.ListAffiliatesParams{
		Since: now.AddDate(0, 0, -RecentDays), Status: text(f.Status), Tier: text(f.Tier), Erased: f.Erased,
		Search: likeText(f.Search), Before: before, Lim: int32(limit), //nolint:gosec // G115: ≤ 201
	})
	if err != nil {
		return nil, fmt.Errorf("danh sách CTV: %w", err)
	}
	return rows, nil
}

// ListSummary là ô số đầu màn Danh sách CTV.
type ListSummary = store.AffiliateListSummaryRow

// monthStart là 0 giờ ngày 1 của tháng chứa now (giờ Việt Nam), lùi back tháng.
func monthStart(now time.Time, back int) time.Time {
	t := now.In(vnZone)
	return time.Date(t.Year(), t.Month()-time.Month(back), 1, 0, 0, 0, 0, vnZone)
}

// Summary trả ô số đầu màn Danh sách CTV tại now: tổng chờ chi, số CTV đủ ngưỡng chi, CTV có đơn RecentDays ngày,
// doanh thu đã giao qua CTV tháng này và tháng trước.
func Summary(ctx context.Context, tx pgx.Tx, now time.Time) (ListSummary, error) {
	s, _, err := LoadSettings(ctx, tx)
	if err != nil {
		return ListSummary{}, err
	}
	out, err := store.New(tx).AffiliateListSummary(ctx, store.AffiliateListSummaryParams{
		Threshold: s.PayoutThreshold, Since: now.AddDate(0, 0, -RecentDays), MonthStart: monthStart(now, 0), PrevMonthStart: monthStart(now, 1),
	})
	if err != nil {
		return ListSummary{}, fmt.Errorf("tóm tắt CTV: %w", err)
	}
	return out, nil
}

// Count đếm CTV theo f: byStatus đếm mọi trạng thái (số trên tab, không xét f.Status), total là số dòng của f.
func Count(ctx context.Context, tx pgx.Tx, f ListFilter) (total int, byStatus map[string]int, err error) {
	rows, err := store.New(tx).CountAffiliates(ctx, store.CountAffiliatesParams{
		Erased: f.Erased, Tier: text(f.Tier), Search: likeText(f.Search),
	})
	if err != nil {
		return 0, nil, fmt.Errorf("đếm CTV: %w", err)
	}
	byStatus = make(map[string]int, len(rows))
	for _, r := range rows {
		byStatus[r.Status] = int(r.N)
		if f.Status == "" || f.Status == r.Status {
			total += int(r.N)
		}
	}
	return total, byStatus, nil
}

// AuditFields là CTV cho nhật ký thao tác: không SĐT, email, kênh.
func AuditFields(f Affiliate) map[string]any {
	return map[string]any{
		"code": f.Code.String, "tier": f.Tier, "status": f.Status, "statusReason": f.StatusReason,
		"identityMethod": f.IdentityMethod.String, "erased": f.ErasedAt != nil,
	}
}

// CreateTerms lưu bản nháp điều khoản.
func (Writer) CreateTerms(ctx context.Context, tx pgx.Tx, version, title, body string, a Actor, now time.Time) (Terms, error) {
	title, body = strings.TrimSpace(title), strings.TrimSpace(body)
	switch {
	case !termsVersion.MatchString(version):
		return Terms{}, invalid("version")
	case title == "" || utf8.RuneCountInString(title) > 160:
		return Terms{}, invalid("title")
	case body == "" || utf8.RuneCountInString(body) > 50000:
		return Terms{}, invalid("body")
	}
	t, err := store.New(tx).InsertTerms(ctx, store.InsertTermsParams{Version: version, Title: title, Body: body, CreatedBy: a.StaffID, Now: now})
	if violates(err, "terms_versions_tenant_id_version_key") {
		return Terms{}, ErrTermsExists
	}
	if err != nil {
		return Terms{}, fmt.Errorf("lưu điều khoản: %w", err)
	}
	return t, nil
}

// PublishTerms phát hành bản nháp; từ lúc này nó là bản hiện hành và không sửa được nữa.
func (w Writer) PublishTerms(ctx context.Context, tx pgx.Tx, id uuid.UUID, a Actor, now time.Time) (Terms, error) {
	q := store.New(tx)
	if _, err := q.GetTerms(ctx, id); err != nil {
		return Terms{}, found(err, ErrNotFound, "đọc điều khoản")
	}
	t, err := q.PublishTerms(ctx, store.PublishTermsParams{Now: &now, By: staffID(a), ID: id})
	if err := found(err, ErrInvalidTransition, "phát hành điều khoản"); err != nil {
		return Terms{}, err
	}
	return t, w.signal(ctx, tx, a.TenantID)
}

// ListTerms trả mọi phiên bản điều khoản, mới nhất trước.
func ListTerms(ctx context.Context, tx pgx.Tx) ([]Terms, error) {
	ts, err := store.New(tx).ListTerms(ctx)
	if err != nil {
		return nil, fmt.Errorf("danh sách điều khoản: %w", err)
	}
	return ts, nil
}

// CurrentTerms trả bản điều khoản hiện hành (phát hành gần nhất).
func CurrentTerms(ctx context.Context, tx pgx.Tx) (Terms, bool, error) {
	t, err := store.New(tx).CurrentTerms(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return Terms{}, false, nil
	}
	if err != nil {
		return Terms{}, false, fmt.Errorf("đọc điều khoản hiện hành: %w", err)
	}
	return t, true, nil
}

// AcceptTerms ghi CTV id chấp nhận bản điều khoản termsID (phải là bản hiện hành).
func (w Writer) AcceptTerms(ctx context.Context, tx pgx.Tx, id, termsID uuid.UUID, via string, a Actor, now time.Time) (Affiliate, error) {
	f, err := lockAny(ctx, tx, id)
	if err != nil {
		return Affiliate{}, err
	}
	if f.ErasedAt != nil {
		return Affiliate{}, ErrInvalidTransition
	}
	if f.TermsVersionID != nil && *f.TermsVersionID == termsID {
		return f, nil
	}
	return w.accept(ctx, tx, f, termsID, via, a, now)
}

func (w Writer) accept(ctx context.Context, tx pgx.Tx, f Affiliate, termsID uuid.UUID, via string, a Actor, now time.Time) (Affiliate, error) {
	t, ok, err := CurrentTerms(ctx, tx)
	if err != nil {
		return Affiliate{}, err
	}
	if !ok || t.ID != termsID {
		return Affiliate{}, ErrTermsOutdated
	}
	if err := store.New(tx).InsertAcceptance(ctx, store.InsertAcceptanceParams{
		AffiliateID: f.ID, TermsVersionID: termsID, Via: via, Now: now,
	}); err != nil {
		return Affiliate{}, fmt.Errorf("ghi chấp nhận điều khoản: %w", err)
	}
	f.TermsVersionID, f.TermsAcceptedAt = &termsID, &now
	return w.save(ctx, tx, f, a, now)
}
