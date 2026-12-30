package invoice

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Pháp nhân xuất hóa đơn và tài khoản hãng (plan hoa-don-dien-tu-may-chu, PR HD-1). Bản 1 mỗi shop một pháp nhân, loại
// Hộ kinh doanh. Mật khẩu hãng niêm bằng fieldcrypt (AAD gắn tenant, bảng, cột, mã dòng), không bao giờ trả ra; tên
// đăng nhập và mật khẩu không vào log, audit. Thứ tự khóa: ADR-46 nhóm 12e, khóa dòng invoice.entities trước tiên.

// Trạng thái tài khoản hãng của pháp nhân (CHECK của migration 0894).
const (
	EntityDraft      = "draft"       // chưa có mật khẩu
	EntityChecking   = "checking"    // vừa lưu tài khoản, lệnh kiểm chưa xong
	EntityActive     = "active"      // hãng nhận tài khoản
	EntityAuthFailed = "auth_failed" // hãng không nhận tài khoản
)

// KindHousehold là loại pháp nhân duy nhất của bản 1 (Hộ kinh doanh).
const KindHousehold = "household"

const (
	entitiesTable    = "invoice.entities"
	credentialColumn = "credential_enc" //nolint:gosec // G101: tên cột của AAD, không phải bí mật
	maxEntityName    = 200
	maxEntityAddress = 500
	maxEntityPlace   = 200
	maxAccountText   = 200
)

var (
	taxCodeRe = regexp.MustCompile(`^(\d{10}|\d{13})$`)
	seriesRe  = regexp.MustCompile(`^[A-Z0-9]{6,8}$`)
)

// EntityInput là pháp nhân gửi lên để thêm hoặc sửa. Password rỗng khi sửa: giữ mật khẩu đang lưu.
type EntityInput struct {
	Name, TaxCode, Address, Place string
	Active                        bool
	Provider, Username            string
	Password                      logging.Secret
	Series                        string
}

// Entity là pháp nhân cho màn hình: không bao giờ có mật khẩu, chỉ HasCredentials.
type Entity struct {
	ID                            uuid.UUID
	Kind                          string
	Name, TaxCode, Address, Place string
	Active                        bool
	Provider, Username, Series    string
	Status                        string
	HasCredentials                bool
	LastCheckAt                   *time.Time
	Version                       int64
}

// AuditFields là phần trước/sau của dòng audit: không tên đăng nhập, không mật khẩu; "credentials" chỉ là dấu có mật khẩu.
func (e Entity) AuditFields() map[string]any {
	m := map[string]any{
		"kind": e.Kind, "name": e.Name, "taxCode": e.TaxCode, "place": e.Place, "active": e.Active,
		"provider": e.Provider, "series": e.Series, "status": e.Status, "version": e.Version,
	}
	if e.HasCredentials {
		m["credentials"] = "set"
	}
	return m
}

// normalized cắt khoảng trắng hai đầu mọi ô chữ (mật khẩu giữ nguyên).
func (in EntityInput) normalized() EntityInput {
	in.Name, in.TaxCode, in.Address = strings.TrimSpace(in.Name), strings.TrimSpace(in.TaxCode), strings.TrimSpace(in.Address)
	in.Place, in.Provider, in.Username = strings.TrimSpace(in.Place), strings.TrimSpace(in.Provider), strings.TrimSpace(in.Username)
	in.Series = strings.TrimSpace(in.Series)
	return in
}

// validate kiểm từng ô: mã số thuế → ErrTaxCodeInvalid, ký hiệu → ErrSeriesInvalid, ô khác → *SettingOutOfRangeError.
func (in EntityInput) validate() error {
	between := func(s string, lo, hi int) bool { n := utf8.RuneCountInString(s); return n >= lo && n <= hi }
	switch {
	case !between(in.Name, 1, maxEntityName):
		return &SettingOutOfRangeError{Field: "name"}
	case !taxCodeRe.MatchString(in.TaxCode):
		return ErrTaxCodeInvalid
	case !between(in.Address, 1, maxEntityAddress):
		return &SettingOutOfRangeError{Field: "address"}
	case !between(in.Place, 0, maxEntityPlace):
		return &SettingOutOfRangeError{Field: "place"}
	case !between(in.Username, 1, maxAccountText):
		return &SettingOutOfRangeError{Field: "username"}
	case !between(string(in.Password), 0, maxAccountText):
		return &SettingOutOfRangeError{Field: "password"}
	case !seriesRe.MatchString(in.Series):
		return ErrSeriesInvalid
	}
	return nil
}

// GetEntity đọc pháp nhân của tenant trong tx; chưa có → ErrEntityMissing.
func GetEntity(ctx context.Context, tx pgx.Tx) (Entity, error) {
	r, err := store.New(tx).GetEntity(ctx)
	return entityRead(r, err)
}

// shareEntity là GetEntity kèm khóa chia sẻ trên dòng pháp nhân tới hết tx: đường đưa hóa đơn sang Đang phát hành gọi
// trước khi chạm dòng hóa đơn nào, nên lệnh lưu pháp nhân chạy song song phải chờ rồi mới xét ErrIssuingInProgress.
func shareEntity(ctx context.Context, tx pgx.Tx) (Entity, error) {
	r, err := store.New(tx).ShareEntity(ctx)
	return entityRead(store.GetEntityRow(r), err)
}

func entityRead(r store.GetEntityRow, err error) (Entity, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return Entity{}, ErrEntityMissing
	}
	if err != nil {
		return Entity{}, fmt.Errorf("đọc pháp nhân xuất hóa đơn: %w", err)
	}
	return entityOf(r), nil
}

// SaveEntity thêm (version 0) hoặc sửa (version đang lưu) pháp nhân của tenantID trong tx của bên gọi. Hãng, tên đăng
// nhập hay mật khẩu đổi thì niêm mật khẩu, đặt checking và xếp lệnh kiểm kết nối; chỉ đổi thông tin khác thì giữ trạng
// thái. Lỗi: ErrTaxCodeInvalid, ErrSeriesInvalid, ErrSettingOutOfRange (ô khác, kể cả thêm mới mà thiếu mật khẩu),
// ErrProviderUnknown, ErrVersionConflict (version lệch, hoặc thêm khi đã có), ErrEntityMissing (sửa khi chưa có),
// ErrKeysMissing, ErrIssuingInProgress (đổi hãng hay mã số thuế khi còn hóa đơn Đang phát hành; tên đăng nhập, mật khẩu
// vẫn đổi được). Audit do bên gọi ghi.
func (s *Service) SaveEntity(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, version int64, in EntityInput) (Entity, error) {
	in = in.normalized()
	if err := in.validate(); err != nil {
		return Entity{}, err
	}
	if _, ok := s.d.Providers.Get(in.Provider); !ok {
		return Entity{}, fmt.Errorf("hãng %q: %w", in.Provider, ErrProviderUnknown)
	}
	q := store.New(tx)
	id, err := s.writeEntity(ctx, q, tenantID, version, in)
	if err != nil {
		return Entity{}, err
	}
	if id != uuid.Nil {
		if _, err := s.enqueueCheck(ctx, tx, tenantID, id); err != nil {
			return Entity{}, err
		}
	}
	return GetEntity(ctx, tx)
}

// writeEntity chèn hoặc sửa dòng pháp nhân; trả mã pháp nhân khi tài khoản hãng vừa đổi (cần kiểm), uuid.Nil khi không.
func (s *Service) writeEntity(ctx context.Context, q *store.Queries, tenantID uuid.UUID, version int64, in EntityInput,
) (uuid.UUID, error) {
	if version == 0 {
		return s.insertEntity(ctx, q, tenantID, in)
	}
	r, err := q.LockEntity(ctx)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, ErrEntityMissing
	case err != nil:
		return uuid.Nil, fmt.Errorf("khóa pháp nhân xuất hóa đơn: %w", err)
	case r.Version != version:
		return uuid.Nil, ErrVersionConflict
	}
	if in.Provider != r.Provider || in.TaxCode != r.TaxCode {
		// Lệnh phát hành hỏi hãng theo mã tham chiếu trong sổ của đơn vị (hãng + mã số thuế) đang lưu: đổi đơn vị giữa
		// chừng thì hỏi nhầm sổ, "không thấy" rồi gửi trùng. Tên đăng nhập, mật khẩu là người dùng trong cùng đơn vị nên
		// vẫn đổi được (kẻo hãng khóa tài khoản thì không còn đường nhập tài khoản mới). Dòng pháp nhân đã khóa; hóa đơn
		// chỉ đọc (ADR-46 nhóm 12e).
		busy, err := q.HasIssuingInvoices(ctx)
		if err != nil {
			return uuid.Nil, fmt.Errorf("xét hóa đơn đang phát hành: %w", err)
		}
		if busy {
			return uuid.Nil, ErrIssuingInProgress
		}
	}
	if in.Password == "" && in.Provider == r.Provider && in.Username == r.Username {
		if err := q.UpdateEntity(ctx, store.UpdateEntityParams{
			Name: in.Name, TaxCode: in.TaxCode, Address: in.Address, Place: in.Place, Active: in.Active, Series: in.Series,
			ID: r.ID,
		}); err != nil {
			return uuid.Nil, fmt.Errorf("sửa pháp nhân xuất hóa đơn: %w", err)
		}
		return uuid.Nil, nil
	}
	enc, kid := r.CredentialEnc, r.CredentialKeyID.String
	if in.Password != "" {
		if enc, kid, err = s.seal(in.Password, tenantID, r.ID); err != nil {
			return uuid.Nil, err
		}
	}
	if len(enc) == 0 { // đổi hãng hay tên đăng nhập của pháp nhân chưa từng có mật khẩu
		return uuid.Nil, &SettingOutOfRangeError{Field: "password"}
	}
	if err := q.UpdateEntityAccount(ctx, store.UpdateEntityAccountParams{
		Name: in.Name, TaxCode: in.TaxCode, Address: in.Address, Place: in.Place, Active: in.Active, Series: in.Series,
		Provider: in.Provider, Username: in.Username, CredentialEnc: enc,
		CredentialKeyID: pgtype.Text{String: kid, Valid: true}, ID: r.ID,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("sửa tài khoản hãng của pháp nhân: %w", err)
	}
	return r.ID, nil
}

// insertEntity thêm pháp nhân đầu tiên của shop (mật khẩu bắt buộc); shop đã có pháp nhân → ErrVersionConflict.
func (s *Service) insertEntity(ctx context.Context, q *store.Queries, tenantID uuid.UUID, in EntityInput) (uuid.UUID, error) {
	if in.Password == "" {
		return uuid.Nil, &SettingOutOfRangeError{Field: "password"}
	}
	id, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, fmt.Errorf("sinh mã pháp nhân: %w", err)
	}
	enc, kid, err := s.seal(in.Password, tenantID, id)
	if err != nil {
		return uuid.Nil, err
	}
	_, err = q.InsertEntity(ctx, store.InsertEntityParams{
		ID: id, TenantID: tenantID, Name: in.Name, TaxCode: in.TaxCode, Address: in.Address, Place: in.Place,
		Active: in.Active, Provider: in.Provider, Username: in.Username, CredentialEnc: enc,
		CredentialKeyID: pgtype.Text{String: kid, Valid: true}, Series: in.Series,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrVersionConflict
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("thêm pháp nhân xuất hóa đơn: %w", err)
	}
	return id, nil
}

// CheckEntity xếp lệnh kiểm kết nối lại cho pháp nhân của tenantID (không đổi trạng thái: pháp nhân active vẫn xuất hóa
// đơn trong lúc kiểm); trả mã pháp nhân và mã việc. Chưa có pháp nhân, hoặc chưa có mật khẩu → ErrEntityMissing.
func (s *Service) CheckEntity(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (entityID, jobID uuid.UUID, err error) {
	r, err := store.New(tx).LockEntity(ctx)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && len(r.CredentialEnc) == 0) {
		return uuid.Nil, uuid.Nil, ErrEntityMissing
	}
	if err != nil {
		return uuid.Nil, uuid.Nil, fmt.Errorf("khóa pháp nhân xuất hóa đơn: %w", err)
	}
	jobID, err = s.enqueueCheck(ctx, tx, tenantID, r.ID)
	return r.ID, jobID, err
}

// Providers trả các hãng bật ở máy chủ này.
func (s *Service) Providers() []ProviderInfo { return s.d.Providers.List() }

// seal niêm mật khẩu bằng khóa đầu của FIELD_ENC_KEYS, AAD gắn tenant, bảng, cột, mã dòng.
func (s *Service) seal(password logging.Secret, tenantID, rowID uuid.UUID) ([]byte, string, error) {
	if s.d.Keys == nil {
		return nil, "", ErrKeysMissing
	}
	plain := []byte(password)
	ct, kid, err := s.d.Keys.Seal(plain, credentialAAD(tenantID, rowID))
	clear(plain)
	if err != nil {
		return nil, "", fmt.Errorf("niêm mật khẩu hãng: %w", err)
	}
	return ct, kid, nil
}

// open mở mật khẩu của dòng r.
func (s *Service) open(r store.GetEntityRow) (logging.Secret, error) {
	if s.d.Keys == nil {
		return "", ErrKeysMissing
	}
	plain, err := s.d.Keys.Open(r.CredentialEnc, r.CredentialKeyID.String, credentialAAD(r.TenantID, r.ID))
	if err != nil {
		return "", fmt.Errorf("mở mật khẩu hãng: %w", err)
	}
	defer clear(plain)
	return logging.Secret(plain), nil
}

func credentialAAD(tenantID, rowID uuid.UUID) fieldcrypt.AAD {
	return fieldcrypt.AAD{TenantID: tenantID, Table: entitiesTable, Column: credentialColumn, RowID: rowID}
}

func entityOf(r store.GetEntityRow) Entity {
	e := Entity{
		ID: r.ID, Kind: r.Kind, Name: r.Name, TaxCode: r.TaxCode, Address: r.Address, Place: r.Place, Active: r.Active,
		Provider: r.Provider, Username: r.Username, Series: r.Series, Status: r.Status,
		HasCredentials: len(r.CredentialEnc) > 0, Version: r.Version,
	}
	if r.LastCheckAt != nil {
		t := r.LastCheckAt.UTC()
		e.LastCheckAt = &t
	}
	return e
}
