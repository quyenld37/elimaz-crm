package invoice

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Cổng hãng hóa đơn điện tử (plan hoa-don-dien-tu-may-chu, PR HD-1). Interface đặt ở phía dùng; bản hiện thực nằm ở
// internal/adapters/invoice/<hãng>, cmd/crm nối qua Registry. Module không biết hãng nào đứng sau.

// Loại chứng từ gửi hãng.
const (
	KindSale   = "sale"   // hóa đơn bán
	KindAdjust = "adjust" // hóa đơn điều chỉnh
)

// CodeAuthFailed là mã của RejectedError khi hãng không nhận tài khoản (errors.Is(err, ErrAuthFailed)).
const CodeAuthFailed = "auth_failed"

// Lỗi của Provider. Lỗi không thuộc ba loại này nghĩa là không rõ hãng đã nhận hay chưa: lệnh gửi không tự gửi lại,
// phải Lookup theo mã tham chiếu.
var (
	// ErrRejected là hãng từ chối; lỗi cụ thể là *RejectedError (mã, câu hãng trả).
	ErrRejected = errors.New("invoice: hãng từ chối")
	// ErrAuthFailed là hãng không nhận tài khoản (một dạng ErrRejected, mã CodeAuthFailed).
	ErrAuthFailed = errors.New("invoice: hãng không nhận tài khoản")
	// ErrNotSent là chắc chắn hãng chưa nhận yêu cầu.
	ErrNotSent = errors.New("invoice: chưa gửi tới hãng")
)

// RejectedError là chi tiết của ErrRejected: Code là mã của hãng (chỉ [a-z0-9_], ghi được vào last_error), Text là câu
// hãng trả cho người dùng đọc (không ghi log).
type RejectedError struct {
	Code string
	Text string
}

func (e *RejectedError) Error() string { return fmt.Sprintf("invoice: hãng từ chối (%s)", e.Code) }

// Is cho errors.Is(err, ErrRejected) và, khi mã là CodeAuthFailed, errors.Is(err, ErrAuthFailed).
func (e *RejectedError) Is(target error) bool {
	return target == ErrRejected || (target == ErrAuthFailed && e.Code == CodeAuthFailed)
}

// Account là tài khoản hãng của pháp nhân, mật khẩu đã mở; chỉ sống trong Execute của lệnh, không ghi ra đâu.
type Account struct {
	TenantID uuid.UUID
	EntityID uuid.UUID
	TaxCode  string
	Username string
	Password logging.Secret
	Series   string
}

// DocumentLine là một dòng của chứng từ. Tiền là đồng. Kind là loại dòng (LineItem, LineShipping, LineDiscount); Code là
// mã hàng, rỗng ở dòng phí vận chuyển, chiết khấu.
type DocumentLine struct {
	Kind      string `json:"kind,omitempty"`
	Code      string `json:"code,omitempty"`
	Name      string `json:"name"`
	Unit      string `json:"unit"`
	Qty       int64  `json:"qty"`
	UnitPrice int64  `json:"unitPrice"`
	Amount    int64  `json:"amount"`
}

// DocumentBuyer là người mua ghi trên chứng từ gửi hãng: dữ liệu cá nhân, chỉ đi tới hãng, không ghi log, audit.
type DocumentBuyer struct {
	Name    string `json:"name"`
	TaxCode string `json:"taxCode,omitempty"`
	Address string `json:"address,omitempty"`
	Phone   string `json:"phone,omitempty"`
}

// Document là chứng từ gửi hãng. Ref là khóa chống trùng phía hãng: gửi lại cùng Ref không ra hóa đơn thứ hai.
// OriginRef là Ref của hóa đơn gốc khi Kind = KindAdjust. PayMethod là chữ hình thức thanh toán ("TM", "CK", "TM / CK");
// SoldAt là giờ bán (giờ tạo đơn).
type Document struct {
	Ref       string         `json:"ref"`
	Kind      string         `json:"kind"`
	OriginRef string         `json:"originRef,omitempty"`
	Buyer     DocumentBuyer  `json:"buyer"`
	PayMethod string         `json:"payMethod,omitempty"`
	SoldAt    time.Time      `json:"soldAt"`
	Total     int64          `json:"total"`
	Lines     []DocumentLine `json:"lines"`
}

// LogValue chỉ để lộ mã tham chiếu, loại và số dòng khi chứng từ bị ghi log: người mua và dòng hàng không vào log.
func (d Document) LogValue() slog.Value {
	return slog.GroupValue(slog.String("ref", d.Ref), slog.String("kind", d.Kind), slog.Int("lines", len(d.Lines)))
}

// Issued là kết quả phát hành ở hãng. TaxAuthCode rỗng: hãng đã cấp số nhưng chưa có mã cơ quan thuế (Lookup lại sau).
type Issued struct {
	Number      string
	TaxAuthCode string
	IssuedAt    time.Time
}

// Provider là một hãng hóa đơn điện tử. Mọi phương thức gọi ngoài transaction.
type Provider interface {
	// Check thử đăng nhập bằng a: nil là hãng nhận tài khoản; ErrAuthFailed là không nhận.
	Check(ctx context.Context, a Account) error
	// Issue phát hành d. Cùng d.Ref gọi lại trả đúng hóa đơn đã có.
	Issue(ctx context.Context, a Account, d Document) (Issued, error)
	// Lookup hỏi hóa đơn theo mã tham chiếu; false: hãng chắc chắn chưa có.
	Lookup(ctx context.Context, a Account, ref string) (Issued, bool, error)
	// File tải tệp hóa đơn hãng giữ (tên tệp, nội dung).
	File(ctx context.Context, a Account, ref string) (name string, body []byte, err error)
}

// ProviderInfo là một hãng bật ở máy chủ này, cho màn hình chọn.
type ProviderInfo struct {
	Key  string
	Name string
}

// Named là một Provider kèm khóa (lưu ở invoice.entities.provider) và tên hiện trên màn.
type Named struct {
	ProviderInfo
	Provider Provider
}

// ErrDuplicateProvider là lỗi nối ở cmd/crm: hai hãng cùng khóa, hoặc một hãng thiếu khóa hay bản hiện thực.
var ErrDuplicateProvider = errors.New("invoice: hãng hóa đơn trùng khóa hoặc thiếu")

// Registry là bộ hãng của tiến trình, tra theo khóa. Registry nil là bộ rỗng.
type Registry struct {
	items []Named
}

// NewRegistry dựng bộ hãng từ ps, giữ thứ tự; khóa rỗng, Provider nil hay trùng khóa → ErrDuplicateProvider.
func NewRegistry(ps ...Named) (*Registry, error) {
	r := &Registry{}
	for _, p := range ps {
		if _, dup := r.Get(p.Key); dup || p.Key == "" || p.Provider == nil {
			return nil, fmt.Errorf("hãng %q: %w", p.Key, ErrDuplicateProvider)
		}
		r.items = append(r.items, p)
	}
	return r, nil
}

// Get trả hãng theo khóa.
func (r *Registry) Get(key string) (Provider, bool) { //nolint:ireturn // hãng theo khóa
	if r == nil {
		return nil, false
	}
	i := slices.IndexFunc(r.items, func(n Named) bool { return n.Key == key })
	if i < 0 {
		return nil, false
	}
	return r.items[i].Provider, true
}

// List trả các hãng đang bật theo thứ tự nối (không nil).
func (r *Registry) List() []ProviderInfo {
	out := []ProviderInfo{}
	if r == nil {
		return out
	}
	for _, n := range r.items {
		out = append(out, n.ProviderInfo)
	}
	return out
}
