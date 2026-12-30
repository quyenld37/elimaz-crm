package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Kiểm kết nối tài khoản hãng của pháp nhân (plan hoa-don-dien-tu-may-chu, PR HD-1): lệnh invoice.check đọc pháp nhân
// trong một transaction ngắn, mở mật khẩu trong bộ nhớ, gọi Provider.Check ngoài transaction; OnDone ghi active hoặc
// auth_failed, chỉ khi tài khoản chưa đổi từ lúc lệnh đọc. Kiểm chỉ đọc ở hãng nên không rõ kết quả cũng thử lại được.

const (
	// CheckKindName là tên loại lệnh kiểm kết nối tài khoản hãng hóa đơn.
	CheckKindName = "invoice.check"
	checkExpiry   = 10 * time.Minute
	checkTimeout  = 20 * time.Second

	// Lý do của lệnh (last_error): chỉ mã, không câu của hãng, không tài khoản.
	reasonBadPayload    = "bad_payload"
	reasonEntityGone    = "entity_unavailable"
	reasonDecrypt       = "decrypt_failed"
	reasonNoProvider    = "provider_unknown"
	reasonReadFailed    = "read_failed"
	reasonNotSent       = "not_sent"
	reasonUnknownResult = "unknown_outcome"
)

// CheckKind là Kind của lệnh kiểm kết nối: hết hạn 10 phút, mỗi lần gọi tối đa 20 s.
func CheckKind() queue.Kind { return commands.CommandKind(CheckKindName, checkExpiry, checkTimeout) }

type checkPayload struct {
	EntityID uuid.UUID `json:"entityId"`
}

// checkResult là Outcome.Result của lệnh kiểm: hãng nhận hay không, và mốc tài khoản lúc lệnh đọc.
type checkResult struct {
	OK                  bool      `json:"ok"`
	CredentialUpdatedAt time.Time `json:"credentialUpdatedAt"`
}

// errCheckSkip: pháp nhân không còn kiểm được (đã đổi, chưa có mật khẩu, không mở được); lệnh kết thúc rejected.
type errCheckSkip struct{ reason string }

func (e errCheckSkip) Error() string { return "invoice: bỏ lệnh kiểm (" + e.reason + ")" }

// checkCommand là lệnh invoice.check của Service s.
type checkCommand struct{ s *Service }

func (checkCommand) Kind() queue.Kind       { return CheckKind() }
func (checkCommand) AutoRetryNotSent() bool { return true }

// Lookup luôn trả not_sent: kiểm không để lại gì ở hãng; lệnh in_doubt luôn chạy lại được.
func (checkCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute đọc pháp nhân, gọi Provider.Check và phân loại: hãng nhận → done ok; hãng từ chối → done không ok; còn lại
// (chưa gửi, quá giờ, lỗi mạng) → not_sent, tự thử lại.
func (c checkCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p checkPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.EntityID == uuid.Nil || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	acc, provider, at, err := c.s.checkTarget(ctx, *j.TenantID, p.EntityID)
	if skip, ok := errors.AsType[errCheckSkip](err); ok {
		return commands.Outcome{Status: commands.StatusRejected, Reason: skip.reason}, nil
	}
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil //nolint:nilerr // đọc lỗi tạm: thử lại
	}
	err = provider.Check(ctx, acc)
	acc.Password = ""
	switch {
	case err == nil, errors.Is(err, ErrRejected):
		b, mErr := json.Marshal(checkResult{OK: err == nil, CredentialUpdatedAt: at})
		if mErr != nil {
			return commands.Outcome{}, fmt.Errorf("mã hóa kết quả kiểm: %w", mErr)
		}
		return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
	case errors.Is(err, ErrNotSent):
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonNotSent}, nil
	}
	return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonUnknownResult}, nil
}

// checkTarget đọc pháp nhân id của tenant, mở mật khẩu và tra hãng; trả tài khoản, hãng và mốc tài khoản lúc đọc.
// errCheckSkip khi pháp nhân không còn kiểm được.
func (s *Service) checkTarget(ctx context.Context, tenantID, id uuid.UUID) (Account, Provider, time.Time, error) { //nolint:ireturn // hãng theo khóa
	var row store.GetEntityRow
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		if row, err = store.New(tx).GetEntity(ctx); err != nil { // RetryTx có thể chạy lại: gán lại cả dòng
			return fmt.Errorf("đọc pháp nhân: %w", err)
		}
		return nil
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Account{}, nil, time.Time{}, errCheckSkip{reasonEntityGone}
	case err != nil:
		return Account{}, nil, time.Time{}, fmt.Errorf("đọc pháp nhân để kiểm: %w", err)
	case row.ID != id || len(row.CredentialEnc) == 0 || row.CredentialUpdatedAt == nil:
		return Account{}, nil, time.Time{}, errCheckSkip{reasonEntityGone}
	}
	acc, provider, err := s.accountOf(tenantID, row)
	if err != nil {
		return Account{}, nil, time.Time{}, err
	}
	return acc, provider, *row.CredentialUpdatedAt, nil
}

// accountOf mở tài khoản hãng của dòng pháp nhân row (đã có mật khẩu) và tra hãng. errCheckSkip khi hãng không bật ở máy
// chủ này hoặc không mở được mật khẩu.
func (s *Service) accountOf(tenantID uuid.UUID, row store.GetEntityRow) (Account, Provider, error) { //nolint:ireturn // hãng theo khóa
	provider, ok := s.d.Providers.Get(row.Provider)
	if !ok {
		return Account{}, nil, errCheckSkip{reasonNoProvider}
	}
	password, err := s.open(row)
	if err != nil {
		return Account{}, nil, errCheckSkip{reasonDecrypt}
	}
	return Account{
		TenantID: tenantID, EntityID: row.ID, TaxCode: row.TaxCode, Username: row.Username, Password: password,
		Series: row.Series,
	}, provider, nil
}

// OnDone ghi kết quả kiểm trong transaction đổi lệnh sang done: chỉ khi tài khoản chưa đổi từ lúc lệnh đọc (lệnh kiểm
// của tài khoản mới sẽ quyết định).
func (checkCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	if result == nil { // done do tra lại (Lookup luôn not_sent nên không xảy ra): không có kết quả để ghi
		return nil
	}
	var p checkPayload
	var r checkResult
	if err := errors.Join(json.Unmarshal(j.Payload, &p), json.Unmarshal(result, &r)); err != nil {
		return fmt.Errorf("đọc lệnh kiểm tài khoản hãng: %w", err)
	}
	status := EntityAuthFailed
	if r.OK {
		status = EntityActive
	}
	if _, err := store.New(tx).ApplyEntityCheck(ctx, store.ApplyEntityCheckParams{
		Status: status, ID: p.EntityID, CredentialUpdatedAt: &r.CredentialUpdatedAt,
	}); err != nil {
		return fmt.Errorf("ghi kết quả kiểm tài khoản hãng: %w", err)
	}
	return nil
}

// enqueueCheck xếp lệnh kiểm kết nối cho pháp nhân id trong tx; trả mã việc. Mỗi lần bấm một lệnh riêng (khóa chống
// trùng mang mã ngẫu nhiên); các lệnh của một pháp nhân chạy lần lượt theo OrderKey.
func (s *Service) enqueueCheck(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) (uuid.UUID, error) {
	nonce, err := uuid.NewV7()
	if err == nil {
		var job uuid.UUID
		job, _, err = s.d.Queue.Enqueue(ctx, tx, CheckKind(), queue.NewJob{
			TenantID: &tenantID, Payload: checkPayload{EntityID: id},
			OrderKey: "invoice_entity:" + id.String(), DedupeKey: fmt.Sprintf("check:%s:%s", id, nonce),
		})
		if err == nil {
			return job, nil
		}
	}
	return uuid.Nil, fmt.Errorf("ghi lệnh kiểm kết nối hãng hóa đơn: %w", err)
}
