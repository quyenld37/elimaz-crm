package promotion_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/events"
)

// Test bắt đột biến còn sống (gremlins, M5) của chiến dịch web và vòng đời flash sale: mỗi test ghi đột biến nó giết.

// maxSafe là Number.MAX_SAFE_INTEGER (trần giá chiến dịch áp được của webcampaign_price.go).
const maxSafe = 1<<53 - 1

// CampaignPrice và BestCampaign ở biên: giá âm trả (0, false) ở nhánh từ chối; giá đúng trần an toàn của 1 % vẫn áp
// (trần tính bằng 100 − percent); BestCampaign bỏ qua chiến dịch không áp được rồi xét tiếp; hòa giá giữ id nhỏ dù
// đứng trước; cùng id (dữ liệu trùng) giữ bản đầu.
func TestMutM5Camp_PriceBoundaries(t *testing.T) {
	t.Parallel()
	if p, ok := promotion.CampaignPrice(-100000, 20); p != 0 || ok {
		t.Fatalf("giá âm: %d %v, mong 0 false", p, ok)
	}
	lim := int64(maxSafe / 99)
	if p, ok := promotion.CampaignPrice(lim, 1); !ok || p != (lim*99+50)/100 {
		t.Fatalf("giá đúng trần an toàn của 1 %%: %d %v", p, ok)
	}
	if _, ok := promotion.CampaignPrice(lim+1, 1); ok {
		t.Fatal("giá vượt trần an toàn vẫn áp")
	}

	lo, hi := uuid.MustParse("00000000-0000-4000-8000-000000000001"), uuid.MustParse("ffffffff-0000-4000-8000-000000000001")
	valid := promotion.WebCampaign{ID: hi, Percent: 20, Revision: 7}
	if a, ok := promotion.BestCampaign([]promotion.WebCampaign{{ID: lo, Percent: 0}, valid}, 100000); !ok ||
		a.CampaignID != hi || a.UnitPrice != 80000 || a.Discount != 20000 || a.Revision != 7 {
		t.Fatalf("bỏ qua chiến dịch không áp được: %+v %v", a, ok)
	}
	tie := []promotion.WebCampaign{{ID: lo, Percent: 20, Revision: 1}, {ID: hi, Percent: 20, Revision: 2}}
	if a, ok := promotion.BestCampaign(tie, 100000); !ok || a.CampaignID != lo || a.Revision != 1 {
		t.Fatalf("hòa giá, id nhỏ đứng trước: %+v %v", a, ok)
	}
	dup := []promotion.WebCampaign{{ID: lo, Percent: 20, Revision: 1}, {ID: lo, Percent: 20, Revision: 2}}
	if a, ok := promotion.BestCampaign(dup, 100000); !ok || a.Revision != 1 {
		t.Fatalf("cùng id, cùng giá: %+v %v, mong giữ bản đầu", a, ok)
	}
}

// setMaxPercent ghi trần phần trăm v của tenant (chủ bảng).
func (e *env) setMaxPercent(v int) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO platform.settings (tenant_id, key, value)
			VALUES (current_setting('app.tenant_id')::uuid, 'promotion.web_campaigns', jsonb_build_object('maxPercent', $1::int))
			ON CONFLICT (tenant_id, key) DO UPDATE SET value = excluded.value`, v)
		return err //nolint:wrapcheck // test
	})
}

// MaxPercent nhận đúng hai biên 1 và 99 (ngoài 1–99 mới về 50).
func TestMutM5Camp_MaxPercentBounds(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	for _, v := range []int{1, 99} {
		e.setMaxPercent(v)
		var got int
		if err := e.app(func(tx pgx.Tx) (err error) {
			got, err = promotion.MaxPercent(t.Context(), tx)
			return err //nolint:wrapcheck // test
		}); err != nil || got != v {
			t.Fatalf("trần cài %d: đọc %d %v", v, got, err)
		}
	}
}

// Phần trăm đúng bằng trần (50 mặc định) tạo, bật được; tạo chiến dịch chỉ ghi đúng một dòng.
func TestMutM5Camp_PercentAtCapAndSingleInsert(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.webProduct(uuid.Nil, 100000)
	in := campaignInput("Đúng trần")
	in.Percent = promotion.DefaultMaxPercent
	c, err := e.createCampaign(in)
	if err != nil {
		t.Fatalf("tạo 50 %% với trần 50: %v", err)
	}
	if on := e.enable(c); on.State != promotion.StateEnabled {
		t.Fatalf("bật 50 %% với trần 50: %+v", on)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.web_campaigns`); n != 1 {
		t.Fatalf("số dòng chiến dịch sau một lần tạo: %d, mong 1", n)
	}
}

// Thêm biến thể vào đúng mẫu đã xem (số mẫu giữ nguyên, số biến thể đổi) → bật bị từ chối.
func TestMutM5Camp_EnableVariantsChangedSameModels(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	p, _ := e.webProduct(uuid.Nil, 100000)
	c := e.mustCampaign(campaignInput("Thêm biến thể"))
	pv, err := e.preview(c.ID, c.Revision)
	if err != nil || pv.Models != 1 || pv.Variants != 1 {
		t.Fatalf("xem trước: %+v %v", pv, err)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		catalogtest.Variant(t, tx, e.tenant, e.shop.Seller, p, 990001, 120000)
		return nil
	})
	_, err = e.setState(c.ID, c.Revision, promotion.StateEnabled, pv.PreviewCounts)
	wantErr(t, "biến thể mới cùng mẫu", err, promotion.ErrPreviewRequired)
}

// Đúng 30 đích (maxTargets) hợp lệ; đích của phạm vi products ghi kind product, categories ghi kind category.
func TestMutM5Camp_ThirtyTargetsAndKind(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	ids := make([]uuid.UUID, 30)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		for i := range ids {
			ids[i] = catalogtest.Product(t, tx, e.tenant, e.shop.Seller, fmt.Sprintf("MT%04d", i))
		}
		return nil
	})
	in := campaignInput("Ba mươi mẫu")
	in.Scope, in.TargetIDs = promotion.ScopeProducts, ids
	c, err := e.createCampaign(in)
	if err != nil {
		t.Fatalf("30 đích: %v", err)
	}
	kinds := func(id uuid.UUID, kind string) int {
		return e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.web_campaign_targets
			WHERE campaign_id = $1 AND target_kind = $2`, id, kind)
	}
	if n := kinds(c.ID, "product"); n != 30 {
		t.Fatalf("đích kind product: %d, mong 30", n)
	}
	cat := e.category("mut-dm")
	byCat := campaignInput("Theo danh mục")
	byCat.Scope, byCat.TargetIDs = promotion.ScopeCategories, []uuid.UUID{cat}
	cc := e.mustCampaign(byCat)
	if n := kinds(cc.ID, "category"); n != 1 {
		t.Fatalf("đích kind category: %d, mong 1", n)
	}
}

// Lý do 1 ký tự và đúng 300 ký tự đều hợp lệ.
func TestMutM5Camp_ReasonBounds(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.mustCampaign(campaignInput("Lý do"))
	rev := c.Revision
	for _, reason := range []string{"x", strings.Repeat("á", 300)} {
		var ch promotion.CampaignChange
		err := e.app(func(tx pgx.Tx) (err error) {
			ch, err = campaignWriter().SetCampaignState(t.Context(), tx, e.actor(), e.shop.Seller, c.ID, rev,
				promotion.StatePaused, reason, promotion.PreviewCounts{})
			return err //nolint:wrapcheck // test
		})
		if err != nil {
			t.Fatalf("lý do %d ký tự: %v", len([]rune(reason)), err)
		}
		rev = ch.After.Revision
	}
}

// 13 biến thể → xem trước đếm 13 nhưng chỉ 12 mẫu.
func TestMutM5Camp_PreviewSampleCap(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	prices := make([]int64, 13)
	for i := range prices {
		prices[i] = int64(100000 + 1000*i)
	}
	e.webProduct(uuid.Nil, prices...)
	c := e.mustCampaign(campaignInput("Mười ba"))
	p, err := e.preview(c.ID, c.Revision)
	if err != nil || p.Variants != 13 || p.Models != 1 || len(p.Samples) != 12 {
		t.Fatalf("xem trước: biến thể %d mẫu %d samples %d %v", p.Variants, p.Models, len(p.Samples), err)
	}
}

// Writer có Events mà thiếu Queue → tạo chiến dịch báo ErrInvalidEvent (không lặng lẽ phát).
func TestMutM5Camp_WriterWithoutQueue(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	err := e.app(func(tx pgx.Tx) error {
		_, err := promotion.Writer{Events: events.NewRegistry()}.CreateCampaign(t.Context(), tx, e.actor(),
			e.shop.Seller, campaignInput("Thiếu hàng đợi"))
		return err //nolint:wrapcheck // test
	})
	wantErr(t, "Writer thiếu Queue", err, events.ErrInvalidEvent)
}

// Cột xem trước chỉ có một phần (dữ liệu hỏng) → coi như chưa xem, không panic.
func TestMutM5Camp_PartialPreviewColumns(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	c := e.mustCampaign(campaignInput("Xem dở"))
	for _, set := range []string{
		`preview_revision = revision, preview_models = NULL, preview_variants = NULL`,
		`preview_revision = NULL, preview_models = NULL, preview_variants = 3`,
		`preview_revision = NULL, preview_models = 2, preview_variants = 3`,
	} {
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE promotion.web_campaigns SET `+set+` WHERE id = $1`, c.ID)
			return err //nolint:wrapcheck // test
		})
		var got promotion.WebCampaign
		if err := e.app(func(tx pgx.Tx) (err error) {
			got, err = promotion.GetWebCampaign(t.Context(), tx, e.shop.Seller, c.ID)
			return err //nolint:wrapcheck // test
		}); err != nil || got.Preview != nil {
			t.Fatalf("%s: %+v %v", set, got.Preview, err)
		}
	}
}

// Đúng limit đợt → không có trang sau.
func TestMutM5Camp_FlashListExactPage(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.mustFlash("Một")
	e.mustFlash("Hai")
	var out []promotion.FlashSale
	var next *uuid.UUID
	if err := e.app(func(tx pgx.Tx) (err error) {
		out, next, err = promotion.ListFlashSales(t.Context(), tx, promotion.FlashSaleFilter{Limit: 2})
		return err //nolint:wrapcheck // test
	}); err != nil || len(out) != 2 || next != nil {
		t.Fatalf("trang đủ 2: %d %v %v", len(out), next, err)
	}
}

// Kết quả trả về của lên lịch, thêm suất, đóng tay đúng bản sau khi ghi; sổ tồn ghi tác nhân nhân viên và bước
// add_<version món + 1>.
func TestMutM5Camp_FlashReturnedChanges(t *testing.T) {
	t.Parallel()
	e, v, s := newSixOfTen(t)
	w := e.writer()
	var sch promotion.FlashSaleChange
	if err := e.app(func(tx pgx.Tx) (err error) {
		sch, err = w.ScheduleFlashSale(t.Context(), tx, s.ID, s.Version, e.actor(), beforeStart())
		return err //nolint:wrapcheck // test
	}); err != nil || sch.After.Status != promotion.FlashScheduled || sch.After.Version != s.Version+1 ||
		sch.After.ID != s.ID {
		t.Fatalf("lên lịch: %+v %v", sch.After, err)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM inventory.stock_ledger WHERE variant_id = $1
		AND step = 'schedule' AND actor_type = 'staff' AND actor_id = $2`, v, e.user); n == 0 {
		t.Fatal("sổ lên lịch không ghi tác nhân nhân viên")
	}
	item := s.Items[0]
	var add promotion.FlashItemChange
	if err := e.app(func(tx pgx.Tx) (err error) {
		add, err = w.AddSlots(t.Context(), tx, s.ID, item.ID, 3, e.actor())
		return err //nolint:wrapcheck // test
	}); err != nil || add.Before.Quantity != 6 || add.After.Quantity != 9 || add.After.ID != item.ID {
		t.Fatalf("thêm suất: %+v %v", add, err)
	}
	step := fmt.Sprintf("add_%d", add.Before.Version+1)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM inventory.stock_ledger WHERE variant_id = $1
		AND doc_id = $2 AND step = $3 AND delta = 3`, v, item.ID, step); n != 1 {
		t.Fatalf("sổ thêm suất bước %s: %d dòng, mong 1", step, n)
	}
	var cl promotion.FlashSaleChange
	if err := e.app(func(tx pgx.Tx) (err error) {
		cl, err = w.CloseFlashSale(t.Context(), tx, s.ID, promotion.FlashClosedManual, e.actor())
		return err //nolint:wrapcheck // test
	}); err != nil || cl.After.Status != promotion.FlashClosed || cl.After.ClosedReason != promotion.FlashClosedManual {
		t.Fatalf("đóng tay: %+v %v", cl.After, err)
	}
}

// Thêm suất tới đúng tổng 20000 được.
func TestMutM5Camp_FlashAddSlotsToCap(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	v := e.stockVariant(20000)
	s := e.draftWith(2*time.Hour, map[uuid.UUID]int{v: 10})
	if err := e.schedule(s, beforeStart()); err != nil {
		t.Fatal(err)
	}
	if err := e.addSlots(s.ID, s.Items[0].ID, 19990); err != nil {
		t.Fatalf("thêm tới đúng 20000 suất: %v", err)
	}
	e.wantStock("đủ 20000 suất", v, 20000, 0)
}

// Một nhịp có đợt cần mở (id nhỏ hơn) đứng trước đợt cần đóng: cả hai đều được xử lý.
func TestMutM5Camp_FlashTickOpenThenClose(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	v1, v2 := e.stockVariant(5), e.stockVariant(5)
	open := e.draftWith(2*time.Hour, map[uuid.UUID]int{v1: 2})
	var shut promotion.FlashSale
	for {
		s, err := e.createFlash(flashInput("Đóng "+uuid.NewString()[:8], time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		if s.ID.String() > open.ID.String() {
			if _, err := e.addFlashItem(s.ID, flashItem(v2, 199000, 2)); err != nil {
				t.Fatal(err)
			}
			shut = e.getFlash(s.ID)
			break
		}
	}
	for _, s := range []promotion.FlashSale{open, shut} {
		if err := e.schedule(s, beforeStart()); err != nil {
			t.Fatal(err)
		}
	}
	e.wantTick("mở một, đóng một", flashStart().Add(time.Hour), 1, 1)
}

// Writer có Events mà thiếu Queue → nhịp mở đợt báo ErrInvalidEvent.
func TestMutM5Camp_FlashWriterWithoutQueue(t *testing.T) {
	t.Parallel()
	e, _, s := newSixOfTen(t)
	if err := e.schedule(s, beforeStart()); err != nil {
		t.Fatal(err)
	}
	err := e.app(func(tx pgx.Tx) error {
		_, _, err := promotion.Writer{Events: events.NewRegistry()}.Tick(t.Context(), tx, flashStart())
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, events.ErrInvalidEvent) {
		t.Fatalf("nhịp với Writer thiếu Queue: %v", err)
	}
}
