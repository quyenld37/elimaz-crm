package cash

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Gọi nhà cung cấp báo có (plan thanh-toan-truc-tuyen-may-chu, TT-6): giao diện Provider, lệnh kiểm kết nối. Module không
// nhập net/http: lớp nối nằm ở internal/adapters/<nhà cung cấp>. Mọi lời gọi mạng nằm ngoài transaction.

// Credentials là thứ lớp nối cần để gọi nhà cung cấp cho một tài khoản nhận. Khóa và số tài khoản mang kiểu Secret.
type Credentials struct {
	APIKey        logging.Secret
	AccountNumber logging.Secret
	BankBin       string
}

// Provider là nhà cung cấp báo có. Lỗi bọc ErrProviderRejected (không nhận khóa API) hay ErrProviderUnavailable (còn lại).
type Provider interface {
	// ListIncoming trả giao dịch tiền vào của tài khoản cred trong [from, to].
	ListIncoming(ctx context.Context, cred Credentials, from, to time.Time) ([]Incoming, error)
	// Ping kiểm khóa API; accountSeen: nhà cung cấp có tài khoản mang số tài khoản của cred. Thấy tài khoản nhưng nhà cung cấp
	// ghi rõ kết nối ngân hàng của nó đang tắt: trả (true, ErrBankLinkInactive).
	Ping(ctx context.Context, cred Credentials) (accountSeen bool, err error)
}

// Lỗi gọi nhà cung cấp; lớp nối bọc một trong hai lỗi đầu. ErrBankLinkInactive chỉ Ping trả.
var (
	// ErrProviderUnavailable: chưa hỏi được nhà cung cấp (mạng, quá hạn, bận, trả lời lạ, chưa nối lớp nối).
	ErrProviderUnavailable = errors.New("cash: chưa gọi được nhà cung cấp thanh toán")
	// ErrProviderRejected: nhà cung cấp không nhận khóa API.
	ErrProviderRejected = errors.New("cash: nhà cung cấp không nhận khóa API")
	// ErrBankLinkInactive: nhà cung cấp trả lời được, có tài khoản nhận, nhưng kết nối ngân hàng của tài khoản đang tắt.
	ErrBankLinkInactive = errors.New("cash: kết nối ngân hàng của tài khoản đang tắt ở nhà cung cấp")
)

const (
	// CheckProviderKind là tên loại lệnh kiểm kết nối tài khoản nhà cung cấp.
	CheckProviderKind = "cash.check_provider"

	checkProviderExpiry  = 10 * time.Minute
	checkProviderTimeout = 20 * time.Second

	// Kết quả kiểm (last_check_result): ok, hay <nhà cung cấp>_<hậu tố>. Màn hình đọc đúng các mã này.
	checkOK             = "ok"
	checkCredentials    = "_credentials"     // nhà cung cấp không nhận khóa API
	checkAccountMissing = "_account_missing" // khóa đúng nhưng nhà cung cấp không có tài khoản mang số này
	checkUnavailable    = "_unavailable"     // chưa gọi được
	checkBankInactive   = "_bank_inactive"   // thấy tài khoản nhưng kết nối ngân hàng của nó đang tắt ở nhà cung cấp
)

// bankSource là một tài khoản gọi được nhà cung cấp, kèm khóa đã mở.
type bankSource struct {
	id        uuid.UUID
	provider  string
	version   int64
	active    bool      // đang dùng (không tạm dừng)
	checkedAt time.Time // lần kiểm kết nối gần nhất; zero: chưa kiểm
	cred      Credentials
}

func (s *Service) bankSourceOf(r store.GetProviderAccountRow) (bankSource, error) {
	key, err := s.openProviderKey(r.ApiKeyEnc, r.ApiKeyKid, r.TenantID, r.ID, columnAPI)
	if err != nil {
		return bankSource{}, err
	}
	return bankSource{
		id: r.ID, provider: r.Provider, version: r.Version, active: r.Status == ProviderAccountActive, checkedAt: r.LastCheckAt.Time,
		cred: Credentials{APIKey: key, AccountNumber: logging.Secret(r.AccountNumber), BankBin: r.BankBin},
	}, nil
}

// bankSources đọc các tài khoản có khóa API của tenantID trong một transaction ngắn, kể cả tài khoản tạm dừng.
func (s *Service) bankSources(ctx context.Context, tenantID uuid.UUID) ([]bankSource, error) {
	var out []bankSource
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) error {
		out = nil // có thể chạy lại
		rows, err := store.New(tx).ProviderAccountsWithAPIKey(ctx)
		if err != nil {
			return fmt.Errorf("đọc tài khoản gọi được nhà cung cấp: %w", err)
		}
		for _, r := range rows {
			src, err := s.bankSourceOf(store.GetProviderAccountRow(r))
			if err != nil {
				return err
			}
			out = append(out, src)
		}
		return nil
	})
	return out, err //nolint:wrapcheck // các bước đã bọc
}

// CheckProviderAccount ghi lệnh kiểm kết nối tài khoản id trong tx của bên gọi; trả mã việc. Kết quả vào last_check_result
// khi lệnh xong. Lỗi: ErrProviderAccountNotFound, ErrPaymentAccountNotReady (chưa có khóa API).
func (s *Service) CheckProviderAccount(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) (uuid.UUID, error) {
	locked, err := store.New(tx).LockProviderAccount(ctx, id)
	r, err := providerAccountRow(store.GetProviderAccountRow(locked), err)
	if err != nil {
		return uuid.Nil, err
	}
	if len(r.ApiKeyEnc) == 0 {
		return uuid.Nil, fmt.Errorf("%w: chưa có khóa API", ErrPaymentAccountNotReady)
	}
	n, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("sinh khóa lệnh kiểm kết nối: %w", err)
	}
	job, _, err := s.d.Queue.Enqueue(ctx, tx, checkProviderKind(), queue.NewJob{
		TenantID: &tenantID, Payload: checkProviderPayload{AccountID: id},
		DedupeKey: "check:" + id.String() + ":" + n.String(), OrderKey: "payment_account:" + id.String(),
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("ghi lệnh kiểm kết nối: %w", err)
	}
	return job, nil
}

func checkProviderKind() queue.Kind {
	return commands.CommandKind(CheckProviderKind, checkProviderExpiry, checkProviderTimeout)
}

type checkProviderPayload struct {
	AccountID uuid.UUID `json:"accountId"`
}

// checkProviderResult là Outcome.Result của lệnh kiểm: chỉ mã và version tài khoản lúc kiểm, không có khóa, số tài khoản.
type checkProviderResult struct {
	Code    string `json:"code"`
	Version int64  `json:"version"`
}

// checkProviderCommand là lệnh CheckProviderKind: đọc tài khoản trong transaction ngắn, gọi Ping ngoài transaction, OnDone ghi
// kết quả. Kiểm chỉ đọc nên chạy lại lúc nào cũng an toàn; hỏi lỗi cũng là một kết quả (người bấm cần câu trả lời ngay).
type checkProviderCommand struct{ s *Service }

func (checkProviderCommand) Kind() queue.Kind       { return checkProviderKind() }
func (checkProviderCommand) AutoRetryNotSent() bool { return true }

// Lookup: kiểm chỉ đọc, lệnh dở dang luôn chạy lại được.
func (checkProviderCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute kiểm kết nối; kết quả {"code", "version"}. Tài khoản không còn, hết khóa → rejected.
func (c checkProviderCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p checkProviderPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.AccountID == uuid.Nil || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	var src bankSource
	err := tenancy.WithTenant(ctx, c.s.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		src = bankSource{} // có thể chạy lại
		r, err := providerAccountRow(store.New(tx).GetProviderAccount(ctx, p.AccountID))
		if err != nil {
			return err
		}
		src, err = c.s.bankSourceOf(r)
		return err
	})
	switch {
	case errors.Is(err, ErrProviderAccountNotFound), errors.Is(err, ErrKeysMissing), err == nil && src.cred.APIKey == "":
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonCheckNoAccount}, nil
	case err != nil:
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonCheckRead}, nil //nolint:nilerr // chạy lại trong hạn
	}
	b, err := json.Marshal(checkProviderResult{Code: c.s.pingCode(ctx, src), Version: src.version})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả kiểm kết nối: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}

const (
	reasonCheckNoAccount = "account_unavailable"
	reasonCheckRead      = "read_failed"
)

// pingCode gọi Ping của nhà cung cấp cho src và đổi kết quả sang mã last_check_result.
func (s *Service) pingCode(ctx context.Context, src bankSource) string {
	p, ok := s.d.Providers[src.provider]
	if !ok {
		return src.provider + checkUnavailable
	}
	seen, err := p.Ping(ctx, src.cred)
	switch {
	case errors.Is(err, ErrBankLinkInactive):
		return src.provider + checkBankInactive
	case errors.Is(err, ErrProviderRejected):
		return src.provider + checkCredentials
	case err != nil:
		return src.provider + checkUnavailable
	case !seen:
		return src.provider + checkAccountMissing
	}
	return checkOK
}

// OnDone ghi kết quả kiểm trong transaction đổi lệnh sang done, chỉ khi tài khoản chưa đổi từ lúc kiểm (version khớp). Người
// bấm cần thấy ngay: lỗi nào cũng thành mất kết nối, đạt thì hết (recordCheck với manual).
func (c checkProviderCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	var p checkProviderPayload
	var r checkProviderResult
	if result == nil { // done do tra lại (Lookup luôn not_sent nên không xảy ra)
		return nil
	}
	if err := errors.Join(json.Unmarshal(j.Payload, &p), json.Unmarshal(result, &r)); err != nil {
		return fmt.Errorf("đọc kết quả kiểm kết nối: %w", err)
	}
	return c.s.recordCheck(ctx, tx, p.AccountID, r.Version, r.Code, true)
}
