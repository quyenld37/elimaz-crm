package fulfillment

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Danh sách món gửi hãng khi giao một phần (Task 625): dựng lúc Ship từ dòng đơn (đơn đã khóa), lưu cùng bản chụp tùy
// chọn của vận đơn (cột options, khóa "items"), lệnh tạo đọc lại vào CreateRequest.Items.

// itemDoc là dạng JSON của ParcelItem trong cột shipments.options.
type itemDoc struct {
	Name        string `json:"name"`
	WeightGrams int    `json:"weightGrams"`
	Price       int64  `json:"price"`
	Qty         int    `json:"qty"`
}

// shipOptionsDoc là cột shipments.options: tùy chọn giao (như default_options của tài khoản) cộng danh sách món.
type shipOptionsDoc struct {
	optionsDoc
	Items []itemDoc `json:"items,omitempty"`
}

func itemDocs(items []ParcelItem) []itemDoc {
	out := make([]itemDoc, len(items))
	for i, it := range items {
		out[i] = itemDoc(it)
	}
	return out
}

func (d shipOptionsDoc) items() []ParcelItem {
	if len(d.Items) == 0 {
		return nil
	}
	out := make([]ParcelItem, len(d.Items))
	for i, it := range d.Items {
		out[i] = ParcelItem(it)
	}
	return out
}

// shipItems dựng món gửi hãng từ dòng đơn o theo thứ tự dòng: tên là tên chụp lúc đặt; gam mỗi món là cân nặng biến
// thể (catalog.variants_v; chưa nhập → ErrItemWeightMissing bọc ErrShipInvalid, không đoán: QĐ-625-5); giá mỗi món =
// tiền dòng sau mọi giảm (net_amount) chia số lượng — lẻ đồng thì tách dòng thành hai món cùng tên (phần lẻ mỗi món
// +1 đ) để tổng giá món bằng đúng tổng net_amount (QĐ-625-4).
func shipItems(ctx context.Context, q *store.Queries, o order.Order) ([]ParcelItem, error) {
	ids := make([]uuid.UUID, 0, len(o.Items))
	for _, it := range o.Items {
		if !slices.Contains(ids, it.VariantID) {
			ids = append(ids, it.VariantID)
		}
	}
	rows, err := q.VariantWeights(ctx, store.VariantWeightsParams{SellerID: o.SellerID, VariantIds: ids})
	if err != nil {
		return nil, fmt.Errorf("đọc cân nặng biến thể: %w", err)
	}
	grams := make(map[uuid.UUID]int, len(rows))
	for _, r := range rows {
		if r.WeightGrams.Valid && r.WeightGrams.Int32 > 0 {
			grams[r.VariantID] = int(r.WeightGrams.Int32)
		}
	}
	out := make([]ParcelItem, 0, len(o.Items))
	for _, it := range o.Items {
		if it.Qty <= 0 {
			continue
		}
		g, ok := grams[it.VariantID]
		if !ok {
			return nil, fmt.Errorf("%w: %w: dòng %d (%s)", ErrItemWeightMissing, ErrShipInvalid, it.Position, it.SKU)
		}
		qty := int64(it.Qty)
		unit, rest := it.NetAmount/qty, it.NetAmount%qty
		if rest == 0 {
			out = append(out, ParcelItem{Name: it.Name, WeightGrams: g, Price: unit, Qty: int(it.Qty)})
			continue
		}
		out = append(out,
			ParcelItem{Name: it.Name, WeightGrams: g, Price: unit, Qty: int(qty - rest)},
			ParcelItem{Name: it.Name, WeightGrams: g, Price: unit + 1, Qty: int(rest)},
		)
	}
	return out, nil
}
