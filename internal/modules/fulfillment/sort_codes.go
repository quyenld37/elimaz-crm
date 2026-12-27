package fulfillment

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
)

const maxSortCode = 64 // CHECK của shipments.sort_code

// SortCodes là mã hãng in trên phiếu gửi để kho hãng chia hàng (PR 11): Sort mã chia, Zone mã khu vực, Return mã chia
// khi hoàn. Rỗng là hãng chưa cho.
type SortCodes struct {
	Sort   string `json:"sort,omitempty"`
	Zone   string `json:"zone,omitempty"`
	Return string `json:"return,omitempty"`
}

// clean cắt khoảng trắng và bỏ mã không ghi được (dài quá 64, ký tự hỏng): mã chia chỉ để in, không được làm hỏng lần
// tạo vận đơn hay lần áp hành trình.
func (c SortCodes) clean() SortCodes {
	one := func(s string) string {
		s = strings.TrimSpace(s)
		if utf8.RuneCountInString(s) > maxSortCode || !utf8.ValidString(s) || strings.ContainsRune(s, 0) {
			return ""
		}
		return s
	}
	return SortCodes{Sort: one(c.Sort), Zone: one(c.Zone), Return: one(c.Return)}
}

// saveSortCodes ghi mã chia của vận đơn id (dòng đã khóa); mã rỗng giữ mã đã có.
func saveSortCodes(ctx context.Context, q *store.Queries, id uuid.UUID, c SortCodes) error {
	if c = c.clean(); c == (SortCodes{}) {
		return nil
	}
	if err := q.SetShipmentSortCodes(ctx, store.SetShipmentSortCodesParams{
		SortCode: c.Sort, ZoneCode: c.Zone, ReturnSortCode: c.Return, ID: id,
	}); err != nil {
		return fmt.Errorf("ghi mã chia của vận đơn: %w", err)
	}
	return nil
}
