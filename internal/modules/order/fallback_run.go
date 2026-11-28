package order

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lệnh order.fallback_import (kế hoạch M7, Task 268): chạy ngoài transaction (đọc kho tệp), mỗi lượt tối đa
// fallbackBudget rồi hẹn lượt sau; chạy lại an toàn (khóa nghiệp vụ của đơn, dòng kết quả ON CONFLICT DO NOTHING, Mã
// dòng đã có kết quả bị bỏ qua) nên giữ chỗ hết hạn thì chạy lại (LeaseRetry). Thứ tự khóa của transaction một đơn:
// order.Create (khách nhóm 5 → đơn nhóm 7 → tồn nhóm 11) rồi chèn ord.fallback_import_rows cuối; ord.fallback_imports
// chỉ sửa ở transaction đầu và cuối lô (C17).

const (
	fallbackKindName = "order.fallback_import"
	fallbackAttempts = 60
	fallbackTimeout  = 30 * time.Second
	fallbackBudget   = 20 * time.Second
	fallbackYield    = time.Second
	fallbackRetry    = 30 * time.Second
	// maxFallbackSourceNames: số tên thử cho nguồn hệ thống ("Dự phòng", "Dự phòng (hệ thống)", "… 2", …).
	maxFallbackSourceNames = 50
)

// Lý do ngắn ghi vào last_error của lệnh (không dữ liệu cá nhân).
const (
	fallbackReasonPayload  = "bad_payload"
	fallbackReasonNotWired = "not_wired"
	fallbackReasonNoImport = "import_not_found"
	fallbackReasonLoad     = "load_failed"
	fallbackReasonRead     = "read_failed"
	fallbackReasonOrder    = "order_failed"
	fallbackReasonYield    = "yield"
)

// fallbackNamespace là không gian tên uuidv5 của khóa nghiệp vụ đơn nhập lại (cố định: đổi là mất chống trùng).
const fallbackNamespace = "6b2f1d0e-6c1a-5d38-9a44-0f1b8a7e2c19"

// AuditRecord là một dòng audit mà order dựng cho bên gọi ghi (identity.RecordAudit ở cmd/crm qua
// httpapi.RecordOrderAudit; order không nhập identity). After chỉ có mã và số, không dữ liệu cá nhân.
type AuditRecord struct {
	TenantID, ActorID, EntityID   uuid.UUID
	ActorType, Action, EntityType string
	After                         map[string]any
}

// AuditFunc ghi r trong tx của bên gọi (cùng transaction với thay đổi).
type AuditFunc func(ctx context.Context, tx pgx.Tx, r AuditRecord) error

// FallbackImportKind là lệnh order.fallback_import: Mode command (ngoài transaction), giữ chỗ hết hạn thì chạy lại,
// 60 lượt, hạn một lần 30 s.
func FallbackImportKind() queue.Kind {
	return queue.Kind{Name: fallbackKindName, Policy: queue.Policy{
		Mode: queue.ModeCommand, MaxAttempts: fallbackAttempts, OnLeaseExpired: queue.LeaseRetry, Timeout: fallbackTimeout,
	}}
}

// FallbackImportDeps là phụ thuộc của lệnh order.fallback_import: DB (crm_app), Files (đọc tệp), Writer (tạo đơn: sự
// kiện, hàng đợi, báo hiệu), Audit (ghi audit), Now (đồng hồ; nil → time.Now).
type FallbackImportDeps struct {
	DB     *db.DB
	Files  files.FileStore
	Writer Writer
	Audit  AuditFunc
	Now    func() time.Time
}

// FallbackImportCommands trả lệnh order.fallback_import cho Runner của worker.
func FallbackImportCommands(d FallbackImportDeps) []commands.Handler {
	return []commands.Handler{NewFallbackImporter(d)}
}

// FallbackImporter là lệnh order.fallback_import (commands.Handler, queue.TerminalHook).
type FallbackImporter struct {
	d      FallbackImportDeps
	budget time.Duration
	// Móc cho test (export_test.go): afterOrder chạy sau mỗi đơn đã commit (n = số đơn đã xử lý ở lượt này);
	// inOrderTx chạy cuối transaction của một đơn (sau khi chèn dòng kết quả), trước khi commit.
	afterOrder func(n int) error
	inOrderTx  func(ctx context.Context) error
}

// NewFallbackImporter dựng lệnh nhập đơn dự phòng.
func NewFallbackImporter(d FallbackImportDeps) *FallbackImporter {
	if d.Now == nil {
		d.Now = time.Now
	}
	return &FallbackImporter{d: d, budget: fallbackBudget}
}

// Kind implements commands.Handler.
func (*FallbackImporter) Kind() queue.Kind { return FallbackImportKind() }

// AutoRetryNotSent implements commands.Handler: chạy lại an toàn.
func (*FallbackImporter) AutoRetryNotSent() bool { return true }

func fallbackNotSent(reason string) commands.Outcome {
	return commands.Outcome{Status: commands.StatusNotSent, Reason: reason, RetryAfter: fallbackRetry}
}

// fallbackRun là trạng thái một lượt chạy (không giữ giữa các lượt).
type fallbackRun struct {
	tenant, seller, source uuid.UUID
	imp                    FallbackImport
	actor                  Actor
	vs                     map[string]fallbackVariant
	done                   map[string]bool
}

// Execute implements commands.Handler.
func (i *FallbackImporter) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	started := time.Now()
	var pl fallbackImportPayload
	if j.TenantID == nil || json.Unmarshal(j.Payload, &pl) != nil || pl.ImportID == uuid.Nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: fallbackReasonPayload}, nil
	}
	if i.d.DB == nil || i.d.Files == nil || i.d.Audit == nil || i.d.Writer.Events == nil || i.d.Writer.Queue == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: fallbackReasonNotWired}, nil
	}
	run, stop, ok := i.load(ctx, *j.TenantID, pl.ImportID)
	if !ok {
		return stop, nil
	}
	_, rows, cellErrs, err := readFallbackFile(ctx, i.d.DB, i.d.Files, run.tenant, run.imp.FileID)
	switch {
	case errors.Is(err, ErrNotFound), errors.Is(err, ErrInvalidInput), errors.Is(err, files.ErrTooLarge):
		return i.fail(ctx, run.tenant, run.imp.ID, WarningFallbackFileUnreadable)
	case err != nil:
		return fallbackNotSent(fallbackReasonRead), nil
	}
	orders := groupFallbackRows(rows, cellErrs)
	begun, err := i.begin(ctx, &run, orders)
	switch {
	case err != nil:
		return fallbackNotSent(fallbackReasonLoad), nil
	case !begun: // lượt khác vừa kết thúc bản nhập
		return commands.Outcome{Status: commands.StatusDone}, nil
	}
	return i.process(ctx, &run, orders, started)
}

// load đọc bản nhập id; ok = false: dừng lượt với kết quả stop (không có → rejected, lỗi đọc → not_sent, đã kết thúc
// → done).
func (i *FallbackImporter) load(ctx context.Context, tenant, id uuid.UUID) (fallbackRun, commands.Outcome, bool) {
	run := fallbackRun{tenant: tenant}
	err := tenancy.WithTenant(ctx, i.d.DB, tenant, func(tx pgx.Tx) error {
		var err error
		run.imp, err = GetFallbackImport(ctx, tx, id)
		return err
	})
	switch {
	case errors.Is(err, ErrNotFound):
		return run, commands.Outcome{Status: commands.StatusRejected, Reason: fallbackReasonNoImport}, false
	case err != nil:
		return run, fallbackNotSent(fallbackReasonLoad), false
	case run.imp.Status == FallbackImportDone || run.imp.Status == FallbackImportFailed:
		return run, commands.Outcome{Status: commands.StatusDone}, false
	}
	run.actor = Actor{TenantID: tenant, UserID: run.imp.CreatedBy, Type: inventory.ActorStaff}
	return run, commands.Outcome{}, true
}

// process tạo các đơn chưa có kết quả (mỗi đơn một transaction; hết ngân sách thì hẹn lượt sau, lượt nào cũng làm ít
// nhất một đơn), rồi transaction cuối đặt bộ đếm và done.
func (i *FallbackImporter) process(ctx context.Context, run *fallbackRun, orders []fallbackOrder, started time.Time,
) (commands.Outcome, error) {
	n := 0
	for _, o := range orders {
		if run.done[o.code] {
			continue
		}
		if n > 0 && time.Since(started) > i.budget {
			return commands.Outcome{Status: commands.StatusNotSent, Reason: fallbackReasonYield, RetryAfter: fallbackYield}, nil
		}
		if err := i.order(ctx, run, o); err != nil {
			return fallbackNotSent(fallbackReasonOrder), nil
		}
		n++
		if i.afterOrder != nil {
			if err := i.afterOrder(n); err != nil {
				return commands.Outcome{}, err
			}
		}
	}
	if err := tenancy.WithTenant(ctx, i.d.DB, run.tenant, func(tx pgx.Tx) error {
		_, err := store.New(tx).FinishFallbackImport(ctx, store.FinishFallbackImportParams{
			Now: i.d.Now().UTC(), ID: run.imp.ID,
		})
		return err //nolint:wrapcheck // bọc ở dưới
	}); err != nil {
		return fallbackNotSent(fallbackReasonLoad), nil
	}
	return commands.Outcome{Status: commands.StatusDone}, nil
}

// begin là transaction đầu của lượt: người bán mặc định, nguồn "fallback" (D4-1), running + tổng số đơn + cảnh báo, bảng
// SKU của tệp, Mã dòng đã có kết quả. false: bản nhập đã kết thúc ở lượt khác.
func (i *FallbackImporter) begin(ctx context.Context, run *fallbackRun, orders []fallbackOrder) (bool, error) {
	var started bool
	err := tenancy.WithTenant(ctx, i.d.DB, run.tenant, func(tx pgx.Tx) error {
		started = false // chạy lại được (RetryTx): gán lại mọi biến kết quả
		var err error
		if run.seller, err = catalog.DefaultSeller(ctx, tx); err != nil {
			return fmt.Errorf("người bán của đơn dự phòng: %w", err)
		}
		src, err := i.ensureSource(ctx, tx, run.actor)
		if err != nil {
			return err
		}
		run.source = src.ID
		warnings := []string{}
		if !src.Active {
			warnings = append(warnings, WarningFallbackSourceInactive)
		}
		n, err := store.New(tx).StartFallbackImport(ctx, store.StartFallbackImportParams{
			OrdersTotal: int32(len(orders)), Warnings: warnings, ID: run.imp.ID, //nolint:gosec // ≤ MaxFallbackImportRows
		})
		if err != nil {
			return fmt.Errorf("bắt đầu nhập đơn dự phòng: %w", err)
		}
		if n == 0 {
			return nil
		}
		started = true
		return loadRunTables(ctx, tx, run, orders)
	})
	return started, err //nolint:wrapcheck // đã bọc ở trên
}

// loadRunTables đọc bảng SKU của tệp (người bán của đơn) và các Mã dòng đã có kết quả (lượt chạy lại bỏ qua).
func loadRunTables(ctx context.Context, tx pgx.Tx, run *fallbackRun, orders []fallbackOrder) error {
	skus := map[string]bool{}
	for _, o := range orders {
		for _, l := range o.lines {
			skus[l.sku] = true
		}
	}
	q := store.New(tx)
	vrows, err := q.FallbackVariantsBySKU(ctx, store.FallbackVariantsBySKUParams{
		SellerID: run.seller, Skus: slices.Sorted(maps.Keys(skus)),
	})
	if err != nil {
		return fmt.Errorf("tra SKU của tệp: %w", err)
	}
	run.vs = make(map[string]fallbackVariant, len(vrows))
	for _, v := range vrows {
		run.vs[v.Sku] = fallbackVariant{id: v.VariantID, price: v.Price}
	}
	codes, err := q.FallbackImportRowCodes(ctx, run.imp.ID)
	if err != nil {
		return fmt.Errorf("đọc Mã dòng đã nhập: %w", err)
	}
	run.done = make(map[string]bool, len(codes))
	for _, c := range codes {
		run.done[c] = true
	}
	return nil
}

// ensureSource trả nguồn hệ thống key "fallback" (D4-1): có thì dùng (kể cả đã đổi tên, đã tắt — không tự bật lại);
// chưa có thì chèn với tên chưa dùng ("Dự phòng", "Dự phòng (hệ thống)", "Dự phòng (hệ thống 2)", …), không gắn key vào
// nguồn của nhân viên; tạo mới ghi audit traffic_source.system_created.
func (i *FallbackImporter) ensureSource(ctx context.Context, tx pgx.Tx, a Actor) (Source, error) {
	q := store.New(tx)
	for n := range maxFallbackSourceNames {
		id, err := SourceByKey(ctx, tx, SourceKeyFallback)
		switch {
		case err == nil:
			active, err := q.TrafficSourceActive(ctx, id)
			if err != nil {
				return Source{}, fmt.Errorf("đọc nguồn đơn dự phòng: %w", err)
			}
			return Source{ID: id, Key: SourceKeyFallback, Active: active}, nil
		case !errors.Is(err, ErrTrafficSourceNotFound):
			return Source{}, err
		}
		r, err := q.InsertSystemTrafficSource(ctx, store.InsertSystemTrafficSourceParams{
			Key: SourceKeyFallback, Name: fallbackSourceName(n),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			continue // trùng tên (hay key vừa được lượt khác tạo): đọc lại theo key, rồi thử tên kế
		}
		if err != nil {
			return Source{}, fmt.Errorf("tạo nguồn đơn dự phòng: %w", err)
		}
		s := Source(r)
		if err := i.d.Audit(ctx, tx, AuditRecord{
			TenantID: a.TenantID, ActorID: a.UserID, ActorType: a.kind(), Action: "traffic_source.system_created",
			EntityType: "traffic_source", EntityID: s.ID, After: s.AuditFields(),
		}); err != nil {
			return Source{}, fmt.Errorf("ghi audit nguồn đơn dự phòng: %w", err)
		}
		return s, nil
	}
	return Source{}, fmt.Errorf("%w: hết tên cho nguồn đơn dự phòng", ErrTrafficSourceNameTaken)
}

// fallbackSourceName là tên thứ n của nguồn hệ thống.
func fallbackSourceName(n int) string {
	switch n {
	case 0:
		return "Dự phòng"
	case 1:
		return "Dự phòng (hệ thống)"
	}
	return fmt.Sprintf("Dự phòng (hệ thống %d)", n)
}

// fallbackKey là khóa nghiệp vụ của đơn từ Mã dòng code: uuidv5(không gian cố định, tenant ‖ Mã dòng) — cùng Mã dòng ở
// tệp khác vẫn cùng khóa (không đơn trùng).
func fallbackKey(tenant uuid.UUID, code string) uuid.UUID {
	return uuid.NewSHA1(uuid.MustParse(fallbackNamespace), []byte(tenant.String()+"\x00"+code))
}

// fallbackOutcome là kết quả một đơn, ghi vào ord.fallback_import_rows.
type fallbackOutcome struct {
	outcome          string
	orderID, variant *uuid.UUID
	codes            []string
}

// order xử lý một đơn trong một transaction riêng: kiểm → order.Create (savepoint) → ghi chú, audit → dòng kết quả
// (cuối). Lỗi nghiệp vụ của đơn thành dòng error; chỉ lỗi database trả lên (lượt sau chạy lại đúng đơn này).
func (i *FallbackImporter) order(ctx context.Context, run *fallbackRun, o fallbackOrder) error {
	c, codes := checkFallbackOrder(o, run.vs)
	return tenancy.WithTenant(ctx, i.d.DB, run.tenant, func(tx pgx.Tx) error { //nolint:wrapcheck // bọc ở trong
		out := fallbackOutcome{outcome: FallbackRowError, codes: codes}
		if len(codes) == 0 {
			var err error
			if out, err = i.create(ctx, tx, run, o, c); err != nil {
				return err
			}
		}
		if out.codes == nil {
			out.codes = []string{}
		}
		if _, err := store.New(tx).InsertFallbackImportRow(ctx, store.InsertFallbackImportRowParams{
			ImportID: run.imp.ID, RowCode: o.code, FirstRow: int32(o.firstRow), Outcome: out.outcome, //nolint:gosec // số dòng Excel
			OrderID: db.NullUUID(out.orderID), VariantID: db.NullUUID(out.variant), ErrorCodes: out.codes,
			NeedsTrackingCode: o.needsTracking(),
		}); err != nil {
			return fmt.Errorf("ghi kết quả Mã dòng: %w", err)
		}
		if i.inOrderTx != nil {
			return i.inOrderTx(ctx)
		}
		return nil
	})
}

// create gọi order.Create trong savepoint của tx: tạo mới → ghi chú nội bộ + audit order.create; khóa đã có đơn
// (Replayed hay nội dung đã đổi) → duplicate kèm đơn đó; từ chối nghiệp vụ → error kèm mã.
func (i *FallbackImporter) create(ctx context.Context, tx pgx.Tx, run *fallbackRun, o fallbackOrder, c checkedOrder,
) (fallbackOutcome, error) {
	key := fallbackKey(run.tenant, o.code)
	src := run.source
	in := CreateInput{
		IdempotencyKey: key, SellerID: run.seller, Channel: c.channel, TrafficSourceID: &src,
		Customer:    customer.OrderCustomerInput{FullName: c.name, Phone: string(c.addr.Phone), PhoneIsCustomers: true},
		ShipAddress: &c.addr, Lines: c.lines, ShippingFee: c.shipFee, Intent: IntentNew, AllowInactiveSource: true,
	}
	now := i.d.Now().UTC()
	var res CreateResult
	err := db.Savepoint(ctx, tx, func(sp pgx.Tx) error {
		var err error
		res, err = i.d.Writer.Create(ctx, sp, in, run.actor, now)
		if err == nil && !res.Replayed {
			err = i.recordCreated(ctx, sp, run, o, c, res.Order, now)
		}
		return err
	})
	if errors.Is(err, ErrDuplicateOrder) {
		id, err := store.New(tx).OrderByIdempotencyKey(ctx, store.OrderByIdempotencyKeyParams{
			SellerID: run.seller, IdempotencyKey: key,
		})
		if err != nil {
			return fallbackOutcome{}, fmt.Errorf("đọc đơn đã có của Mã dòng: %w", err)
		}
		return fallbackOutcome{outcome: FallbackRowDuplicate, orderID: &id}, nil
	}
	if err != nil {
		if code, variant, ok := fallbackRefusal(err); ok {
			return fallbackOutcome{outcome: FallbackRowError, variant: variant, codes: []string{code}}, nil
		}
		return fallbackOutcome{}, fmt.Errorf("tạo đơn dự phòng: %w", err)
	}
	id := res.Order.ID
	if res.Replayed {
		return fallbackOutcome{outcome: FallbackRowDuplicate, orderID: &id}, nil
	}
	return fallbackOutcome{outcome: FallbackRowCreated, orderID: &id}, nil
}

// recordCreated ghi ghi chú nội bộ và audit order.create của đơn vừa tạo (cùng transaction).
func (i *FallbackImporter) recordCreated(ctx context.Context, tx pgx.Tx, run *fallbackRun, o fallbackOrder,
	c checkedOrder, ord Order, now time.Time,
) error {
	if _, err := AddNote(ctx, tx, run.seller, ord.ID, fallbackNote(run.imp.ID, o, c, ord.GrandTotal), run.actor, now); err != nil {
		return err
	}
	after := ord.AuditFields()
	after["fallbackImportId"] = run.imp.ID.String()
	if err := i.d.Audit(ctx, tx, AuditRecord{
		TenantID: run.tenant, ActorID: run.actor.UserID, ActorType: run.actor.kind(), Action: "order.create",
		EntityType: "order", EntityID: ord.ID, After: after,
	}); err != nil {
		return fmt.Errorf("ghi audit order.create: %w", err)
	}
	return nil
}

// fallbackRefusal đổi từ chối nghiệp vụ của order.Create sang mã lỗi dòng (kèm biến thể thiếu hàng); ok = false: lỗi
// khác (database…), trả lên.
func fallbackRefusal(err error) (string, *uuid.UUID, bool) {
	if oos, ok := errors.AsType[*OutOfStockError](err); ok {
		v := oos.VariantID
		return FallbackErrOutOfStock, &v, true
	}
	for _, m := range []struct {
		err  error
		code string
	}{
		{ErrNotForSale, FallbackErrNotSellable},
		{ErrVariantNotFound, FallbackErrUnknownSKU},
		{ErrMixedSellers, FallbackErrUnknownSKU},
		{ErrLineDiscountExceeds, FallbackErrDiscount},
		{customer.ErrInvalidPhone, FallbackErrInvalidPhone},
		{ErrInvalidInput, FallbackErrRejected},
		{ErrTotalOverflow, FallbackErrRejected},
		{ErrOrderDiscountExceeds, FallbackErrRejected},
		{ErrAddressIncomplete, FallbackErrRejected},
		{ErrTrafficSourceInactive, FallbackErrRejected},
		{customer.ErrInvalidInput, FallbackErrRejected},
		{customer.ErrNotFound, FallbackErrRejected},
		{customer.ErrUnknownAdminUnit, FallbackErrRejected},
		{customer.ErrWardNotInProvince, FallbackErrRejected},
	} {
		if errors.Is(err, m.err) {
			return m.code, nil, true
		}
	}
	return "", nil, false
}

// fail đặt bản nhập failed kèm lý do (tệp không đọc được nữa); lỗi database → lượt sau.
func (i *FallbackImporter) fail(ctx context.Context, tenant, id uuid.UUID, reason string) (commands.Outcome, error) {
	if err := tenancy.WithTenant(ctx, i.d.DB, tenant, func(tx pgx.Tx) error {
		_, err := store.New(tx).FailFallbackImport(ctx, store.FailFallbackImportParams{
			Reason: reason, Now: i.d.Now().UTC(), ID: id,
		})
		return err //nolint:wrapcheck // bọc ở dưới
	}); err != nil {
		return fallbackNotSent(fallbackReasonLoad), nil
	}
	return commands.Outcome{Status: commands.StatusDone}, nil
}

// OnTerminal implements queue.TerminalHook: lệnh hết lượt (dead), hết hạn hay in_doubt → bản nhập chưa xong thành
// failed (import_abandoned), bộ đếm từ các dòng đã có.
func (i *FallbackImporter) OnTerminal(ctx context.Context, j queue.Job, _ string, tx pgx.Tx) error {
	var pl fallbackImportPayload
	if json.Unmarshal(j.Payload, &pl) != nil || pl.ImportID == uuid.Nil {
		return nil
	}
	if _, err := store.New(tx).FailFallbackImport(ctx, store.FailFallbackImportParams{
		Reason: WarningFallbackAbandoned, Now: i.d.Now().UTC(), ID: pl.ImportID,
	}); err != nil {
		return fmt.Errorf("đặt bản nhập đơn dự phòng failed: %w", err)
	}
	return nil
}
