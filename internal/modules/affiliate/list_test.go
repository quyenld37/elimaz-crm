package affiliate_test

import (
	"errors"
	"fmt"
	"maps"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
)

// Lọc, tìm và đếm của danh sách CTV và sổ hoa hồng (CTV-4) trên PostgreSQL thật.

// staffCTV: nhân viên tạo một CTV chờ duyệt.
func (e *flowEnv) staffCTV(name, phone, tier string) affiliate.Affiliate {
	e.t.Helper()
	var f affiliate.Affiliate
	e.app(func(tx pgx.Tx) (err error) {
		f, err = e.w.Create(e.t.Context(), tx, staffInput(name, phone, tier), e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	return f
}

func staffInput(name, phone, tier string) affiliate.Input {
	ph, _ := customer.NormalizePhone(phone)
	return affiliate.Input{FullName: name, Phone: ph, Tier: tier}
}

// list đọc mọi trang cỡ size của bộ lọc f; mỗi trang đếm lại và đòi total không đổi.
func (e *flowEnv) list(f affiliate.ListFilter, size int) (ids []uuid.UUID, pages, total int, counts map[string]int) {
	e.t.Helper()
	var before *uuid.UUID
	for {
		var rows []affiliate.Row
		var n int
		e.app(func(tx pgx.Tx) (err error) {
			if rows, err = affiliate.List(e.t.Context(), tx, f, before, size, t0); err != nil {
				return err //nolint:wrapcheck // test
			}
			n, counts, err = affiliate.Count(e.t.Context(), tx, f)
			return err //nolint:wrapcheck // test
		})
		if pages > 0 && n != total {
			e.t.Fatalf("total đổi giữa các trang: %d rồi %d", total, n)
		}
		total = n
		if len(rows) == 0 {
			return ids, pages, total, counts
		}
		pages++
		for _, r := range rows {
			ids = append(ids, r.AffiliateAffiliate.ID)
		}
		before = &ids[len(ids)-1]
	}
}

// wantList: bộ lọc f trả đúng các CTV want (không kể thứ tự) và total bằng số đó.
func (e *flowEnv) wantList(label string, f affiliate.ListFilter, want ...affiliate.Affiliate) {
	e.t.Helper()
	ids, _, total, _ := e.list(f, 50)
	got, exp := map[uuid.UUID]int{}, map[uuid.UUID]int{}
	for _, id := range ids {
		got[id]++
	}
	for _, a := range want {
		exp[a.ID]++
	}
	if total != len(want) || !maps.Equal(got, exp) {
		e.t.Fatalf("%s: %d dòng, total %d, muốn %d", label, len(ids), total, len(want))
	}
}

func TestList_Tier(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	ctv := e.staffCTV("Nguyễn Văn Nam", "0912345601", affiliate.TierCTV)
	koc := e.staffCTV("Trần Thị Hoa", "0912345602", "koc")
	e.wantList("mọi nhóm", affiliate.ListFilter{}, ctv, koc)
	e.wantList("nhóm koc", affiliate.ListFilter{Tier: "koc"}, koc)
	e.wantList("nhóm ctv", affiliate.ListFilter{Tier: affiliate.TierCTV}, ctv)
	e.wantList("nhóm koc, tìm tên nhóm khác", affiliate.ListFilter{Tier: "koc", Search: "Nam"})
}

// Hồ sơ đã xóa không nằm trong danh sách và số đếm mặc định; erased chỉ trả hồ sơ đã xóa.
func TestList_ErasedHidden(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	a := e.staffCTV("Nguyễn Văn Nam", "0912345601", "")
	b := e.staffCTV("Trần Thị Hoa", "0912345602", "")
	gone := e.closeAndErase(e.staffCTV("Lê Văn Tám", "0912345603", "").ID)
	e.wantList("mặc định", affiliate.ListFilter{}, a, b)
	e.wantList("đã xóa", affiliate.ListFilter{Erased: true}, gone)
	e.wantList("tab đã đóng", affiliate.ListFilter{Status: affiliate.StatusClosed})
	for _, c := range []struct {
		erased bool
		want   map[string]int
	}{{false, map[string]int{affiliate.StatusPending: 2}}, {true, map[string]int{affiliate.StatusClosed: 1}}} {
		if _, _, _, counts := e.list(affiliate.ListFilter{Erased: c.erased}, 50); !maps.Equal(counts, c.want) {
			t.Fatalf("số đếm (đã xóa %v): %v, muốn %v", c.erased, counts, c.want)
		}
	}
}

func TestList_TotalMatchesPages(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	for i := range 60 {
		e.staffCTV("Nguyễn Văn Nam", fmt.Sprintf("09123456%02d", i), "")
	}
	ids, pages, total, _ := e.list(affiliate.ListFilter{}, 20)
	seen := map[uuid.UUID]bool{}
	for _, id := range ids {
		seen[id] = true
	}
	if pages != 3 || total != 60 || len(ids) != 60 || len(seen) != 60 {
		t.Fatalf("%d trang, total %d, %d dòng, %d khác nhau; muốn 3, 60, 60, 60", pages, total, len(ids), len(seen))
	}
}

// Số trên tab tính theo cùng ô tìm và nhóm, bằng số dòng trong tab; %, _ trong ô tìm là chữ thường.
func TestList_CountsMatchTabs(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	e.staffCTV("Nguyễn Văn Nam", "0912345601", "")
	e.staffCTV("Nguyễn Thị Nam", "0912345602", "koc")
	e.staffCTV("Trần Thị Hoa", "0912345603", "koc")
	e.setStatus(e.staffCTV("Lê Hoài Nam", "0912345604", "koc").ID, affiliate.StatusRejected)
	for _, c := range []struct {
		f    affiliate.ListFilter
		want map[string]int
	}{
		{affiliate.ListFilter{Search: "nam"}, map[string]int{affiliate.StatusPending: 2, affiliate.StatusRejected: 1}},
		{affiliate.ListFilter{Search: "nam", Tier: "koc"}, map[string]int{affiliate.StatusPending: 1, affiliate.StatusRejected: 1}},
		{affiliate.ListFilter{Search: "%"}, map[string]int{}},
		{affiliate.ListFilter{Search: "_"}, map[string]int{}},
	} {
		all := 0
		for _, n := range c.want {
			all += n
		}
		if ids, _, total, counts := e.list(c.f, 50); !maps.Equal(counts, c.want) || total != all || len(ids) != all {
			t.Fatalf("%+v: số đếm %v, total %d, %d dòng; muốn %v", c.f, counts, total, len(ids), c.want)
		}
		for status := range c.want {
			f := c.f
			f.Status = status
			if ids, _, total, counts := e.list(f, 50); total != c.want[status] || len(ids) != total || !maps.Equal(counts, c.want) {
				t.Fatalf("%+v: total %d, %d dòng, số đếm %v", f, total, len(ids), counts)
			}
		}
	}
}

// Tổng chờ chi đầu màn Danh sách bỏ hồ sơ đã xóa.
func TestSummary_ApprovedSkipsErased(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	fs := e.payable(2)
	want := func(label string, total int64, ready int32) {
		t.Helper()
		e.app(func(tx pgx.Tx) error {
			m, err := affiliate.Summary(t.Context(), tx, inFeb)
			if err == nil && (m.ApprovedTotal != total || m.ReadyCount != ready) {
				t.Fatalf("%s: chờ chi %d, %d người đủ ngưỡng; muốn %d, %d", label, m.ApprovedTotal, m.ReadyCount, total, ready)
			}
			return err //nolint:wrapcheck // test
		})
	}
	want("chưa xóa", 2*orderCommission, 2)
	// Xóa đòi hết số dư; số dư phát sinh sau đó (đơn đảo, trả hàng) thì dựng bằng cách gắn cờ thẳng.
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE affiliate.affiliates SET erased_at = $2 WHERE id = $1`, fs[0].ID, inFeb)
		return err //nolint:wrapcheck // test
	})
	want("một người đã xóa", orderCommission, 1)
}

// Ô tìm của sổ hoa hồng: mã CTV hoặc mã đơn; % và _ là chữ thường; total đếm cả các trang.
func TestCommissions_Search(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	a := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345601")
	b := e.ctv(terms, "wa_2", "Nguyễn Văn Nam", "0912345602")
	first := e.webOrder(map[string]string{"typedCode": a.Code.String}, "0901111221", t0)
	e.webOrder(map[string]string{"typedCode": b.Code.String}, "0901111222", t0)
	for _, c := range []struct {
		label, search string
		rows          int
	}{
		{"không tìm", "", 4},
		{"mã CTV chữ thường", strings.ToLower(a.Code.String), 2},
		{"mã đơn", first.Code, 2},
		{"%", "%", 0},
		{"_", "_", 0},
	} {
		e.app(func(tx pgx.Tx) error {
			f := affiliate.CommissionFilter{Search: c.search, Limit: 1}
			rows, err := affiliate.ListCommissions(t.Context(), tx, f)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			var total int
			if len(rows) > 0 {
				f.Before = &rows[0].AffiliateCommission.ID
			}
			if total, err = affiliate.CountCommissions(t.Context(), tx, f); err != nil {
				return err //nolint:wrapcheck // test
			}
			if total != c.rows || len(rows) != min(c.rows, 1) {
				t.Fatalf("%s: total %d, %d dòng; muốn %d", c.label, total, len(rows), c.rows)
			}
			return nil
		})
	}
}

// Tên quy tắc là của đúng phiên bản mà dòng hoa hồng trỏ tới, dù đã có phiên bản mới.
func TestRuleName_Version(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	f := e.ctv(terms, "wa_1", "Nguyễn Văn Nam", "0912345601")
	o := e.webOrder(map[string]string{"typedCode": f.Code.String}, "0901111221", t0)
	ruleID := e.commissions(o.ID)[0].AffiliateCommission.RuleID
	if ruleID == nil {
		t.Fatal("hoa hồng không có quy tắc")
	}
	e.app(func(tx pgx.Tx) error {
		var key uuid.UUID
		if err := tx.QueryRow(t.Context(), `SELECT rule_key FROM affiliate.commission_rules WHERE id = $1`, *ruleID).Scan(&key); err != nil {
			return err //nolint:wrapcheck // test
		}
		in := affiliate.RuleInput{RuleKey: &key, Name: "Nhóm CTV mới", Scope: "tier", Tier: "ctv", RateBP: 500}
		if _, err := e.w.CreateRule(t.Context(), tx, in, e.sa, t0); err != nil {
			return err //nolint:wrapcheck // test
		}
		name, err := affiliate.RuleName(t.Context(), tx, *ruleID)
		if err == nil && name != "Nhóm CTV" {
			t.Fatalf("tên quy tắc %q", name)
		}
		return err //nolint:wrapcheck // test
	})
}

// Đường nhân viên nêu hồ sơ đang giữ SĐT; đường website không nêu.
func TestPhoneTaken_Owner(t *testing.T) {
	t.Parallel()
	e := newFlowEnv(t)
	terms := e.open()
	owner := e.staffCTV("Nguyễn Văn Nam", "0912345601", "")
	other := e.staffCTV("Trần Thị Hoa", "0912345602", "")
	in := staffInput("Lê Văn Tám", "0912345601", "")
	wantOwner := func(label string, fn func(tx pgx.Tx) error) {
		t.Helper()
		err := e.try(fn)
		taken, ok := errors.AsType[*affiliate.PhoneTakenError](err)
		if !errors.Is(err, affiliate.ErrPhoneTaken) || !ok || taken.AffiliateID != owner.ID {
			t.Fatalf("%s: %v", label, err)
		}
	}
	wantOwner("thêm", func(tx pgx.Tx) error {
		_, err := e.w.Create(t.Context(), tx, in, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	wantOwner("sửa", func(tx pgx.Tx) error {
		_, err := e.w.Update(t.Context(), tx, other.ID, other.Version, in, e.sa, t0)
		return err //nolint:wrapcheck // test
	})
	_, err := e.apply(terms, "wa_9", "0912345601")
	if _, ok := errors.AsType[*affiliate.PhoneTakenError](err); ok || !errors.Is(err, affiliate.ErrPhoneTaken) {
		t.Fatalf("đăng ký web: %v", err)
	}
}
