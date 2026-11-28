package order

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Nhập lại bảng tính đơn dự phòng (kế hoạch M7, Task 268 = M7-23; 06 mục 6). Ba bước:
//  1. PrepareFallbackImport (handler, **ngoài** transaction, ADR-46): đọc tệp mục đích order_fallback_import (tối đa
//     5 MiB), băm SHA-256 nội dung (khóa chống nhập trùng tệp), kiểm tiêu đề trang "Đơn".
//  2. CreateFallbackImport (trong WriteTx): ghi bản nhập queued và lệnh order.fallback_import (payload chỉ có mã bản
//     nhập). Cùng tệp đã nhập → *FallbackImportExistsError (409 import_exists kèm mã bản cũ).
//  3. Lệnh nền (fallback_run.go, ngoài transaction): đọc lại tệp, transaction đầu đặt running và bảo đảm nguồn đơn
//     "fallback", mỗi đơn (Mã dòng) một transaction (order.Writer.Create với khóa nghiệp vụ suy từ Mã dòng — không bao
//     giờ hai đơn cho một Mã dòng), transaction cuối đặt bộ đếm và done.

// FallbackImportPurposeKey là mục đích tệp của bảng tính đơn dự phòng (dòng của platform.file_purposes, migration 0710).
const FallbackImportPurposeKey = "order_fallback_import"

// SourceKeyFallback là khóa của nguồn đơn hệ thống gắn cho đơn nhập từ bảng tính dự phòng (tạo lúc nhập lần đầu).
const SourceKeyFallback = "fallback"

// Giới hạn của tệp nhập lại.
const (
	// MaxFallbackImportBytes là dung lượng tối đa của tệp (5 MiB).
	MaxFallbackImportBytes int64 = 5 << 20
	// MaxFallbackImportRows là số dòng dữ liệu tối đa của trang "Đơn".
	MaxFallbackImportRows = 5000
)

// Trạng thái của bản nhập (CHECK của ord.fallback_imports.status).
const (
	FallbackImportQueued  = "queued"
	FallbackImportRunning = "running"
	FallbackImportDone    = "done"
	FallbackImportFailed  = "failed"
)

// Kết quả một Mã dòng (CHECK của ord.fallback_import_rows.outcome).
const (
	FallbackRowCreated   = "created"
	FallbackRowDuplicate = "duplicate"
	FallbackRowError     = "error"
)

// Cảnh báo của cả lô (ord.fallback_imports.warnings).
const (
	// WarningFallbackSourceInactive: nguồn "fallback" đang tắt; đơn vẫn tạo, mang nguồn này, nguồn giữ tắt (D4-1).
	WarningFallbackSourceInactive = "fallback_source_inactive"
	// WarningFallbackFileUnreadable: lệnh không đọc được tệp nữa (đã xóa, hỏng) → bản nhập failed.
	WarningFallbackFileUnreadable = "file_unreadable"
	// WarningFallbackAbandoned: lệnh hết lượt hay hết hạn trước khi xong → bản nhập failed.
	WarningFallbackAbandoned = "import_abandoned"
)

const xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// FallbackImportPurpose là mục đích tệp order_fallback_import: bucket private, chỉ .xlsx, tối đa 5 MiB, nhân viên tải
// lên được.
func FallbackImportPurpose() files.Purpose {
	p := files.Purpose{Key: FallbackImportPurposeKey, Bucket: files.BucketPrivate, MaxBytes: MaxFallbackImportBytes, Upload: true}
	p.AllowedTypes = []string{xlsxMime}
	return p
}

// RegisterFallbackPurpose đăng ký mục đích tệp order_fallback_import vào sổ của tiến trình (cmd/crm gọi một lần lúc
// khởi động, trước files.CheckPurposes). Gọi lại nhiều lần không sao.
func RegisterFallbackPurpose() { files.RegisterPurpose(FallbackImportPurpose()) }

// FallbackImport là một lần nhập bảng tính đơn dự phòng. OrdersTotal: số đơn (Mã dòng có SKU) đọc được trong tệp.
type FallbackImport struct {
	ID, FileID, CreatedBy                                     uuid.UUID
	Status                                                    string
	OrdersTotal, OrdersCreated, OrdersDuplicate, OrdersFailed int
	Warnings                                                  []string
	Rows                                                      []FallbackImportRow
	CreatedAt                                                 time.Time
	FinishedAt                                                *time.Time
}

// FallbackImportRow là kết quả một Mã dòng: chỉ mã, số dòng Excel đầu tiên, mã lỗi; không dữ liệu người nhận.
// NeedsTrackingCode: tệp có mã vận đơn cho đơn này — không tự gắn, nhân viên gắn ở màn nhập mã vận đơn tay (Q18).
type FallbackImportRow struct {
	RowCode           string
	FirstRow          int
	Outcome           string
	OrderID           *uuid.UUID
	OrderCode         string
	ErrorCodes        []string
	NeedsTrackingCode bool
}

// FallbackImportFile là tệp đã đọc, băm, kiểm tiêu đề (PrepareFallbackImport), dùng cho CreateFallbackImport của cùng
// tenant.
type FallbackImportFile struct {
	tenantID, fileID uuid.UUID
	sha256           string
}

// PrepareFallbackImport đọc tệp fileID của tenantID **ngoài** transaction, băm và kiểm trang "Đơn". Lỗi: ErrNotFound
// (tệp không có, của tenant khác), files.ErrTooLarge (quá 5 MiB), ErrInvalidInput (chưa tải xong, sai mục đích, không
// phải .xlsx, thiếu cột bắt buộc, quá 5 000 dòng); chuỗi lỗi không chứa nội dung ô.
func PrepareFallbackImport(ctx context.Context, d *db.DB, fs files.FileStore, tenantID, fileID uuid.UUID,
) (FallbackImportFile, error) {
	body, _, _, err := readFallbackFile(ctx, d, fs, tenantID, fileID)
	if err != nil {
		return FallbackImportFile{}, err
	}
	sum := sha256.Sum256(body)
	return FallbackImportFile{tenantID: tenantID, fileID: fileID, sha256: hex.EncodeToString(sum[:])}, nil
}

// readFallbackFile đọc và phân tích trang đầu của tệp; trả nội dung, dòng, lỗi ô (lỗi như PrepareFallbackImport).
func readFallbackFile(ctx context.Context, d *db.DB, fs files.FileStore, tenantID, fileID uuid.UUID,
) ([]byte, []xlsx.Row, []xlsx.CellError, error) {
	body, err := files.ReadContent(ctx, d, fs, tenantID, fileID, FallbackImportPurposeKey, MaxFallbackImportBytes)
	switch {
	case errors.Is(err, files.ErrNotFound):
		return nil, nil, nil, ErrNotFound
	case errors.Is(err, files.ErrNotReady), errors.Is(err, files.ErrObjectNotFound):
		return nil, nil, nil, fmt.Errorf("%w: tệp đơn dự phòng chưa tải xong hoặc sai mục đích", ErrInvalidInput)
	case err != nil:
		return nil, nil, nil, fmt.Errorf("đọc tệp đơn dự phòng: %w", err)
	}
	rows, cellErrs, err := xlsx.Read(bytes.NewReader(body), int64(len(body)),
		xlsx.Limits{MaxBytes: MaxFallbackImportBytes, MaxRows: MaxFallbackImportRows}, fallbackRequiredHeader())
	switch {
	case errors.Is(err, xlsx.ErrTooLarge):
		return nil, nil, nil, fmt.Errorf("đọc tệp đơn dự phòng: %w", files.ErrTooLarge)
	case errors.Is(err, xlsx.ErrNotXlsx), errors.Is(err, xlsx.ErrHeaderMismatch), errors.Is(err, xlsx.ErrTooManyRows):
		return nil, nil, nil, fmt.Errorf("%w: tệp đơn dự phòng: %w", ErrInvalidInput, err)
	case err != nil:
		return nil, nil, nil, fmt.Errorf("đọc tệp đơn dự phòng: %w", err)
	}
	return body, rows, cellErrs, nil
}

type fallbackImportPayload struct {
	ImportID uuid.UUID `json:"importId"`
}

// CreateFallbackImport ghi bản nhập queued của f và xếp lệnh order.fallback_import trong tx của bên gọi (tenant của
// f), người nhập a (nhân viên). Cùng tệp (băm) đã có → *FallbackImportExistsError. Lỗi khác: ErrInvalidInput (a không
// phải nhân viên, tệp chưa chuẩn bị hay của tenant khác). Chạy lại được trong RetryTx.
func CreateFallbackImport(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, f FallbackImportFile, a Actor,
) (FallbackImport, error) {
	switch {
	case a.UserID == uuid.Nil || a.kind() != inventory.ActorStaff:
		return FallbackImport{}, fmt.Errorf("%w: người nhập phải là nhân viên", ErrInvalidInput)
	case f.sha256 == "":
		return FallbackImport{}, fmt.Errorf("%w: tệp chưa chuẩn bị", ErrInvalidInput)
	case jq == nil:
		return FallbackImport{}, errWriterNotWired
	}
	q := store.New(tx)
	row, err := q.InsertFallbackImport(ctx, store.InsertFallbackImportParams{
		FileID: f.fileID, FileSha256: f.sha256, CreatedBy: a.UserID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		id, err := q.FallbackImportBySHA(ctx, f.sha256)
		if err != nil {
			return FallbackImport{}, fmt.Errorf("đọc bản nhập đã có: %w", err)
		}
		return FallbackImport{}, &FallbackImportExistsError{ExistingID: id}
	}
	if err != nil {
		return FallbackImport{}, fmt.Errorf("ghi bản nhập đơn dự phòng: %w", err)
	}
	if row.TenantID != f.tenantID {
		return FallbackImport{}, fmt.Errorf("%w: tệp của tenant khác", ErrInvalidInput)
	}
	tenant := row.TenantID
	if _, _, err := jq.Enqueue(ctx, tx, FallbackImportKind(), queue.NewJob{
		TenantID: &tenant, Payload: fallbackImportPayload{ImportID: row.ID}, DedupeKey: row.ID.String(),
	}); err != nil {
		return FallbackImport{}, fmt.Errorf("xếp lệnh nhập đơn dự phòng: %w", err)
	}
	return GetFallbackImport(ctx, tx, row.ID)
}

// GetFallbackImport đọc bản nhập id kèm dòng kết quả (theo số dòng Excel); không có hay của tenant khác → ErrNotFound.
func GetFallbackImport(ctx context.Context, tx pgx.Tx, id uuid.UUID) (FallbackImport, error) {
	q := store.New(tx)
	r, err := q.GetFallbackImport(ctx, id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return FallbackImport{}, ErrNotFound
	case err != nil:
		return FallbackImport{}, fmt.Errorf("đọc bản nhập đơn dự phòng: %w", err)
	}
	imp := FallbackImport{
		ID: r.ID, FileID: r.FileID, CreatedBy: r.CreatedBy, Status: r.Status, OrdersTotal: int(r.OrdersTotal),
		OrdersCreated: int(r.OrdersCreated), OrdersDuplicate: int(r.OrdersDuplicate), OrdersFailed: int(r.OrdersFailed),
		Warnings: append([]string{}, r.Warnings...), CreatedAt: r.CreatedAt.UTC(), Rows: []FallbackImportRow{},
	}
	if r.FinishedAt.Valid {
		t := r.FinishedAt.Time.UTC()
		imp.FinishedAt = &t
	}
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return FallbackImport{}, fmt.Errorf("người bán của đơn dự phòng: %w", err)
	}
	rows, err := q.ListFallbackImportRows(ctx, store.ListFallbackImportRowsParams{ImportID: id, SellerID: seller})
	if err != nil {
		return FallbackImport{}, fmt.Errorf("đọc dòng kết quả nhập đơn dự phòng: %w", err)
	}
	for _, x := range rows {
		out := FallbackImportRow{
			RowCode: x.RowCode, FirstRow: int(x.FirstRow), Outcome: x.Outcome, OrderCode: x.OrderCode,
			ErrorCodes: append([]string{}, x.ErrorCodes...), NeedsTrackingCode: x.NeedsTrackingCode,
		}
		if x.OrderID.Valid {
			oid := uuid.UUID(x.OrderID.Bytes)
			out.OrderID = &oid
		}
		imp.Rows = append(imp.Rows, out)
	}
	return imp, nil
}

// FallbackFileRetention là thời gian giữ tệp bảng tính dự phòng (có tên, SĐT, địa chỉ người nhận) sau khi lô kết thúc
// (done hay failed); quá hạn thì FallbackFilesCleanup đánh dấu xóa (mô hình đe dọa M7, B6: tệp không nằm lại mãi).
const FallbackFileRetention = 30 * 24 * time.Hour

// FallbackFilesCleanup là hàm dọn theo tenant (schedules.CleanupFunc, lịch platform.cleanup_tenant): đánh dấu xóa
// (files.MarkDeleted, người xóa là hệ thống) tệp của mọi lô đã kết thúc trước now − FallbackFileRetention; trả số tệp
// vừa đánh dấu. Tệp đã xóa hay không còn bị bỏ qua; lô queued, running không bao giờ bị chạm. Đối tượng trên kho do
// việc dọn của files xóa sau (Q16).
func FallbackFilesCleanup(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	ids, err := store.New(tx).FallbackImportFilesToExpire(ctx, now.Add(-FallbackFileRetention).UTC())
	if err != nil {
		return 0, fmt.Errorf("đọc tệp đơn dự phòng quá hạn: %w", err)
	}
	var n int64
	for _, id := range ids {
		st, err := files.Status(ctx, tx, id)
		switch {
		case errors.Is(err, files.ErrNotFound):
			continue
		case err != nil:
			return n, fmt.Errorf("đọc tệp đơn dự phòng: %w", err)
		case st.Deleted:
			continue
		}
		if err := files.MarkDeleted(ctx, tx, id, uuid.Nil); err != nil {
			return n, fmt.Errorf("xóa tệp đơn dự phòng quá hạn: %w", err)
		}
		n++
	}
	return n, nil
}
