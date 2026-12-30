package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
)

// Sổ chứng từ của hãng giả (bảng invoice.fake_documents; plan hoa-don-dien-tu-may-chu, PR HD-1). Module giữ câu SQL vì
// bảng nằm trong schema của mình; hành vi của hãng giả (ca lỗi, mã cơ quan thuế) ở internal/adapters/invoice/fake.
// Không dùng ở đâu khác: hãng thật không chạm bảng này.

// FakeDocument là một chứng từ hãng giả đã cấp số. TaxAuthCode rỗng: chưa có mã cơ quan thuế.
type FakeDocument struct {
	Ref, Kind   string
	Number      int64
	TaxAuthCode string
	IssuedAt    time.Time
}

// Issued đổi chứng từ giả sang kết quả phát hành (số 8 chữ số như hóa đơn thật).
func (d FakeDocument) Issued() Issued {
	n := strconv.FormatInt(d.Number, 10)
	for len(n) < 8 {
		n = "0" + n
	}
	return Issued{Number: n, TaxAuthCode: d.TaxAuthCode, IssuedAt: d.IssuedAt}
}

// PutFakeDocument ghi chứng từ d của tenantID trong tx với số kế tiếp của tenant (khóa tư vấn theo tenant); d.Ref đã có
// thì không ghi gì và trả đúng bản cũ. taxAuthCode rỗng: chưa cấp mã cơ quan thuế.
func PutFakeDocument(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, d Document, taxAuthCode string, at time.Time,
) (FakeDocument, error) {
	payload, err := json.Marshal(d)
	if err != nil {
		return FakeDocument{}, fmt.Errorf("mã hóa chứng từ giả: %w", err)
	}
	q := store.New(tx)
	if err := q.LockFakeNumbers(ctx); err != nil {
		return FakeDocument{}, fmt.Errorf("khóa số hóa đơn giả: %w", err)
	}
	r, err := q.InsertFakeDocument(ctx, store.InsertFakeDocumentParams{
		TenantID: tenantID, Ref: d.Ref, Kind: d.Kind, TaxAuthCode: pgtype.Text{String: taxAuthCode, Valid: taxAuthCode != ""},
		IssuedAt: at.UTC(), Payload: payload,
	})
	if errors.Is(err, pgx.ErrNoRows) { // mã tham chiếu đã có: trả bản cũ
		old, found, err := FindFakeDocument(ctx, tx, d.Ref)
		if err == nil && !found {
			err = pgx.ErrNoRows
		}
		if err != nil {
			return FakeDocument{}, fmt.Errorf("đọc lại chứng từ giả %s: %w", d.Ref, err)
		}
		return old, nil
	}
	if err != nil {
		return FakeDocument{}, fmt.Errorf("ghi chứng từ giả: %w", err)
	}
	return FakeDocument{Ref: r.Ref, Kind: r.Kind, Number: r.Number, TaxAuthCode: r.TaxAuthCode.String, IssuedAt: r.IssuedAt.UTC()}, nil
}

// FindFakeDocument đọc chứng từ giả theo mã tham chiếu trong tx; false: chưa có.
func FindFakeDocument(ctx context.Context, tx pgx.Tx, ref string) (FakeDocument, bool, error) {
	r, err := store.New(tx).GetFakeDocument(ctx, ref)
	if errors.Is(err, pgx.ErrNoRows) {
		return FakeDocument{}, false, nil
	}
	if err != nil {
		return FakeDocument{}, false, fmt.Errorf("đọc chứng từ giả: %w", err)
	}
	return FakeDocument{Ref: r.Ref, Kind: r.Kind, Number: r.Number, TaxAuthCode: r.TaxAuthCode.String, IssuedAt: r.IssuedAt.UTC()}, true, nil
}

// SetFakeTaxAuthCode cấp mã cơ quan thuế cho chứng từ ref chưa có mã; đã có mã hoặc không có chứng từ thì không đổi gì.
func SetFakeTaxAuthCode(ctx context.Context, tx pgx.Tx, ref, taxAuthCode string) error {
	if _, err := store.New(tx).SetFakeTaxAuthCode(ctx, store.SetFakeTaxAuthCodeParams{
		TaxAuthCode: pgtype.Text{String: taxAuthCode, Valid: true}, Ref: ref,
	}); err != nil {
		return fmt.Errorf("cấp mã cơ quan thuế giả: %w", err)
	}
	return nil
}
