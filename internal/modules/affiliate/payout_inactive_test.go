package affiliate_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/xlsx/xlsxtest"
)

// CTV tạm dừng hay bị đóng sau khi lập kỳ: không duyệt chi, không xuất bảng chuyển khoản cho người đó; hai lối gỡ là Làm
// mới (kỳ nháp) và Chuyển lỗi (kỳ đã duyệt).

func (e *flowEnv) approve(r affiliate.Run, at time.Time) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, err := e.w.ApproveRun(e.t.Context(), tx, r.ID, r.Version, e.sb, at)
		return err //nolint:wrapcheck // test
	}
}

func (e *flowEnv) export(r affiliate.Run) func(tx pgx.Tx) error {
	return func(tx pgx.Tx) error {
		_, _, err := e.w.Export(e.t.Context(), tx, r.ID, e.sb)
		return err //nolint:wrapcheck // test
	}
}

// rename đổi họ tên CTV id, giữ nguyên SĐT: xóa dấu đã xác thực danh tính.
func (e *flowEnv) rename(id uuid.UUID, name string) {
	e.t.Helper()
	f := e.get(id)
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.Update(e.t.Context(), tx, id, f.Version, affiliate.Input{FullName: name, Phone: logging.Phone(f.Phone), Tier: f.Tier}, e.sa, inFeb)
		return err //nolint:wrapcheck // test
	})
}

func (e *flowEnv) proveIdentity(id uuid.UUID) {
	e.t.Helper()
	version := e.get(id).Version
	e.app(func(tx pgx.Tx) error {
		_, err := e.w.VerifyIdentity(e.t.Context(), tx, id, version, "in_person", "", e.sa, inFeb)
		return err //nolint:wrapcheck // test
	})
}

// exported xuất kỳ r, trả các dòng dữ liệu của trang Chuyển khoản và trang Bảng kê thuế.
func (e *flowEnv) exported(r affiliate.Run) (bank, tax []xlsxtest.Row) {
	e.t.Helper()
	var body []byte
	e.app(func(tx pgx.Tx) (err error) {
		body, _, err = e.w.Export(e.t.Context(), tx, r.ID, e.sb)
		return err //nolint:wrapcheck // test
	})
	return sheetRows(e.t, body, "xl/worksheets/sheet1.xml"), sheetRows(e.t, body, "xl/worksheets/sheet2.xml")
}

// sheetRows đọc các dòng sau tiêu đề của trang part.
func sheetRows(t *testing.T, body []byte, part string) []xlsxtest.Row {
	t.Helper()
	b, err := xlsxtest.Read(body)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := b.Rows(part)
	if err != nil || len(rows) == 0 {
		t.Fatalf("trang %s: %d dòng, lỗi %v", part, len(rows), err)
	}
	return rows[1:]
}

// wantNumber đòi ô ref của dòng r là ô số có giá trị want.
func wantNumber(t *testing.T, r xlsxtest.Row, ref, want string) {
	t.Helper()
	i := slices.IndexFunc(r.Cells, func(c xlsxtest.Cell) bool { return c.Ref == ref })
	if i < 0 || (r.Cells[i].Type != "" && r.Cells[i].Type != "n") || r.Cells[i].Value != want {
		t.Fatalf("ô %s phải là số %s: %+v", ref, want, r.Cells)
	}
}

func TestApproveRun_InactiveAffiliate(t *testing.T) {
	t.Parallel()
	for status, reason := range map[string]string{
		affiliate.StatusSuspended: affiliate.BlockSuspended, affiliate.StatusClosed: affiliate.BlockClosed,
	} {
		t.Run(status, func(t *testing.T) {
			t.Parallel()
			e := newFlowEnv(t)
			fs := e.payable(2)
			off, on := fs[0].ID, fs[1].ID
			r := e.createRun("2027-01", inFeb)
			e.setStatus(off, status)

			e.refused("duyệt kỳ", affiliate.ErrAffiliateSuspended, e.approve(r, inFeb))
			got, ps := e.run(r.ID)
			if got.Status != affiliate.RunDraft || got.Version != r.Version || ps[off].Status != affiliate.PayoutDraft ||
				ps[on].Status != affiliate.PayoutDraft {
				t.Fatalf("từ chối mà kỳ bị đổi: %+v %+v", got, ps)
			}

			// Lối gỡ: Làm mới đưa CTV đó sang Bị chặn, kỳ duyệt được cho người còn lại.
			e.app(func(tx pgx.Tx) (err error) {
				r, err = e.w.RefreshRun(t.Context(), tx, r.ID, r.Version, e.sa, inFeb)
				return err //nolint:wrapcheck // test
			})
			_, ps = e.run(r.ID)
			if p := ps[off]; p.Status != affiliate.PayoutBlocked || !slices.Equal(p.BlockedReasons, []string{reason}) {
				t.Fatalf("sau Làm mới phải bị chặn vì %s: %+v", reason, p)
			}
			e.app(e.approve(r, inFeb))
			_, ps = e.run(r.ID)
			if ps[off].Status != affiliate.PayoutBlocked || ps[on].Status != affiliate.PayoutApproved {
				t.Fatalf("sau duyệt: %+v", ps)
			}
			e.wantItems("sau duyệt", r.ID, 2, orderCommission)
			if bank, _ := e.exported(r); len(bank) != 1 {
				t.Fatalf("bảng chuyển khoản có %d dòng, muốn 1", len(bank))
			}
			e.wantMoney("bị chặn", off, affiliate.Balances{Approved: orderCommission}, 8)
			e.reconcileOK("cuối")
		})
	}
}

// Lệnh tạm dừng đang giữ khóa CTV, chưa commit: lệnh duyệt phải chờ rồi thấy trạng thái mới.
func TestApproveRun_WaitsForSuspend(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	r := e.createRun("2027-01", inFeb)
	version := e.get(f.ID).Version
	done := make(chan error, 1)
	e.app(func(tx pgx.Tx) error {
		if _, err := e.w.SetStatus(t.Context(), tx, f.ID, version, affiliate.StatusSuspended, "chờ kiểm tra đơn", e.sa, inFeb); err != nil {
			return err //nolint:wrapcheck // test
		}
		go func() { done <- e.try(e.approve(r, inFeb)) }()
		for end := time.Now().Add(10 * time.Second); e.staff.CountIn(t, e.tenant, `SELECT count(*)::int FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0; time.Sleep(10 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatal("lệnh duyệt không chờ khóa CTV")
			}
		}
		return nil
	})
	if err := <-done; !errors.Is(err, affiliate.ErrAffiliateSuspended) {
		t.Fatalf("duyệt song song với tạm dừng: %v, muốn ErrAffiliateSuspended", err)
	}
	if got, ps := e.run(r.ID); got.Status != affiliate.RunDraft || ps[f.ID].Status != affiliate.PayoutDraft {
		t.Fatalf("kỳ bị đổi: %+v %+v", got, ps)
	}
}

// Tạm dừng sau khi kỳ đã duyệt: không xuất được tới khi ghi Chuyển lỗi; khoản lỗi không chi lại được khi còn tạm dừng.
func TestExport_InactiveAffiliate(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	bank, tax := e.exported(r)
	if len(bank) != 2 || len(tax) != 2 {
		t.Fatalf("tệp có %d, %d dòng, muốn 2", len(bank), len(tax))
	}
	wantNumber(t, bank[0], "G2", "26400")
	wantNumber(t, tax[0], "E2", "26400")
	wantNumber(t, tax[0], "F2", "0")
	wantNumber(t, tax[0], "G2", "26400")

	off := fs[0].ID
	e.setStatus(off, affiliate.StatusSuspended)
	e.refused("xuất kỳ đã duyệt", affiliate.ErrAffiliateSuspended, e.export(r))

	e.fail(ps[off], "CTV đang tạm dừng", inFeb)
	if bank, _ = e.exported(r); len(bank) != 1 {
		t.Fatalf("sau Chuyển lỗi: %d dòng, muốn 1", len(bank))
	}
	next := e.createRun("2027-02", inMar)
	if _, ps = e.run(next.ID); ps[off].Status != affiliate.PayoutBlocked || !slices.Equal(ps[off].BlockedReasons, []string{affiliate.BlockSuspended}) {
		t.Fatalf("khoản lỗi của CTV tạm dừng gom lại phải bị chặn: %+v", ps[off])
	}
	e.reconcileOK("cuối")
}

// Tiền đã chuyển rồi mới tạm dừng: vẫn ghi được "đã trả", và khoản đã trả không chặn xuất tệp.
func TestRecordPaid_InactiveAffiliate(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs, r, ps := e.approvedPair()
	off := fs[0].ID
	e.setStatus(off, affiliate.StatusSuspended)
	e.pay(ps[off], inFeb)
	e.wantMoney("đã trả", off, affiliate.Balances{Paid: orderCommission}, 10)
	if bank, _ := e.exported(r); len(bank) != 2 {
		t.Fatalf("tệp có %d dòng, muốn 2", len(bank))
	}
	e.reconcileOK("cuối")
}

// Đổi họ tên hay SĐT sau khi lập kỳ xóa dấu đã xác thực: không duyệt, không xuất cho tới khi xác thực lại.
func TestPayoutRun_IdentityLost(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs := e.payable(2)
	off, on := fs[0].ID, fs[1].ID
	r := e.createRun("2027-01", inFeb)
	e.rename(off, "Tên Mới Một")
	e.refused("duyệt kỳ", affiliate.ErrIdentityUnverified, e.approve(r, inFeb))
	if got, ps := e.run(r.ID); got.Status != affiliate.RunDraft || ps[on].Status != affiliate.PayoutDraft {
		t.Fatalf("kỳ bị đổi: %+v %+v", got, ps)
	}

	e.proveIdentity(off)
	e.app(e.approve(r, inFeb))
	e.rename(off, "Tên Mới Hai")
	e.refused("xuất kỳ đã duyệt", affiliate.ErrIdentityUnverified, e.export(r))
	e.proveIdentity(off)
	if bank, _ := e.exported(r); len(bank) != 2 {
		t.Fatalf("xác thực lại rồi xuất: %d dòng, muốn 2", len(bank))
	}
	e.reconcileOK("cuối")
}

// Lối gỡ khi chưa xác thực lại được: Làm mới, kỳ chạy tiếp cho người còn lại.
func TestRefreshRun_IdentityLost(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs := e.payable(2)
	off, on := fs[0].ID, fs[1].ID
	r := e.createRun("2027-01", inFeb)
	e.rename(off, "Tên Mới")
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.RefreshRun(t.Context(), tx, r.ID, r.Version, e.sa, inFeb)
		return err //nolint:wrapcheck // test
	})
	e.app(e.approve(r, inFeb))
	_, ps := e.run(r.ID)
	if p := ps[off]; p.Status != affiliate.PayoutBlocked || !slices.Equal(p.BlockedReasons, []string{affiliate.BlockIdentity}) {
		t.Fatalf("sau Làm mới phải bị chặn vì danh tính: %+v", p)
	}
	if ps[on].Status != affiliate.PayoutApproved {
		t.Fatalf("người còn lại phải được duyệt: %+v", ps[on])
	}
	if bank, _ := e.exported(r); len(bank) != 1 {
		t.Fatalf("bảng chuyển khoản có %d dòng, muốn 1", len(bank))
	}
}

func TestExport_TrialKeepsInactive(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	f := e.payable(1)[0]
	var r affiliate.Run
	e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.CreateRun(t.Context(), tx, "2027-02", affiliate.RunTrial, e.sa, inMar)
		return err //nolint:wrapcheck // test
	})
	e.setStatus(f.ID, affiliate.StatusSuspended)
	if bank, _ := e.exported(r); len(bank) != 2 { // dòng BẢN THỬ và khoản của CTV
		t.Fatalf("kỳ thử xuất %d dòng, muốn 2", len(bank))
	}
}
