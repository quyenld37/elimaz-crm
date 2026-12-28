package affiliate

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// PayoutReview là bốn số để người duyệt kỳ nhìn lại một khoản, tính trên các đơn có dòng sổ trong khoản: số đơn, số người
// nhận, số đơn nhân viên gắn CTV, số đơn có người bấm cho tính hay duyệt gắn. 40 đơn mà 3 người nhận là chỗ cần hỏi lại.
type PayoutReview struct {
	Orders, Recipients, StaffAssigned, Released int
}

// PayoutReviews trả bốn số của từng khoản trong ids; khoản không có đơn nào thì không có trong map.
func PayoutReviews(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]PayoutReview, error) {
	rows, err := store.New(tx).PayoutReviewOrders(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc đơn của khoản chi: %w", err)
	}
	out := map[uuid.UUID]PayoutReview{}
	recipients := map[uuid.UUID]*recipientSet{}
	for _, r := range rows {
		v := out[r.PayoutID]
		v.Orders++
		if r.StaffAssigned {
			v.StaffAssigned++
		}
		if r.Released {
			v.Released++
		}
		if recipients[r.PayoutID] == nil {
			recipients[r.PayoutID] = &recipientSet{parent: map[string]string{}}
		}
		recipients[r.PayoutID].add(r.ShipPhone, textnorm.AddressKey(r.ProvinceCode, r.WardCode, r.Street))
		out[r.PayoutID] = v
	}
	for id, s := range recipients {
		v := out[id]
		v.Recipients = s.count
		out[id] = v
	}
	return out, nil
}

// recipientSet gộp người nhận: hai đơn cùng SĐT hoặc cùng địa chỉ là một người, nối bắc cầu qua đơn thứ ba.
type recipientSet struct {
	parent map[string]string // khóa SĐT hay địa chỉ → khóa cùng nhóm
	count  int
}

// add thêm một đơn; đơn thiếu cả SĐT lẫn địa chỉ là một người riêng.
func (s *recipientSet) add(phone, address string) {
	s.count++ // một người mới, rồi bớt khi hóa ra đã có
	var keys []string
	if phone != "" {
		keys = append(keys, "p:"+phone)
	}
	if address != "" {
		keys = append(keys, "a:"+address)
	}
	joined := map[string]bool{}
	for _, k := range keys {
		if _, seen := s.parent[k]; seen {
			joined[s.root(k)] = true
		} else {
			s.parent[k] = k
		}
	}
	s.count -= len(joined)
	for _, k := range keys {
		s.parent[s.root(k)] = s.root(keys[0])
	}
}

func (s *recipientSet) root(k string) string {
	for s.parent[k] != k {
		k = s.parent[k]
	}
	return k
}
