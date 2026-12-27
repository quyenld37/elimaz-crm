package identity

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Giới hạn xem đơn (PR PQ-5): chủ shop bật ở màn "Phân quyền xem dữ liệu", mặc định tắt hết. OrderViewOf đổi cài đặt và
// người gọi thành điều kiện lọc; đọc đơn theo điều kiện đó ở internal/queries, chặn từng route ở internal/httpapi.

const (
	viewLimitsKey    = "identity.view_limits"
	roleKeyDirector  = "director"
	roleKeySales     = "sales"
	maxViewLimitDays = 3650
	// maxViewLimitRoles: trần số dòng nhóm của một lần lưu, để thân yêu cầu không phình.
	maxViewLimitRoles = 100
	// vnOffset: giờ Việt Nam là UTC+7, không đổi giờ mùa.
	vnOffset = 7 * 60 * 60
)

// ErrViewLimits là lỗi cài đặt sai luật: số ngày ngoài 1..3650 (0 là để trống), hoặc khóa nhóm sai dạng.
var ErrViewLimits = errors.New("identity: giới hạn xem đơn sai")

var roleKeyPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)

// RoleDays là dòng của một nhóm: On là bật "chỉ thấy đơn do mình tạo" riêng cho nhóm, Days 0 là để trống ô số ngày.
type RoleDays struct {
	On   bool `json:"on"`
	Days int  `json:"days"`
}

// ViewLimits là các công tắc giới hạn xem đơn của shop. OwnOrders áp mọi nhóm; ByRole (khóa nhóm) bật riêng từng nhóm;
// OwnOrdersDays 0 là không giới hạn ngày; SalesAssignedOnly chỉ áp nhóm Nhân viên bán hàng; OpenOtherOrders cho đọc chi
// tiết đơn ngoài phạm vi. Giá trị rỗng: không giới hạn gì.
type ViewLimits struct {
	OwnOrders         bool                `json:"ownOrders"`
	OwnOrdersDays     int                 `json:"ownOrdersDays"`
	ByRole            map[string]RoleDays `json:"byRole"`
	SalesAssignedOnly bool                `json:"salesAssignedOnly"`
	OpenOtherOrders   bool                `json:"openOtherOrders"`
}

// Validate kiểm số ngày và khóa nhóm → ErrViewLimits.
func (l ViewLimits) Validate() error {
	bad := func(days int) bool { return days < 0 || days > maxViewLimitDays }
	if bad(l.OwnOrdersDays) {
		return fmt.Errorf("%w: số ngày mặc định %d", ErrViewLimits, l.OwnOrdersDays)
	}
	if len(l.ByRole) > maxViewLimitRoles {
		return fmt.Errorf("%w: %d nhóm", ErrViewLimits, len(l.ByRole))
	}
	for key, r := range l.ByRole {
		if !roleKeyPattern.MatchString(key) || bad(r.Days) {
			return fmt.Errorf("%w: nhóm %q, số ngày %d", ErrViewLimits, key, r.Days)
		}
	}
	return nil
}

// OrderView là phạm vi đơn một người được thấy; trường rỗng là không lọc theo nó, giá trị rỗng là thấy hết. Các trường
// phải thỏa cùng lúc. Since: đơn tạo từ mốc đó. OpenOthers: đọc được chi tiết đơn ngoài CreatedBy, CareBy, Since (không
// ngoài Warehouses), không ghi được.
type OrderView struct {
	CreatedBy, CareBy *uuid.UUID
	Since             *time.Time
	Warehouses        []uuid.UUID
	OpenOthers        bool
}

// OrderViewOf trả phạm vi đơn của u (RoleKey phải có: LoadOrderView điền) theo cài đặt l lúc now. Chủ và khóa dịch vụ
// không bao giờ bị giới hạn. Giám đốc theo người tạo nhưng không theo ngày.
func OrderViewOf(u AuthUser, l ViewLimits, now time.Time) OrderView {
	if u.Kind == KindService || u.RoleKey == RoleKeyOwner {
		return OrderView{}
	}
	v := OrderView{Warehouses: u.WarehouseIDs}
	role := l.ByRole[u.RoleKey]
	if l.OwnOrders || role.On {
		v.CreatedBy = &u.UserID
		days := l.OwnOrdersDays
		if role.On && role.Days > 0 {
			days = role.Days
		}
		if days > 0 && u.RoleKey != roleKeyDirector {
			since := firstVisibleDay(now, days)
			v.Since = &since
		}
	}
	if l.SalesAssignedOnly && u.RoleKey == roleKeySales {
		v.CareBy = &u.UserID
	}
	v.OpenOthers = l.OpenOtherOrders && (v.CreatedBy != nil || v.CareBy != nil)
	return v
}

// firstVisibleDay là 0 giờ Việt Nam của ngày đầu trong days ngày gần nhất, tính cả hôm nay.
func firstVisibleDay(now time.Time, days int) time.Time {
	y, m, d := now.In(time.FixedZone("VN", vnOffset)).Date()
	return time.Date(y, m, d-days+1, 0, 0, -vnOffset, 0, time.UTC)
}

// LoadOrderView đọc nhóm của u và cài đặt trong tx của bên gọi rồi trả OrderViewOf lúc now.
func LoadOrderView(ctx context.Context, tx pgx.Tx, u AuthUser, now time.Time) (OrderView, error) {
	if u.Kind == KindService {
		return OrderView{}, nil
	}
	var err error
	if u.RoleKey, err = roleKeyOf(ctx, tx, u.UserID); err != nil {
		return OrderView{}, err
	}
	l, _, err := GetViewLimits(ctx, tx)
	if err != nil {
		return OrderView{}, err
	}
	return OrderViewOf(u, l, now), nil
}

// roleKeyOf đọc khóa nhóm của nhân viên userID; chưa xếp nhóm → rỗng.
func roleKeyOf(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (string, error) {
	key, err := store.New(tx).StaffRoleKey(ctx, userID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("đọc nhóm của nhân viên: %w", err)
	}
	return key, nil
}

// IsOwner báo u đang ở nhóm Chủ shop, đọc nhóm trong tx của bên gọi (AuthUser không mang sẵn RoleKey). Khóa dịch vụ không
// bao giờ là chủ.
func IsOwner(ctx context.Context, tx pgx.Tx, u AuthUser) (bool, error) {
	if u.Kind == KindService {
		return false, nil
	}
	key, err := roleKeyOf(ctx, tx, u.UserID)
	return key == RoleKeyOwner, err
}

// GetViewLimits đọc cài đặt và version (0: chưa lưu lần nào, mọi công tắc tắt).
func GetViewLimits(ctx context.Context, tx pgx.Tx) (l ViewLimits, version int64, err error) {
	if l, version, err = settings.Get(ctx, tx, viewLimitsKey, l); err != nil {
		err = fmt.Errorf("đọc giới hạn xem đơn: %w", err)
	}
	return l, version, err
}

// PutViewLimits thay cả cài đặt khi version khớp (lệch → ErrVersionConflict); sai luật → ErrViewLimits. Bên gọi kiểm
// quyền và ghi audit.
func PutViewLimits(ctx context.Context, tx pgx.Tx, actor uuid.UUID, version int64, l ViewLimits) error {
	if err := l.Validate(); err != nil {
		return err
	}
	err := settings.Put(ctx, tx, viewLimitsKey, version, l, actor.String())
	if errors.Is(err, settings.ErrVersionConflict) {
		return fmt.Errorf("ghi giới hạn xem đơn: %w", ErrVersionConflict)
	}
	if err != nil {
		return fmt.Errorf("ghi giới hạn xem đơn: %w", err)
	}
	return nil
}

// AuditFields là cài đặt ghi vào audit (chỉ công tắc, số ngày, khóa nhóm).
func (l ViewLimits) AuditFields() map[string]any {
	return map[string]any{
		"ownOrders": l.OwnOrders, "ownOrdersDays": l.OwnOrdersDays, "byRole": l.ByRole,
		"salesAssignedOnly": l.SalesAssignedOnly, "openOtherOrders": l.OpenOtherOrders,
	}
}
