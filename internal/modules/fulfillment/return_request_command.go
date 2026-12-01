package fulfillment

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// "Khách hủy — yêu cầu hoàn" (Task 622, kế hoạch M3 CS-30/11-1 mục h): khách hủy khi hàng đã đi (hủy ở hãng bị từ
// chối vì đã lấy hàng) → nhân viên yêu cầu hãng hoàn hàng về shop. RequestReturn ghi return_request = pending và lệnh
// command.shipment.return trong một transaction; lệnh gọi CarrierAdapter.ReturnToSender ngoài transaction (SPX 1.12
// operation 1). Hãng nhận → accepted; vận đơn, đơn, tồn KHÔNG đổi ở đây: hãng báo hoàn qua tra trạng thái (B10) thì
// ApplyTracking đi luồng hàng hoàn có sẵn (phiếu carrier_return, kho nhận). Hãng không nhận, chưa gửi, không rõ → failed
// + việc Cần xem return_request_failed kèm lý do (mã hãng); không tự gửi lại, nhân viên bấm lại được.

var errNoReturnMark = errors.New("fulfillment: yêu cầu hoàn không có mốc")

const (
	returnCommandName = "command.shipment.return"
	// returnTimeout là hạn của một lần gọi hãng hoàn hàng.
	returnTimeout = 20 * time.Second
	// returnKeyPrefix + mã vận đơn + ":" + mã lần yêu cầu là khóa chống trùng của lệnh (mỗi lần bấm một lệnh).
	returnKeyPrefix = "return:"

	returnPending  = "pending"
	returnAccepted = "accepted"
	returnFailed   = "failed"

	anomalyReturnFailed   = "return_request_failed"
	reasonCarrierNoReturn = "carrier_refused_return"
	reasonReturnOutcome   = "return_outcome_unknown"
	reasonReturnStale     = "return_request_not_pending"
)

// ReturnKind là loại lệnh command.shipment.return: không hết hạn khi chờ, mỗi lần gọi hãng tối đa 20 s.
func ReturnKind() queue.Kind {
	return commands.CommandKind(returnCommandName, 0, returnTimeout)
}

// returnPayload mang mã vận đơn và mốc của lần yêu cầu (return_requested_at): lệnh của lần cũ (bấm lại sau thất bại,
// lệnh cũ in_doubt rồi dead) không gọi hãng, không ghi đè kết quả của lần mới.
type returnPayload struct {
	ShipmentID  uuid.UUID `json:"shipmentId"`
	RequestedAt time.Time `json:"requestedAt"`
}

// current: yêu cầu hoàn của vận đơn (state, mốc at) đang chờ và là lần của payload p.
func (p returnPayload) current(state pgtype.Text, at pgtype.Timestamptz) bool {
	return state.String == returnPending && at.Valid && at.Time.Equal(p.RequestedAt)
}

// returnResult là kết quả lệnh: accepted, hay failed kèm lý do (mã [a-z0-9_], không dữ liệu cá nhân).
type returnResult struct {
	Result string `json:"result"`
	Reason string `json:"reason,omitempty"`
}

// returnAllowed: vận đơn v yêu cầu hoàn được — hàng đã đi mà chưa xong (shipping, delivery_failed), tài khoản api, hãng
// hoàn qua API, có mã hãng, chưa có yêu cầu đang chờ hay đã được nhận. Không chặn theo mã trạng thái riêng của hãng
// (SPX: tài liệu 1.12 không nói gọi được ở trạng thái nào; hãng trả kết quả).
func returnAllowed(status, mode, tracking, request string, ad CarrierAdapter, ok bool) error {
	switch {
	case request == returnPending || request == returnAccepted:
		return ErrReturnRequested
	case status != string(StatusShipping) && status != string(StatusDeliveryFailed),
		!ok, mode != ModeAPI, !ad.Capabilities().ReturnToSender, tracking == "":
		return ErrReturnNotAllowed
	}
	return nil
}

// withReturn điền yêu cầu hoàn, phí hoàn (câu ShipmentReturnInfo) và ReturnRequestable của v. Vận đơn chưa rời shop
// (creating, awaiting_pickup, cancel_requested) không thể có yêu cầu hoàn hay phí hoàn → không đọc (đường Ship).
func (s *Service) withReturn(ctx context.Context, q *store.Queries, v ShipmentView) (ShipmentView, error) {
	if st := Status(v.Status); st == StatusCreating || st == StatusAwaitingPickup || st == StatusCancelRequested {
		return v, nil
	}
	r, err := q.ShipmentReturnInfo(ctx, v.ID)
	if err != nil {
		return ShipmentView{}, fmt.Errorf("đọc yêu cầu hoàn của vận đơn: %w", err)
	}
	v.ReturnRequest, v.ReturnFeeActual = r.ReturnRequest.String, int8Ptr(r.ReturnFeeActual)
	ad, ok := s.adapter(v.CarrierKey)
	v.ReturnRequestable = returnAllowed(v.Status, v.Mode, v.TrackingCode, v.ReturnRequest, ad, ok) == nil
	return v, nil
}

// RequestReturn ghi yêu cầu hoàn cho vận đơn id trong tx của bên gọi: khóa đơn rồi vận đơn (ADR-46), authorize khác
// nil thì kiểm phạm vi theo kho của tài khoản hãng; kiểm returnAllowed; return_request = pending (mốc yêu cầu) và lệnh
// ReturnKind (khóa return:<id>:<lần>); báo hiệu vận đơn. Lỗi (không đổi gì): không có vận đơn → ErrNotFound; lỗi của
// authorize trả nguyên; ErrReturnNotAllowed, ErrReturnRequested. Audit do bên gọi ghi.
func (s *Service) RequestReturn(ctx context.Context, tx pgx.Tx, id uuid.UUID, authorize Authorize, a order.Actor,
) (ShipmentView, error) {
	if s.d.Queue == nil {
		return ShipmentView{}, errNotWired
	}
	q := store.New(tx)
	l, err := lockForCancel(ctx, tx, q, id, authorize)
	if err != nil {
		return ShipmentView{}, err
	}
	cur, err := q.ShipmentReturnState(ctx, id)
	if err != nil {
		return ShipmentView{}, fmt.Errorf("đọc yêu cầu hoàn: %w", err)
	}
	ad, ok := s.adapter(l.CarrierKey)
	if err := returnAllowed(l.Status, l.Mode, l.TrackingCode.String, cur.ReturnRequest.String, ad, ok); err != nil {
		return ShipmentView{}, err
	}
	at, err := q.SetShipmentReturnRequest(ctx, store.SetShipmentReturnRequestParams{State: returnPending, ID: id})
	if err != nil {
		return ShipmentView{}, fmt.Errorf("ghi yêu cầu hoàn: %w", err)
	}
	if !at.Valid {
		return ShipmentView{}, errNoReturnMark
	}
	attempt, err := uuid.NewV7()
	if err != nil {
		return ShipmentView{}, fmt.Errorf("sinh mã lần yêu cầu hoàn: %w", err)
	}
	if _, _, err := s.d.Queue.Enqueue(ctx, tx, ReturnKind(), queue.NewJob{
		TenantID: &a.TenantID, Payload: returnPayload{ShipmentID: id, RequestedAt: at.Time.UTC()},
		DedupeKey: returnKeyPrefix + id.String() + ":" + attempt.String(),
	}); err != nil {
		return ShipmentView{}, fmt.Errorf("ghi lệnh hoàn hàng: %w", err)
	}
	if err := s.publishShipment(ctx, tx, a.TenantID, id, l.WarehouseID); err != nil {
		return ShipmentView{}, err
	}
	return s.ShipmentView(ctx, tx, id)
}

// ReturnCommand là lệnh hoàn hàng ở hãng (commands.Handler, Looker, DoneHook, queue.TerminalHook).
type ReturnCommand struct {
	s *Service
}

// NewReturnCommand tạo lệnh hoàn hàng dùng adapter, database của s.
func NewReturnCommand(s *Service) *ReturnCommand { return &ReturnCommand{s: s} }

// Kind trả ReturnKind().
func (*ReturnCommand) Kind() queue.Kind { return ReturnKind() }

// AutoRetryNotSent luôn false: không tự thử lại (CS-30/11-1 mục h); thất bại vào Cần xem, nhân viên bấm lại.
func (*ReturnCommand) AutoRetryNotSent() bool { return false }

// Lookup (commands.Looker) luôn unknown: không tra được hãng đã nhận yêu cầu hoàn hay chưa (hãng báo hoàn qua tra
// trạng thái).
func (*ReturnCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusUnknown, nil
}

// returnTarget là vận đơn của lệnh kèm tài khoản (giải mã), adapter; refused khác nil: không gọi hãng.
type returnTarget struct {
	row     store.ReturnRequestTargetRow
	acc     Account
	ad      CarrierAdapter
	refused *commands.Outcome
}

// Execute (ngoài transaction): yêu cầu còn pending và đúng lần của lệnh → adapter.ReturnToSender(mã hãng); không kiểm
// lại trạng thái vận đơn lúc chạy (hãng trả lời theo trạng thái thật của nó).
// UpdateDone → done accepted; UpdateRejected → done failed (carrier_refused_return); hãng báo "thất bại chung" → tự
// gửi lại có giới hạn (Task 628), lần gửi lại mà hãng từ chối → lỗi (in_doubt); lỗi chắc (hãng từ chối, chưa gửi,
// không hỗ trợ) → done failed kèm mã (classifyCreateError); kết quả lạ, quá giờ, lỗi không rõ → lỗi (in_doubt,
// OnTerminal ghi failed). Yêu cầu không còn pending, vận đơn không có → rejected, không gọi hãng.
func (c *ReturnCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p returnPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.ShipmentID == uuid.Nil || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	t, err := c.target(ctx, *j.TenantID, p)
	if stop, failed := targetFailed(err); failed {
		return stop, nil
	}
	if t.refused != nil {
		return *t.refused, nil
	}
	res, err := t.ad.ReturnToSender(ctx, t.acc, t.row.TrackingCode.String)
	if err != nil {
		c.s.noteCarrierError(ctx, *j.TenantID, p.ShipmentID, err)
		if out, ok := retryGeneric(j, err); ok { // Task 628: hãng báo "thất bại chung" (SPX 13403)
			return out, nil
		}
	}
	if refusedAfterRetry(j, err, res) { // lần gửi lại bị "không": lần trước có thể đã nhận → không rõ
		return commands.Outcome{}, fmt.Errorf("hoàn hàng ở hãng: %s sau lần thử lại (%w)", reasonReturnOutcome, cmp.Or(err, ErrRejected))
	}
	r := returnResult{Result: returnAccepted}
	switch {
	case err != nil:
		out, _, known := classifyCreateError(err)
		if !known {
			return commands.Outcome{}, fmt.Errorf("hoàn hàng ở hãng: %w", err)
		}
		r = returnResult{Result: returnFailed, Reason: out.Reason}
	case res == UpdateRejected:
		r = returnResult{Result: returnFailed, Reason: reasonCarrierNoReturn}
	case res != UpdateDone:
		return commands.Outcome{}, fmt.Errorf("hoàn hàng ở hãng: %s", reasonReturnOutcome) //nolint:err113 // in_doubt
	}
	b, err := json.Marshal(r)
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả hoàn hàng: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}

// target đọc vận đơn của p, tài khoản trong một transaction ngắn (ngoài transaction của lệnh). Không có vận đơn →
// ErrNotFound; yêu cầu không còn chờ hay đã có lần mới → rejected (không gọi hãng).
func (c *ReturnCommand) target(ctx context.Context, tenant uuid.UUID, p returnPayload) (returnTarget, error) {
	var t returnTarget
	err := tenancy.WithTenant(ctx, c.s.d.DB, tenant, func(tx pgx.Tx) error {
		t = returnTarget{} // RetryTx có thể chạy lại
		row, err := store.New(tx).ReturnRequestTarget(ctx, p.ShipmentID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return ErrNotFound
		case err != nil:
			return fmt.Errorf("đọc vận đơn của lệnh hoàn hàng: %w", err)
		}
		ad, ok := c.s.adapter(row.CarrierKey)
		t.row, t.ad = row, ad
		switch {
		case !ok:
			t.refused = &commands.Outcome{Status: commands.StatusNotSent, Reason: reasonNoAdapter}
		case !p.current(row.ReturnRequest, row.ReturnRequestedAt):
			t.refused = &commands.Outcome{Status: commands.StatusRejected, Reason: reasonReturnStale}
		default:
			t.acc, t.refused, err = c.s.commandAccount(ctx, tx, row.CarrierAccountID, row.CarrierKey, false)
		}
		return err
	}, db.TxWorker)
	return t, err //nolint:wrapcheck // lỗi đã bọc trong thân
}

// OnDone (trong transaction đổi lệnh sang done): yêu cầu còn pending → accepted, hay failed + Cần xem kèm lý do.
func (c *ReturnCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	var r returnResult
	if err := json.Unmarshal(result, &r); err != nil || (r.Result != returnAccepted && r.Result != returnFailed) {
		return fmt.Errorf("lệnh %s: kết quả hoàn hàng không đọc được: %w", j.ID, queue.ErrPermanent)
	}
	return c.close(ctx, tx, j, r)
}

// OnTerminal (queue.TerminalHook): lệnh kết thúc không qua done (in_doubt, dead, expired) mà yêu cầu còn pending →
// failed + Cần xem (in_doubt: return_outcome_unknown — kiểm trên trang hãng; khác: mã trạng thái lệnh).
func (c *ReturnCommand) OnTerminal(ctx context.Context, j queue.Job, status string, tx pgx.Tx) error {
	reason := status
	if status == queue.StatusInDoubt {
		reason = reasonReturnOutcome
	}
	return c.close(ctx, tx, j, returnResult{Result: returnFailed, Reason: reason})
}

// close khóa đơn rồi vận đơn của lệnh j; yêu cầu còn pending và đúng lần của lệnh → ghi kết quả r (failed: mở Cần xem), báo hiệu. Không có
// vận đơn, payload hỏng, yêu cầu không còn pending → không đổi gì.
func (c *ReturnCommand) close(ctx context.Context, tx pgx.Tx, j queue.Job, r returnResult) error {
	var p returnPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.ShipmentID == uuid.Nil || j.TenantID == nil {
		return nil //nolint:nilerr // payload hỏng: không có vận đơn để đổi, lệnh vẫn kết thúc
	}
	q := store.New(tx)
	l, err := lockForCancel(ctx, tx, q, p.ShipmentID, nil)
	switch {
	case errors.Is(err, ErrNotFound):
		return nil
	case err != nil:
		return err
	}
	cur, err := q.ShipmentReturnState(ctx, l.ID)
	if err != nil {
		return fmt.Errorf("đọc yêu cầu hoàn: %w", err)
	}
	if !p.current(cur.ReturnRequest, cur.ReturnRequestedAt) {
		return nil
	}
	if _, err := q.SetShipmentReturnRequest(ctx, store.SetShipmentReturnRequestParams{State: r.Result, ID: l.ID}); err != nil {
		return fmt.Errorf("ghi kết quả yêu cầu hoàn: %w", err)
	}
	if r.Result == returnFailed {
		if _, err := openAnomaly(ctx, q, l.ID, anomalyReturnFailed, map[string]any{"reason": safeCode(r.Reason)}); err != nil {
			return err
		}
	}
	return c.s.publishShipment(ctx, tx, *j.TenantID, l.ID, l.WarehouseID)
}
