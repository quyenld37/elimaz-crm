package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// ShopProfileKey là khóa thông tin shop trong platform.settings (plan cai-dat-may-chu, CD-1).
const ShopProfileKey = "shop.profile"

// Trần số ký tự của thông tin shop.
const (
	maxShopName    = 100
	maxShopAddress = 300
)

// taxCodePattern: 10 số, hoặc 13 số (được có gạch trước ba số cuối).
var taxCodePattern = regexp.MustCompile(`^[0-9]{10}(-?[0-9]{3})?$`)

// ShopProfile là thông tin shop in lên phiếu. Ô chưa nhập là chuỗi rỗng.
type ShopProfile struct {
	Name     string          `json:"name"`
	Phone    logging.Phone   `json:"phone"` // đã chuẩn hóa ở lớp HTTP
	Address  logging.Address `json:"address"`
	Business BusinessProfile `json:"business"`
}

// BusinessProfile là thông tin hộ kinh doanh (in sổ kế toán): máy chủ lưu được, màn đang khóa.
type BusinessProfile struct {
	Name    string `json:"name"`
	Address string `json:"address"`
	TaxCode string `json:"taxCode"`
	Place   string `json:"place"`
}

// Validate kiểm hồ sơ shop: tên shop bắt buộc; độ dài tính theo ký tự; mã số thuế rỗng hoặc đúng dạng. Sai → *SettingOutOfRangeError
// của ô đầu tiên. SĐT do lớp HTTP chuẩn hóa và kiểm.
func (p ShopProfile) Validate() error {
	if strings.TrimSpace(p.Name) == "" {
		return &SettingOutOfRangeError{Field: "name"}
	}
	for _, f := range []struct {
		name, v string
		max     int
	}{
		{"name", p.Name, maxShopName},
		{"address", string(p.Address), maxShopAddress},
		{"business.name", p.Business.Name, maxShopName},
		{"business.address", p.Business.Address, maxShopAddress},
		{"business.place", p.Business.Place, maxShopAddress},
	} {
		if utf8.RuneCountInString(f.v) > f.max {
			return &SettingOutOfRangeError{Field: f.name}
		}
	}
	if p.Business.TaxCode != "" && !taxCodePattern.MatchString(p.Business.TaxCode) {
		return &SettingOutOfRangeError{Field: "business.taxCode"}
	}
	return nil
}

// ChangedFields trả tên các ô của next khác p, cho audit (không bao giờ ghi giá trị).
func (p ShopProfile) ChangedFields(next ShopProfile) []string {
	var out []string
	for _, f := range []struct {
		name    string
		changed bool
	}{
		{"name", p.Name != next.Name},
		{"phone", p.Phone != next.Phone},
		{"address", p.Address != next.Address},
		{"business.name", p.Business.Name != next.Business.Name},
		{"business.address", p.Business.Address != next.Business.Address},
		{"business.taxCode", p.Business.TaxCode != next.Business.TaxCode},
		{"business.place", p.Business.Place != next.Business.Place},
	} {
		if f.changed {
			out = append(out, f.name)
		}
	}
	return out
}

// GetShopProfile đọc thông tin shop của tenant trong tx: chưa lưu → mọi ô rỗng, version 0.
func GetShopProfile(ctx context.Context, tx pgx.Tx) (ShopProfile, int64, error) {
	p, v, err := settings.Get(ctx, tx, ShopProfileKey, ShopProfile{})
	if err != nil {
		return ShopProfile{}, 0, fmt.Errorf("đọc thông tin shop: %w", err)
	}
	return p, v, nil
}

// ShopSender là SĐT, địa chỉ lấy hàng của một kho, viết đủ để in lên phiếu.
type ShopSender struct {
	WarehouseID uuid.UUID
	Phone       logging.Phone
	Address     logging.Address
}

// ListShopSenders đọc các kho đã có địa chỉ lấy hàng của tenant trong tx, kho đang dùng đứng trước.
func ListShopSenders(ctx context.Context, tx pgx.Tx) ([]ShopSender, error) {
	rows, err := store.New(tx).ShopSenders(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc địa chỉ kho để in: %w", err)
	}
	out := make([]ShopSender, 0, len(rows))
	for _, r := range rows {
		out = append(out, ShopSender{
			WarehouseID: r.WarehouseID, Phone: logging.Phone(r.PickupPhone), Address: logging.Address(r.Address),
		})
	}
	return out, nil
}

// PutShopProfile kiểm p rồi ghi khi version còn khớp (0: chưa lưu lần nào) trong tx của bên gọi (một mình, ADR-46 nhóm
// 12c); version mới là version+1. Sai luật → ErrSettingOutOfRange; version lệch → ErrVersionConflict. Audit do bên gọi
// ghi.
func PutShopProfile(ctx context.Context, tx pgx.Tx, a Actor, version int64, p ShopProfile) error {
	if err := p.Validate(); err != nil {
		return err
	}
	actor := ""
	if a.UserID != uuid.Nil {
		actor = a.UserID.String()
	}
	err := settings.Put(ctx, tx, ShopProfileKey, version, p, actor)
	if errors.Is(err, settings.ErrVersionConflict) {
		return fmt.Errorf("ghi thông tin shop: %w", ErrVersionConflict)
	}
	if err != nil {
		return fmt.Errorf("ghi thông tin shop: %w", err)
	}
	return nil
}
