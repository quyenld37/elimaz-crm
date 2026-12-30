package fake_test

import (
	"bytes"
	"errors"
	"slices"
	"strconv"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/testkit"
)

func doc(ref string, total int64) invoice.Document {
	return invoice.Document{
		Ref: ref, Kind: invoice.KindSale, Total: total,
		Lines: []invoice.DocumentLine{{Name: "Áo sơ mi", Unit: "Chiếc", Qty: 1, UnitPrice: total, Amount: total}},
	}
}

func setMode(t *testing.T, s *testkit.Staff, tenant uuid.UUID, mode string) {
	t.Helper()
	s.Exec(t, tenant, func(tx pgx.Tx) error { return fake.SetMode(t.Context(), tx, mode) })
}

func rows(t *testing.T, s *testkit.Staff, tenant uuid.UUID) int {
	t.Helper()
	return s.CountIn(t, tenant, `SELECT count(*) FROM invoice.fake_documents`)
}

// Cùng mã tham chiếu gửi lại (kể cả nội dung khác) trả đúng hóa đơn cũ, không ra dòng thứ hai; số tăng dần theo tenant,
// kể cả khi nhiều lệnh phát hành chạy song song; Lookup tìm đúng theo mã tham chiếu.
func TestFake_IssueIdempotentByRef(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	p := fake.New(s.App)
	accA, accB := invoice.Account{TenantID: a}, invoice.Account{TenantID: b}

	first, err := p.Issue(t.Context(), accA, doc("DH1001", 350_000))
	if err != nil || first.Number != "00000001" || first.TaxAuthCode == "" || first.IssuedAt.IsZero() {
		t.Fatalf("phát hành lần đầu: %+v %v", first, err)
	}
	again, err := p.Issue(t.Context(), accA, doc("DH1001", 999_000))
	if err != nil || again != first {
		t.Fatalf("gửi lại cùng mã tham chiếu: %+v %v, muốn %+v", again, err, first)
	}
	if n := rows(t, s, a); n != 1 {
		t.Fatalf("số chứng từ sau khi gửi lại = %d, muốn 1", n)
	}
	if n := s.CountIn(t, a, `SELECT count(*) FROM invoice.fake_documents WHERE ref = 'DH1001' AND payload->>'total' = '350000'`); n != 1 {
		t.Errorf("gửi lại đã đè nội dung chứng từ cũ")
	}
	adjust := doc("DH1001-DC1", -50_000)
	adjust.Kind, adjust.OriginRef = invoice.KindAdjust, "DH1001"
	if got, err := p.Issue(t.Context(), accA, adjust); err != nil || got.Number != "00000002" {
		t.Fatalf("điều chỉnh: %+v %v", got, err)
	}

	// Tám lệnh song song: tám số khác nhau, liền nhau.
	const parallel = 8
	numbers := make([]string, parallel)
	errs := make([]error, parallel)
	var wg sync.WaitGroup
	for i := range parallel {
		wg.Go(func() {
			got, err := p.Issue(t.Context(), accA, doc("DH20"+strconv.Itoa(i), 100_000))
			numbers[i], errs[i] = got.Number, err
		})
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatalf("phát hành song song: %v", err)
	}
	slices.Sort(numbers)
	want := []string{"00000003", "00000004", "00000005", "00000006", "00000007", "00000008", "00000009", "00000010"}
	if !slices.Equal(numbers, want) {
		t.Fatalf("số hóa đơn song song = %v, muốn %v", numbers, want)
	}

	// Tenant khác đánh số riêng, không thấy chứng từ của A.
	if got, err := p.Issue(t.Context(), accB, doc("DH1001", 10_000)); err != nil || got.Number != "00000001" {
		t.Fatalf("tenant B: %+v %v", got, err)
	}
	if got, found, err := p.Lookup(t.Context(), accA, "DH1001"); err != nil || !found || got != first {
		t.Errorf("Lookup DH1001: %+v %v %v", got, found, err)
	}
	if _, found, err := p.Lookup(t.Context(), accB, "DH1001-DC1"); err != nil || found {
		t.Errorf("tenant B thấy chứng từ của A: %v %v", found, err)
	}
	name, body, err := p.File(t.Context(), accA, "DH1001")
	if err != nil || name != "DH1001.pdf" || !bytes.HasPrefix(body, []byte("%PDF-")) {
		t.Errorf("File: %q %d byte %v", name, len(body), err)
	}
	if _, _, err := p.File(t.Context(), accA, "KHONG-CO"); err == nil {
		t.Error("File của chứng từ không có phải lỗi")
	}
}

// modeEnv: một tenant và hãng giả trên database thử, để thử lần lượt từng ca của invoice.fake_mode.
type modeEnv struct {
	t      *testing.T
	s      *testkit.Staff
	tenant uuid.UUID
	p      *fake.Provider
	acc    invoice.Account
}

func (e *modeEnv) set(mode string) { e.t.Helper(); setMode(e.t, e.s, e.tenant, mode) }

func (e *modeEnv) issue(ref string, total int64) (invoice.Issued, error) {
	return e.p.Issue(e.t.Context(), e.acc, doc(ref, total)) //nolint:wrapcheck // test
}

func (e *modeEnv) lookup(ref string) (invoice.Issued, bool, error) {
	return e.p.Lookup(e.t.Context(), e.acc, ref) //nolint:wrapcheck // test
}

// knownErr: lỗi thuộc loại hãng từ chối hoặc chắc chắn chưa gửi (không phải "không rõ").
func knownErr(err error) bool {
	return errors.Is(err, invoice.ErrRejected) || errors.Is(err, invoice.ErrNotSent)
}

// Từng ca của invoice.fake_mode: loại lỗi trả về và có ghi chứng từ hay không.
func TestFake_Modes(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	e := &modeEnv{t: t, s: s, tenant: tenant, p: fake.New(s.App), acc: invoice.Account{TenantID: tenant}}
	// Chưa đặt cài đặt: như ok.
	if err := e.p.Check(t.Context(), e.acc); err != nil {
		t.Fatalf("chưa đặt ca: %v", err)
	}
	e.authFailedAndReject()
	e.failBeforeSend()
	e.timeoutAfterSend()
	e.noTaxCode()
	e.unknownMode()
}

// authFailedAndReject: hãng không nhận tài khoản (Check, Issue đều ErrAuthFailed); hãng từ chối hóa đơn (Check qua, Issue
// trả *RejectedError không phải auth_failed).
func (e *modeEnv) authFailedAndReject() {
	e.t.Helper()
	e.set(fake.ModeAuthFailed)
	if err := e.p.Check(e.t.Context(), e.acc); !errors.Is(err, invoice.ErrAuthFailed) || !errors.Is(err, invoice.ErrRejected) {
		e.t.Errorf("auth_failed, Check: %v", err)
	}
	if _, err := e.issue("DH1", 1000); !errors.Is(err, invoice.ErrAuthFailed) {
		e.t.Errorf("auth_failed, Issue: %v", err)
	}
	e.set(fake.ModeReject)
	if err := e.p.Check(e.t.Context(), e.acc); err != nil {
		e.t.Errorf("reject, Check phải qua: %v", err)
	}
	_, err := e.issue("DH1", 1000)
	var rejected *invoice.RejectedError
	if !errors.As(err, &rejected) || rejected.Code == "" || rejected.Text == "" || errors.Is(err, invoice.ErrAuthFailed) {
		e.t.Errorf("reject, Issue: %v", err)
	}
}

// failBeforeSend: chắc chắn chưa gửi ở mọi lời gọi; tới đây chưa ca nào ghi chứng từ.
func (e *modeEnv) failBeforeSend() {
	e.t.Helper()
	e.set(fake.ModeFailBeforeSend)
	if err := e.p.Check(e.t.Context(), e.acc); !errors.Is(err, invoice.ErrNotSent) {
		e.t.Errorf("fail_before_send, Check: %v", err)
	}
	if _, err := e.issue("DH1", 1000); !errors.Is(err, invoice.ErrNotSent) {
		e.t.Errorf("fail_before_send, Issue: %v", err)
	}
	if n := rows(e.t, e.s, e.tenant); n != 0 {
		e.t.Fatalf("ba ca lỗi trước khi gửi đã ghi %d chứng từ", n)
	}
	if _, found, err := e.lookup("DH1"); found || !errors.Is(err, invoice.ErrNotSent) {
		e.t.Errorf("fail_before_send, Lookup: %v %v", found, err)
	}
}

// timeoutAfterSend: quá giờ sau khi gửi là lỗi không rõ, nhưng chứng từ đã có; hỏi lại thấy, gửi lại ra đúng số đó.
func (e *modeEnv) timeoutAfterSend() {
	e.t.Helper()
	e.set(fake.ModeTimeoutAfterSend)
	if _, err := e.issue("DH1", 1000); !errors.Is(err, fake.ErrTimeout) || knownErr(err) {
		e.t.Fatalf("timeout_after_send, Issue: %v", err)
	}
	sent, found, err := e.lookup("DH1")
	if err != nil || !found || sent.Number != "00000001" || sent.TaxAuthCode == "" {
		e.t.Fatalf("timeout_after_send, Lookup: %+v %v %v", sent, found, err)
	}
	e.set(fake.ModeOK)
	if got, err := e.issue("DH1", 1000); err != nil || got != sent {
		e.t.Errorf("gửi lại sau quá giờ: %+v %v, muốn %+v", got, err, sent)
	}
}

// noTaxCode: phát hành xong, mã cơ quan thuế rỗng; hỏi lại khi còn ca này vẫn rỗng; đổi ca rồi hỏi lại thì có mã.
func (e *modeEnv) noTaxCode() {
	e.t.Helper()
	e.set(fake.ModeNoTaxCode)
	pending, err := e.issue("DH2", 2000)
	if err != nil || pending.Number != "00000002" || pending.TaxAuthCode != "" {
		e.t.Fatalf("no_tax_code, Issue: %+v %v", pending, err)
	}
	if got, found, err := e.lookup("DH2"); err != nil || !found || got.TaxAuthCode != "" {
		e.t.Errorf("no_tax_code, Lookup: %+v %v %v", got, found, err)
	}
	e.set(fake.ModeOK)
	if got, found, err := e.lookup("DH2"); err != nil || !found || got.TaxAuthCode == "" || got.Number != pending.Number {
		e.t.Errorf("hỏi lại sau khi có mã: %+v %v %v", got, found, err)
	}
}

// unknownMode: ca lạ là lỗi không rõ, không ghi gì; sổ cuối cùng có đúng hai chứng từ (DH1, DH2).
func (e *modeEnv) unknownMode() {
	e.t.Helper()
	e.set("het-giay")
	if err := e.p.Check(e.t.Context(), e.acc); err == nil || knownErr(err) {
		e.t.Errorf("ca lạ, Check: %v", err)
	}
	if _, err := e.issue("DH3", 3000); err == nil || knownErr(err) {
		e.t.Errorf("ca lạ, Issue: %v", err)
	}
	if n := rows(e.t, e.s, e.tenant); n != 2 {
		e.t.Errorf("số chứng từ cuối = %d, muốn 2", n)
	}
}
