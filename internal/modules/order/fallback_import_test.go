package order_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Nhập lại bảng tính đơn dự phòng (kế hoạch M7, Task 268 = M7-23; 06 mục 6): tải tệp mục đích order_fallback_import,
// PrepareFallbackImport + CreateFallbackImport, lệnh order.fallback_import (mỗi đơn một transaction, không trùng đơn).

const fbXlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// Dữ liệu người nhận thử: không được xuất hiện ở payload lệnh, dòng kết quả, audit.
const (
	fbName  = "Chị Thử Dự Phòng"
	fbPhone = "0907654321"
	fbAddr  = "88 Ngõ Thử Nghiệm"
)

type fbEnv struct {
	*orderEnv
	store  *files.MemStore
	mu     sync.Mutex
	audits []order.AuditRecord
}

func newFbEnv(t *testing.T) *fbEnv {
	t.Helper()
	order.RegisterFallbackPurpose()
	return &fbEnv{orderEnv: newOrderEnv(t), store: filestest.MemFileStore(t)}
}

// sku tạo biến thể SKU sku (giá price) của người bán mặc định, nạp onHand ở kho MAIN.
func (e *fbEnv) sku(sku string, price int64, onHand int32) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		p := e.shop.Product(e.shop.Seller)
		if p == uuid.Nil {
			e.shop.Variant(e.t, tx, e.shop.Seller, 1, 0) // tạo mẫu "Áo thử" của người bán
			p = e.shop.Product(e.shop.Seller)
		}
		id = catalogtest.VariantWithSKU(e.t, tx, e.tenant, e.shop.Seller, p, sku, price)
		if onHand > 0 {
			invtest.SeedStock(e.t, tx, id, e.warehouse, onHand)
		}
		return nil
	})
	return id
}

func (e *fbEnv) importer(d time.Duration) *order.FallbackImporter {
	i := order.NewFallbackImporter(order.FallbackImportDeps{
		DB: e.staff.App, Files: e.store, Writer: e.writer(), Now: time.Now,
		Audit: func(_ context.Context, _ pgx.Tx, r order.AuditRecord) error {
			e.mu.Lock()
			defer e.mu.Unlock()
			e.audits = append(e.audits, r)
			return nil
		},
	})
	i.SetFallbackHooks(nil, nil, d)
	return i
}

// fbRow là một dòng của trang "Đơn": cột → ô.
type fbRow map[string]string

// line là dòng hàng hợp lệ của Mã dòng code (người nhận thử, kênh facebook).
func line(code, sku, qty string) fbRow {
	return fbRow{
		"Mã dòng": code, "Kênh": "facebook", "Tên người nhận": fbName, "SĐT": fbPhone, "Địa chỉ": fbAddr,
		"Tỉnh/Thành": "Hà Nội", "Mã hàng (SKU)": sku, "Số lượng": qty,
	}
}

// with trả bản sao của r với các ô kv (cặp cột, giá trị).
func (r fbRow) with(kv ...string) fbRow {
	out := fbRow{}
	for k, v := range r {
		out[k] = v
	}
	for i := 0; i+1 < len(kv); i += 2 {
		out[kv[i]] = kv[i+1]
	}
	return out
}

// book dựng tệp .xlsx trang "Đơn" theo tiêu đề của mẫu.
func fbBook(t *testing.T, rows ...fbRow) []byte {
	t.Helper()
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	h := order.FallbackOrderHeader()
	head := make([]any, len(h))
	for i, c := range h {
		head[i] = c
	}
	if err := f.SetSheetRow("Sheet1", "A1", &head); err != nil {
		t.Fatal(err)
	}
	for n, r := range rows {
		cells := make([]any, len(h))
		for i, c := range h {
			cells[i] = r[c]
		}
		if err := f.SetSheetRow("Sheet1", fmt.Sprintf("A%d", n+2), &cells); err != nil {
			t.Fatal(err)
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// upload tải body như nhân viên (mục đích order_fallback_import), trả mã tệp.
func (e *fbEnv) upload(body []byte) uuid.UUID {
	e.t.Helper()
	var f files.File
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		f, _, err = files.CreateUpload(e.t.Context(), tx, e.store, files.UploadInput{
			TenantID: e.tenant, Purpose: order.FallbackImportPurposeKey, FileName: "du-phong.xlsx", ContentType: fbXlsx,
			SizeBytes: int64(len(body)),
		}, e.actor.UserID)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("CreateUpload: %v", err)
	}
	ctx, key := e.t.Context(), files.TmpKey(e.tenant, f.ID)
	if err := e.store.Put(ctx, files.BucketTmp, key, bytes.NewReader(body), int64(len(body)), fbXlsx); err != nil {
		e.t.Fatal(err)
	}
	if _, err := files.CompleteUpload(ctx, e.staff.App, e.store, queue.NewQueue(), e.tenant, f.ID); err != nil {
		e.t.Fatalf("CompleteUpload: %v", err)
	}
	return f.ID
}

// start tải và tạo bản nhập của rows; trả bản nhập hoặc lỗi của CreateFallbackImport.
func (e *fbEnv) start(rows ...fbRow) (order.FallbackImport, error) {
	e.t.Helper()
	fileID := e.upload(fbBook(e.t, rows...))
	f, err := order.PrepareFallbackImport(e.t.Context(), e.staff.App, e.store, e.tenant, fileID)
	if err != nil {
		e.t.Fatalf("PrepareFallbackImport: %v", err)
	}
	var imp order.FallbackImport
	err = e.app(func(tx pgx.Tx) error {
		var err error
		imp, err = order.CreateFallbackImport(e.t.Context(), tx, queue.NewQueue(), f, e.actor)
		return err //nolint:wrapcheck // test
	})
	return imp, err
}

// exec chạy một lượt lệnh của bản nhập id bằng i.
func (e *fbEnv) exec(i *order.FallbackImporter, id uuid.UUID) (commands.Outcome, error) {
	payload, _ := json.Marshal(map[string]string{"importId": id.String()})
	tenant := e.tenant
	return i.Execute(e.t.Context(), queue.Job{TenantID: &tenant, Kind: order.FallbackImportKind().Name, Payload: payload}) //nolint:wrapcheck // test
}

// importAll tạo bản nhập của rows, chạy lệnh tới xong và trả kết quả.
func (e *fbEnv) importAll(rows ...fbRow) order.FallbackImport {
	e.t.Helper()
	imp, err := e.start(rows...)
	if err != nil {
		e.t.Fatalf("CreateFallbackImport: %v", err)
	}
	return e.runToDone(imp.ID)
}

func (e *fbEnv) runToDone(id uuid.UUID) order.FallbackImport {
	e.t.Helper()
	out, err := e.exec(e.importer(time.Minute), id)
	if err != nil || out.Status != commands.StatusDone {
		e.t.Fatalf("lệnh nhập: %+v %v", out, err)
	}
	return e.get(id)
}

func (e *fbEnv) get(id uuid.UUID) order.FallbackImport {
	e.t.Helper()
	var imp order.FallbackImport
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		imp, err = order.GetFallbackImport(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return imp
}

// rowOf là dòng kết quả của Mã dòng code.
func rowOf(t *testing.T, imp order.FallbackImport, code string) order.FallbackImportRow {
	t.Helper()
	for _, r := range imp.Rows {
		if r.RowCode == code {
			return r
		}
	}
	t.Fatalf("không có dòng kết quả %s trong %+v", code, imp.Rows)
	return order.FallbackImportRow{}
}

func wantCounts(t *testing.T, imp order.FallbackImport, total, created, dup, failed int) {
	t.Helper()
	if imp.Status != order.FallbackImportDone || imp.OrdersTotal != total || imp.OrdersCreated != created ||
		imp.OrdersDuplicate != dup || imp.OrdersFailed != failed {
		t.Fatalf("mong done %d đơn: tạo %d, trùng %d, lỗi %d; có %s %d: %d, %d, %d", total, created, dup, failed,
			imp.Status, imp.OrdersTotal, imp.OrdersCreated, imp.OrdersDuplicate, imp.OrdersFailed)
	}
}

// fiveOrders là tệp 5 đơn của kế hoạch: đơn 1 hai dòng hàng hợp lệ; đơn 2 SĐT 12345; đơn 3 SKU lạ; đơn 4 hợp lệ (có mã
// vận đơn); đơn 5 thiếu SKU (bỏ qua).
func fiveOrders() []fbRow {
	return []fbRow{
		line("DP-1", "FB-A", "1").with("Ghi chú", "giao giờ hành chính"),
		{"Mã dòng": "DP-1", "Mã hàng (SKU)": "fb-b", "Số lượng": "2"},
		line("DP-2", "FB-A", "1").with("SĐT", "12345"),
		line("DP-3", "KHONG-CO", "1"),
		line("DP-4", "FB-A", "1").with("Hãng", "GHN", "Mã vận đơn (nếu tạo ở cổng hãng)", "GHN123"),
		line("DP-5", "", ""),
	}
}

// Tệp 5 đơn (kế hoạch Step 1): created 2, failed 2 (đơn 5 không tính); đơn 1 hai dòng, trạng thái new, giữ hàng; mã lỗi
// [invalid_phone], [unknown_sku]; đơn 3 lỗi nằm giữa không làm hỏng đơn 4 (HT04); đơn mang nguồn "fallback", có ghi chú
// nội bộ; đơn 4 cần gắn mã vận đơn; payload lệnh, dòng kết quả, audit không có SĐT, tên, địa chỉ người nhận.
func TestFallbackImport_FiveOrders(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	a, b := e.sku("FB-A", 100_000, 10), e.sku("FB-B", 50_000, 10)
	imp := e.importAll(fiveOrders()...)
	wantCounts(t, imp, 4, 2, 0, 2)
	if len(imp.Rows) != 4 || imp.Rows[0].RowCode != "DP-1" || imp.Rows[0].FirstRow != 2 {
		t.Fatalf("dòng kết quả %+v", imp.Rows)
	}
	for _, w := range []struct {
		code, outcome string
		codes         []string
		tracking      bool
	}{
		{"DP-1", order.FallbackRowCreated, []string{}, false},
		{"DP-2", order.FallbackRowError, []string{order.FallbackErrInvalidPhone}, false},
		{"DP-3", order.FallbackRowError, []string{order.FallbackErrUnknownSKU}, false},
		{"DP-4", order.FallbackRowCreated, []string{}, true},
	} {
		r := rowOf(t, imp, w.code)
		created := w.outcome == order.FallbackRowCreated
		if r.Outcome != w.outcome || !slices.Equal(r.ErrorCodes, w.codes) || r.NeedsTrackingCode != w.tracking ||
			(r.OrderID != nil) != created || (r.OrderCode != "") != created {
			t.Fatalf("%s: mong %s %v tracking=%v, có %+v", w.code, w.outcome, w.codes, w.tracking, r)
		}
	}
	r1 := rowOf(t, imp, "DP-1")
	o1 := e.orderEnv.get(*r1.OrderID)
	if o1.Status != order.StatusNew || len(o1.Items) != 2 || o1.Channel != order.ChannelFacebook ||
		o1.TrafficSourceID == nil || o1.ShipAddress.Phone != logging.Phone("+84907654321") {
		t.Fatalf("đơn 1 %+v", o1)
	}
	if ba, bb := e.balance(a), e.balance(b); ba.Held != 2 || bb.Held != 2 {
		t.Errorf("giữ hàng FB-A %d (mong 2), FB-B %d (mong 2)", ba.Held, bb.Held)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("mong 2 đơn, có %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.order_notes WHERE order_id = $1 AND body LIKE 'Từ bảng tính dự phòng%'
		AND body LIKE '%giao giờ hành chính%'`, *r1.OrderID); n != 1 {
		t.Errorf("đơn 1 thiếu ghi chú nội bộ của bản nhập (%d)", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders o JOIN ord.traffic_sources s ON s.id = o.traffic_source_id
		WHERE s.key = 'fallback'`); n != 2 {
		t.Errorf("mong 2 đơn mang nguồn fallback, có %d", n)
	}
	e.checkNoRecipientData(imp.ID)
}

// checkNoRecipientData: dòng kết quả, bản nhập, payload lệnh, audit không chứa tên, SĐT, địa chỉ người nhận thử; payload
// lệnh của bản nhập id chỉ có importId.
func (e *fbEnv) checkNoRecipientData(id uuid.UUID) {
	t := e.t
	t.Helper()
	e.mu.Lock()
	audits := fmt.Sprintf("%+v", e.audits)
	e.mu.Unlock()
	for _, s := range []string{fbName, fbPhone, "907654321", fbAddr} {
		for what, q := range map[string]string{
			"dòng kết quả": `SELECT count(*) FROM ord.fallback_import_rows r WHERE r::text LIKE '%' || $1 || '%'`,
			"bản nhập":     `SELECT count(*) FROM ord.fallback_imports i WHERE i::text LIKE '%' || $1 || '%'`,
			"payload lệnh": `SELECT count(*) FROM platform.jobs j WHERE j.kind = 'order.fallback_import' AND j::text LIKE '%' || $1 || '%'`,
		} {
			if n := e.count(q, s); n != 0 {
				t.Errorf("%s chứa dữ liệu người nhận %q", what, s)
			}
		}
		if strings.Contains(audits, s) {
			t.Errorf("audit chứa dữ liệu người nhận %q", s)
		}
	}
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE kind = 'order.fallback_import'
		AND payload = jsonb_build_object('importId', $1::text)`, id); n != 1 {
		t.Errorf("payload lệnh phải chỉ có importId (%d)", n)
	}
}

// Kiểm từng đơn: số lượng ngoài 1–99, tiền không phải số nguyên ≥ 0, giảm dòng vượt giá × số lượng, kênh lạ, thiếu tên,
// thiếu địa chỉ, dòng có SKU mà không Mã dòng.
func TestFallbackImport_RowChecks(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 200)
	ok := line("", "FB-A", "1")
	imp := e.importAll(
		ok.with("Mã dòng", "Q0", "Số lượng", "0"),
		ok.with("Mã dòng", "Q100", "Số lượng", "100"),
		ok.with("Mã dòng", "AM", "Phí ship báo khách", "-1"),
		ok.with("Mã dòng", "LD", "Giá bán", "100000", "Giảm dòng", "100001"),
		ok.with("Mã dòng", "CH", "Kênh", "zalo"),
		ok.with("Mã dòng", "NM", "Tên người nhận", ""),
		ok.with("Mã dòng", "AD", "Địa chỉ", ""),
		ok,
		ok.with("Mã dòng", "OK", "Số lượng", "99.0", "Giá bán", "90000", "Thu hộ (COD)", "1"),
	)
	wantCounts(t, imp, 9, 1, 0, 8)
	for code, want := range map[string]string{
		"Q0": order.FallbackErrInvalidQty, "Q100": order.FallbackErrInvalidQty, "AM": order.FallbackErrInvalidAmount,
		"LD": order.FallbackErrDiscount, "CH": order.FallbackErrInvalidChannel, "NM": order.FallbackErrMissingName,
		"AD": order.FallbackErrMissingAddress, "(dòng 9)": order.FallbackErrMissingRowCode,
	} {
		if r := rowOf(t, imp, code); r.Outcome != order.FallbackRowError || !slices.Equal(r.ErrorCodes, []string{want}) {
			t.Errorf("%s: mong [%s], có %+v", code, want, r)
		}
	}
	r := rowOf(t, imp, "OK")
	if n := e.count(`SELECT count(*) FROM ord.order_notes WHERE order_id = $1 AND body LIKE '%COD trên bảng tính 1 khác%'
		AND body LIKE '%Giá trên bảng tính khác giá CRM: FB-A%'`, *r.OrderID); n != 1 {
		t.Errorf("đơn OK thiếu ghi chú chênh COD, giá (%d)", n)
	}
}

// Nhập lại cùng tệp → *FallbackImportExistsError kèm bản cũ (409 import_exists). Chép đơn 1 và 4 sang tệp khác rồi
// nhập → duplicate 2, không đơn mới, không giữ thêm hàng. Đơn đã nhập mà nhân viên sửa sau đó (khóa đã dùng, nội dung
// khác) vẫn là duplicate (QĐ-268-9).
func TestFallbackImport_SameFileAndCopiedOrders(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	a := e.sku("FB-A", 100_000, 10)
	e.sku("FB-B", 50_000, 10)
	rows := fiveOrders()
	first := e.importAll(rows...)
	_, err := e.start(rows...)
	var exists *order.FallbackImportExistsError
	if !errors.As(err, &exists) || exists.ExistingID != first.ID || !errors.Is(err, order.ErrFallbackImportExists) {
		t.Fatalf("mong FallbackImportExistsError %s, có %v", first.ID, err)
	}
	copied := e.importAll(rows[0], rows[1], rows[4].with("Ghi chú", "chép sang tệp khác"))
	wantCounts(t, copied, 2, 0, 2, 0)
	for _, code := range []string{"DP-1", "DP-4"} {
		if r, o := rowOf(t, copied, code), rowOf(t, first, code); r.Outcome != order.FallbackRowDuplicate ||
			r.OrderID == nil || *r.OrderID != *o.OrderID {
			t.Errorf("%s: mong duplicate đơn %v, có %+v", code, o.OrderID, r)
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("mong vẫn 2 đơn, có %d", n)
	}
	if h := e.balance(a).Held; h != 2 {
		t.Errorf("giữ hàng FB-A %d, mong 2", h)
	}
	// Đơn 4 được sửa ghi chú cho hãng sau khi nhập: tệp mới cùng Mã dòng vẫn duplicate.
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE ord.orders SET carrier_note = 'gọi trước khi giao' WHERE id = $1`,
			*rowOf(t, first, "DP-4").OrderID)
		return err //nolint:wrapcheck // test
	})
	again := e.importAll(rows[4].with("Ghi chú", "lần ba"))
	wantCounts(t, again, 1, 0, 1, 0)
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("mong vẫn 2 đơn sau khi đơn 4 bị sửa, có %d", n)
	}
}

// Hai đơn kênh web tranh chiếc cuối (tồn 1; đơn kênh khác được vượt tồn như đơn nhân viên lên) → 1 tạo, 1 out_of_stock kèm biến thể (DH08); biến thể đã ngừng bán → not_sellable.
func TestFallbackImport_LastUnitAndNotSellable(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	last := e.sku("FB-LAST", 100_000, 1)
	stopped := e.sku("FB-STOP", 100_000, 5)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		catalogtest.Discontinue(t, tx, e.shop.Seller, stopped)
		return nil
	})
	imp := e.importAll(line("L1", "FB-LAST", "1").with("Kênh", "web"), line("L2", "FB-LAST", "1").with("Kênh", "web"), line("S1", "FB-STOP", "1"))
	wantCounts(t, imp, 3, 1, 0, 2)
	if r := rowOf(t, imp, "L2"); !slices.Equal(r.ErrorCodes, []string{order.FallbackErrOutOfStock}) {
		t.Errorf("L2: %+v", r)
	}
	if n := e.count(`SELECT count(*) FROM ord.fallback_import_rows WHERE row_code = 'L2' AND variant_id = $1`, last); n != 1 {
		t.Errorf("dòng L2 phải ghi biến thể thiếu hàng")
	}
	if r := rowOf(t, imp, "S1"); !slices.Equal(r.ErrorCodes, []string{order.FallbackErrNotSellable}) {
		t.Errorf("S1: %+v", r)
	}
	if b := e.balance(last); b.Held != 1 {
		t.Errorf("giữ hàng %d, mong 1", b.Held)
	}
}

// Lệnh chết sau khi tạo đơn 1 (hủy giữa hai đơn), chạy lại → không đơn trùng, kết quả cuối giống chạy một lần.
func TestFallbackImport_RerunAfterCrash(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	e.sku("FB-B", 50_000, 10)
	imp, err := e.start(fiveOrders()...)
	if err != nil {
		t.Fatal(err)
	}
	errCrash := errors.New("chết giữa hai đơn")
	crashing := e.importer(time.Minute)
	crashing.SetFallbackHooks(func(n int) error {
		if n == 1 {
			return errCrash
		}
		return nil
	}, nil, 0)
	if _, err := e.exec(crashing, imp.ID); !errors.Is(err, errCrash) {
		t.Fatalf("mong lượt đầu chết, có %v", err)
	}
	if got := e.get(imp.ID); got.Status != order.FallbackImportRunning || len(got.Rows) != 1 {
		t.Fatalf("sau lượt chết: %s, %d dòng", got.Status, len(got.Rows))
	}
	done := e.runToDone(imp.ID)
	wantCounts(t, done, 4, 2, 0, 2)
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("mong 2 đơn, có %d", n)
	}
	if out, err := e.exec(e.importer(time.Minute), imp.ID); err != nil || out.Status != commands.StatusDone {
		t.Fatalf("chạy lại bản đã xong: %+v %v", out, err)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 2 {
		t.Errorf("chạy lại bản đã xong tạo thêm đơn: %d", n)
	}
	// Ngân sách nhỏ: mỗi lượt một đơn, hẹn lượt sau (not_sent); lượt làm đơn cuối thì xong, cùng kết quả.
	imp2, err := e.start(line("Y1", "FB-A", "1"), line("Y2", "FB-A", "1"), line("Y3", "FB-B", "1"))
	if err != nil {
		t.Fatal(err)
	}
	slow := e.importer(time.Nanosecond)
	for range 2 {
		if out, err := e.exec(slow, imp2.ID); err != nil || out.Status != commands.StatusNotSent {
			t.Fatalf("lượt có ngân sách nhỏ: %+v %v", out, err)
		}
	}
	wantCounts(t, e.runToDone(imp2.ID), 3, 3, 0, 0)
}

// sources trả tên → key của mọi nguồn đơn của tenant.
func (e *fbEnv) sources() map[string]string {
	e.t.Helper()
	out := map[string]string{}
	if err := e.app(func(tx pgx.Tx) error {
		ss, err := order.ListSources(e.t.Context(), tx)
		for _, s := range ss {
			out[s.Name] = s.Key
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

// Nguồn "Dự phòng" (D4-1) (1): chưa có nguồn → tạo đúng một dòng key fallback tên "Dự phòng" (một audit); lô thứ hai
// không thêm dòng.
func TestFallbackImport_SystemSourceCreatedOnce(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	e.importAll(line("S1", "FB-A", "1"))
	e.importAll(line("S2", "FB-A", "1"))
	if n := e.count(`SELECT count(*) FROM ord.traffic_sources WHERE key = 'fallback' AND name = 'Dự phòng'`); n != 1 {
		t.Errorf("mong 1 nguồn fallback tên Dự phòng, có %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.traffic_sources`); n != 1 {
		t.Errorf("mong 1 nguồn, có %d", n)
	}
	if n := countAudits(e, "traffic_source.system_created"); n != 1 {
		t.Errorf("mong 1 audit tạo nguồn, có %d", n)
	}
}

// D4-1 (2): nhân viên đã có nguồn "Dự phòng" (key rỗng) → lô chạy, không 23505, nguồn mới "Dự phòng (hệ thống)",
// dòng nhân viên giữ key rỗng; có cả hai tên → "Dự phòng (hệ thống 2)".
func TestFallbackImport_SystemSourceNameTaken(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	mustSource(e, "Dự phòng")
	wantCounts(t, e.importAll(line("S1", "FB-A", "1")), 1, 1, 0, 0)
	if got := e.sources(); got["Dự phòng"] != "" || got["Dự phòng (hệ thống)"] != order.SourceKeyFallback {
		t.Errorf("nguồn %v", got)
	}
	f := newFbEnv(t)
	f.sku("FB-A", 100_000, 10)
	mustSource(f, "Dự phòng")
	mustSource(f, "Dự phòng (hệ thống)")
	f.importAll(line("S1", "FB-A", "1"))
	if got := f.sources(); got["Dự phòng (hệ thống 2)"] != order.SourceKeyFallback || got["Dự phòng (hệ thống)"] != "" {
		t.Errorf("nguồn %v", got)
	}
}

// D4-1 (2) khi tên nhân viên chỉ khác hoa thường: vẫn coi là trùng, nguồn hệ thống lấy tên kế.
func TestFallbackImport_SystemSourceNameTakenOtherCase(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	mustSource(e, "DỰ PHÒNG")
	wantCounts(t, e.importAll(line("S1", "FB-A", "1")), 1, 1, 0, 0)
	if got := e.sources(); got["DỰ PHÒNG"] != "" || got["Dự phòng (hệ thống)"] != order.SourceKeyFallback {
		t.Errorf("nguồn %v", got)
	}
}

// D4-1 (3), (4): nhân viên đổi tên và tắt nguồn fallback → lô sau dùng đúng dòng đó, tạo đủ đơn, warnings
// {fallback_source_inactive}, nguồn vẫn tắt, giữ tên, không thêm nguồn.
func TestFallbackImport_SystemSourceRenamedInactive(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	e.importAll(line("S1", "FB-A", "1"))
	var src order.Source
	if err := e.app(func(tx pgx.Tx) error {
		ss, err := order.ListSources(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		src = ss[0]
		name, off := "Đơn ghi tay", false
		_, err = e.writer().UpdateSource(t.Context(), tx, src.ID, src.Version, order.SourcePatch{Name: &name, Active: &off})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	imp := e.importAll(line("S2", "FB-A", "1"), line("S3", "FB-A", "1"))
	wantCounts(t, imp, 2, 2, 0, 0)
	if !slices.Equal(imp.Warnings, []string{order.WarningFallbackSourceInactive}) {
		t.Errorf("cảnh báo %v", imp.Warnings)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE traffic_source_id = $1`, src.ID); n != 3 {
		t.Errorf("mong 3 đơn mang nguồn đã đổi tên, có %d", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.traffic_sources WHERE id = $1 AND NOT active AND name = 'Đơn ghi tay'`,
		src.ID); n != 1 || e.count(`SELECT count(*) FROM ord.traffic_sources`) != 1 {
		t.Errorf("nguồn phải giữ tắt, giữ tên, không thêm nguồn")
	}
}

func mustSource(e *fbEnv, name string) {
	e.t.Helper()
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().CreateSource(e.t.Context(), tx, name)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
}

func countAudits(e *fbEnv, action string) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, a := range e.audits {
		if a.Action == action {
			n++
		}
	}
	return n
}

// C17: lô 100 đơn chạy cùng lúc với 20 nhân viên tạo đơn tay cho cùng các khách (lặp 10 lần) → không deadlock
// (pg_stat_database.deadlocks không tăng, không lời gọi nào lỗi); trong lúc lô chạy, khóa dòng bản nhập bằng câu UPDATE
// của transaction khác (FOR NO KEY UPDATE NOWAIT — khóa mà câu sửa bộ đếm lấy) không bị chặn.
func TestFallbackImport_NoDeadlockWithManualOrders(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	v := e.sku("FB-A", 10_000, 100_000)
	phones := []string{"0901000001", "0901000002", "0901000003", "0901000004", "0901000005"}
	deadlocks := func() int64 {
		var n int64
		if err := e.staff.Owner.Pool.QueryRow(t.Context(),
			`SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := deadlocks()
	for round := range 10 {
		e.deadlockRound(round, v, phones)
	}
	if after := deadlocks(); after != before {
		t.Errorf("deadlock tăng %d → %d", before, after)
	}
}

// deadlockRound là một vòng của C17: lô 100 đơn (SĐT xoay vòng phones) chạy song song với 20 đơn tay cùng các SĐT đó;
// mọi lời gọi phải thành công, lô tạo đủ 100 đơn, khóa FOR NO KEY UPDATE NOWAIT dòng bản nhập trong lúc lô chạy không bị
// chặn.
func (e *fbEnv) deadlockRound(round int, v uuid.UUID, phones []string) {
	t := e.t
	t.Helper()
	rows := make([]fbRow, 0, 100)
	for k := range 100 {
		rows = append(rows, line(fmt.Sprintf("R%d-%d", round, k), "FB-A", "1").with("SĐT", phones[k%len(phones)]))
	}
	imp, err := e.start(rows...)
	if err != nil {
		t.Fatal(err)
	}
	i := e.importer(time.Minute)
	var lockErr error
	var lockOnce sync.Once
	i.SetFallbackHooks(nil, func(ctx context.Context) error {
		lockOnce.Do(func() {
			lockErr = e.staff.TryExec(ctx, e.tenant, func(tx pgx.Tx) error {
				_, err := tx.Exec(ctx, `SELECT 1 FROM ord.fallback_imports WHERE id = $1 FOR NO KEY UPDATE NOWAIT`, imp.ID)
				return err //nolint:wrapcheck // test
			})
		})
		return nil
	}, 0)
	var wg sync.WaitGroup
	errs := make(chan error, 21)
	wg.Go(func() {
		if out, err := e.exec(i, imp.ID); err != nil || out.Status != commands.StatusDone {
			errs <- fmt.Errorf("lô: %+v %w", out, err)
		}
	})
	for g := range 20 {
		wg.Go(func() { errs <- e.manualOrder(v, phones[g%len(phones)]) })
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("vòng %d: %v", round, err)
		}
	}
	if lockErr != nil {
		t.Fatalf("vòng %d: khóa dòng bản nhập bị chặn trong lúc lô chạy: %v", round, lockErr)
	}
	wantCounts(t, e.get(imp.ID), 100, 100, 0, 0)
}

// manualOrder tạo một đơn tay (ý định new) một chiếc v cho khách SĐT phone, như nhân viên lên đơn.
func (e *fbEnv) manualOrder(v uuid.UUID, phone string) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := e.writer().Create(e.t.Context(), tx, order.CreateInput{
			IdempotencyKey: uuid.New(), Intent: order.IntentNew,
			Customer:    customer.OrderCustomerInput{FullName: "Khách tay", Phone: phone, PhoneIsCustomers: true},
			ShipAddress: &order.ShipAddress{Name: "Khách tay", Phone: logging.Phone(phone), Line: "1 Phố Thử"},
			Lines:       []order.LineInput{{VariantID: v, Quantity: 1}},
		}, e.actor, time.Now())
		return err //nolint:wrapcheck // test
	})
}

// Mô hình đe dọa M7 (B6, dòng "tệp nằm lại trên kho mãi"): tệp của lô đã xong giữ FallbackFileRetention kể từ lúc lô
// kết thúc; trước hạn lượt dọn không chạm, sau hạn đánh dấu xóa đúng một lần; lô chưa chạy (queued) không bị chạm.
func TestFallbackImport_FileExpiresAfterRetention(t *testing.T) {
	t.Parallel()
	e := newFbEnv(t)
	e.sku("FB-A", 100_000, 10)
	done := e.importAll(line("S1", "FB-A", "1"))
	queued, err := e.start(line("S2", "FB-A", "1"))
	if err != nil {
		t.Fatal(err)
	}
	finished := *done.FinishedAt
	clean := func(now time.Time) int64 {
		var n int64
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			n, err = order.FallbackFilesCleanup(t.Context(), tx, now)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	deleted := func(id uuid.UUID) bool {
		var st files.FileStatus
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			st, err = files.Status(t.Context(), tx, id)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return st.Deleted
	}
	if n := clean(finished.Add(order.FallbackFileRetention - time.Minute)); n != 0 || deleted(done.FileID) {
		t.Fatalf("trước hạn: dọn %d, tệp đã xóa = %v", n, deleted(done.FileID))
	}
	later := finished.Add(order.FallbackFileRetention + time.Minute)
	if n := clean(later); n != 1 || !deleted(done.FileID) {
		t.Fatalf("sau hạn: dọn %d (mong 1), tệp đã xóa = %v", n, deleted(done.FileID))
	}
	if n := clean(later.Add(time.Hour)); n != 0 {
		t.Errorf("lượt dọn sau đánh dấu lại %d tệp", n)
	}
	if deleted(queued.FileID) {
		t.Errorf("tệp của lô queued bị xóa")
	}
}
