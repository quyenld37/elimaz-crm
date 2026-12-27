package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

// postWith ghi sổ phiếu id với updateImportPrice = update.
func (e *invAPIEnv) postWith(id string, version int, email, key string, update bool) *httptest.ResponseRecorder {
	return e.do(http.MethodPost, "/api/v1/inventory/documents/"+id+"/post", email, key,
		fmt.Sprintf(`{"version":%d,"updateImportPrice":%t}`, version, update))
}

// wantPrices kiểm Giá nhập (−1: trống) và Giá vốn (−1: chưa có) của v.
func (e *invAPIEnv) wantPrices(step string, v uuid.UUID, importPrice, avg int) {
	e.t.Helper()
	gotImport := e.staff.CountIn(e.t, e.tenant, "SELECT coalesce(cost_price, -1)::int FROM catalog.variants WHERE id = $1", v)
	gotAvg := e.staff.CountIn(e.t, e.tenant,
		"SELECT coalesce((SELECT avg_cost FROM inventory.variant_costs WHERE variant_id = $1), -1)::int", v)
	if gotImport != importPrice || gotAvg != avg {
		e.t.Errorf("%s: Giá nhập %d, Giá vốn %d; mong %d, %d", step, gotImport, gotAvg, importPrice, avg)
	}
}

// Công tắc "Cập nhật giá nhập" (KHO-2): tắt hay không gửi → Giá nhập giữ nguyên; bật → bằng giá phiếu, dòng không giá giữ
// nguyên; bật mà thiếu catalog.cost.read → 403, không ghi gì. Giá vốn luôn tính, không phụ thuộc công tắc.
func TestPost_UpdateImportPrice(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v, bare := e.variant(e.w1, 0), e.variant(e.w1, 0)
	lines := func(cost int) string {
		return fmt.Sprintf(`[{"variantId":%q,"quantity":10,"unitCost":%d},{"variantId":%q,"quantity":1}]`, v, cost, bare)
	}
	id, ver := e.draft(invManager, "import", e.w1, "", lines(100_000))
	mustOK(t, "không gửi công tắc", e.post(id, ver, invManager, "u-1"), http.StatusOK)
	e.wantPrices("không gửi công tắc", v, -1, 100_000)

	id, ver = e.draft(invManager, "import", e.w1, "", lines(200_000))
	mustOK(t, "tắt", e.postWith(id, ver, invManager, "u-2", false), http.StatusOK)
	e.wantPrices("tắt", v, -1, 150_000)

	id, ver = e.draft(invManager, "import", e.w1, "", lines(300_000))
	expect(t, "thiếu catalog.cost.read", e.postWith(id, ver, invPostW1, "u-3", true), http.StatusForbidden, "forbidden")
	expect(t, "version cũ", e.postWith(id, ver-1, invManager, "u-4", true), http.StatusConflict, "version_conflict")
	e.wantPrices("bị từ chối", v, -1, 150_000)
	if got := e.onHand(v, e.w1); got != 20 {
		t.Fatalf("bị từ chối mà tồn đổi: %d, mong 20", got)
	}
	mustOK(t, "bật", e.postWith(id, ver, invManager, "u-5", true), http.StatusOK)
	e.wantPrices("bật", v, 300_000, 200_000)
	e.wantPrices("bật, dòng không giá", bare, -1, -1)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'catalog.variant.update'
		AND entity_id = $1`, v.String()); n != 1 {
		t.Errorf("audit đổi Giá nhập: %d dòng, mong 1", n)
	}
	expect(t, "ghi sổ lần hai", e.postWith(id, ver+1, invManager, "u-6", true), http.StatusConflict, "document_not_draft")

	id, ver = e.draft(invPostW1, "import", e.w1, "", lines(400_000))
	mustOK(t, "thiếu quyền xem giá, tắt công tắc", e.postWith(id, ver, invPostW1, "u-7", false), http.StatusOK)
	e.wantPrices("người thiếu quyền ghi sổ", v, 300_000, 250_000)

	id, ver = e.draft(invManager, "export", e.w1, "", lines(900_000))
	mustOK(t, "phiếu xuất bật công tắc", e.postWith(id, ver, invManager, "u-8", true), http.StatusOK)
	e.wantPrices("phiếu xuất", v, 300_000, 250_000)
}

// Hai phiếu nhập bật công tắc, dòng ngược thứ tự, ở hai kho, chạy song song với sửa sản phẩm: không deadlock (kiểm bằng bộ
// đếm của PostgreSQL, vì yêu cầu lỗi 40P01 được chạy lại nên mã trả về không lộ ra).
func TestPost_UpdateImportPrice_NoDeadlock(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	const editor = "sua-sp@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, editor, "active"), withSplit("catalog.read", "catalog.manage"), "all", "")
	a, b := e.variant(e.w1, 0), e.variant(e.w1, 0)
	const deadlocks = "SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()"
	before := e.staff.Count(t, deadlocks)
	doc := func(wh, first, second uuid.UUID, cost int) (string, int) {
		return e.draft(invManager, "import", wh, "", fmt.Sprintf(
			`[{"variantId":%q,"quantity":1,"unitCost":%d},{"variantId":%q,"quantity":1,"unitCost":%d}]`, first, cost, second, cost))
	}
	const rounds = 20
	for i := range rounds {
		id1, v1 := doc(e.w1, a, b, 100_000+i)
		id2, v2 := doc(e.w2, b, a, 200_000+i)
		version := e.staff.CountIn(t, e.tenant, "SELECT version::int FROM catalog.variants WHERE id = $1", a)
		var recs [3]*httptest.ResponseRecorder
		var wg sync.WaitGroup
		wg.Go(func() { recs[0] = e.postWith(id1, v1, invManager, fmt.Sprintf("nd-a-%d", i), true) })
		wg.Go(func() { recs[1] = e.postWith(id2, v2, invManager, fmt.Sprintf("nd-b-%d", i), true) })
		wg.Go(func() {
			recs[2] = e.do(http.MethodPatch, "/api/v1/catalog/variants/"+a.String(), editor, fmt.Sprintf("nd-c-%d", i),
				fmt.Sprintf(`{"version":%d,"price":%d}`, version, 300_000+i))
		})
		wg.Wait()
		if recs[0].Code != http.StatusOK || recs[1].Code != http.StatusOK {
			t.Fatalf("lượt %d: ghi sổ %d %s, %d %s", i, recs[0].Code, recs[0].Body, recs[1].Code, recs[1].Body)
		}
		// Phiếu xong trước thì version biến thể đã tăng: 409 là đúng.
		if recs[2].Code != http.StatusOK && recs[2].Code != http.StatusConflict {
			t.Fatalf("lượt %d: sửa sản phẩm %d %s", i, recs[2].Code, recs[2].Body)
		}
	}
	for _, v := range []uuid.UUID{a, b} {
		if n := e.onHand(v, e.w1) + e.onHand(v, e.w2); n != 2*rounds {
			t.Errorf("tồn %d, mong %d", n, 2*rounds)
		}
	}
	time.Sleep(1200 * time.Millisecond) // backend đẩy số thống kê nhanh nhất 1 s một lần
	if n := e.staff.Count(t, deadlocks); n != before {
		t.Errorf("pg_stat_database.deadlocks tăng từ %d lên %d", before, n)
	}
}
