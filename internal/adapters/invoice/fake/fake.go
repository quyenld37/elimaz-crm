// Package fake là hãng hóa đơn điện tử giả chạy trong tiến trình (plan hoa-don-dien-tu-may-chu, PR HD-1): giữ chứng từ ở
// bảng invoice.fake_documents để api và worker thấy chung và Lookup trả lời được. Issue không ra hóa đơn thứ hai cho
// cùng mã tham chiếu; số hóa đơn tăng dần theo tenant. Ca lỗi bật bằng cài đặt invoice.fake_mode (platform.settings).
//
// Khi nào không dùng: production (internal/adapters/invoice.FakeOn chặn, config báo lỗi khi đặt INVOICE_FAKE).
package fake

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/settings"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

const (
	// Key là khóa hãng giả, lưu ở invoice.entities.provider.
	Key = "fake"
	// Name là tên hãng giả trên màn.
	Name = "Hãng thử"
	// ModeKey là khóa cài đặt ca lỗi trong platform.settings: {"mode": "<ca>"}. Chưa đặt là ModeOK.
	ModeKey = "invoice.fake_mode"
)

// Các ca của invoice.fake_mode.
const (
	ModeOK               = "ok"                 // mọi lời gọi thành công
	ModeAuthFailed       = "auth_failed"        // hãng không nhận tài khoản
	ModeReject           = "reject"             // Issue bị hãng từ chối, không ghi chứng từ
	ModeFailBeforeSend   = "fail_before_send"   // chắc chắn chưa gửi (invoice.ErrNotSent)
	ModeTimeoutAfterSend = "timeout_after_send" // Issue đã ghi chứng từ nhưng trả lỗi không rõ
	ModeNoTaxCode        = "no_tax_code"        // phát hành xong chưa có mã cơ quan thuế
)

// Mode là giá trị của cài đặt ModeKey.
type Mode struct {
	Mode string `json:"mode"`
}

// SetMode đặt ca của hãng giả cho tenant của tx (test, kịch bản chạy thử); mode lạ vẫn ghi, mọi lời gọi sau đó trả lỗi.
func SetMode(ctx context.Context, tx pgx.Tx, mode string) error {
	_, version, err := settings.Get(ctx, tx, ModeKey, Mode{Mode: ModeOK})
	if err == nil {
		err = settings.Put(ctx, tx, ModeKey, version, Mode{Mode: mode}, "")
	}
	if err != nil {
		return fmt.Errorf("đặt invoice.fake_mode: %w", err)
	}
	return nil
}

// ErrTimeout là lỗi "không rõ" của ca ModeTimeoutAfterSend (không phải ErrRejected hay ErrNotSent).
var ErrTimeout = errors.New("hãng giả: quá giờ sau khi gửi")

// errUnknownMode: invoice.fake_mode mang giá trị lạ.
var errUnknownMode = errors.New("hãng giả: invoice.fake_mode lạ")

// errNoDocument: File được hỏi chứng từ hãng giả chưa có.
var errNoDocument = errors.New("hãng giả: không có chứng từ")

// Provider là hãng giả; thỏa invoice.Provider.
type Provider struct {
	db  *db.DB
	now func() time.Time
}

// New dựng hãng giả trên d (role crm_app; mỗi lời gọi một transaction trong ngữ cảnh tenant của tài khoản).
func New(d *db.DB) *Provider { return &Provider{db: d, now: time.Now} }

// Named trả hãng giả kèm khóa và tên để nối vào invoice.NewRegistry.
func (p *Provider) Named() invoice.Named {
	return invoice.Named{ProviderInfo: invoice.ProviderInfo{Key: Key, Name: Name}, Provider: p}
}

// Check thử tài khoản theo ca đang bật: ModeAuthFailed → invoice.ErrAuthFailed; ModeFailBeforeSend → invoice.ErrNotSent; ca khác nhận tài khoản.
func (p *Provider) Check(ctx context.Context, a invoice.Account) error {
	return p.in(ctx, a.TenantID, func(pgx.Tx, string) error { return nil })
}

// Issue ghi chứng từ d (cùng d.Ref trả bản cũ) và trả số, mã cơ quan thuế. ModeReject → *invoice.RejectedError, không
// ghi; ModeTimeoutAfterSend → ghi xong trả ErrTimeout; ModeNoTaxCode → TaxAuthCode rỗng.
func (p *Provider) Issue(ctx context.Context, a invoice.Account, d invoice.Document) (invoice.Issued, error) {
	var doc invoice.FakeDocument
	var timeout bool
	err := p.in(ctx, a.TenantID, func(tx pgx.Tx, mode string) (err error) {
		if mode == ModeReject {
			return &invoice.RejectedError{Code: "fake_reject", Text: "Hãng thử từ chối hóa đơn này"}
		}
		code := taxAuthCode(d.Ref)
		if mode == ModeNoTaxCode {
			code = ""
		}
		timeout = mode == ModeTimeoutAfterSend // RetryTx có thể chạy lại: gán lại mỗi lần
		doc, err = invoice.PutFakeDocument(ctx, tx, a.TenantID, d, code, p.now())
		return err //nolint:wrapcheck // invoice đã bọc
	})
	switch {
	case err != nil:
		return invoice.Issued{}, err
	case timeout:
		return invoice.Issued{}, ErrTimeout
	}
	return doc.Issued(), nil
}

// Lookup trả chứng từ theo mã tham chiếu; false khi hãng giả chưa có. Chứng từ chưa có mã cơ quan thuế được cấp mã ở lần
// hỏi đầu tiên mà ca không còn là ModeNoTaxCode.
func (p *Provider) Lookup(ctx context.Context, a invoice.Account, ref string) (invoice.Issued, bool, error) {
	var doc invoice.FakeDocument
	var found bool
	err := p.in(ctx, a.TenantID, func(tx pgx.Tx, mode string) (err error) {
		if mode != ModeNoTaxCode {
			if err := invoice.SetFakeTaxAuthCode(ctx, tx, ref, taxAuthCode(ref)); err != nil {
				return err //nolint:wrapcheck // invoice đã bọc
			}
		}
		doc, found, err = invoice.FindFakeDocument(ctx, tx, ref)
		return err //nolint:wrapcheck // invoice đã bọc
	})
	if err != nil || !found {
		return invoice.Issued{}, false, err
	}
	return doc.Issued(), true, nil
}

// File trả tệp PDF một trang của chứng từ ref.
func (p *Provider) File(ctx context.Context, a invoice.Account, ref string) (string, []byte, error) {
	var found bool
	err := p.in(ctx, a.TenantID, func(tx pgx.Tx, _ string) (err error) {
		_, found, err = invoice.FindFakeDocument(ctx, tx, ref)
		return err //nolint:wrapcheck // invoice đã bọc
	})
	switch {
	case err != nil:
		return "", nil, err
	case !found:
		return "", nil, fmt.Errorf("%w: %s", errNoDocument, ref)
	}
	return ref + ".pdf", []byte(onePagePDF), nil
}

// in chạy fn trong một transaction của tenant sau khi đọc ca đang bật: ModeAuthFailed, ModeFailBeforeSend và ca lạ trả
// lỗi ngay, không gọi fn.
func (p *Provider) in(ctx context.Context, tenantID uuid.UUID, fn func(tx pgx.Tx, mode string) error) error {
	err := tenancy.WithTenant(ctx, p.db, tenantID, func(tx pgx.Tx) error {
		m, _, err := settings.Get(ctx, tx, ModeKey, Mode{Mode: ModeOK})
		if err != nil {
			return fmt.Errorf("đọc invoice.fake_mode: %w", err)
		}
		switch m.Mode {
		case ModeAuthFailed:
			return &invoice.RejectedError{Code: invoice.CodeAuthFailed, Text: "Hãng thử không nhận tài khoản này"}
		case ModeFailBeforeSend:
			return invoice.ErrNotSent
		case ModeOK, ModeReject, ModeTimeoutAfterSend, ModeNoTaxCode:
			return fn(tx, m.Mode)
		}
		return fmt.Errorf("%w: %q", errUnknownMode, m.Mode)
	})
	if err != nil {
		return fmt.Errorf("hãng giả: %w", err)
	}
	return nil
}

// taxAuthCode là mã cơ quan thuế giả của chứng từ ref.
func taxAuthCode(ref string) string { return "FAKE-" + ref }

// onePagePDF là tệp PDF một trang trắng, nhỏ nhất mà trình đọc mở được.
const onePagePDF = "%PDF-1.4\n" +
	"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
	"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
	"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" +
	"trailer<</Root 1 0 R>>\n%%EOF\n"
