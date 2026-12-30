package promotion

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Cộng, trừ điểm theo đơn (plan tich-diem-may-chu, TD-4): mỗi sự kiện của đơn thì tính lại số điểm đơn đáng được từ trạng
// thái hiện tại rồi ghi phần chênh, không cộng dồn theo sự kiện, nên sự kiện đến hai lần vẫn ra đúng số.

const (
	// PointsConsumerName là tên consumer cộng, trừ điểm (việc event.promotion_points); đổi tên làm mất tiến độ.
	PointsConsumerName = "promotion_points"
	// topicOrderDelivered, statusReturned, statusCancelled: tên của module order (không nhập Go order).
	topicOrderDelivered = "order.delivered"
	statusReturned      = "returned"
	statusCancelled     = "cancelled"
)

// OrderForPoints là phần của đơn quyết định số điểm được cộng. GoodsNet là tiền hàng khách thực trả (không ship),
// ReturnedNet là phần đã trả lại hay không nhận trong đó. Delivered: đơn bán đang ở trạng thái giao thành công.
type OrderForPoints struct {
	Status                 string
	Delivered              bool
	GoodsNet, ReturnedNet  int64
	HasDiscount, HasRedeem bool
}

// EarnTarget trả số điểm đơn o đáng được lúc này: tiền × hệ số ÷ (tỷ lệ × 100), làm tròn xuống một lần. Chưa giao thành
// công, hay thuộc loại s không cho tích → 0. Tỷ lệ và hệ số lấy ở snap, không lấy ở s.
func EarnTarget(o OrderForPoints, s LoyaltySettings, snap EarnSnapshot) int {
	if !o.Delivered || (s.SkipDiscounted && o.HasDiscount) || (s.SkipRedeemed && o.HasRedeem) || snap.EarnUnit <= 0 {
		return 0
	}
	return int(max(o.GoodsNet-o.ReturnedNet, 0) * int64(snap.MultiplierPct) / (snap.EarnUnit * 100))
}

// reversalCause là nguyên nhân ghi ở dòng trừ lại, theo trạng thái đơn lúc trừ.
func (o OrderForPoints) reversalCause() string {
	switch {
	case o.Delivered:
		return PointsCauseReturned
	case o.Status == statusReturned:
		return PointsCauseCarrierReturn
	case o.Status == statusCancelled:
		return PointsCauseCancelled
	}
	return PointsCauseDeliveryReversed
}

// pointsDelta trả số điểm phải ghi thêm (âm là trừ) để đơn về target, khi sổ của đơn đã có points (phần định ghi) và
// shortfall (phần trừ thiếu vì khách đã tiêu). Trừ tính theo phần định ghi nên không đòi lại phần đã thiếu; cộng tính cả
// phần thiếu, vì khách vẫn đang giữ số điểm đó: đơn giao lại không cho thêm lần thứ hai.
func pointsDelta(target, points, shortfall int) int {
	switch {
	case target > points+shortfall:
		return target - points - shortfall
	case target < points:
		return target - points
	}
	return 0
}

// pointsConsumer đưa điểm của đơn về đúng trạng thái hiện tại của đơn mỗi khi có sự kiện order.*.
type pointsConsumer struct {
	now  func() time.Time
	hold HoldOrder
}

// HoldOrder giữ dòng đơn (FOR KEY SHARE) tới hết transaction.
type HoldOrder func(ctx context.Context, tx pgx.Tx, orderID uuid.UUID) error

func (pointsConsumer) Name() string { return PointsConsumerName }

func (pointsConsumer) Topics() []string {
	return []string{
		topicOrderDelivered, "order.returned", "order.partially_returned", customer.TopicOrderDeliveryReversed,
		"order.cancelled", "order.updated",
	}
}

func (c pointsConsumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	justDelivered := e.Topic == topicOrderDelivered
	if id, err := uuid.Parse(e.AggregateID); err == nil {
		return c.settle(ctx, tx, id, justDelivered)
	}
	return fmt.Errorf("sự kiện %s: mã đơn sai: %w", e.ID, queue.ErrPermanent)
}

// settle ghi phần chênh giữa số điểm đơn đáng được và số đã ghi. justDelivered: đang xử lý lần giao thành công;
// chỉ lúc đó đơn mới được cộng lần đầu, nên đơn giao lúc chương trình tắt không được cộng bù khi bật lại. Đơn đã được
// cộng thì mọi lần sau tính theo tỷ lệ, hệ số đã chụp và không xét lại cài đặt: tắt chương trình vẫn trừ lại khi trả hàng.
// Khóa khách (ADR-46 nhóm 5), giữ đơn (nhóm 7) rồi mới đọc lại đơn, đọc sổ và số dư (nhóm 10): dòng sổ có order_id lấy khóa
// dòng đơn qua khóa ngoại, không giữ trước thì chờ đơn trong lúc đã giữ số dư, deadlock với đường tiêu điểm (points_redeem.go).
func (c pointsConsumer) settle(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, justDelivered bool) error {
	q := store.New(tx)
	row, err := readOrderForPoints(ctx, q, orderID)
	if err != nil || (!justDelivered && !row.Earned) {
		return err
	}
	root, err := customer.LockRoot(ctx, tx, row.CustomerID)
	if err != nil {
		return fmt.Errorf("khóa khách để tính điểm: %w", err)
	}
	if err := c.hold(ctx, tx, orderID); err != nil {
		return err
	}
	if row, err = readOrderForPoints(ctx, q, orderID); err != nil {
		return err
	}
	book, err := q.OrderPointTotals(ctx, orderID)
	if err != nil {
		return fmt.Errorf("đọc sổ điểm của đơn: %w", err)
	}
	o := OrderForPoints{
		Status: row.Status, Delivered: row.Delivered, GoodsNet: row.GoodsNet, ReturnedNet: row.ReturnedNet,
		HasDiscount: row.HasDiscount, HasRedeem: book.HasRedeem,
	}
	snap := EarnSnapshot{EarnUnit: book.EarnUnit, MultiplierPct: int(book.MultiplierPct)}
	m := pointMove{Kind: PointsEarn, OrderID: orderID}
	var s LoyaltySettings
	if snap.EarnUnit == 0 {
		if s, snap, err = firstEarn(ctx, tx, row.CustomerID, c.now()); err != nil || !s.Enabled {
			return err
		}
		m.Snap = &snap
	}
	switch delta := pointsDelta(EarnTarget(o, s, snap), int(book.Points), int(book.Shortfall)); {
	case delta > 0:
		m.Points = delta
		return credit(ctx, tx, row.CustomerID, m)
	case delta < 0:
		members, err := groupFrom(ctx, tx, root, row.CustomerID)
		if err != nil {
			return err
		}
		m.Kind, m.Points, m.Cause = PointsEarnReversal, -delta, o.reversalCause()
		_, err = debit(ctx, tx, members, m, true)
		return err
	}
	return nil
}

func readOrderForPoints(ctx context.Context, q *store.Queries, orderID uuid.UUID) (store.OrderForPointsRow, error) {
	row, err := q.OrderForPoints(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, fmt.Errorf("đơn %s không có: %w", orderID, queue.ErrPermanent)
	}
	if err != nil {
		return row, fmt.Errorf("đọc đơn để tính điểm: %w", err)
	}
	return row, nil
}

// firstEarn trả cài đặt và tỷ lệ, hệ số hiện tại để cộng điểm lần đầu cho một đơn. Hạng tính tươi, gồm cả đơn này. Đơn của
// hồ sơ "Khách lẻ" (hóa đơn quầy không ghi khách) không được cộng.
func firstEarn(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, now time.Time) (LoyaltySettings, EarnSnapshot, error) {
	s, _, err := GetLoyaltySettings(ctx, tx)
	if err != nil || !s.Enabled {
		return s, EarnSnapshot{}, err
	}
	if walkIn, err := customer.IsWalkIn(ctx, tx, customerID); err != nil || walkIn {
		return LoyaltySettings{}, EarnSnapshot{}, err //nolint:wrapcheck // customer đã bọc
	}
	level, err := customer.CurrentLevel(ctx, tx, customerID, now)
	if err != nil {
		return s, EarnSnapshot{}, fmt.Errorf("đọc hạng của khách để cộng điểm: %w", err)
	}
	if level == nil { // đơn không còn ở trạng thái giao thành công: không cộng
		return s, EarnSnapshot{}, nil
	}
	return s, EarnSnapshot{EarnUnit: s.EarnUnit, MultiplierPct: level.MultiplierPct}, nil
}
