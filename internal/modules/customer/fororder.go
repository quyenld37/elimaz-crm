package customer

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// OrderCustomerInput là khách của một đơn đang lên (05 mục 1). CustomerID có → dùng hồ sơ đó; không có → tìm theo
// Phone (chỉ khi PhoneIsCustomers) hoặc tạo khách FullName. Phone là SĐT người nhận nhân viên nhập; nó chỉ thành danh
// tính của khách khi PhoneIsCustomers ("Số này là của khách", DH12). Source là nguồn của danh tính (rỗng → SourceOrder).
// Birthday, Gender (như CreateInput.Gender) chỉ ghi khi tạo khách mới. WalkIn: hóa đơn quầy không ghi khách, dùng hồ sơ "Khách lẻ" của cửa hàng; không đi cùng
// CustomerID, FullName, Phone (ErrInvalidInput).
type OrderCustomerInput struct {
	CustomerID       *uuid.UUID
	FullName         string
	Phone            string
	PhoneIsCustomers bool
	Source           string
	Birthday         *time.Time
	Gender           string
	WalkIn           bool
}

// OrderCustomer là kết quả tìm-hoặc-tạo: hồ sơ đơn gắn vào (CustomerID) và gốc của nó; Created khi vừa tạo khách mới;
// Phone là SĐT đã chuẩn hóa (rỗng khi không nhập); PhoneConflictWith là gốc của nhóm khác đang giữ SĐT mà nhân viên đánh
// dấu là của khách đã chọn (CustomerID; màn hình hiện "Có thể là cùng một khách", DH13) — không bao giờ tự gộp. WalkIn: hồ sơ
// "Khách lẻ".
type OrderCustomer struct {
	CustomerID, RootID uuid.UUID
	Created            bool
	Phone              logging.Phone
	PhoneConflictWith  *uuid.UUID
	WalkIn             bool
}

// FindOrCreateForOrder chọn hoặc tạo khách cho một đơn trong tx của bên gọi (05 mục 1):
//   - Có CustomerID: dùng hồ sơ đó (không có → ErrNotFound). PhoneIsCustomers và SĐT chưa thuộc ai → chèn danh tính
//     (nguồn order); SĐT thuộc cùng nhóm → không làm gì; thuộc nhóm khác → không gắn, trả PhoneConflictWith.
//   - Không CustomerID, PhoneIsCustomers và SĐT đã là danh tính của X: dùng hồ sơ X (Created = false), như Nhanh.
//   - Còn lại: tạo khách mới (lifecycle customer); chỉ chèn danh tính khi PhoneIsCustomers (DH12). Hai yêu cầu cùng SĐT
//     mới chạy song song: bên thua lùi savepoint (hồ sơ vừa chèn biến mất, chưa ai thấy), rồi dùng
//     hồ sơ bên thắng.
//
// Hồ sơ gốc đang lead thì sang customer (đơn đầu tiên). Hồ sơ có sẵn (chọn hay tìm theo SĐT) luôn được khóa cùng gốc
// (ADR-46 nhóm 5) trước khi promote: RootID trả về là gốc đọc dưới khóa, giữ tới cuối tx của bên gọi (mã giảm giá đếm
// lượt theo nhóm của gốc này; gộp song song chờ).
func (w Writer) FindOrCreateForOrder(ctx context.Context, tx pgx.Tx, in OrderCustomerInput, a Actor, now time.Time,
) (OrderCustomer, error) {
	if err := w.check(); err != nil {
		return OrderCustomer{}, err
	}
	if in.WalkIn {
		return walkInForOrder(ctx, tx, in, now)
	}
	var out OrderCustomer
	if in.Phone != "" {
		p, err := NormalizePhone(in.Phone)
		if err != nil {
			return OrderCustomer{}, err
		}
		out.Phone = p
	}
	source := in.Source
	if source == "" {
		source = SourceOrder
	}
	if !validSource(source) {
		return OrderCustomer{}, ErrInvalidInput
	}
	linkPhone := out.Phone != "" && in.PhoneIsCustomers
	switch {
	case in.CustomerID != nil:
		if err := w.useExisting(ctx, tx, *in.CustomerID, linkPhone, source, a, &out); err != nil {
			return OrderCustomer{}, err
		}
	default:
		if err := w.findOrCreate(ctx, tx, CreateInput{FullName: in.FullName, Source: source, Birthday: in.Birthday, Gender: in.Gender}, linkPhone, a, now, &out); err != nil {
			return OrderCustomer{}, err
		}
	}
	if !out.Created { // khách mới đã tạo thẳng với lifecycle customer
		if err := w.promote(ctx, tx, out.RootID, a, now); err != nil {
			return OrderCustomer{}, err
		}
	}
	return out, nil
}

// useExisting: đơn gắn vào hồ sơ id có sẵn; linkPhone thì thử chèn SĐT làm danh tính của hồ sơ đó.
func (w Writer) useExisting(ctx context.Context, tx pgx.Tx, id uuid.UUID, linkPhone bool, source string, a Actor,
	out *OrderCustomer,
) error {
	root, err := RootOf(ctx, tx, id)
	if err != nil {
		return err
	}
	if _, err := liveRootOf(ctx, tx, id); errors.Is(err, ErrNotFound) {
		return ErrCustomerDeleted // có hồ sơ (RootOf ở trên) mà không còn sống: đang ở "Đã xóa" (Task 570)
	} else if err != nil {
		return err
	}
	// ADR-46 nhóm 5: khóa dòng khách (hồ sơ và gốc, theo mã tăng dần) trước khi chạm danh tính, kể cả khi không gắn
	// SĐT: promote và mã giảm giá của bên gọi dùng gốc đọc dưới khóa (gộp song song chờ đơn, Task 430).
	if root, err = lockPair(ctx, tx, id, root); err != nil {
		return err
	}
	out.CustomerID, out.RootID = id, root
	if !linkPhone {
		return nil
	}
	ident, tenant, taken, err := insertIdentity(ctx, tx, id, IdentityPhone, "", string(out.Phone), source, a)
	if err != nil {
		return err
	}
	if taken != nil {
		if taken.rootID != root {
			other := taken.rootID
			out.PhoneConflictWith = &other
		}
		return nil
	}
	if err := w.audit(ctx, tx, tenant, a, "customer.identity.add", id, nil,
		map[string]any{"identity_id": ident.ID.String(), "kind": string(ident.Kind)}); err != nil {
		return err
	}
	return w.signal(ctx, tx, tenant, root)
}

// findOrCreate: không có mã khách; tìm theo SĐT (chỉ khi linkPhone) rồi tạo khách mới. SĐT đã là danh tính của hồ sơ X
// (lúc tra, hay do một yêu cầu song song vừa giữ) → dùng X, như Nhanh: cùng số là cùng khách. Người lên đơn có thể không
// có quyền xem khách nên không biết số đã có; tạo khách riêng thì lịch sử mua bị tách đôi (chủ shop 28/12/2026).
func (w Writer) findOrCreate(ctx context.Context, tx pgx.Tx, in CreateInput, linkPhone bool, a Actor, now time.Time,
	out *OrderCustomer,
) error {
	if linkPhone {
		o, found, err := identityOwner(ctx, tx, IdentityPhone, "", string(out.Phone))
		if err != nil {
			return err
		}
		if found {
			return lockFound(ctx, tx, o.customerID, o.rootID, out)
		}
		in.Phone = string(out.Phone)
	}
	c, taken, err := w.create(ctx, tx, in, string(LifecycleCustomer), a, now)
	if err != nil {
		return err
	}
	if taken != nil { // yêu cầu song song vừa giữ SĐT này
		return lockFound(ctx, tx, taken.customerID, taken.rootID, out)
	}
	out.CustomerID, out.RootID, out.Created = c.ID, c.RootID, true
	return nil
}

// lockFound: đơn gắn vào hồ sơ id có sẵn (tìm được theo SĐT) với gốc root đọc không khóa; khóa hồ sơ và gốc rồi dùng
// gốc đọc dưới khóa (ADR-46 điểm 4, Task 430).
func lockFound(ctx context.Context, tx pgx.Tx, id, root uuid.UUID, out *OrderCustomer) error {
	root, err := lockPair(ctx, tx, id, root)
	if err != nil {
		return err
	}
	out.CustomerID, out.RootID = id, root
	return nil
}

// promote đổi hồ sơ gốc từ lead sang customer (tăng version, audit, báo hiệu); đã là customer thì không làm gì.
func (w Writer) promote(ctx context.Context, tx pgx.Tx, rootID uuid.UUID, a Actor, now time.Time) error {
	row, err := store.New(tx).PromoteCustomer(ctx, store.PromoteCustomerParams{Now: now, ID: rootID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đổi khách sang customer: %w", err)
	}
	if err := w.audit(ctx, tx, row.TenantID, a, "customer.update", rootID,
		map[string]any{"lifecycle": string(LifecycleLead), "version": row.Version - 1},
		map[string]any{"lifecycle": string(LifecycleCustomer), "version": row.Version}); err != nil {
		return err
	}
	return w.signal(ctx, tx, row.TenantID, rootID)
}

// lockPair khóa dòng hồ sơ id và dòng gốc root theo mã tăng dần (ADR-46: cùng bảng thì theo khóa chính tăng dần) và
// trả gốc đọc dưới khóa. Gốc đổi giữa lúc đọc và lúc khóa (gộp, hoàn tác chạy song song) → khóa lại theo gốc mới, tối
// đa 3 lần.
func lockPair(ctx context.Context, tx pgx.Tx, id, root uuid.UUID) (uuid.UUID, error) {
	for range 3 {
		ids := []uuid.UUID{id}
		if root != id {
			ids = append(ids, root)
			slices.SortFunc(ids, func(x, y uuid.UUID) int { return bytes.Compare(x[:], y[:]) })
		}
		var locked uuid.UUID
		for _, r := range ids {
			row, err := lockOwner(ctx, tx, r)
			if err != nil {
				return uuid.Nil, err
			}
			if r == id {
				locked = row.RootID
			}
		}
		if locked == root {
			return root, nil
		}
		root = locked
	}
	return uuid.Nil, errRootChurn
}

// walkInForOrder trả hồ sơ Khách lẻ của tenant cho một hóa đơn quầy không có khách; gửi kèm khách thì từ chối.
func walkInForOrder(ctx context.Context, tx pgx.Tx, in OrderCustomerInput, now time.Time) (OrderCustomer, error) {
	if in.CustomerID != nil || in.FullName != "" || in.Phone != "" {
		return OrderCustomer{}, fmt.Errorf("khách lẻ: %w", ErrInvalidInput)
	}
	id, err := walkIn(ctx, tx, now)
	if err != nil {
		return OrderCustomer{}, err
	}
	return OrderCustomer{CustomerID: id, RootID: id, WalkIn: true}, nil
}
