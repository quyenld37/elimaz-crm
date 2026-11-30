package fulfillment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/address"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Xem trước phí đổi địa chỉ (Task 624, SPX 2.3; QĐ-624-2): nhân viên chọn tỉnh/phường mới trên hộp "Đổi địa chỉ giao"
// → RequestAddressFee ghi một dòng address_fee_estimates pending và lệnh command.shipment.address_fee trong tx của bên
// gọi; lệnh gọi CarrierAdapter.EstimateAddressFee ngoài transaction (chỉ đọc ở hãng) rồi ghi ok kèm hai số phí hay
// error kèm mã; màn đọc lại bằng AddressFeeEstimate. Không đổi gì của vận đơn, không chặn đổi địa chỉ. Chỉ lưu mã tỉnh,
// phường (không dữ liệu cá nhân). Dòng quá 1 ngày bị dọn.

// ErrAddressFeeNotAvailable là lỗi khi vận đơn không xem trước phí đổi địa chỉ được (hãng không ước tính qua API, tài
// khoản nhập tay, chưa có mã hãng, vận đơn không còn đổi được địa chỉ).
var ErrAddressFeeNotAvailable = errors.New("fulfillment: không xem trước được phí đổi địa chỉ")

const (
	addressFeeCommandName = "command.shipment.address_fee"
	addressFeeExpires     = 2 * time.Minute
	addressFeeTimeout     = 20 * time.Second
	addressFeeKeyPrefix   = "addrfee:"
	addressFeeRetention   = 24 * time.Hour
	addressFeeBatch       = 1000

	addressFeePending = "pending"
	addressFeeOK      = "ok"
	addressFeeError   = "error"

	// Mã lỗi của lần ước tính (ngoài mã hãng): hết hạn/không chạy được, vận đơn không còn ước tính được, kết quả không
	// rõ, hãng báo quá tải quá số lần chờ.
	addressFeeErrTimeout     = "timeout"
	addressFeeErrUnavailable = "not_available"
	addressFeeErrUnknown     = "carrier_unknown"
)

// AddressFeeKind là loại lệnh xem trước phí đổi địa chỉ: hết hạn sau 2 phút chờ, mỗi lần chạy tối đa 20 s.
func AddressFeeKind() queue.Kind {
	return commands.CommandKind(addressFeeCommandName, addressFeeExpires, addressFeeTimeout)
}

// AddressFeeInput là tỉnh, phường mới (mã CRM) cần xem trước phí. Authorize nil: không kiểm phạm vi (test).
type AddressFeeInput struct {
	ProvinceCode, WardCode string
	Authorize              Authorize
}

// AddressFeeEstimate là một lần xem trước phí đổi địa chỉ: Status pending | ok | error; ShippingFee, AdjustmentFee chỉ
// có khi ok; ErrorCode chỉ có khi error.
type AddressFeeEstimate struct {
	ID, ShipmentID             uuid.UUID
	Status, ErrorCode          string
	ShippingFee, AdjustmentFee *int64
	CreatedAt                  time.Time
}

// addressFeeAllowed: vận đơn (trạng thái status, chế độ mode, mã hãng tracking) xem trước phí đổi địa chỉ được — còn
// đổi được địa chỉ (address.Changeable), tài khoản api, hãng khai AddressFee, có mã hãng.
func addressFeeAllowed(status, mode, tracking string, ad CarrierAdapter, ok bool) bool {
	return ok && address.Changeable(status) && mode == ModeAPI && tracking != "" && ad.Capabilities().AddressFee
}

// withAddressFee điền AddressFeePreview của v.
func (s *Service) withAddressFee(v ShipmentView) ShipmentView {
	ad, ok := s.adapter(v.CarrierKey)
	v.AddressFeePreview = addressFeeAllowed(v.Status, v.Mode, v.TrackingCode, ad, ok)
	return v
}

// RequestAddressFee ghi một lần xem trước phí đổi địa chỉ của vận đơn shipmentID sang tỉnh, phường của in, trong tx của
// bên gọi: đọc vận đơn (không khóa: không đổi gì của vận đơn), Authorize với kho của tài khoản hãng, addressFeeAllowed,
// tỉnh/phường khớp mã hãng khi adapter có bảng địa giới; chèn dòng pending và lệnh AddressFeeKind (khóa addrfee:<id>).
// Lỗi (không ghi gì): không có vận đơn → ErrNotFound; lỗi của Authorize trả nguyên; ErrAddressFeeNotAvailable;
// thiếu hay chưa khớp mã → ErrAddressUnmapped.
func (s *Service) RequestAddressFee(ctx context.Context, tx pgx.Tx, shipmentID uuid.UUID, in AddressFeeInput,
	a order.Actor,
) (AddressFeeEstimate, error) {
	if s.d.Queue == nil {
		return AddressFeeEstimate{}, errNotWired
	}
	q := store.New(tx)
	sh, err := q.AddressFeeShipment(ctx, shipmentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return AddressFeeEstimate{}, ErrNotFound
	}
	if err != nil {
		return AddressFeeEstimate{}, fmt.Errorf("đọc vận đơn để xem trước phí đổi địa chỉ: %w", err)
	}
	if in.Authorize != nil {
		if err := in.Authorize(sh.WarehouseID); err != nil {
			return AddressFeeEstimate{}, err
		}
	}
	ad, ok := s.adapter(sh.CarrierKey)
	if !addressFeeAllowed(sh.Status, sh.Mode, sh.TrackingCode.String, ad, ok) {
		return AddressFeeEstimate{}, ErrAddressFeeNotAvailable
	}
	to := Address{ProvinceCode: in.ProvinceCode, WardCode: in.WardCode}
	if to.ProvinceCode == "" || to.WardCode == "" {
		return AddressFeeEstimate{}, ErrAddressUnmapped
	}
	if ad.Capabilities().Locations {
		if err := s.checkMapped(ctx, tx, sh.CarrierKey, to); err != nil {
			return AddressFeeEstimate{}, err
		}
	}
	row, err := q.InsertAddressFeeEstimate(ctx, store.InsertAddressFeeEstimateParams{
		ShipmentID: shipmentID, ProvinceCode: in.ProvinceCode, WardCode: in.WardCode, RequestedBy: a.UserID,
	})
	if err != nil {
		return AddressFeeEstimate{}, fmt.Errorf("ghi lần xem trước phí đổi địa chỉ: %w", err)
	}
	if _, _, err := s.d.Queue.Enqueue(ctx, tx, AddressFeeKind(), queue.NewJob{
		TenantID: &a.TenantID, Payload: addressFeePayload{EstimateID: row.ID, ShipmentID: shipmentID},
		DedupeKey: addressFeeKeyPrefix + row.ID.String(),
	}); err != nil {
		return AddressFeeEstimate{}, fmt.Errorf("ghi lệnh xem trước phí đổi địa chỉ: %w", err)
	}
	return AddressFeeEstimate{ID: row.ID, ShipmentID: shipmentID, Status: row.Status, CreatedAt: row.CreatedAt}, nil
}

// AddressFeeEstimateOf đọc lần xem trước id của vận đơn shipmentID (bên gọi đã đọc vận đơn và kiểm phạm vi). Không có
// hay của vận đơn khác → ErrNotFound.
func AddressFeeEstimateOf(ctx context.Context, tx pgx.Tx, shipmentID, id uuid.UUID) (AddressFeeEstimate, error) {
	r, err := store.New(tx).GetAddressFeeEstimate(ctx, store.GetAddressFeeEstimateParams{ID: id, ShipmentID: shipmentID})
	if errors.Is(err, pgx.ErrNoRows) {
		return AddressFeeEstimate{}, ErrNotFound
	}
	if err != nil {
		return AddressFeeEstimate{}, fmt.Errorf("đọc lần xem trước phí đổi địa chỉ: %w", err)
	}
	e := AddressFeeEstimate{
		ID: r.ID, ShipmentID: r.ShipmentID, Status: r.Status, ErrorCode: r.ErrorCode.String, CreatedAt: r.CreatedAt,
	}
	if r.Status == addressFeeOK {
		e.ShippingFee, e.AdjustmentFee = int8Ptr(r.ShippingFee), int8Ptr(r.AdjustmentFee)
	}
	return e, nil
}

// addressFeePayload chỉ mang mã (không địa chỉ): lệnh đọc tỉnh, phường từ dòng ước tính.
type addressFeePayload struct {
	EstimateID uuid.UUID `json:"estimateId"`
	ShipmentID uuid.UUID `json:"shipmentId"`
}

// addressFeeResult là Outcome.Result của lệnh: ok kèm hai số phí, hay error kèm mã ([a-z0-9_]).
type addressFeeResult struct {
	Status        string `json:"status"`
	ShippingFee   int64  `json:"shippingFee,omitempty"`
	AdjustmentFee int64  `json:"adjustmentFee,omitempty"`
	ErrorCode     string `json:"errorCode,omitempty"`
}

func feeError(code string) commands.Outcome {
	return doneJSON(addressFeeResult{Status: addressFeeError, ErrorCode: safeCode(code)})
}

// AddressFeeCommand là lệnh xem trước phí đổi địa chỉ (commands.Handler, Looker, DoneHook, queue.TerminalHook).
type AddressFeeCommand struct {
	s *Service
}

// NewAddressFeeCommand tạo lệnh xem trước phí đổi địa chỉ dùng adapter, database của s.
func NewAddressFeeCommand(s *Service) *AddressFeeCommand { return &AddressFeeCommand{s: s} }

// Kind trả AddressFeeKind().
func (*AddressFeeCommand) Kind() queue.Kind { return AddressFeeKind() }

// AutoRetryNotSent trả true: chỉ đọc ở hãng, hỏi lại an toàn.
func (*AddressFeeCommand) AutoRetryNotSent() bool { return true }

// Lookup luôn not_sent: ước tính không đổi gì ở hãng (lệnh in_doubt về hàng chờ, chạy lại).
func (*AddressFeeCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// addressFeeTarget là thứ Execute đọc trước khi gọi hãng; done khác nil: không gọi hãng, kết thúc với outcome đó.
type addressFeeTarget struct {
	acc      Account
	ad       CarrierAdapter
	tracking string
	to       Address
	done     *commands.Outcome
}

// Execute (ngoài transaction): dòng còn pending → adapter.EstimateAddressFee(mã hãng, tỉnh/phường). 429 có Retry-After
// ≤ 20 s ở lần thử 1, 2 → not_sent chờ theo hãng; lỗi đọc database → not_sent; mọi kết quả khác là done kèm kết quả
// (ok, hay error kèm mã hãng): xem trước không bao giờ in_doubt.
func (c *AddressFeeCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p addressFeePayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.EstimateID == uuid.Nil || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	t, err := c.target(ctx, *j.TenantID, p)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil //nolint:nilerr // chưa gọi hãng: đọc lại sau
	}
	if t.done != nil {
		return *t.done, nil
	}
	fee, err := t.ad.EstimateAddressFee(ctx, t.acc, t.tracking, t.to)
	t.acc.Creds = nil
	if err == nil {
		return doneJSON(addressFeeResult{
			Status: addressFeeOK, ShippingFee: max(fee.ShippingFee, 0), AdjustmentFee: max(fee.AdjustmentFee, 0),
		}), nil
	}
	if ce, ok := errors.AsType[*CarrierError](err); ok {
		if ce.Class == ClassRateLimited && ce.RetryAfter > 0 && ce.RetryAfter <= quoteRateWaitMax &&
			j.Attempts < quoteRateAttempts {
			return commands.Outcome{Status: commands.StatusNotSent, Reason: QuoteErrRateLimited, RetryAfter: ce.RetryAfter}, nil
		}
		if ce.Class == ClassRateLimited {
			return feeError(QuoteErrRateLimited), nil
		}
		if ce.Code != "" {
			return feeError(ce.Code), nil
		}
	}
	if out, _, known := classifyCreateError(err); known {
		return feeError(out.Reason), nil
	}
	return feeError(addressFeeErrUnknown), nil
}

// target đọc dòng ước tính, vận đơn, tài khoản (giải mã, kèm bảng địa giới) trong một transaction ngắn; lỗi chỉ là lỗi
// đọc. Dòng không còn pending → done không kết quả; vận đơn không còn xem trước được, tài khoản không dùng được →
// done error.
func (c *AddressFeeCommand) target(ctx context.Context, tenant uuid.UUID, p addressFeePayload) (addressFeeTarget, error) {
	var t addressFeeTarget
	err := tenancy.WithTenant(ctx, c.s.d.DB, tenant, func(tx pgx.Tx) error {
		t = addressFeeTarget{} // RetryTx có thể chạy lại
		q := store.New(tx)
		e, err := q.GetAddressFeeEstimate(ctx, store.GetAddressFeeEstimateParams{ID: p.EstimateID, ShipmentID: p.ShipmentID})
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			t.done = &commands.Outcome{Status: commands.StatusDone}
			return nil
		case err != nil:
			return fmt.Errorf("đọc lần xem trước phí đổi địa chỉ: %w", err)
		case e.Status != addressFeePending:
			t.done = &commands.Outcome{Status: commands.StatusDone}
			return nil
		}
		sh, err := q.AddressFeeShipment(ctx, p.ShipmentID)
		if err != nil {
			return fmt.Errorf("đọc vận đơn của lệnh xem trước phí: %w", err)
		}
		ad, ok := c.s.adapter(sh.CarrierKey)
		if !addressFeeAllowed(sh.Status, sh.Mode, sh.TrackingCode.String, ad, ok) {
			out := feeError(addressFeeErrUnavailable)
			t.done = &out
			return nil
		}
		acc, refused, err := c.s.commandAccount(ctx, tx, sh.CarrierAccountID, sh.CarrierKey, ad.Capabilities().Locations)
		if err != nil {
			return err
		}
		if refused != nil {
			out := feeError(refused.Reason)
			t.done = &out
			return nil
		}
		t.acc, t.ad, t.tracking = acc, ad, sh.TrackingCode.String
		t.to = Address{ProvinceCode: e.ProvinceCode, WardCode: e.WardCode}
		return nil
	}, db.TxWorker)
	if err != nil {
		return addressFeeTarget{}, fmt.Errorf("đọc dữ liệu xem trước phí đổi địa chỉ: %w", err)
	}
	return t, nil
}

// OnDone (trong transaction đổi lệnh sang done): ghi kết quả vào dòng còn pending. Không có kết quả (dòng đã có kết
// quả) → không đổi gì; kết quả không đọc được → error carrier_unknown.
func (*AddressFeeCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	if result == nil {
		return nil
	}
	var p addressFeePayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.EstimateID == uuid.Nil {
		return nil //nolint:nilerr // payload hỏng: Execute đã từ chối, không có dòng để ghi
	}
	var r addressFeeResult
	if err := json.Unmarshal(result, &r); err != nil || (r.Status != addressFeeOK && r.Status != addressFeeError) {
		r = addressFeeResult{Status: addressFeeError, ErrorCode: addressFeeErrUnknown}
	}
	return finishAddressFee(ctx, tx, p.EstimateID, r)
}

// OnTerminal (queue.TerminalHook): lệnh dead hay expired khi dòng còn pending → error timeout (nhân viên chọn lại địa
// chỉ để xem lại). in_doubt không đổi gì: Lookup trả not_sent nên lệnh được chạy lại.
func (*AddressFeeCommand) OnTerminal(ctx context.Context, j queue.Job, status string, tx pgx.Tx) error {
	if status != queue.StatusDead && status != queue.StatusExpired {
		return nil
	}
	var p addressFeePayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.EstimateID == uuid.Nil {
		return nil //nolint:nilerr // payload hỏng: không có dòng để đổi, lệnh vẫn kết thúc
	}
	return finishAddressFee(ctx, tx, p.EstimateID, addressFeeResult{Status: addressFeeError, ErrorCode: addressFeeErrTimeout})
}

// finishAddressFee ghi kết quả r vào dòng id khi còn pending (câu có điều kiện: ghi hai lần không đổi gì).
func finishAddressFee(ctx context.Context, tx pgx.Tx, id uuid.UUID, r addressFeeResult) error {
	in := store.FinishAddressFeeEstimateParams{Status: r.Status, ID: id}
	if r.Status == addressFeeOK {
		in.ShippingFee = pgtype.Int8{Int64: min(max(r.ShippingFee, 0), maxQuoteFee), Valid: true}
		in.AdjustmentFee = pgtype.Int8{Int64: min(max(r.AdjustmentFee, 0), maxQuoteFee), Valid: true}
	} else {
		in.ErrorCode = pgtype.Text{String: safeCode(r.ErrorCode), Valid: true}
	}
	if _, err := store.New(tx).FinishAddressFeeEstimate(ctx, in); err != nil {
		return fmt.Errorf("ghi kết quả xem trước phí đổi địa chỉ: %w", err)
	}
	return nil
}

// cleanupAddressFees xóa lần xem trước tạo trước now − 1 ngày (lô 1000).
func cleanupAddressFees(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	n, err := store.New(tx).DeleteOldAddressFeeEstimates(ctx, store.DeleteOldAddressFeeEstimatesParams{
		Before: now.Add(-addressFeeRetention), MaxRows: addressFeeBatch,
	})
	if err != nil {
		return 0, fmt.Errorf("dọn lần xem trước phí đổi địa chỉ: %w", err)
	}
	return n, nil
}
