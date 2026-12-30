package invoice

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// SettingsKey là khóa cài đặt hóa đơn điện tử trong platform.settings (plan hoa-don-dien-tu-may-chu, HD-1).
const SettingsKey = "invoice.settings"

// Áp dụng xuất: đơn Thành công thì máy làm gì.
const (
	ApplyDraft  = "draft"  // tự tạo hóa đơn nháp
	ApplyIssue  = "issue"  // tự tạo và phát hành
	ApplyManual = "manual" // không tự làm, nhân viên tạo tay
)

// Dòng sản phẩm tổng tiền 0đ.
const (
	ZeroShow = "show" // giữ dòng, giá 0đ, thêm hậu tố sau tên
	ZeroHide = "hide" // bỏ dòng
	ZeroFull = "full" // xuất nguyên giá kèm dòng chiết khấu
)

// Phí vận chuyển khách trả.
const (
	ShipNone   = "none"   // không đưa vào hóa đơn
	ShipSpread = "spread" // cộng vào giá sản phẩm
	ShipLine   = "line"   // thêm dòng "Phí vận chuyển"
)

// Hình thức thanh toán ghi trên hóa đơn.
const (
	PayAuto = "auto" // theo tiền thu của đơn
	PayTM   = "tm"
	PayCK   = "ck"
	PayTMCK = "tmck"
)

// Giới hạn của cài đặt.
const (
	maxSkipVariants = 200
	maxZeroSuffix   = 80
	maxBuyerText    = 200
	dayLayout       = "2006-01-02"
)

// BlockRules là các luật chặn: bật luật nào thì đơn vi phạm luật đó nằm ở Cần xử lý, không ra nháp.
type BlockRules struct {
	NoName        bool `json:"noName"`        // sản phẩm chưa ghép tên xuất hóa đơn
	NoUnit        bool `json:"noUnit"`        // sản phẩm chưa có đơn vị tính
	BelowCost     bool `json:"belowCost"`     // giá bán nhỏ hơn giá nhập
	NegativeStock bool `json:"negativeStock"` // sản phẩm đang tồn âm
	ZeroTotal     bool `json:"zeroTotal"`     // tổng tiền hóa đơn bằng 0đ
}

// Settings là cài đặt hóa đơn điện tử của shop (tab Cài đặt, plan việc 3, 4).
type Settings struct {
	Orders   bool   `json:"orders"`   // dòng Đơn hàng: có xuất hóa đơn cho đơn hàng không
	StartDay string `json:"startDay"` // 2026-12-30, giờ Việt Nam; rỗng: chưa chọn. Đơn tạo trước ngày này không xuất
	Apply    string `json:"apply"`

	Block      BlockRules `json:"block"`
	ParentName bool       `json:"parentName"` // dùng tên sản phẩm cha
	ParentCode bool       `json:"parentCode"` // dùng mã sản phẩm cha
	// SkipVariantIDs: đơn chỉ gồm các sản phẩm này thì không tạo hóa đơn; đơn có sản phẩm khác thì bỏ các dòng này.
	SkipVariantIDs []uuid.UUID `json:"skipVariantIds"`
	Zero           string      `json:"zero"`
	ZeroSuffix     string      `json:"zeroSuffix"`
	Ship           string      `json:"ship"`
	Pay            string      `json:"pay"`

	// Thông tin người mua mặc định; nhận từ khóa ORDER_ID, CUSTOMER_NAME, CUSTOMER_ADDRESS. CUSTOMER_MOBILE chỉ nhận ở
	// BuyerPhone: tên và địa chỉ người mua trả nguyên văn cho cả người không có quyền xem SĐT.
	BuyerName    string `json:"buyerName"`
	BuyerPhone   string `json:"buyerPhone"`
	BuyerAddress string `json:"buyerAddress"`
}

// DefaultSettings là cài đặt khi shop chưa lưu: dòng Đơn hàng tắt, bật thì tự tạo nháp (chủ shop 30/12/2026).
func DefaultSettings() Settings {
	return Settings{
		Apply:          ApplyDraft,
		Block:          BlockRules{NoName: true, NoUnit: true, ZeroTotal: true},
		SkipVariantIDs: []uuid.UUID{},
		Zero:           ZeroShow,
		ZeroSuffix:     "Hàng khuyến mại không thu tiền",
		Ship:           ShipNone,
		Pay:            PayTMCK, // plan việc 4: mặc định TM / CK
		BuyerName:      "Bán cho người tiêu dùng",
	}
}

// keywordMobile là từ khóa thay bằng SĐT khách trong mẫu thông tin người mua.
const keywordMobile = "CUSTOMER_MOBILE"

// Validate kiểm từng ô; sai → *SettingOutOfRangeError của ô đầu tiên. Bật dòng Đơn hàng thì phải có Ngày bắt đầu áp dụng.
// Từ khóa CUSTOMER_MOBILE chỉ được ở ô SĐT người mua.
func (s Settings) Validate() error {
	checks := []struct {
		field string
		ok    bool
	}{
		{"startDay", validDay(s.StartDay, s.Orders)},
		{"apply", slices.Contains([]string{ApplyDraft, ApplyIssue, ApplyManual}, s.Apply)},
		{"skipVariantIds", len(s.SkipVariantIDs) <= maxSkipVariants && distinct(s.SkipVariantIDs)},
		{"zero", slices.Contains([]string{ZeroShow, ZeroHide, ZeroFull}, s.Zero)},
		{"zeroSuffix", utf8.RuneCountInString(s.ZeroSuffix) <= maxZeroSuffix},
		{"ship", slices.Contains([]string{ShipNone, ShipSpread, ShipLine}, s.Ship)},
		{"pay", slices.Contains([]string{PayAuto, PayTM, PayCK, PayTMCK}, s.Pay)},
		{"buyerName", utf8.RuneCountInString(s.BuyerName) <= maxBuyerText && !strings.Contains(s.BuyerName, keywordMobile)},
		{"buyerPhone", utf8.RuneCountInString(s.BuyerPhone) <= maxBuyerText},
		{"buyerAddress", utf8.RuneCountInString(s.BuyerAddress) <= maxBuyerText && !strings.Contains(s.BuyerAddress, keywordMobile)},
	}
	for _, c := range checks {
		if !c.ok {
			return &SettingOutOfRangeError{Field: c.field}
		}
	}
	return nil
}

// validDay: rỗng chỉ được khi không bắt buộc; có thì phải đúng dạng 2006-01-02.
func validDay(day string, required bool) bool {
	if day == "" {
		return !required
	}
	_, err := time.Parse(dayLayout, day)
	return err == nil
}

func distinct(ids []uuid.UUID) bool {
	seen := make(map[uuid.UUID]struct{}, len(ids))
	for _, id := range ids {
		if _, dup := seen[id]; dup || id == uuid.Nil {
			return false
		}
		seen[id] = struct{}{}
	}
	return true
}

// GetSettings đọc cài đặt hóa đơn điện tử của tenant trong tx: chưa lưu → mặc định, version 0.
func GetSettings(ctx context.Context, tx pgx.Tx) (Settings, int64, error) {
	s, v, err := settings.Get(ctx, tx, SettingsKey, DefaultSettings())
	if err != nil {
		return Settings{}, 0, fmt.Errorf("đọc cài đặt hóa đơn điện tử: %w", err)
	}
	if s.SkipVariantIDs == nil {
		s.SkipVariantIDs = []uuid.UUID{}
	}
	return s, v, nil
}

// PutSettings kiểm s rồi ghi khi version còn khớp (0: chưa lưu lần nào) trong tx của bên gọi (một mình, ADR-46 nhóm 12c);
// version mới là version+1. Sai luật → ErrSettingOutOfRange; version lệch → ErrVersionConflict. Đổi cài đặt không dựng lại
// hóa đơn đã có. Audit do bên gọi ghi.
func PutSettings(ctx context.Context, tx pgx.Tx, version int64, s Settings, actor uuid.UUID) error {
	if err := s.Validate(); err != nil {
		return err
	}
	if s.SkipVariantIDs == nil {
		s.SkipVariantIDs = []uuid.UUID{}
	}
	by := ""
	if actor != uuid.Nil {
		by = actor.String()
	}
	err := settings.Put(ctx, tx, SettingsKey, version, s, by)
	if errors.Is(err, settings.ErrVersionConflict) {
		return fmt.Errorf("ghi cài đặt hóa đơn điện tử: %w", ErrVersionConflict)
	}
	if err != nil {
		return fmt.Errorf("ghi cài đặt hóa đơn điện tử: %w", err)
	}
	return nil
}

// SkipVariant là tên một sản phẩm (màu, size) trong danh sách "không tạo hóa đơn", để màn cài đặt hiện.
type SkipVariant struct {
	VariantID                uuid.UUID
	ProductName, Color, Size string
}

// SkipVariants trả tên các sản phẩm ids của người bán sellerID, theo thứ tự của ids. Mã không còn trong danh mục (hay của
// shop khác) thì bỏ qua: cài đặt vẫn giữ mã, màn chỉ không có tên.
func SkipVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, ids []uuid.UUID) ([]SkipVariant, error) {
	if len(ids) == 0 {
		return []SkipVariant{}, nil
	}
	rows, err := store.New(tx).SkipVariants(ctx, store.SkipVariantsParams{SellerID: sellerID, VariantIds: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc tên sản phẩm không tạo hóa đơn: %w", err)
	}
	found := make(map[uuid.UUID]SkipVariant, len(rows))
	for _, r := range rows {
		found[r.VariantID] = SkipVariant{VariantID: r.VariantID, ProductName: r.ProductName, Color: r.Color, Size: r.Size}
	}
	out := make([]SkipVariant, 0, len(rows))
	for _, id := range ids {
		if v, ok := found[id]; ok {
			out = append(out, v)
		}
	}
	return out, nil
}
