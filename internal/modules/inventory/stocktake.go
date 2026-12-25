package inventory

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory/internal/store"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Kiểm kho (kế hoạch M1, Task M1-35; 05 mục 2 "Kiểm kho", KH05, KH07): mở phiên theo kho (StartStocktake), ghi số
// đếm từng biến thể (RecordCount), xem trước (GetStocktake), áp dụng (Writer.ApplyStocktake) hoặc hủy
// (CancelStocktake).
//
// So với phần trên kệ = on_hand − in_transit chụp lúc ghi dòng (hàng đang giao không bị coi là thiếu). Một kho có nhiều
// phiên cùng mở, cùng đếm một mã (KHO-6): áp dụng cộng delta = counted − (expected_on_shelf + tổng bù trừ hiện nay −
// applied_before) vào on_hand để không trừ hai lần phần phiên khác đã bù trừ sau lúc đếm; không đụng held, in_transit,
// giữ hàng hay đơn. Đếm thiếu dưới phần đang giữ: vẫn ghi ("có thể bán" âm), trả Shortages và ghi lệnh cảnh báo (quyết
// định Q8 của kế hoạch M1).
//
// Thứ tự khóa (docs/adr/0046-thu-tu-khoa.md nhóm 11): warehouses (chỉ lúc mở phiên) → stocktakes (dòng phiên) →
// stocktake_lines → stock_balances theo variant_id tăng dần (một kho mỗi phiên). RecordCount đọc số dư không khóa.

// Trạng thái phiên kiểm (M7 dùng đúng các tên này).
const (
	StocktakeOpen      = "open"
	StocktakeApplied   = "applied"
	StocktakeCancelled = "cancelled"
)

// Loại phiên kiểm (cột kind, Task 262): kiểm thường của M1, hay mở sổ trên kho trống (opening.go).
const (
	StocktakeKindRegular = "regular"
	StocktakeKindOpening = "opening"
)

const (
	docStocktake    = "stocktake"
	stepApply       = "apply"
	maxCounted      = 1_000_000
	warehouseActive = "active"
)

// Stocktake là một phiên kiểm kho.
type Stocktake struct {
	ID, WarehouseID      uuid.UUID
	Code, Status, Kind   string
	StartedBy, AppliedBy *uuid.UUID
	AppliedAt            *time.Time
	CreatedAt            time.Time
	Version              int64
}

// StocktakeLine là một dòng đếm kèm xem trước: Delta là chênh của dòng (phiên mở: nếu áp dụng ngay; phiên đã áp dụng:
// số đã ghi vào sổ; phiên đã hủy: lúc đếm); Current là số dư hiện tại của biến thể ở kho của phiên;
// AvailableAfter = Current.Available + Delta (có thể bán sau khi áp dụng nếu số dư không đổi tiếp).
type StocktakeLine struct {
	VariantID                       uuid.UUID
	ExpectedOnShelf, Counted, Delta int32
	CountedAt                       time.Time
	CountedBy                       *uuid.UUID
	Version                         int64
	Current                         Balance
	AvailableAfter                  int32
	// Biến thể, mẫu và ảnh món như DocumentLine (ảnh nil khi mẫu chưa có ảnh).
	ProductID                                           uuid.UUID
	ProductCode, SKU, Barcode, ProductName, Color, Size string
	ImageID, ImageFileID                                *uuid.UUID
}

// Shortage là biến thể vừa chỉnh mà "có thể bán" âm (đếm thiếu dưới phần đang giữ). SellerID là người bán của biến
// thể (để tra mã đơn theo người bán, ADR-29), chỉ điền khi Holds không rỗng; Holds là mọi dòng giữ hàng còn held của biến thể ở kho của phiên (theo mã giữ hàng tăng dần) để nhân viên xử lý
// (điều chỉnh, đổi kho, hủy đơn) trước khi hãng lấy hàng bị chặn (ErrStockShort, Task 406).
type Shortage struct {
	VariantID, SellerID uuid.UUID
	Available           int32
	Holds               []ShortHold
}

// ShortHold là một dòng giữ hàng held của biến thể thiếu: mã giữ hàng, dòng đơn, số lượng.
type ShortHold struct {
	ReservationID, OrderItemID uuid.UUID
	Quantity                   int32
}

// ApplyResult là kết quả áp dụng: phiên sau khi áp dụng, số dòng đã chỉnh số dư, các biến thể thiếu so với phần giữ.
type ApplyResult struct {
	Stocktake Stocktake
	Adjusted  int
	Shortages []Shortage
}

// StartStocktake mở phiên kiểm ở kho warehouseID (mã KK-<số> từ sequence); kho có thể đang có phiên kiểm thường khác mở.
// Khóa dòng kho như CreateOpening rồi mới kiểm phiên mở sổ. Lỗi: ErrNotFound (kho không có hoặc của tenant khác),
// ErrInvalidInput (kho đã đóng, tác nhân lạ), ErrStocktakeOpen (kho đang có phiên mở sổ mở).
func StartStocktake(ctx context.Context, tx pgx.Tx, warehouseID uuid.UUID, a Actor) (Stocktake, error) {
	if !a.valid() {
		return Stocktake{}, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	q := store.New(tx)
	status, err := q.LockWarehouseForOpening(ctx, warehouseID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Stocktake{}, ErrNotFound
	case err != nil:
		return Stocktake{}, fmt.Errorf("khóa kho: %w", err)
	case status != warehouseActive:
		return Stocktake{}, fmt.Errorf("%w: kho đã đóng", ErrInvalidInput)
	}
	if err := checkNoOpen(ctx, q, warehouseID, StocktakeKindOpening); err != nil {
		return Stocktake{}, err
	}
	n, err := q.NextStocktakeNumber(ctx)
	if err != nil {
		return Stocktake{}, fmt.Errorf("sinh mã phiên kiểm: %w", err)
	}
	id, err := q.InsertStocktake(ctx, store.InsertStocktakeParams{
		Code: fmt.Sprintf("KK-%06d", n), StartedBy: actorUUID(a), WarehouseID: warehouseID,
	})
	if err != nil {
		return Stocktake{}, fmt.Errorf("ghi phiên kiểm: %w", err)
	}
	return getStocktake(ctx, q, id)
}

// checkNoOpen trả ErrStocktakeOpen khi kho warehouseID (dòng kho đã khóa) có phiên loại kind đang mở.
func checkNoOpen(ctx context.Context, q *store.Queries, warehouseID uuid.UUID, kind string) error {
	open, err := q.OpenStocktakeExists(ctx, store.OpenStocktakeExistsParams{WarehouseID: warehouseID, Kind: kind})
	if err != nil {
		return fmt.Errorf("kiểm phiên đang mở của kho: %w", err)
	}
	if open {
		return ErrStocktakeOpen
	}
	return nil
}

// countSnapshots chụp tồn trên kệ và tổng bù trừ đã ghi sổ của variantIDs (không trùng) trong một câu đọc, theo
// variant_id tăng dần.
func countSnapshots(ctx context.Context, q *store.Queries, warehouseID uuid.UUID, variantIDs []uuid.UUID,
) ([]store.SnapshotForCountRow, error) {
	rows, err := q.SnapshotForCount(ctx, store.SnapshotForCountParams{WarehouseID: warehouseID, VariantIds: variantIDs})
	if err != nil {
		return nil, fmt.Errorf("chụp tồn lúc đếm: %w", err)
	}
	return rows, nil
}

// RecordCount ghi số đếm counted (0…1 000 000) của biến thể variantID vào phiên mở stocktakeID, chụp
// expected_on_shelf = on_hand − in_transit và applied_before hiện tại (đọc thường, không khóa); version phiên
// tăng 1. lineVersion nil: dòng mới (dòng đã có → ErrVersionConflict); khác nil: ghi lại dòng đã có đúng version (chụp lại). Lỗi: ErrNotFound,
// ErrStocktakeNotOpen, ErrVersionConflict, ErrInvalidInput (số sai, biến thể không có).
func RecordCount(ctx context.Context, tx pgx.Tx, stocktakeID, variantID uuid.UUID, counted int32, lineVersion *int64,
	a Actor,
) (StocktakeLine, error) {
	switch {
	case !a.valid():
		return StocktakeLine{}, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	case counted < 0 || counted > maxCounted:
		return StocktakeLine{}, fmt.Errorf("%w: số đếm %d", ErrInvalidInput, counted)
	case variantID == uuid.Nil:
		return StocktakeLine{}, fmt.Errorf("%w: biến thể trống", ErrInvalidInput)
	}
	q := store.New(tx)
	st, err := lockOpen(ctx, q, stocktakeID, nil)
	if err != nil {
		return StocktakeLine{}, err
	}
	snap, err := countSnapshots(ctx, q, st.WarehouseID, []uuid.UUID{variantID})
	if err != nil {
		return StocktakeLine{}, err
	}
	cur, err := q.GetStocktakeLine(ctx, store.GetStocktakeLineParams{StocktakeID: stocktakeID, VariantID: variantID})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		if lineVersion != nil {
			return StocktakeLine{}, ErrVersionConflict
		}
		n, err := q.InsertStocktakeLine(ctx, store.InsertStocktakeLineParams{
			ExpectedOnShelf: snap[0].ExpectedOnShelf, AppliedBefore: snap[0].AppliedBefore, Counted: counted,
			CountedBy: actorUUID(a), VariantID: variantID, StocktakeID: stocktakeID,
		})
		if err != nil {
			return StocktakeLine{}, fmt.Errorf("ghi dòng đếm: %w", err)
		}
		if n == 0 {
			return StocktakeLine{}, fmt.Errorf("%w: biến thể %s không có", ErrInvalidInput, variantID)
		}
	case err != nil:
		return StocktakeLine{}, fmt.Errorf("đọc dòng đếm: %w", err)
	case lineVersion == nil || *lineVersion != cur:
		return StocktakeLine{}, ErrVersionConflict
	default:
		if _, err := q.UpdateStocktakeLine(ctx, store.UpdateStocktakeLineParams{
			ExpectedOnShelf: snap[0].ExpectedOnShelf, AppliedBefore: snap[0].AppliedBefore, Counted: counted,
			CountedBy: actorUUID(a), StocktakeID: stocktakeID, VariantID: variantID, Version: cur,
		}); err != nil {
			return StocktakeLine{}, fmt.Errorf("ghi lại dòng đếm: %w", err)
		}
	}
	if err := q.TouchStocktake(ctx, stocktakeID); err != nil {
		return StocktakeLine{}, fmt.Errorf("tăng version phiên kiểm: %w", err)
	}
	ls, err := listLines(ctx, q, stocktakeID, &variantID)
	if err != nil {
		return StocktakeLine{}, err
	}
	if len(ls) != 1 {
		return StocktakeLine{}, fmt.Errorf("đọc lại dòng đếm: %d dòng", len(ls))
	}
	return ls[0], nil
}

// ApplyStocktake áp dụng phiên mở id đúng version trong tx của bên gọi: khóa phiên (hai yêu cầu song song → một
// thắng), khóa số dư mọi mã của phiên rồi mới đọc tổng bù trừ để tính delta, đổi trạng thái, rồi mỗi dòng delta ≠ 0
// theo variant_id tăng dần cộng delta vào on_hand qua
// applyDelta (sổ doc_type stocktake, doc_id = id phiên, step apply) và phát stock.changed. Giảm chỉ khi
// on_hand − in_transit ≥ |delta| (hàng đang giao vẫn trừ được khi giao xong); không đủ → *InsufficientError (Available
// = on_hand − in_transit), bên gọi lùi transaction. Không đụng held, in_transit, giữ hàng. Biến thể vừa chỉnh có
// "có thể bán" âm vào Shortages và một lệnh ShortageAlertKind được ghi cùng tx. Lỗi khác: ErrNotFound,
// ErrStocktakeNotOpen, ErrVersionConflict, ErrInvalidInput (cả khi id là phiên mở sổ: chỉ đăng bằng PostOpening).
func (w Writer) ApplyStocktake(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) (ApplyResult, error) {
	return w.apply(ctx, tx, id, version, StocktakeKindRegular, a)
}

// apply là thân của ApplyStocktake cho phiên loại kind (PostOpening gọi với StocktakeKindOpening).
func (w Writer) apply(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, kind string, a Actor) (ApplyResult, error) {
	if !a.valid() {
		return ApplyResult{}, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	if w.Queue == nil {
		return ApplyResult{}, errNotWired
	}
	q := store.New(tx)
	s, err := lockOpen(ctx, q, id, &version)
	if err != nil {
		return ApplyResult{}, err
	}
	if s.Kind != kind {
		return ApplyResult{}, fmt.Errorf("%w: phiên loại %s không áp dụng bằng đường %s", ErrInvalidInput, s.Kind, kind)
	}
	if err := q.EnsureStocktakeBalances(ctx, id); err != nil {
		return ApplyResult{}, fmt.Errorf("chèn số dư: %w", err)
	}
	if _, err := q.LockStocktakeBalances(ctx, store.LockStocktakeBalancesParams{WarehouseID: s.WarehouseID, StocktakeID: id}); err != nil {
		return ApplyResult{}, fmt.Errorf("khóa số dư của phiên kiểm: %w", err)
	}
	// Đọc trước khi đổi trạng thái: phiên đã áp dụng đọc delta từ sổ, lúc này sổ chưa có dòng nào của phiên.
	lines, err := listLines(ctx, q, id, nil)
	if err != nil {
		return ApplyResult{}, err
	}
	row, err := q.ApplyStocktake(ctx, store.ApplyStocktakeParams{AppliedBy: actorUUID(a), ID: id, Version: version, Kind: kind})
	if err != nil {
		return ApplyResult{}, fmt.Errorf("áp dụng phiên kiểm: %w", err) // đã khóa và kiểm: 0 dòng không xảy ra
	}
	changed, tenant, err := w.applyLines(ctx, tx, row.WarehouseID, id, lines, a)
	if err != nil {
		return ApplyResult{}, err
	}
	res := ApplyResult{Adjusted: len(changed)}
	if res.Shortages, err = shortages(ctx, tx, row.WarehouseID, changed); err != nil {
		return ApplyResult{}, err
	}
	if len(res.Shortages) > 0 {
		if _, _, err := w.Queue.Enqueue(ctx, tx, shortageAlertKind(), queue.NewJob{
			TenantID: &tenant, DedupeKey: id.String(),
			Payload: shortagePayload{StocktakeID: id, Code: row.Code, Count: len(res.Shortages)},
		}); err != nil {
			return ApplyResult{}, fmt.Errorf("ghi lệnh cảnh báo thiếu hàng: %w", err)
		}
	}
	if res.Stocktake, err = getStocktake(ctx, q, id); err != nil {
		return ApplyResult{}, err
	}
	return res, nil
}

// applyLines áp các dòng delta ≠ 0 theo variant_id tăng dần (số dư đã khóa); trả biến thể đã chỉnh và tenant của chúng.
func (w Writer) applyLines(ctx context.Context, tx pgx.Tx, warehouseID, id uuid.UUID, lines []StocktakeLine, a Actor,
) ([]uuid.UUID, uuid.UUID, error) {
	var changed []uuid.UUID
	var tenant uuid.UUID
	for _, l := range lines {
		if l.Delta == 0 {
			continue
		}
		r, err := w.applyCount(ctx, tx, warehouseID, id, l, a)
		if err != nil {
			return nil, uuid.Nil, err
		}
		changed, tenant = append(changed, l.VariantID), r.TenantID
	}
	return changed, tenant, nil
}

// shortages trả các biến thể trong changed có "có thể bán" âm, kèm người bán và các dòng giữ hàng held của chúng.
func shortages(ctx context.Context, tx pgx.Tx, warehouseID uuid.UUID, changed []uuid.UUID) ([]Shortage, error) {
	if len(changed) == 0 {
		return nil, nil
	}
	bs, err := Availability(ctx, tx, warehouseID, changed)
	if err != nil {
		return nil, err
	}
	var out []Shortage
	var short []uuid.UUID
	for _, b := range bs {
		if b.Available < 0 {
			out = append(out, Shortage{VariantID: b.VariantID, Available: b.Available})
			short = append(short, b.VariantID)
		}
	}
	if len(out) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).HeldReservationsOfVariants(ctx, store.HeldReservationsOfVariantsParams{
		WarehouseID: warehouseID, VariantIds: short,
	})
	if err != nil {
		return nil, fmt.Errorf("đọc giữ hàng của biến thể thiếu: %w", err)
	}
	idx := make(map[uuid.UUID]int, len(out))
	for i, sh := range out {
		idx[sh.VariantID] = i
	}
	for _, r := range rows {
		sh := &out[idx[r.VariantID]]
		sh.SellerID = r.SellerID
		if !r.OrderItemID.Valid {
			continue // chỉ dòng released mới mất liên kết dòng đơn (0204); held không xảy ra
		}
		sh.Holds = append(sh.Holds, ShortHold{
			ReservationID: r.ID, OrderItemID: uuid.UUID(r.OrderItemID.Bytes), Quantity: r.Quantity,
		})
	}
	return out, nil
}

// applyCount cộng delta của dòng l vào on_hand rồi phát stock.changed.
func (w Writer) applyCount(ctx context.Context, tx pgx.Tx, warehouseID, id uuid.UUID, l StocktakeLine, a Actor) (balanceRow, error) {
	c := condNone
	if l.Delta < 0 {
		c = condOnShelf
	}
	r, ok, err := applyDelta(ctx, tx, l.VariantID, warehouseID, bucketOnHand, l.Delta, c, doc{Type: docStocktake, ID: id},
		stepApply, a)
	if err != nil {
		return balanceRow{}, err
	}
	if !ok {
		bs, err := Availability(ctx, tx, warehouseID, []uuid.UUID{l.VariantID})
		if err != nil {
			return balanceRow{}, err
		}
		return balanceRow{}, &InsufficientError{
			VariantID: l.VariantID, WarehouseID: warehouseID, Requested: abs(l.Delta),
			Available: bs[0].OnHand - bs[0].InTransit,
		}
	}
	return r, w.changed(ctx, tx, r)
}

// CancelStocktake khóa phiên id, kiểm còn mở và đúng version, rồi hủy; số dư không đổi. Lỗi: ErrNotFound, ErrStocktakeNotOpen,
// ErrVersionConflict, ErrInvalidInput (tác nhân lạ).
func CancelStocktake(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) error {
	q := store.New(tx)
	if _, err := lockOpen(ctx, q, id, &version); err != nil {
		return err
	}
	if !a.valid() {
		return fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	if _, err := q.CancelStocktake(ctx, store.CancelStocktakeParams{CancelledBy: actorUUID(a), ID: id, Version: version}); err != nil {
		return fmt.Errorf("hủy phiên kiểm: %w", err) // đã khóa và kiểm: 0 dòng không xảy ra
	}
	return nil
}

// GetStocktake trả phiên id và các dòng đếm (theo variant_id) kèm xem trước. Không có hoặc của tenant khác →
// ErrNotFound.
func GetStocktake(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Stocktake, []StocktakeLine, error) {
	q := store.New(tx)
	s, err := getStocktake(ctx, q, id)
	if err != nil {
		return Stocktake{}, nil, err
	}
	ls, err := listLines(ctx, q, id, nil)
	if err != nil {
		return Stocktake{}, nil, err
	}
	return s, ls, nil
}

// StocktakeHeader là GetStocktake không kèm dòng, cho nơi chỉ cần biết kho và trạng thái của phiên.
func StocktakeHeader(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Stocktake, error) {
	return getStocktake(ctx, store.New(tx), id)
}

func getStocktake(ctx context.Context, q *store.Queries, id uuid.UUID) (Stocktake, error) {
	r, err := q.GetStocktake(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stocktake{}, ErrNotFound
	}
	if err != nil {
		return Stocktake{}, fmt.Errorf("đọc phiên kiểm: %w", err)
	}
	s := Stocktake{
		ID: r.ID, WarehouseID: r.WarehouseID, Code: r.Code, Status: r.Status, Kind: r.Kind, CreatedAt: r.CreatedAt,
		Version:   r.Version,
		StartedBy: fromPgUUID(r.StartedBy), AppliedBy: fromPgUUID(r.AppliedBy),
	}
	if r.AppliedAt.Valid {
		t := r.AppliedAt.Time.UTC()
		s.AppliedAt = &t
	}
	return s, nil
}

func listLines(ctx context.Context, q *store.Queries, id uuid.UUID, variantID *uuid.UUID) ([]StocktakeLine, error) {
	rows, err := q.ListStocktakeLines(ctx, store.ListStocktakeLinesParams{StocktakeID: id, VariantID: pgUUID(variantID)})
	if err != nil {
		return nil, fmt.Errorf("đọc dòng đếm: %w", err)
	}
	out := make([]StocktakeLine, 0, len(rows))
	for _, r := range rows {
		line := StocktakeLine{
			VariantID: r.VariantID, ExpectedOnShelf: r.ExpectedOnShelf, Counted: r.Counted, Delta: r.Delta,
			CountedAt: r.CountedAt.UTC(), CountedBy: fromPgUUID(r.CountedBy), Version: r.Version,
			Current: Balance{
				VariantID: r.VariantID, OnHand: r.OnHand, Held: r.Held, InTransit: r.InTransit, Damaged: r.Damaged,
				Available: r.Available,
			},
			AvailableAfter: r.Available + r.Delta,
			ProductID:      r.ProductID, ProductCode: r.ProductCode, SKU: r.Sku, Barcode: r.Barcode,
			ProductName: r.ProductName, Color: r.Color, Size: r.Size,
		}
		if r.ImageID != uuid.Nil {
			line.ImageID, line.ImageFileID = &r.ImageID, &r.ImageFileID
		}
		out = append(out, line)
	}
	return out, nil
}

// lockOpen khóa dòng phiên id và kiểm còn mở (và đúng version khi version khác nil).
func lockOpen(ctx context.Context, q *store.Queries, id uuid.UUID, version *int64) (store.LockStocktakeRow, error) {
	s, err := q.LockStocktake(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return s, ErrNotFound
	case err != nil:
		return s, fmt.Errorf("khóa phiên kiểm: %w", err)
	case s.Status != StocktakeOpen:
		return s, ErrStocktakeNotOpen
	case version != nil && s.Version != *version:
		return s, ErrVersionConflict
	}
	return s, nil
}

// StocktakeSummary là một lần kiểm ở danh sách (Task 695): số mã đã đếm, tổng chênh (cái, cộng có dấu), số mã chênh.
type StocktakeSummary struct {
	ID, WarehouseID                     uuid.UUID
	Code, Status                        string
	StartedBy                           *uuid.UUID
	AppliedAt                           *time.Time
	CreatedAt                           time.Time
	LinesCounted, UnitsDelta, LinesDiff int32
}

// StocktakeFilter lọc ListStocktakes. AllWarehouses = false → chỉ các kho WarehouseIDs (rỗng: không phiên nào).
// Cursor: id cuối của trang trước. Limit 1–200.
type StocktakeFilter struct {
	AllWarehouses bool
	WarehouseIDs  []uuid.UUID
	Cursor        *uuid.UUID
	Limit         int32
}

// ListStocktakes trả các lần kiểm thường (không gồm mở sổ) theo f, mới nhất trước, và id con trỏ trang sau (nil: hết).
func ListStocktakes(ctx context.Context, tx pgx.Tx, f StocktakeFilter) ([]StocktakeSummary, *uuid.UUID, error) {
	if err := checkLimit(f.Limit); err != nil {
		return nil, nil, err
	}
	rows, err := store.New(tx).ListStocktakes(ctx, store.ListStocktakesParams{
		AllWarehouses: f.AllWarehouses, WarehouseIds: append([]uuid.UUID{}, f.WarehouseIDs...), Cursor: pgUUID(f.Cursor), Lim: f.Limit + 1,
	})
	if err != nil {
		return nil, nil, fmt.Errorf("đọc danh sách lần kiểm: %w", err)
	}
	rows, next := pageOf(rows, f.Limit, func(r store.ListStocktakesRow) uuid.UUID { return r.ID })
	out := make([]StocktakeSummary, 0, len(rows))
	for _, r := range rows {
		s := StocktakeSummary{
			ID: r.ID, WarehouseID: r.WarehouseID, Code: r.Code, Status: r.Status, StartedBy: fromPgUUID(r.StartedBy),
			CreatedAt: r.CreatedAt, LinesCounted: r.LinesCounted, UnitsDelta: r.UnitsDelta, LinesDiff: r.LinesDiff,
		}
		if r.AppliedAt.Valid {
			s.AppliedAt = &r.AppliedAt.Time
		}
		out = append(out, s)
	}
	return out, next, nil
}
