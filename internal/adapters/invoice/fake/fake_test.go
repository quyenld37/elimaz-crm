package fake_test

import (
	"bytes"
	"errors"
	"slices"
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
			got, err := p.Issue(t.Context(), accA, doc("DH20"+string(rune('0'+i)), 100_000))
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

// Từng ca của invoice.fake_mode: loại lỗi trả về và có ghi chứng từ hay không.
func TestFake_Modes(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	p := fake.New(s.App)
	acc := invoice.Account{TenantID: tenant}
	known := func(err error) bool { return errors.Is(err, invoice.ErrRejected) || errors.Is(err, invoice.ErrNotSent) }

	// Chưa đặt cài đặt: như ok.
	if err := p.Check(t.Context(), acc); err != nil {
		t.Fatalf("chưa đặt ca: %v", err)
	}

	setMode(t, s, tenant, fake.ModeAuthFailed)
	if err := p.Check(t.Context(), acc); !errors.Is(err, invoice.ErrAuthFailed) || !errors.Is(err, invoice.ErrRejected) {
		t.Errorf("auth_failed, Check: %v", err)
	}
	if _, err := p.Issue(t.Context(), acc, doc("DH1", 1000)); !errors.Is(err, invoice.ErrAuthFailed) {
		t.Errorf("auth_failed, Issue: %v", err)
	}

	setMode(t, s, tenant, fake.ModeReject)
	if err := p.Check(t.Context(), acc); err != nil {
		t.Errorf("reject, Check phải qua: %v", err)
	}
	_, err := p.Issue(t.Context(), acc, doc("DH1", 1000))
	var rejected *invoice.RejectedError
	if !errors.As(err, &rejected) || rejected.Code == "" || rejected.Text == "" || errors.Is(err, invoice.ErrAuthFailed) {
		t.Errorf("reject, Issue: %v", err)
	}

	setMode(t, s, tenant, fake.ModeFailBeforeSend)
	if err := p.Check(t.Context(), acc); !errors.Is(err, invoice.ErrNotSent) {
		t.Errorf("fail_before_send, Check: %v", err)
	}
	if _, err := p.Issue(t.Context(), acc, doc("DH1", 1000)); !errors.Is(err, invoice.ErrNotSent) {
		t.Errorf("fail_before_send, Issue: %v", err)
	}
	if n := rows(t, s, tenant); n != 0 {
		t.Fatalf("ba ca lỗi trước khi gửi đã ghi %d chứng từ", n)
	}
	if _, found, err := p.Lookup(t.Context(), acc, "DH1"); found || !errors.Is(err, invoice.ErrNotSent) {
		t.Errorf("fail_before_send, Lookup: %v %v", found, err)
	}

	// Quá giờ sau khi gửi: lỗi không rõ, nhưng chứng từ đã có; hỏi lại thấy, gửi lại ra đúng số đó.
	setMode(t, s, tenant, fake.ModeTimeoutAfterSend)
	if _, err := p.Issue(t.Context(), acc, doc("DH1", 1000)); !errors.Is(err, fake.ErrTimeout) || known(err) {
		t.Fatalf("timeout_after_send, Issue: %v", err)
	}
	sent, found, err := p.Lookup(t.Context(), acc, "DH1")
	if err != nil || !found || sent.Number != "00000001" || sent.TaxAuthCode == "" {
		t.Fatalf("timeout_after_send, Lookup: %+v %v %v", sent, found, err)
	}
	setMode(t, s, tenant, fake.ModeOK)
	if got, err := p.Issue(t.Context(), acc, doc("DH1", 1000)); err != nil || got != sent {
		t.Errorf("gửi lại sau quá giờ: %+v %v, muốn %+v", got, err, sent)
	}

	// Chưa có mã cơ quan thuế: phát hành xong, mã rỗng; hỏi lại khi còn ca này vẫn rỗng; đổi ca rồi hỏi lại thì có mã.
	setMode(t, s, tenant, fake.ModeNoTaxCode)
	pending, err := p.Issue(t.Context(), acc, doc("DH2", 2000))
	if err != nil || pending.Number != "00000002" || pending.TaxAuthCode != "" {
		t.Fatalf("no_tax_code, Issue: %+v %v", pending, err)
	}
	if got, found, err := p.Lookup(t.Context(), acc, "DH2"); err != nil || !found || got.TaxAuthCode != "" {
		t.Errorf("no_tax_code, Lookup: %+v %v %v", got, found, err)
	}
	setMode(t, s, tenant, fake.ModeOK)
	if got, found, err := p.Lookup(t.Context(), acc, "DH2"); err != nil || !found || got.TaxAuthCode == "" || got.Number != pending.Number {
		t.Errorf("hỏi lại sau khi có mã: %+v %v %v", got, found, err)
	}

	// Ca lạ: lỗi không rõ, không ghi gì.
	setMode(t, s, tenant, "het-giay")
	if err := p.Check(t.Context(), acc); err == nil || known(err) {
		t.Errorf("ca lạ, Check: %v", err)
	}
	if _, err := p.Issue(t.Context(), acc, doc("DH3", 3000)); err == nil || known(err) {
		t.Errorf("ca lạ, Issue: %v", err)
	}
	if n := rows(t, s, tenant); n != 2 {
		t.Errorf("số chứng từ cuối = %d, muốn 2", n)
	}
}
