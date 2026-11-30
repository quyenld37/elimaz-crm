// Package spx là adapter hãng SPX Express (khóa "spx") theo tài liệu SPX Open API (ghi ở docs/carriers/spx.md): mọi
// lời gọi ký HMAC-SHA256 bằng app-id/app-secret của ứng dụng (cấu hình máy chủ), thân có user_id/user_secret của tài
// khoản shop (Credentials); kiểm khóa (3.2), báo phí (2.1), tạo vận đơn (1.1 + 1.2, order_id = mã vận đơn CRM), tra
// theo mã (1.3), địa giới từ tệp địa chỉ chuẩn (5.1 hay tệp trên đĩa), đổi mã trạng thái và mã lỗi (Task 129); sửa
// thông tin giao (1.3 + 1.11), giao lại (1.12) (Task 618). Hủy, hành trình, webhook, nhãn: Task 130 (giờ trả
// ErrNotSupported của fulfillment.Unsupported).
//
// Khi nào không dùng: không gọi từ module (cmd/crm nối qua internal/adapters/carrier, chỉ khi có SPX_APP_ID,
// SPX_APP_SECRET, SPX_BASE_URL); test dùng máy chủ giả spx/spxtest, không bao giờ gọi hãng thật.
package spx

import (
	"crypto/rand"
	"encoding/binary"
	"net/http"
	"strings"
	"sync"
	"time"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Key là carrier_key của SPX Express.
const Key = "spx"

// Config là cấu hình adapter: host API (thử https://test-stable.spx.vn/, thật https://spx.vn/; "/" cuối bị bỏ),
// app-id và app-secret của ứng dụng ELIMAZ, AddressFile là tệp địa chỉ .xlsx trên đĩa thay cho tải qua 5.1 (rỗng: tải).
// HTTPClient nil → client mặc định (hạn giờ theo từng việc qua ctx). Now nil → time.Now (timestamp của chữ ký, hạn bộ
// nhớ địa giới). Random nil → crypto/rand (random-num).
type Config struct {
	BaseURL     string
	AppID       int64
	AppSecret   logging.Secret
	AddressFile string
	HTTPClient  *http.Client
	Now         func() time.Time
	Random      func() int64
}

// Adapter là adapter SPX Express; an toàn khi nhiều worker dùng chung.
type Adapter struct {
	fulfillment.Unsupported

	base        string
	appID       int64
	secret      logging.Secret
	addressFile string
	hc          *http.Client
	now         func() time.Time
	random      func() int64

	mu    sync.Mutex
	table *addressTable
}

// New dựng adapter từ cfg.
func New(cfg Config) *Adapter {
	a := &Adapter{
		base: strings.TrimRight(cfg.BaseURL, "/"), appID: cfg.AppID, secret: cfg.AppSecret, addressFile: cfg.AddressFile,
		hc: cfg.HTTPClient, now: cfg.Now, random: cfg.Random,
	}
	if a.hc == nil {
		a.hc = &http.Client{}
	}
	if a.now == nil {
		a.now = time.Now
	}
	if a.random == nil {
		a.random = cryptoRandom
	}
	return a
}

// cryptoRandom là random-num dương từ crypto/rand (signed 64-bit của tài liệu).
func cryptoRandom() int64 {
	var b [8]byte
	_, _ = rand.Read(b[:]) // crypto/rand.Read không trả lỗi (Go ≥ 1.24)
	return int64(binary.BigEndian.Uint64(b[:]) >> 1)
}

// Key trả "spx".
func (*Adapter) Key() string { return Key }

// Capabilities theo tài liệu (docs/carriers/spx.md) cho phần Task 129: báo phí, tạo vận đơn, tra theo mã của shop
// (order_id_list của 1.3), địa giới (tệp địa chỉ), cho thử hàng (allow_try_on; cho xem không hỗ trợ), giá trị khai
// (express_insured_value), phí khi khách không nhận (vas_types "1"); Task 618: sửa thông tin giao (1.11), giao lại
// (1.12 operation 2). Hủy, hành trình, webhook, nhãn: Task 130.
func (*Adapter) Capabilities() fulfillment.Capabilities {
	c := fulfillment.Capabilities{
		Quote: true, Create: true, LookupByRef: true, Locations: true,
		Inspection: true, DeclaredValue: true, FeeOnRefuse: true,
	}
	c.UpdateAddress, c.Redeliver = true, true // Task 618: 1.11, 1.12 operation 2
	return c
}
