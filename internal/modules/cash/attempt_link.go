package cash

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Link thanh toán nhân viên tạo trên đơn, và đổi đơn web đang chờ chuyển khoản sang COD (plan
// thanh-toan-truc-tuyen-may-chu, TT-8). Link là một lượt order_link kèm token: ai có token thì mở được trang trả tiền. Token
// dựng lại từ khóa FIELD_ENC_KEYS và mã lượt, database chỉ giữ SHA-256 của nó. Link không giữ đơn lại, hết hạn chỉ đóng lượt.

const (
	attemptsTable   = "cash.payment_attempts"
	columnLinkToken = "link_token_sha256" //nolint:gosec // G101: tên cột, không phải bí mật
	// linkTokenBytes: 24 byte đầu của HMAC-SHA256, thành 32 ký tự base64 an toàn trong URL.
	linkTokenBytes = 24
	// linkPath là trang trả tiền trên website.
	linkPath = "/thanh-toan/"
)

// Lỗi của link thanh toán và lệnh Chuyển sang COD.
var (
	// ErrPaymentLinkDisabled: shop tắt "Cho tạo link thanh toán trên đơn", hay tài khoản nhận tiền không dùng được.
	ErrPaymentLinkDisabled = errors.New("cash: link thanh toán đang tắt")
	// ErrPaymentLinkUnavailable: đơn không còn tạo được link (đã gửi hãng, hết tiền phải thu, đã hủy, đang chờ khách
	// chuyển khoản theo mã của website).
	ErrPaymentLinkUnavailable = errors.New("cash: đơn không tạo được link thanh toán")
	// ErrPaymentJustReceived: lượt vừa nhận tiền trong lúc nhân viên hủy link hay đổi sang COD.
	ErrPaymentJustReceived = errors.New("cash: khách vừa chuyển khoản")
	// ErrPaymentLinkNotFound: token sai, của shop khác, hay lượt đã hủy (trừ hủy vì đơn đã gửi hãng, đơn đã đủ tiền).
	ErrPaymentLinkNotFound = errors.New("cash: không có link thanh toán")
)

// PaymentLink là lượt của link kèm địa chỉ gửi khách. URL chứa token nên mang kiểu Secret. Opened: lượt vừa mở (false: trả
// lại link đang còn hạn).
type PaymentLink struct {
	Attempt AttemptView
	URL     logging.Secret
	Opened  bool
}

// CreateLink trả link thanh toán của đơn orderID trong tx (WriteTx của tenantID), người bấm a: link còn hạn thì trả lại đúng
// link đó, không thì mở lượt order_link cho phần còn phải thu. Không đổi trạng thái hay lý do chờ của đơn. Lỗi:
// ErrOrderNotFound, ErrPaymentLinkDisabled, ErrPaymentLinkUnavailable, ErrKeysMissing.
func (s *Service) CreateLink(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, a Actor) (PaymentLink, error) {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return PaymentLink{}, err
	}
	q := store.New(tx)
	// Xét công tắc cả khi đang có link: tắt rồi thì lệnh này không trả link nữa (link đã gửi khách vẫn dùng tới khi hết hạn).
	if _, _, err := usableAccount(ctx, tx, q, AttemptOrderLink); err != nil {
		return PaymentLink{}, linkRefusal(err)
	}
	if snap.PendingReason == order.PendingAwaitingPayment {
		return PaymentLink{}, fmt.Errorf("%w: đơn đang chờ khách chuyển khoản", ErrPaymentLinkUnavailable)
	}
	v, err := s.OpenAttempt(ctx, tx, tenantID, OpenAttemptInput{OrderID: orderID, Origin: AttemptOrderLink}, a)
	if err != nil {
		return PaymentLink{}, linkRefusal(err)
	}
	if v.Origin != AttemptOrderLink {
		return PaymentLink{}, fmt.Errorf("%w: đơn đang có lượt của website", ErrPaymentLinkUnavailable)
	}
	tokens, err := s.linkTokens(tenantID, v.ID)
	if err != nil {
		return PaymentLink{}, err
	}
	hash, err := q.AttemptLinkHash(ctx, v.ID)
	if err != nil {
		return PaymentLink{}, fmt.Errorf("đọc link của lượt thanh toán: %w", err)
	}
	token, ok := matchLinkToken(tokens, hash)
	if !ok { // lượt mới, hay khóa đã tạo link cũ bị bỏ khỏi FIELD_ENC_KEYS
		token = tokens[0]
		if err := q.SetAttemptLinkHash(ctx, store.SetAttemptLinkHashParams{Hash: linkTokenHash(token), ID: v.ID}); err != nil {
			return PaymentLink{}, fmt.Errorf("ghi link của lượt thanh toán: %w", err)
		}
	}
	url, err := linkURL(ctx, tx, token)
	if err != nil {
		return PaymentLink{}, err
	}
	return PaymentLink{Attempt: v, URL: url, Opened: len(hash) == 0}, nil
}

// linkRefusal đổi lỗi mở lượt sang lỗi của link; lỗi khác giữ nguyên.
func linkRefusal(err error) error {
	switch {
	case errors.Is(err, ErrPaymentMethodUnavailable):
		return ErrPaymentLinkDisabled
	case errors.Is(err, ErrCODLockedByShipment), errors.Is(err, ErrPaymentNotAllowed):
		return fmt.Errorf("%w: %s", ErrPaymentLinkUnavailable, err.Error())
	}
	return err
}

// LinkURL trả địa chỉ của link mà lượt attemptID đang chờ mang; lượt không có link, hay không dựng lại được token → rỗng.
func (s *Service) LinkURL(ctx context.Context, tx pgx.Tx, tenantID, attemptID uuid.UUID) (logging.Secret, error) {
	hash, err := store.New(tx).AttemptLinkHash(ctx, attemptID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("đọc link của lượt thanh toán: %w", err)
	}
	if len(hash) == 0 || s.d.Keys == nil {
		return "", nil
	}
	tokens, err := s.linkTokens(tenantID, attemptID)
	if err != nil {
		return "", err
	}
	token, ok := matchLinkToken(tokens, hash)
	if !ok {
		return "", nil
	}
	return linkURL(ctx, tx, token)
}

// CancelLink hủy link đang chờ của đơn orderID khi version (của lượt) còn khớp; trả lượt đã hủy. Lỗi: ErrOrderNotFound,
// ErrPaymentJustReceived, ErrPaymentNotAllowed (đơn không có link đang chờ), order.ErrVersionConflict.
func (s *Service) CancelLink(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, version int64) (AttemptView, error) {
	if _, err := lockPaymentOrder(ctx, tx, orderID); err != nil {
		return AttemptView{}, err
	}
	q := store.New(tx)
	cur, found, err := s.lockUnpaid(ctx, tx, q, orderID)
	switch {
	case err != nil:
		return AttemptView{}, err
	case !found || cur.Origin != AttemptOrderLink:
		return AttemptView{}, fmt.Errorf("%w: đơn không có link đang chờ", ErrPaymentNotAllowed)
	case cur.Version != version:
		return AttemptView{}, order.ErrVersionConflict
	}
	if err := closeAttempts(ctx, q, AttemptCancelled, s.d.Now().UTC(), cur.ID); err != nil {
		return AttemptView{}, err
	}
	if err := s.signalOrder(ctx, tx, tenantID, orderID); err != nil {
		return AttemptView{}, err
	}
	return mustLatest(s.LatestAttempt(ctx, tx, orderID))
}

// CancelLinkShipped hủy link đang chờ của đơn orderID vì đơn vừa gửi hãng, để khách không vừa chuyển khoản vừa trả COD. Chạy
// trong tx gửi hãng, đơn đã khóa (fulfillment.Deps.OnShipped). Trả lượt đã hủy; đơn không có link đang chờ → nil.
func (s *Service) CancelLinkShipped(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) (*AttemptView, error) {
	n, err := store.New(tx).CancelShippedLink(ctx, store.CancelShippedLinkParams{Now: s.d.Now().UTC(), OrderID: orderID})
	if err != nil {
		return nil, fmt.Errorf("hủy link của đơn đã gửi hãng: %w", err)
	}
	if n == 0 {
		return nil, nil //nolint:nilnil // đơn không có link là kết quả hợp lệ
	}
	if err := s.signalOrder(ctx, tx, tenantID, orderID); err != nil {
		return nil, err
	}
	return s.LatestAttempt(ctx, tx, orderID)
}

// SwitchToCOD bỏ chờ chuyển khoản của đơn web orderID khi version (của đơn) còn khớp, người làm a: đóng lượt, gỡ lý do chờ,
// thu hộ là phần còn phải thu. Lỗi: ErrOrderNotFound, ErrPaymentJustReceived, order.ErrVersionConflict,
// order.ErrInvalidTransition (đơn không chờ chuyển khoản).
func (s *Service) SwitchToCOD(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, version int64, a Actor) (order.Order, error) {
	snap, err := lockPaymentOrder(ctx, tx, orderID)
	if err != nil {
		return order.Order{}, err
	}
	q, now := store.New(tx), s.d.Now().UTC()
	cur, found, err := s.lockUnpaid(ctx, tx, q, orderID)
	if err != nil {
		return order.Order{}, err
	}
	o, err := s.orderWriter().ClearPending(ctx, tx, snap.SellerID, orderID, version, orderActor(tenantID, a), now)
	if err != nil {
		return order.Order{}, err //nolint:wrapcheck // sentinel của order; ClearPending tự báo màn hình
	}
	if found {
		if err := closeAttempts(ctx, q, AttemptCancelled, now, cur.ID); err != nil {
			return order.Order{}, err
		}
	}
	return o, nil
}

// lockUnpaid khóa lượt đang chờ của đơn orderID (đơn đã khóa); lượt mới nhất đã nhận tiền → ErrPaymentJustReceived.
func (s *Service) lockUnpaid(ctx context.Context, tx pgx.Tx, q *store.Queries, orderID uuid.UUID) (store.LockPendingAttemptRow, bool, error) {
	cur, found, err := lockPending(ctx, q, orderID)
	if err != nil || found {
		return cur, found, err
	}
	last, err := s.LatestAttempt(ctx, tx, orderID)
	if err == nil && last != nil && last.Status == AttemptPaid {
		err = ErrPaymentJustReceived
	}
	return cur, false, err
}

// AttemptByLink đọc lượt của link mang token (khách mở trang trả tiền) trong shop của tx: đang chờ, đã trả, hết hạn,
// hay đã hủy vì đơn gửi hãng (CloseShipped). Lượt đã hủy, hết hạn mà đơn (chưa hủy) đã nhận đủ tiền theo đường khác →
// ClosePaid. Token sai, của shop khác, lượt hủy vì lý do khác → ErrPaymentLinkNotFound. Tìm theo băm nên thời gian so không cho biết gì về token.
func (*Service) AttemptByLink(ctx context.Context, tx pgx.Tx, token logging.Secret) (AttemptView, error) {
	r, err := store.New(tx).AttemptByLinkHash(ctx, linkTokenHash(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return AttemptView{}, ErrPaymentLinkNotFound
	}
	if err != nil {
		return AttemptView{}, fmt.Errorf("tìm lượt của link thanh toán: %w", err)
	}
	return mustLatest(attemptView(store.LatestAttemptRow(r)))
}

// linkTokens dựng token của lượt attemptID theo từng khóa, khóa đang dùng đứng trước. Không có khóa → ErrKeysMissing.
func (s *Service) linkTokens(tenantID, attemptID uuid.UUID) ([]logging.Secret, error) {
	if s.d.Keys == nil {
		return nil, ErrKeysMissing
	}
	macs, err := s.d.Keys.MACs(fieldcrypt.AAD{TenantID: tenantID, Table: attemptsTable, Column: columnLinkToken, RowID: attemptID})
	if err != nil {
		return nil, fmt.Errorf("dựng token của link thanh toán: %w", err)
	}
	out := make([]logging.Secret, 0, len(macs))
	for _, m := range macs {
		out = append(out, logging.Secret(base64.RawURLEncoding.EncodeToString(m[:linkTokenBytes])))
	}
	return out, nil
}

func linkTokenHash(token logging.Secret) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// matchLinkToken trả token trong tokens có băm là hash.
func matchLinkToken(tokens []logging.Secret, hash []byte) (logging.Secret, bool) {
	for _, t := range tokens {
		if subtle.ConstantTimeCompare(linkTokenHash(t), hash) == 1 {
			return t, true
		}
	}
	return "", false
}

// linkURL là địa chỉ trang trả tiền mang token trên website mặc định của shop.
func linkURL(ctx context.Context, tx pgx.Tx, token logging.Secret) (logging.Secret, error) {
	site, err := websites.Default(ctx, tx)
	if err != nil {
		return "", fmt.Errorf("website của link thanh toán: %w", err)
	}
	return logging.Secret("https://" + site.Domain + linkPath + string(token)), nil
}
