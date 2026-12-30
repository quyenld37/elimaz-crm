package invoice_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	entUser     = "elimaz-thu"
	entPassword = "mat-khau-cua-hang"
)

// hookProvider là hãng giả có chỗ cắm: before (nếu đặt) chạy một lần ngay trước lần Check kế tiếp, khi lệnh kiểm đã đọc
// pháp nhân xong (để đổi tài khoản giữa lúc kiểm và lúc ghi kết quả). seen ghi tài khoản lệnh kiểm mang tới hãng.
type hookProvider struct {
	*fake.Provider
	mu     sync.Mutex
	before func()
	seen   []invoice.Account
}

func (h *hookProvider) Check(ctx context.Context, a invoice.Account) error {
	h.mu.Lock()
	f := h.before
	h.before = nil
	h.seen = append(h.seen, a)
	h.mu.Unlock()
	if f != nil {
		f()
	}
	return h.Provider.Check(ctx, a) //nolint:wrapcheck // chuyển thẳng của hãng giả
}

func (h *hookProvider) last() invoice.Account {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.seen) == 0 {
		return invoice.Account{}
	}
	return h.seen[len(h.seen)-1]
}

func (h *hookProvider) calls() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.seen)
}

// entEnv: database thử, hai tenant, Service với hãng giả (có chỗ cắm) và khóa mã hóa k1, worker chạy lệnh của module.
type entEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	a, b   uuid.UUID
	hook   *hookProvider
	svc    *invoice.Service
	worker *queue.Worker
}

func newEntEnv(t *testing.T) *entEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	e := &entEnv{t: t, staff: s, a: s.Tenant(t, "A"), b: s.Tenant(t, "B"), hook: &hookProvider{Provider: fake.New(s.App)}}
	m := invoice.New(invoice.Deps{DB: s.App, Keys: testKeys(t), Providers: mustRegistry(t, e.hook)})
	e.svc = m.Service
	e.worker = queue.NewWorker(s.App, nil, queue.WorkerOptions{
		WorkerID: "test/" + uuid.NewString(), Commands: commands.NewRunner(s.App, m.CommandHandlers()),
	})
	return e
}

// testKeys là bộ khóa mã hóa thử k1.
func testKeys(t *testing.T) *fieldcrypt.Keyring {
	t.Helper()
	keys, err := fieldcrypt.ParseKeyring(logging.Secret("k1:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))))
	if err != nil {
		t.Fatal(err)
	}
	return keys
}

func entInput(password string) invoice.EntityInput {
	return invoice.EntityInput{
		Name: "Hộ kinh doanh ELIMAZ", TaxCode: "8123456789", Address: "12 Hàng Bài, Hà Nội", Place: "Kho Hà Nội", Active: true,
		Provider: fake.Key, Username: entUser, Password: logging.Secret(password), Series: "2C26MAA",
	}
}

// save lưu pháp nhân của tenant bằng crm_app (RLS thật).
func (e *entEnv) save(tenant uuid.UUID, version int64, in invoice.EntityInput) (invoice.Entity, error) {
	var out invoice.Entity
	err := tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, func(tx pgx.Tx) (err error) {
		out, err = e.svc.SaveEntity(e.t.Context(), tx, tenant, version, in)
		return err //nolint:wrapcheck // test
	})
	if err != nil {
		return out, fmt.Errorf("lưu pháp nhân: %w", err)
	}
	return out, nil
}

func (e *entEnv) mustSave(tenant uuid.UUID, version int64, in invoice.EntityInput) invoice.Entity {
	e.t.Helper()
	out, err := e.save(tenant, version, in)
	if err != nil {
		e.t.Fatalf("SaveEntity version %d: %v", version, err)
	}
	return out
}

func (e *entEnv) get(tenant uuid.UUID) (invoice.Entity, error) {
	var out invoice.Entity
	err := tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, func(tx pgx.Tx) (err error) {
		out, err = invoice.GetEntity(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	if err != nil {
		return out, fmt.Errorf("đọc pháp nhân: %w", err)
	}
	return out, nil
}

func (e *entEnv) mustGet(tenant uuid.UUID) invoice.Entity {
	e.t.Helper()
	out, err := e.get(tenant)
	if err != nil {
		e.t.Fatalf("GetEntity: %v", err)
	}
	return out
}

func (e *entEnv) check(tenant uuid.UUID) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, func(tx pgx.Tx) error { //nolint:wrapcheck // test
		_, _, err := e.svc.CheckEntity(e.t.Context(), tx, tenant)
		return err //nolint:wrapcheck // test
	})
}

func (e *entEnv) mode(tenant uuid.UUID, mode string) {
	e.t.Helper()
	e.staff.Exec(e.t, tenant, func(tx pgx.Tx) error { return fake.SetMode(e.t.Context(), tx, mode) })
}

func (e *entEnv) drain() {
	e.t.Helper()
	testkit.DrainDue(e.t, e.staff.Owner, e.worker)
}

// jobs đếm lệnh kiểm của tenant theo trạng thái ("" là mọi trạng thái).
func (e *entEnv) jobs(tenant uuid.UUID, status string) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND ($2 = '' OR status = $2)`,
		invoice.CheckKindName, status)
}

// Thêm pháp nhân: checking, có mật khẩu, một lệnh kiểm; lệnh chạy xong → active, có giờ kiểm; lệnh mang đúng tài khoản đã
// mở tới hãng. Sửa thông tin không chạm tài khoản: giữ active, không thêm lệnh. Đổi tên đăng nhập: kiểm lại, giữ mật khẩu
// cũ. Bấm kiểm lại: thêm một lệnh, vẫn active. Đầu vào sai: đúng loại lỗi, không đổi gì.
func TestEntity_SaveAndCheck(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	e.stepCreateAndCheck()
	renamed := e.stepEditAndRename()
	e.stepCheckAgain()
	e.stepBadInput(renamed)
}

// stepCreateAndCheck: thêm pháp nhân của A (version 1, checking), lệnh kiểm chạy xong → active (version 2).
func (e *entEnv) stepCreateAndCheck() {
	e.t.Helper()
	created := e.mustSave(e.a, 0, entInput(entPassword))
	if created.Status != invoice.EntityChecking || !created.HasCredentials || created.Version != 1 || created.LastCheckAt != nil ||
		created.Kind != invoice.KindHousehold || created.Username != entUser || created.Series != "2C26MAA" || !created.Active {
		e.t.Fatalf("vừa thêm: %+v", created)
	}
	if n := e.jobs(e.a, ""); n != 1 {
		e.t.Fatalf("lệnh kiểm sau khi thêm = %d, muốn 1", n)
	}
	e.drain()
	active := e.mustGet(e.a)
	if active.Status != invoice.EntityActive || active.LastCheckAt == nil || active.Version != 2 || active.ID != created.ID {
		e.t.Fatalf("sau kiểm: %+v", active)
	}
	if acc := e.hook.last(); acc.TenantID != e.a || acc.EntityID != created.ID || acc.Username != entUser ||
		acc.Password != entPassword || acc.TaxCode != "8123456789" || acc.Series != "2C26MAA" {
		e.t.Fatalf("tài khoản lệnh kiểm mang tới hãng sai (tenant %s, pháp nhân %s)", acc.TenantID, acc.EntityID)
	}
}

// stepEditAndRename: từ version 2, sửa thông tin (version 3, không kiểm lại) rồi đổi tên đăng nhập (version 4, kiểm lại
// xong là 5); trả đầu vào của lần lưu cuối.
func (e *entEnv) stepEditAndRename() invoice.EntityInput {
	e.t.Helper()
	// Sửa tên, địa điểm, tắt Hoạt động, không gõ mật khẩu: giữ trạng thái, giữ mật khẩu, không kiểm lại.
	edit := entInput("")
	edit.Name, edit.Place, edit.Active = "Hộ kinh doanh ELIMAZ 2", "", false
	edited := e.mustSave(e.a, 2, edit)
	if edited.Status != invoice.EntityActive || edited.Name != edit.Name || edited.Place != "" || edited.Active ||
		!edited.HasCredentials || edited.Version != 3 {
		e.t.Fatalf("sau sửa thông tin: %+v", edited)
	}
	if n := e.jobs(e.a, ""); n != 1 {
		e.t.Fatalf("sửa thông tin không được xếp lệnh kiểm: %d lệnh", n)
	}
	// Đổi tên đăng nhập, không gõ mật khẩu: giữ mật khẩu cũ, kiểm lại với tên mới.
	rename := edit
	rename.Username = "elimaz-moi"
	if got := e.mustSave(e.a, 3, rename); got.Status != invoice.EntityChecking || got.Version != 4 {
		e.t.Fatalf("sau đổi tên đăng nhập: %+v", got)
	}
	e.drain()
	if acc := e.hook.last(); acc.Username != "elimaz-moi" || acc.Password != entPassword {
		e.t.Fatalf("lệnh kiểm sau đổi tên đăng nhập mang tài khoản sai")
	}
	return rename
}

// stepCheckAgain: kiểm tra kết nối lại không đổi trạng thái lúc xếp lệnh, lệnh xong vẫn active (version 6, ba lệnh done).
func (e *entEnv) stepCheckAgain() {
	e.t.Helper()
	if err := e.check(e.a); err != nil {
		e.t.Fatal(err)
	}
	if got := e.mustGet(e.a); got.Status != invoice.EntityActive {
		e.t.Fatalf("xếp lệnh kiểm lại đã đổi trạng thái: %+v", got)
	}
	e.drain()
	if got := e.mustGet(e.a); got.Status != invoice.EntityActive || e.jobs(e.a, "done") != 3 {
		e.t.Fatalf("sau kiểm lại: %+v, lệnh done %d", got, e.jobs(e.a, "done"))
	}
}

// stepBadInput: đầu vào sai (sửa từ base ở version 6, thêm mới ở tenant B) trả đúng loại lỗi, không đổi gì.
func (e *entEnv) stepBadInput(base invoice.EntityInput) {
	e.t.Helper()
	for name, c := range map[string]struct {
		edit func(*invoice.EntityInput)
		want error
	}{
		"mã số thuế":       {func(in *invoice.EntityInput) { in.TaxCode = "81234" }, invoice.ErrTaxCodeInvalid},
		"ký hiệu":          {func(in *invoice.EntityInput) { in.Series = "2C26-MAA" }, invoice.ErrSeriesInvalid},
		"hãng không bật":   {func(in *invoice.EntityInput) { in.Provider = "vnpt" }, invoice.ErrProviderUnknown},
		"tên rỗng":         {func(in *invoice.EntityInput) { in.Name = "  " }, invoice.ErrSettingOutOfRange},
		"tên đăng nhập bỏ": {func(in *invoice.EntityInput) { in.Username = "" }, invoice.ErrSettingOutOfRange},
	} {
		in := base
		c.edit(&in)
		if _, err := e.save(e.a, 6, in); !errors.Is(err, c.want) {
			e.t.Errorf("%s: %v, muốn %v", name, err, c.want)
		}
	}
	if got := e.mustGet(e.a); got.Version != 6 || got.Username != base.Username {
		e.t.Errorf("đầu vào sai đã đổi pháp nhân: %+v", got)
	}
	// Thêm mới mà thiếu mật khẩu: báo đúng ô.
	var field *invoice.SettingOutOfRangeError
	if _, err := e.save(e.b, 0, entInput("")); !errors.As(err, &field) || field.Field != "password" {
		e.t.Errorf("thêm mới thiếu mật khẩu: %v", err)
	}
	// Không có khóa mã hóa: không lưu được tài khoản hãng.
	noKeys := invoice.New(invoice.Deps{DB: e.staff.App, Providers: mustRegistry(e.t, e.hook)}).Service
	err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.b, func(tx pgx.Tx) error {
		_, err := noKeys.SaveEntity(e.t.Context(), tx, e.b, 0, entInput(entPassword))
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, invoice.ErrKeysMissing) {
		e.t.Errorf("không có FIELD_ENC_KEYS: %v", err)
	}
}

func mustRegistry(t *testing.T, h *hookProvider) *invoice.Registry {
	t.Helper()
	named := h.Named()
	named.Provider = h
	reg, err := invoice.NewRegistry(named)
	if err != nil {
		t.Fatal(err)
	}
	return reg
}

// Mật khẩu hãng chỉ nằm ở bản mã: không có trong dòng pháp nhân, trong việc nền (payload, kết quả, lỗi), trong Entity trả
// ra hay phần audit; tên đăng nhập không vào việc nền, audit. Bản mã gắn đúng dòng: chép sang dòng khác thì không mở được.
func TestEntity_NeverReturnsSecret(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	created := e.mustSave(e.a, 0, entInput(entPassword))
	e.drain()
	got := e.mustGet(e.a)
	if got.Status != invoice.EntityActive {
		t.Fatalf("sau kiểm: %+v", got)
	}
	for name, text := range map[string]string{
		"Entity vừa lưu": fmt.Sprintf("%+v", created), "Entity đọc lại": fmt.Sprintf("%+v", got),
		"audit": fmt.Sprintf("%v", got.AuditFields()),
	} {
		if strings.Contains(text, entPassword) {
			t.Errorf("%s có mật khẩu", name)
		}
	}
	if audit := fmt.Sprintf("%v", got.AuditFields()); strings.Contains(audit, entUser) || !strings.Contains(audit, "credentials:set") {
		t.Errorf("phần audit: %s", audit)
	}
	if n := e.staff.CountIn(t, e.a, `SELECT count(*) FROM invoice.entities x WHERE x::text LIKE '%' || $1 || '%'
		OR position(convert_to($1, 'UTF8') in credential_enc) > 0`, entPassword); n != 0 {
		t.Errorf("dòng pháp nhân có mật khẩu dạng rõ")
	}
	if n := e.staff.CountIn(t, e.a, `SELECT count(*) FROM invoice.entities WHERE credential_key_id = 'k1'
		AND octet_length(credential_enc) >= 28 AND credential_updated_at IS NOT NULL`); n != 1 {
		t.Errorf("bản mã thiếu hoặc sai khóa")
	}
	if n := e.staff.CountIn(t, e.a, `SELECT count(*) FROM platform.jobs j WHERE j::text LIKE '%' || $1 || '%' OR j::text LIKE '%' || $2 || '%'`,
		entPassword, entUser); n != 0 {
		t.Errorf("platform.jobs có mật khẩu hoặc tên đăng nhập ở %d dòng", n)
	}

	// Chép bản mã của A sang pháp nhân của B (chủ bảng): lệnh kiểm của B không mở được, kết thúc không gọi hãng.
	other := e.mustSave(e.b, 0, entInput("mat-khau-cua-b"))
	e.drain()
	var enc []byte
	e.staff.Exec(t, e.a, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT credential_enc FROM invoice.entities`).Scan(&enc)
	})
	e.staff.ExecSQL(t, e.b, `UPDATE invoice.entities SET credential_enc = $1 WHERE id = $2`, enc, other.ID)
	before := e.hook.calls()
	if err := e.check(e.b); err != nil {
		t.Fatal(err)
	}
	e.drain()
	if e.hook.calls() != before {
		t.Errorf("bản mã chép từ dòng khác vẫn mở được và gọi tới hãng")
	}
	if n := e.staff.CountIn(t, e.b, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND status = 'dead'
		AND last_error LIKE '%decrypt_failed%'`, invoice.CheckKindName); n != 1 {
		t.Errorf("lệnh kiểm với bản mã sai phải dừng vì decrypt_failed: %d", n)
	}
}

// Thêm khi đã có, sửa với version cũ hay version chưa tới: ErrVersionConflict, không đổi gì; sửa khi chưa có pháp nhân:
// ErrEntityMissing; version đúng thì qua và tăng 1.
func TestEntity_VersionConflict(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	if _, err := e.save(e.a, 1, entInput(entPassword)); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Fatalf("sửa khi chưa có: %v", err)
	}
	if err := e.check(e.a); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Fatalf("kiểm khi chưa có: %v", err)
	}
	e.mustSave(e.a, 0, entInput(entPassword))
	other := entInput("mat-khau-khac")
	other.Name = "Người lưu sau"
	for _, version := range []int64{0, 2, 99} {
		if _, err := e.save(e.a, version, other); !errors.Is(err, invoice.ErrVersionConflict) {
			t.Errorf("version %d: %v, muốn ErrVersionConflict", version, err)
		}
	}
	if got := e.mustGet(e.a); got.Version != 1 || got.Name != "Hộ kinh doanh ELIMAZ" || e.jobs(e.a, "") != 1 {
		t.Fatalf("lần lưu bị từ chối đã đổi pháp nhân: %+v, %d lệnh", got, e.jobs(e.a, ""))
	}
	if got := e.mustSave(e.a, 1, other); got.Version != 2 || got.Name != "Người lưu sau" || got.Status != invoice.EntityChecking {
		t.Fatalf("version đúng: %+v", got)
	}
	// Hai người cùng thêm pháp nhân đầu tiên: một người được, người kia version_conflict; shop vẫn một pháp nhân.
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.save(e.b, 0, entInput(entPassword)) })
	}
	wg.Wait()
	okCount, conflicts := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			okCount++
		case errors.Is(err, invoice.ErrVersionConflict):
			conflicts++
		}
	}
	if okCount != 1 || conflicts != 1 || e.staff.CountIn(t, e.b, `SELECT count(*) FROM invoice.entities`) != 1 {
		t.Errorf("hai người cùng thêm: %v", errs)
	}
}

// Hãng không nhận tài khoản → auth_failed, có giờ kiểm. Hãng chưa nhận được yêu cầu (chưa gửi) → giữ checking, lệnh còn
// chờ thử lại. Nhập lại mật khẩu khi hãng đã nhận → kiểm lại ra active.
func TestCheck_AuthFailed(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	e.mode(e.a, fake.ModeAuthFailed)
	e.mustSave(e.a, 0, entInput("sai-mat-khau"))
	e.drain()
	failed := e.mustGet(e.a)
	if failed.Status != invoice.EntityAuthFailed || failed.LastCheckAt == nil || failed.Version != 2 || !failed.HasCredentials {
		t.Fatalf("hãng không nhận: %+v", failed)
	}
	if n := e.staff.CountIn(t, e.a, `SELECT count(*) FROM platform.jobs j WHERE j::text LIKE '%sai-mat-khau%' OR j::text LIKE '%Hãng thử%'`); n != 0 {
		t.Errorf("việc nền có mật khẩu hoặc câu của hãng: %d dòng", n)
	}

	e.mode(e.a, fake.ModeFailBeforeSend)
	if got := e.mustSave(e.a, 2, entInput(entPassword)); got.Status != invoice.EntityChecking {
		t.Fatalf("nhập lại mật khẩu: %+v", got)
	}
	e.drain()
	if got := e.mustGet(e.a); got.Status != invoice.EntityChecking || !got.LastCheckAt.Equal(*failed.LastCheckAt) {
		t.Fatalf("chưa gửi được tới hãng mà đã ghi kết quả: %+v", got)
	}
	if e.jobs(e.a, "done") != 1 {
		t.Fatalf("lệnh kiểm chưa gửi được không được done: %d", e.jobs(e.a, "done"))
	}

	e.mode(e.a, fake.ModeOK)
	e.staff.DrainJobs(t, e.worker) // chạy cả lượt thử lại đã hẹn
	if got := e.mustGet(e.a); got.Status != invoice.EntityActive || !got.LastCheckAt.After(*failed.LastCheckAt) {
		t.Fatalf("thử lại khi hãng đã nhận: %+v", got)
	}
}

// Lệnh kiểm đã đọc tài khoản cũ, tài khoản mới được lưu trước khi lệnh xong → kết quả của lệnh cũ bị bỏ (pháp nhân giữ
// checking, chưa có giờ kiểm); lệnh kiểm của tài khoản mới mới quyết định trạng thái.
func TestCheck_StaleCredentialIgnored(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	e.mustSave(e.a, 0, entInput("mat-khau-cu"))
	e.hook.mu.Lock()
	e.hook.before = func() {
		if _, err := e.save(e.a, 1, entInput(entPassword)); err != nil {
			t.Errorf("lưu tài khoản mới giữa lúc kiểm: %v", err)
		}
	}
	e.hook.mu.Unlock()
	testkit.MakeDueSoon(t, e.staff.Owner) // lệnh vừa ghi có thể lệch hạn vì đồng hồ PostgreSQL lùi
	if _, err := e.worker.RunOnce(context.Background(), 1); err != nil {
		t.Fatal(err)
	}
	if acc := e.hook.last(); acc.Password != "mat-khau-cu" {
		t.Fatalf("lệnh đầu phải mang mật khẩu cũ")
	}
	stale := e.mustGet(e.a)
	if stale.Status != invoice.EntityChecking || stale.LastCheckAt != nil || stale.Version != 2 {
		t.Fatalf("kết quả của lệnh kiểm cũ không được ghi: %+v", stale)
	}
	e.mode(e.a, fake.ModeAuthFailed) // lệnh cũ được hãng nhận; lệnh của tài khoản mới bị từ chối
	e.drain()
	if acc := e.hook.last(); acc.Password != entPassword {
		t.Fatalf("lệnh sau phải mang mật khẩu mới")
	}
	if got := e.mustGet(e.a); got.Status != invoice.EntityAuthFailed || got.LastCheckAt == nil {
		t.Fatalf("lệnh kiểm theo tài khoản mới: %+v", got)
	}
}

// Tenant khác không đọc, không sửa, không kiểm được pháp nhân; mỗi tenant một pháp nhân riêng, sổ chứng từ giả riêng.
func TestInvoice_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newEntEnv(t)
	mine := e.mustSave(e.a, 0, entInput(entPassword))
	if _, err := e.get(e.b); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Fatalf("tenant B đọc pháp nhân của A: %v", err)
	}
	if _, err := e.save(e.b, mine.Version, entInput("")); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Errorf("tenant B sửa pháp nhân của A: %v", err)
	}
	if err := e.check(e.b); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Errorf("tenant B kiểm pháp nhân của A: %v", err)
	}
	theirs := entInput("mat-khau-cua-b")
	theirs.Name, theirs.TaxCode = "Hộ kinh doanh B", "0312345678"
	other := e.mustSave(e.b, 0, theirs)
	if other.ID == mine.ID || other.Name != "Hộ kinh doanh B" {
		t.Fatalf("pháp nhân của B: %+v", other)
	}
	// B bị hãng từ chối, A thì không: mỗi lệnh kiểm chỉ ghi vào pháp nhân của tenant mình.
	e.mode(e.b, fake.ModeAuthFailed)
	e.drain()
	if a, b := e.mustGet(e.a), e.mustGet(e.b); a.Status != invoice.EntityActive || b.Status != invoice.EntityAuthFailed ||
		a.Name != "Hộ kinh doanh ELIMAZ" || a.TaxCode != "8123456789" {
		t.Fatalf("sau kiểm: A %+v, B %+v", a, b)
	}
	// Câu lệnh của crm_app ngoài ngữ cảnh tenant không thấy dòng nào.
	var n int
	if err := e.staff.App.Pool.QueryRow(t.Context(),
		`SELECT (SELECT count(*) FROM invoice.entities) + (SELECT count(*) FROM invoice.fake_documents)`).Scan(&n); err != nil || n != 0 {
		t.Errorf("ngoài ngữ cảnh tenant thấy %d dòng (%v)", n, err)
	}
	// Sổ chứng từ giả: A phát hành, B không hỏi ra và không đọc được dòng của A.
	e.mode(e.b, fake.ModeOK)
	d := invoice.Document{Ref: "DH1001", Kind: invoice.KindSale, Total: 350_000}
	if _, err := e.hook.Issue(t.Context(), invoice.Account{TenantID: e.a}, d); err != nil {
		t.Fatal(err)
	}
	if _, found, err := e.hook.Lookup(t.Context(), invoice.Account{TenantID: e.b}, "DH1001"); err != nil || found {
		t.Errorf("tenant B hỏi ra chứng từ của A: %v %v", found, err)
	}
	err := tenancy.WithTenant(t.Context(), e.staff.App, e.b, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM invoice.fake_documents`).Scan(&n)
	})
	if err != nil || n != 0 {
		t.Errorf("tenant B đọc được %d chứng từ giả của A (%v)", n, err)
	}
}
