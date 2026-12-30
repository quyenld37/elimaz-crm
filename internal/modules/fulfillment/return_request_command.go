package fulfillment

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/inbound"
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
	// returnToMessage, returnMessaged (Task 630): hãng hoàn qua nhắn nhóm — chờ nhân viên nhắn, đã nhắn.
	returnToMessage = "to_message"
	returnMessaged  = "messaged"
	// maxReturnReasonRunes: lý do khách hủy tối đa 200 ký tự (CHECK của 0750, hợp đồng ShipmentReturnRequestBody).
	maxReturnReasonRunes = 200

	anomalyReturnMessage = "return_message"
	// anomalyDeliveredAfterReturn: hãng báo đã giao khi vận đơn có yêu cầu hoàn (Task 630, QĐ-630-4).
	anomalyDeliveredAfterReturn = "delivered_after_return"
	resolutionMessaged          = "messaged"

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
// hoàn qua API hay qua nhắn nhóm (Task 630), có mã hãng, chưa có yêu cầu đang chờ, đã được nhận, chờ nhắn hay đã
// nhắn. Không chặn theo mã trạng thái riêng của hãng (SPX: tài liệu 1.12 không nói gọi được ở trạng thái nào; hãng trả
// kết quả).
func returnAllowed(status, mode, tracking, request string, ad CarrierAdapter, ok bool) error {
	switch request {
	case returnPending, returnAccepted, returnToMessage, returnMessaged:
		return ErrReturnRequested
	}
	if status != string(StatusShipping) && status != string(StatusDeliveryFailed) || !ok || mode != ModeAPI ||
		tracking == "" {
		return ErrReturnNotAllowed
	}
	if c := ad.Capabilities(); !c.ReturnToSender && !c.ReturnByMessage {
		return ErrReturnNotAllowed
	}
	return nil
}

// returnByMessage: yêu cầu hoàn của vận đơn id đi đường nhắn nhóm (Task 630) — hãng khai ReturnByMessage, trừ khi hãng
// còn hoàn qua API (ReturnToSender) và đang mở phiếu xem xét (Cần xem carrier_ticket mở: SPX 1.12 chỉ nhận khi có phiếu
// "reviewing", gọi thật 30/11).
func returnByMessage(ctx context.Context, q *store.Queries, id uuid.UUID, ad CarrierAdapter) (bool, error) {
	c := ad.Capabilities()
	if !c.ReturnByMessage || !c.ReturnToSender {
		return c.ReturnByMessage, nil
	}
	ticket, err := q.HasOpenAnomaly(ctx, store.HasOpenAnomalyParams{ShipmentID: id, Kind: inbound.KindCarrierTicket})
	if err != nil {
		return false, fmt.Errorf("đọc phiếu xem xét của hãng: %w", err)
	}
	return !ticket, nil
}

// withReturn điền yêu cầu hoàn, phí hoàn (câu ShipmentReturnInfo) và ReturnRequestable của v. Vận đơn chưa rời shop
// (creating, awaiting_pickup, cancel_requested) không thể có yêu cầu hoàn hay phí hoàn → không đọc (đường Ship).
func (s *Service) withReturn(ctx context.Context, q *store.Queries, v ShipmentView) (ShipmentView, error) {
	v, err := withLoss(ctx, q, v)
	if err != nil {
		return ShipmentView{}, err
	}
	if st := Status(v.Status); st == StatusCreating || st == StatusAwaitingPickup || st == StatusCancelRequested {
		return v, nil
	}
	r, err := q.ShipmentReturnInfo(ctx, v.ID)
	if err != nil {
		return ShipmentView{}, fmt.Errorf("đọc yêu cầu hoàn của vận đơn: %w", err)
	}
	v.ReturnRequest, v.ReturnFeeActual = r.ReturnRequest.String, int8Ptr(r.ReturnFeeActual)
	v.ReturnReason, v.ReturnMessagedAt = r.ReturnReason.String, tsPtr(r.ReturnMessagedAt)
	if r.ReturnMessagedBy.Valid {
		by := uuid.UUID(r.ReturnMessagedBy.Bytes)
		v.ReturnMessagedBy = &by
	}
	ad, ok := s.adapter(v.CarrierKey)
	if ok { // cùng điều kiện với đường ghi (startReturn): phiếu xem xét đang mở → 1.12, không nhắn nhóm
		if v.ReturnByMessage, err = returnByMessage(ctx, q, v.ID, ad); err != nil {
			return ShipmentView{}, err
		}
	}
	v.ReturnRequestable = returnAllowed(v.Status, v.Mode, v.TrackingCode, v.ReturnRequest, ad, ok) == nil
	return v, nil
}

// RequestReturn ghi yêu cầu hoàn cho vận đơn id trong tx của bên gọi: khóa đơn rồi vận đơn (ADR-46), authorize khác
// nil thì kiểm phạm vi theo kho của tài khoản hãng; kiểm returnAllowed; startReturn (lý do reason, tối đa 200 ký tự,
// có thể rỗng). Lỗi (không đổi gì): không có vận đơn → ErrNotFound; lỗi của authorize trả nguyên; lý do quá dài →
// ErrShipInvalid; ErrReturnNotAllowed, ErrReturnRequested. Audit do bên gọi ghi.
func (s *Service) RequestReturn(ctx context.Context, tx pgx.Tx, id uuid.UUID, reason string, authorize Authorize,
	a order.Actor,
) (ShipmentView, error) {
	if s.d.Queue == nil {
		return ShipmentView{}, errNotWired
	}
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) > maxReturnReasonRunes {
		return ShipmentView{}, fmt.Errorf("%w: lý do khách hủy quá %d ký tự", ErrShipInvalid, maxReturnReasonRunes)
	}
	q := store.New(tx)
	l, cur, err := lockReturn(ctx, tx, q, id, authorize)
	if err != nil {
		return ShipmentView{}, err
	}
	ad, ok := s.adapter(l.CarrierKey)
	if err := returnAllowed(l.Status, l.Mode, l.TrackingCode.String, cur.ReturnRequest.String, ad, ok); err != nil {
		return ShipmentView{}, err
	}
	if err := s.startReturn(ctx, tx, q, l, ad, reason, a.TenantID); err != nil {
		return ShipmentView{}, err
	}
	return s.ShipmentView(ctx, tx, id)
}

// lockReturn khóa đơn rồi vận đơn id (lockForCancel, authorize khác nil thì kiểm phạm vi) và đọc yêu cầu hoàn hiện tại.
func lockReturn(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, authorize Authorize,
) (lockedCancel, store.ShipmentReturnStateRow, error) {
	l, err := lockForCancel(ctx, tx, q, id, authorize)
	if err != nil {
		return lockedCancel{}, store.ShipmentReturnStateRow{}, err
	}
	cur, err := q.ShipmentReturnState(ctx, id)
	if err != nil {
		return lockedCancel{}, store.ShipmentReturnStateRow{}, fmt.Errorf("đọc yêu cầu hoàn: %w", err)
	}
	return l, cur, nil
}

// startReturn ghi yêu cầu hoàn cho vận đơn l (đã khóa, returnAllowed đã qua; ad là adapter của hãng):
//   - nhắn nhóm (returnByMessage, Task 630) → return_request = to_message (mốc yêu cầu, lý do), việc Cần xem
//     return_message nhắc nhân viên nhắn nhóm hãng; không lệnh, không gọi hãng;
//   - không → return_request = pending và lệnh ReturnKind (khóa return:<id>:<lần>) gọi hãng (Task 622).
//
// Rồi báo hiệu vận đơn.
func (s *Service) startReturn(ctx context.Context, tx pgx.Tx, q *store.Queries, l lockedCancel, ad CarrierAdapter,
	reason string, tenant uuid.UUID,
) error {
	byMessage, err := returnByMessage(ctx, q, l.ID, ad)
	if err != nil {
		return err
	}
	state := returnPending
	if byMessage {
		state = returnToMessage
	}
	at, err := q.SetShipmentReturnRequest(ctx, store.SetShipmentReturnRequestParams{State: state, Reason: reason, ID: l.ID})
	if err != nil {
		return fmt.Errorf("ghi yêu cầu hoàn: %w", err)
	}
	if !at.Valid {
		return errNoReturnMark
	}
	if byMessage {
		if _, err := openAnomaly(ctx, q, l.ID, anomalyReturnMessage, map[string]any{"carrier": l.CarrierKey}); err != nil {
			return err
		}
	} else if err := s.enqueueReturn(ctx, tx, l.ID, at.Time, tenant); err != nil {
		return err
	}
	return s.publishShipment(ctx, tx, tenant, l.ID, l.WarehouseID)
}

// enqueueReturn ghi lệnh ReturnKind cho lần yêu cầu hoàn có mốc at của vận đơn id (khóa return:<id>:<lần>).
func (s *Service) enqueueReturn(ctx context.Context, tx pgx.Tx, id uuid.UUID, at time.Time, tenant uuid.UUID) error {
	attempt, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("sinh mã lần yêu cầu hoàn: %w", err)
	}
	if _, _, err := s.d.Queue.Enqueue(ctx, tx, ReturnKind(), queue.NewJob{
		TenantID: &tenant, Payload: returnPayload{ShipmentID: id, RequestedAt: at.UTC()},
		DedupeKey: returnKeyPrefix + id.String() + ":" + attempt.String(),
	}); err != nil {
		return fmt.Errorf("ghi lệnh hoàn hàng: %w", err)
	}
	return nil
}

// MarkReturnMessaged ghi "đã nhắn nhóm hãng yêu cầu hoàn" cho vận đơn id (Task 630) trong tx của bên gọi: khóa đơn rồi
// vận đơn, authorize như RequestReturn. Chờ nhắn (to_message) và vận đơn còn đi (shipping, delivery_failed) → messaged
// với người a.UserID, lúc bây giờ; đóng việc return_message (messaged); báo hiệu. Đã nhắn → trả vận đơn, không đổi
// người, lúc. Khác → ErrReturnNotAllowed. Audit do bên gọi ghi.
func (s *Service) MarkReturnMessaged(ctx context.Context, tx pgx.Tx, id uuid.UUID, authorize Authorize, a order.Actor,
) (ShipmentView, error) {
	q := store.New(tx)
	l, cur, err := lockReturn(ctx, tx, q, id, authorize)
	if err != nil {
		return ShipmentView{}, err
	}
	switch {
	case cur.ReturnRequest.String == returnMessaged:
		return s.ShipmentView(ctx, tx, id)
	case cur.ReturnRequest.String != returnToMessage,
		l.Status != string(StatusShipping) && l.Status != string(StatusDeliveryFailed):
		return ShipmentView{}, ErrReturnNotAllowed
	}
	by := pgtype.UUID{Bytes: a.UserID, Valid: a.UserID != uuid.Nil}
	if err := q.MarkShipmentReturnMessaged(ctx, store.MarkShipmentReturnMessagedParams{UserID: by, ID: id}); err != nil {
		return ShipmentView{}, fmt.Errorf("ghi đã nhắn hãng: %w", err)
	}
	if err := q.ResolveOpenAnomalyKind(ctx, store.ResolveOpenAnomalyKindParams{
		ShipmentID: id, Kind: anomalyReturnMessage, ResolvedBy: by,
		Resolution: pgtype.Text{String: resolutionMessaged, Valid: true},
	}); err != nil {
		return ShipmentView{}, fmt.Errorf("đóng việc nhắc nhắn hãng: %w", err)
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
