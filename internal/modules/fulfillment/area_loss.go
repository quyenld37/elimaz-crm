package fulfillment

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/shipstate"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Hãng báo mất hay hỏng hàng (docs/plan/hang-mat-hong.md): máy trạng thái không tự đổi vận đơn, chỉ mở việc
// lost_or_damaged. Nhân viên hỏi hãng rồi ghi một trong hai kết quả; cả hai đi luồng hoàn sẵn có (vận đơn returning, phiếu
// carrier_return) nên tồn, tiền thu hộ, tiền hoàn khách theo đúng luật đơn hãng hoàn.

// LossOutcome là kết quả nhân viên ghi.
type LossOutcome string

const (
	// LossLost là hàng không về kho — mọi món thất lạc, đơn sang returned.
	LossLost LossOutcome = "lost"
	// LossReturning là hàng có về — vận đơn returning, kho nhận phiếu hoàn như thường.
	LossReturning LossOutcome = "returning"

	// resolutionLost, resolutionLossReturning: cách đóng việc lost_or_damaged theo kết quả.
	resolutionLost          = "staff_lost"
	resolutionLossReturning = "staff_returning"
)

// ErrLossNotAllowed báo vận đơn không ghi mất, hỏng được (hãng chưa báo hay việc đã đóng, không phải vận đơn hiện hành, đã
// giao, đã hoàn, đã hủy, kho đã nhận phiếu hoàn, giờ của hãng ở tương lai).
var ErrLossNotAllowed = errors.New("fulfillment: vận đơn không ghi mất, hỏng được")

// LossReport là tin mất hay hỏng của hãng chưa ai xử lý: Kind lost | damaged, ReportedAt lúc CRM nhận tin.
type LossReport struct {
	Kind       string
	ReportedAt time.Time
}

// RecordLoss ghi kết quả out cho vận đơn id mà hãng đã báo mất hay hỏng, trong tx của bên gọi (lớp HTTP đã kiểm
// fulfillment.correct, order.return.receive). Khóa đơn rồi vận đơn (ADR-46 nhóm 7 → 8), đóng việc lost_or_damaged và việc
// hủy tay còn mở; vận đơn chưa returning thì sang returning bằng một sự kiện của nhân viên (ApplyTracking: tạo phiếu
// carrier_return, thôi thu hộ); phiếu đánh dấu lỗi hãng (không tính vào số đơn hoàn của khách). LossLost: nhận phiếu với
// mọi món thiếu (order.ReceiveReturnQty: trừ tồn, đơn returned); vận đơn sang returned khi ReturnReceivedConsumer chạy.
//
// Lỗi (bên gọi lùi cả transaction): out lạ → ErrShipInvalid; không có vận đơn → ErrNotFound; không ghi được →
// ErrLossNotAllowed; tồn thực không đủ → ErrStockShort.
func (s *Service) RecordLoss(ctx context.Context, tx pgx.Tx, id uuid.UUID, out LossOutcome, a order.Actor,
) (ShipmentView, error) {
	resolution := resolutionLost
	switch out {
	case LossLost:
	case LossReturning:
		resolution = resolutionLossReturning
	default:
		return ShipmentView{}, fmt.Errorf("%w: kết quả mất, hỏng %q", ErrShipInvalid, out)
	}
	if s.d.Events == nil || s.d.Queue == nil {
		return ShipmentView{}, errNotWired
	}
	r, err := s.lockRun(ctx, tx, ApplyInput{ShipmentID: id}, a)
	if err != nil {
		return ShipmentView{}, err
	}
	if err := r.lossAllowed(ctx); err != nil {
		return ShipmentView{}, err
	}
	if err := r.closeLoss(ctx, resolution, a); err != nil {
		return ShipmentView{}, err
	}
	if err := r.lossReturning(ctx, a); err != nil {
		return ShipmentView{}, err
	}
	if err := r.receiveLoss(ctx, out, a); err != nil {
		return ShipmentView{}, err
	}
	if err := s.publishShipment(ctx, tx, r.sh.TenantID, id, r.sh.WarehouseID); err != nil {
		return ShipmentView{}, err
	}
	return s.ShipmentView(ctx, tx, id)
}

// lossAllowed: vận đơn hiện hành, chưa khép, có việc lost_or_damaged mở.
func (r *applyRun) lossAllowed(ctx context.Context) error {
	switch shipstate.Status(r.sh.Status) {
	case shipstate.AwaitingPickup, shipstate.CancelRequested, shipstate.Shipping, shipstate.DeliveryFailed,
		shipstate.Returning:
	case shipstate.Creating, shipstate.Delivered, shipstate.Returned, shipstate.Cancelled:
		return fmt.Errorf("%w: vận đơn %s", ErrLossNotAllowed, r.sh.Status)
	}
	if !r.isCurrent {
		return fmt.Errorf("%w: không phải vận đơn hiện hành của đơn", ErrLossNotAllowed)
	}
	open, err := r.lossOpen(ctx)
	if err != nil {
		return err
	}
	if !open {
		return fmt.Errorf("%w: không có tin mất, hỏng đang mở", ErrLossNotAllowed)
	}
	return nil
}

func (r *applyRun) lossOpen(ctx context.Context) (bool, error) {
	open, err := r.q.HasOpenAnomaly(ctx, store.HasOpenAnomalyParams{
		ShipmentID: r.sh.ID, Kind: shipstate.AnomalyLostOrDamaged,
	})
	if err != nil {
		return false, fmt.Errorf("đọc việc hãng báo mất, hỏng: %w", err)
	}
	return open, nil
}

// closeLoss đóng việc mất, hỏng với cách xử lý resolution và việc hủy tay còn mở (vận đơn không còn chờ hủy) bởi nhân viên a.
func (r *applyRun) closeLoss(ctx context.Context, resolution string, a order.Actor) error {
	by := pgtype.UUID{Bytes: a.UserID, Valid: a.UserID != uuid.Nil}
	res := pgtype.Text{String: resolution, Valid: true}
	if err := r.q.ResolveOpenAnomalyKind(ctx, store.ResolveOpenAnomalyKindParams{
		ShipmentID: r.sh.ID, Kind: shipstate.AnomalyLostOrDamaged, Resolution: res, ResolvedBy: by,
	}); err != nil {
		return fmt.Errorf("đóng việc hãng báo mất, hỏng: %w", err)
	}
	if err := r.q.ResolveStaffCancelAnomalies(ctx, store.ResolveStaffCancelAnomaliesParams{
		ShipmentID: r.sh.ID, Resolution: res, ResolvedBy: by,
	}); err != nil {
		return fmt.Errorf("đóng việc hủy tay khi ghi mất, hỏng: %w", err)
	}
	return nil
}

// lossReturning đưa vận đơn chưa returning sang returning (nguồn nhân viên, giờ hiện tại).
func (r *applyRun) lossReturning(ctx context.Context, a order.Actor) error {
	if r.sh.Status == string(StatusReturning) {
		return nil
	}
	rep, err := r.s.ApplyTracking(ctx, r.tx, ApplyInput{
		ShipmentID: r.sh.ID, Source: SrcStaff, Actor: a, SyncedAt: r.now,
		Tracking: Tracking{Events: []CarrierEvent{{
			Key: manualEventPrefix + uuid.NewString(), RawStatus: "staff_" + string(StatusReturning),
			Canonical: CanonReturning, OccurredAt: r.now,
		}}},
	})
	if err != nil {
		return fmt.Errorf("vận đơn mất, hỏng sang returning: %w", err)
	}
	if rep.Applied == 0 {
		return fmt.Errorf("%w: máy trạng thái không nhận từ %s", ErrLossNotAllowed, r.sh.Status)
	}
	return nil
}

// receiveLoss đánh dấu phiếu hoàn của vận đơn là lỗi hãng; LossLost thì nhận phiếu với mọi món thiếu.
func (r *applyRun) receiveLoss(ctx context.Context, out LossOutcome, a order.Actor) error {
	ret, err := order.CarrierReturnFor(ctx, r.tx, r.sh.SellerID, r.sh.ID)
	switch {
	case errors.Is(err, order.ErrNotFound):
		return fmt.Errorf("%w: không có phiếu hoàn", ErrLossNotAllowed)
	case err != nil:
		return fmt.Errorf("phiếu hoàn của vận đơn mất, hỏng: %w", err)
	case ret.Status != order.ReturnRequested:
		return fmt.Errorf("%w: kho đã nhận phiếu hoàn", ErrLossNotAllowed)
	}
	if err := order.MarkCarrierFault(ctx, r.tx, r.sh.OrderID, r.sh.ID, r.now); err != nil {
		return err //nolint:wrapcheck // order đã nêu việc
	}
	if out != LossLost {
		return nil
	}
	lines := make([]order.ReceiveQtyLine, len(ret.Items))
	for i, it := range ret.Items {
		lines[i] = order.ReceiveQtyLine{OrderItemID: it.OrderItemID, Missing: int32(it.Quantity)} //nolint:gosec // CHECK ≤ 10.000
	}
	_, err = r.w.ReceiveReturnQty(ctx, r.tx, r.sh.SellerID, ret.ID, ret.Version, lines, a, r.now)
	if errors.Is(err, order.ErrStockShort) {
		return fmt.Errorf("ghi hàng thất lạc: %w: %w", ErrStockShort, err)
	}
	if err != nil {
		return fmt.Errorf("ghi hàng thất lạc: %w", err)
	}
	return nil
}

// lossGoesOn: hãng báo hoàn sau tin mất, hỏng chưa ai xử lý → phiếu hoàn là lỗi hãng, việc tự đóng (kho nhận phiếu đếm
// phần hỏng, thiếu).
func (r *applyRun) lossGoesOn(ctx context.Context) error {
	open, err := r.lossOpen(ctx)
	if err != nil || !open {
		return err
	}
	if err := order.MarkCarrierFault(ctx, r.tx, r.sh.OrderID, r.sh.ID, r.now); err != nil {
		return err //nolint:wrapcheck // order đã nêu việc
	}
	return r.resolveLoss(ctx, outcomeCarrierReturning)
}

// resolveLoss đóng việc mất, hỏng khi chính hãng báo tiếp (không người đóng).
func (r *applyRun) resolveLoss(ctx context.Context, resolution string) error {
	if err := r.q.ResolveOpenAnomalyKind(ctx, store.ResolveOpenAnomalyKindParams{
		ShipmentID: r.sh.ID, Kind: shipstate.AnomalyLostOrDamaged,
		Resolution: pgtype.Text{String: resolution, Valid: true},
	}); err != nil {
		return fmt.Errorf("đóng việc mất, hỏng khi hãng báo %s: %w", resolution, err)
	}
	return nil
}

// withLoss thêm tin mất, hỏng chưa xử lý vào v (chỉ đọc khi vận đơn cần xem).
func withLoss(ctx context.Context, q *store.Queries, v ShipmentView) (ShipmentView, error) {
	if !v.NeedsReview {
		return v, nil
	}
	rows, err := q.OpenLossReport(ctx, v.ID)
	if err != nil {
		return ShipmentView{}, fmt.Errorf("đọc tin mất, hỏng của vận đơn: %w", err)
	}
	for _, r := range rows {
		kind := string(CanonLost)
		if r.Canonical == string(CanonDamaged) {
			kind = r.Canonical
		}
		v.Loss = &LossReport{Kind: kind, ReportedAt: r.CreatedAt.UTC()}
	}
	return v, nil
}
