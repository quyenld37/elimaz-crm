package cash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Giao dịch ngân hàng báo có và webhook của nhà cung cấp (plan thanh-toan-truc-tuyen-may-chu, TT-5). Nội dung chuyển khoản và
// người chuyển là dữ liệu cá nhân: chỉ mang kiểu logging.Text, không vào log, lỗi, audit.

const (
	// BankTxnEventType là loại sự kiện vào của một giao dịch báo có (webhooks.InboundEvent.Type).
	BankTxnEventType = "bank_transaction"
	// SignalBankTxnChanged là báo hiệu realtime khi có giao dịch mới hay giao dịch đổi (cash.payments.record).
	SignalBankTxnChanged = "bank_transaction.changed"

	entityBankTxn     = "bank_transaction"
	permPaymentRecord = "cash.payments.record" // identity.Permission
)

// Đường giao dịch tới CRM (CHECK source, migration 0908): webhook, tự hỏi lại, người dùng bấm lấy.
const (
	TxnWebhook = "webhook"
	TxnPoll    = "poll"
	TxnPull    = "pull"
)

// Incoming là một giao dịch tiền vào do nhà cung cấp báo. ProviderTxnID chỉ chắc duy nhất trong một tài khoản nhận.
// ProviderCode là mã nhà cung cấp tự tách, chỉ để tham khảo: CRM luôn tự tách mã từ Content.
type Incoming struct {
	ProviderTxnID string       `json:"providerTxnId"`
	Amount        int64        `json:"amount"`
	OccurredAt    time.Time    `json:"occurredAt"`
	Content       logging.Text `json:"content"`
	PayerAccount  logging.Text `json:"payerAccount,omitempty"`
	PayerName     logging.Text `json:"payerName,omitempty"`
	BankRef       string       `json:"bankRef,omitempty"`
	ProviderCode  logging.Text `json:"providerCode,omitempty"`
}

// BankTxnEvent là nội dung sự kiện vào BankTxnEventType: giao dịch và khóa tuyến của tài khoản nhận nó.
type BankTxnEvent struct {
	RouteKey logging.Secret `json:"routeKey"`
	Txn      Incoming       `json:"txn"`
}

// BankTxnView là một giao dịch đã ghi. Duplicate: đã có từ trước, lần này không làm gì.
type BankTxnView struct {
	ID, AccountID                    uuid.UUID
	ProviderTxnID                    string
	Amount                           int64
	OccurredAt                       time.Time
	Content, PayerAccount, PayerName logging.Text
	BankRef, TransferCode            string
	AttemptID, OrderID, PaymentID    *uuid.UUID
	State, ReviewReason, Source      string
	CreatedAt                        time.Time
	Version                          int64
	Duplicate                        bool
}

func bankTxnView(r store.CashBankTransaction) BankTxnView {
	id := func(u pgtype.UUID) *uuid.UUID {
		if !u.Valid {
			return nil
		}
		return new(uuid.UUID(u.Bytes))
	}
	return BankTxnView{
		ID: r.ID, AccountID: r.AccountID, ProviderTxnID: r.ProviderTxnID, Amount: r.Amount, OccurredAt: r.OccurredAt.UTC(),
		Content: logging.Text(r.Content), PayerAccount: logging.Text(r.PayerAccount), PayerName: logging.Text(r.PayerName),
		BankRef: r.BankRef, TransferCode: r.TransferCode.String, AttemptID: id(r.AttemptID), OrderID: id(r.OrderID),
		PaymentID: id(r.PaymentID), State: r.State, ReviewReason: r.ReviewReason.String, Source: r.Source,
		CreatedAt: r.CreatedAt.UTC(), Version: r.Version,
	}
}

// publishBankTxn báo hiệu SignalBankTxnChanged cho giao dịch id (Bus nil → bỏ qua).
func (s *Service) publishBankTxn(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	if s.d.Bus == nil {
		return nil
	}
	if err := s.d.Bus.Publish(ctx, tx, realtime.Signal{
		TenantID: tenantID, Topic: SignalBankTxnChanged, Requires: permPaymentRecord,
		Entity: realtime.Entity{Type: entityBankTxn, ID: id.String()},
	}); err != nil {
		return fmt.Errorf("báo hiệu %s: %w", SignalBankTxnChanged, err)
	}
	return nil
}

// VerifyProviderWebhook kiểm một gói webhook của provider gửi tới khóa tuyến routeKey: tìm shop, mở khóa webhook của đúng tài
// khoản đó rồi giao cho check. Đúng thì ghi lúc nhận webhook gần nhất. Khóa tuyến lạ, tài khoản chưa có khóa webhook → false.
// Lỗi: không kiểm được (database, ErrKeysMissing). Chạy ở vai trò ingest, tự mở transaction.
func (s *Service) VerifyProviderWebhook(ctx context.Context, provider, routeKey string, check func(key logging.Secret) bool) (bool, error) {
	tenantID, found, err := tenancy.Resolve(ctx, s.d.DB, RouteKindPaymentAccount, routeKey)
	if err != nil || !found {
		return false, err //nolint:wrapcheck // tenancy đã bọc
	}
	var valid bool
	err = tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		valid = false
		q := store.New(tx)
		acc, err := q.ProviderAccountByRoute(ctx, store.ProviderAccountByRouteParams{Provider: provider, RouteKey: routeKey})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("đọc tài khoản nhận webhook: %w", err)
		}
		key, err := s.openProviderKey(acc.WebhookKeyEnc, acc.WebhookKeyKid, acc.TenantID, acc.ID, columnWebhook)
		if err != nil || key == "" || !check(key) {
			return err
		}
		if err := q.TouchProviderWebhook(ctx, store.TouchProviderWebhookParams{Now: s.d.Now().UTC(), ID: acc.ID}); err != nil {
			return fmt.Errorf("ghi lúc nhận webhook: %w", err)
		}
		valid = true
		return nil
	})
	return valid && err == nil, err //nolint:wrapcheck // các bước đã bọc
}

// bankInbound đưa giao dịch từ webhook của provider vào Ingest. Chạy lại được, không gọi mạng.
type bankInbound struct {
	s        *Service
	provider string
}

// Source là Key của nguồn webhook.
func (h bankInbound) Source() string { return h.provider }

// Handle ghi giao dịch của sự kiện e. Nội dung hỏng, tài khoản không còn → queue.ErrPermanent.
func (h bankInbound) Handle(ctx context.Context, e webhooks.Inbound, tx pgx.Tx) error {
	var p BankTxnEvent
	if err := json.Unmarshal(e.Data, &p); err != nil || e.Type != BankTxnEventType {
		return fmt.Errorf("sự kiện %s không đọc được: %w", e.Type, queue.ErrPermanent) // không bọc err: có thể trích nội dung
	}
	acc, err := store.New(tx).ProviderAccountByRoute(ctx, store.ProviderAccountByRouteParams{
		Provider: h.provider, RouteKey: string(p.RouteKey),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("%w: %w", ErrProviderAccountNotFound, queue.ErrPermanent)
	}
	if err != nil {
		return fmt.Errorf("đọc tài khoản nhận giao dịch: %w", err)
	}
	_, err = h.s.Ingest(ctx, tx, e.TenantID, acc.ID, p.Txn, TxnWebhook)
	if errors.Is(err, ErrInvalidInput) {
		return fmt.Errorf("%w: %w", err, queue.ErrPermanent)
	}
	return err
}
