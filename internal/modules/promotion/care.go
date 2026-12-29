package promotion

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Tặng mã cho nhóm khách (docs/plan/cham-soc-khach.md, việc 7): mỗi SĐT một mã dùng một lần, trong một đợt mã thường nên
// tắt, xem ở Khuyến mãi như mọi đợt khác.

const (
	carePrefix = "TANG"
	// Giới hạn của popup Tặng mã; đợt mã tự kiểm các luật còn lại.
	maxCarePercent  = 50
	minCareDiscount = 1000
	maxCareDays     = 365
	percentBp       = 100
)

func vnZone() *time.Location { return time.FixedZone("ICT", 7*3600) }

// CareGift là mức giảm của một lần tặng. Percent khác 0: giảm theo phần trăm (1–50), bắt buộc có MaxDiscount; bằng 0: giảm
// Amount đồng, MinSubtotal không dưới Amount. Dùng được tới hết ngày thứ Days kể từ hôm nay (giờ Việt Nam).
type CareGift struct {
	TagID                            uuid.UUID
	Group                            string
	Percent                          int64
	Amount, MaxDiscount, MinSubtotal int64
	Days                             int
}

// CareCode là mã của một SĐT.
type CareCode struct {
	Code  string
	Phone logging.Phone
}

func (g CareGift) check() error {
	switch {
	case g.TagID == uuid.Nil, g.Days < 1, g.Days > maxCareDays, g.MinSubtotal < 0,
		g.Percent < 0, g.Percent > maxCarePercent,
		g.Percent > 0 && (g.MaxDiscount < minCareDiscount || g.Amount != 0),
		g.Percent == 0 && (g.Amount < minCareDiscount || g.MinSubtotal < g.Amount || g.MaxDiscount != 0):
		return fmt.Errorf("mức giảm của mã tặng: %w", ErrInvalidInput)
	}
	return nil
}

// LastDay là ngày cuối dùng được mã tặng lúc now.
func (g CareGift) LastDay(now time.Time) time.Time {
	l := now.In(vnZone())
	return time.Date(l.Year(), l.Month(), l.Day()+g.Days, 0, 0, 0, 0, vnZone())
}

func (g CareGift) template(now time.Time) CouponTemplate {
	t := CouponTemplate{
		Name: "Tặng " + g.Group, DiscountKind: KindFixed, Value: g.Amount, MinSubtotal: g.MinSubtotal,
		ValidFrom: now.UTC(), ValidTo: g.LastDay(now).AddDate(0, 0, 1).UTC(), MaxUses: new(int32(1)),
	}
	if g.Percent > 0 {
		t.DiscountKind, t.Value, t.MaxDiscount = KindPercent, g.Percent*percentBp, &g.MaxDiscount
	}
	return t
}

// LockCareGifts giữ lượt tặng mã của tenant tới hết transaction: gọi trước khi đọc nhóm và OpenCareCodes, trước mọi khóa
// dòng (ADR-46).
func LockCareGifts(ctx context.Context, tx pgx.Tx) error {
	if err := store.New(tx).LockCareGifts(ctx); err != nil {
		return fmt.Errorf("giữ lượt tặng mã: %w", err)
	}
	return nil
}

// OpenCareCodes trả các SĐT còn giữ mã tặng dùng được lúc now (chưa dùng, còn hạn, đang bật).
func OpenCareCodes(ctx context.Context, tx pgx.Tx, now time.Time) (map[logging.Phone]bool, error) {
	list, err := store.New(tx).OpenCareCodePhones(ctx, now)
	if err != nil {
		return nil, fmt.Errorf("đọc mã tặng chưa dùng: %w", err)
	}
	out := make(map[logging.Phone]bool, len(list))
	for _, p := range list {
		out[logging.Phone(p)] = true
	}
	return out, nil
}

// GiveCareCodes tạo một đợt mã, mỗi SĐT của phones một mã dùng một lần, đánh dấu đã trao và là mã tặng nhóm. Mức giảm sai,
// phones rỗng hay quá 20.000 → ErrInvalidInput.
func (w Writer) GiveCareCodes(ctx context.Context, tx pgx.Tx, a Actor, g CareGift, phones []logging.Phone, now time.Time,
) (Batch, []CareCode, error) {
	if err := g.check(); err != nil {
		return Batch{}, nil, err
	}
	bound := make([]string, len(phones))
	for i, p := range phones {
		bound[i] = string(p)
	}
	l := now.In(vnZone())
	b, err := w.CreateBatch(ctx, tx, a, BatchInput{
		Name: "Tặng nhóm " + g.Group + " " + l.Format("02/01/2006"), Prefix: carePrefix, Quantity: len(bound),
		Template: g.template(now), BoundPhones: bound,
	})
	if err != nil {
		return Batch{}, nil, err
	}
	q := store.New(tx)
	if err := q.MarkCareBatch(ctx, store.MarkCareBatchParams{CareTagID: g.TagID, ID: b.ID}); err != nil {
		return Batch{}, nil, fmt.Errorf("đánh dấu đợt tặng nhóm: %w", err)
	}
	rows, err := q.GiveCareCoupons(ctx, store.GiveCareCouponsParams{At: now, BatchID: b.ID})
	if err != nil {
		return Batch{}, nil, fmt.Errorf("đánh dấu mã đã trao: %w", err)
	}
	if len(rows) != len(phones) {
		return Batch{}, nil, fmt.Errorf("đợt %s có %s mã, cần %s: %w", b.ID, strconv.Itoa(len(rows)), strconv.Itoa(len(phones)), errCodeSpace)
	}
	out := make([]CareCode, len(rows))
	for i, r := range rows {
		out[i] = CareCode{Code: r.Code, Phone: logging.Phone(r.Phone)}
	}
	return b, out, nil
}
