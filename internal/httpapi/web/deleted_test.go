package web_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// deleteOrder xóa đơn id bằng order.Writer.Delete (nhân viên chủ shop của env), như lệnh deleteOrder của CRM.
func (c *cancelEnv) deleteOrder(id uuid.UUID) {
	c.t.Helper()
	w := order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	a := order.Actor{TenantID: c.tenant, UserID: c.owner.UserID, Type: "staff"}
	c.app(func(tx pgx.Tx) error {
		o, err := order.Get(c.t.Context(), tx, c.seller, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = w.Delete(c.t.Context(), tx, c.seller, id, o.Version, a, time.Now().UTC())
		return err //nolint:wrapcheck // test
	})
}

// Đơn đã bị shop xóa có trạng thái riêng với website (chủ shop chốt 24/12/2026), ở cả hai tình huống: đơn còn sống bị
// xóa, và đơn khách đã hủy rồi mới bị xóa. Tra đơn: 200, status và displayStatus là deleted, chỉ còn mã ngoài và mã đơn
// (không dòng, không tiền, không vận đơn, không hủy được). Luồng thay đổi: cả hai đơn xuất hiện sau lệnh xóa với trạng
// thái deleted, không shipmentStatus. Đơn chưa xóa không đổi hành vi.
func TestWebDeletedOrder_HTTP(t *testing.T) {
	t.Parallel()
	c := newCancelEnv(t)
	v := c.product("PD", "[]").Variants[0].ID
	c.stock(v, 10)
	liveRef, liveID := c.placeOne(v, 51)
	cancelledRef, cancelledID := c.placeOne(v, 52)
	keptRef, _ := c.placeOne(v, 53)
	if rec := c.cancel(c.cancelKey, cancelledRef, "k-del-1", `{}`); rec.Code != http.StatusOK {
		t.Fatalf("khách hủy trước khi shop xóa: %d %s", rec.Code, rec.Body.String())
	}
	t0 := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	c.setTimes(t0, t0) // mọi đơn "đổi lần cuối" một giờ trước: chỉ lệnh xóa mới đưa đơn vào luồng thay đổi
	c.deleteOrder(liveID)
	c.deleteOrder(cancelledID)

	for name, ref := range map[string]string{"đơn còn sống bị xóa": liveRef, "đơn đã hủy rồi xóa": cancelledRef} {
		rec := c.get(c.readKey, ordersPath+"/"+ref)
		var got map[string]any
		if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &got) != nil {
			t.Fatalf("%s, tra đơn: %d %s", name, rec.Code, rec.Body.String())
		}
		lines, _ := got["lines"].([]any)
		if got["status"] != "deleted" || got["displayStatus"] != "deleted" || got["externalRef"] != ref || got["code"] == "" ||
			len(lines) != 0 || got["grandTotal"] != float64(0) || got["merchandise"] != float64(0) ||
			got["shippingFee"] != float64(0) || got["discount"] != float64(0) || got["cancellable"] != false ||
			got["shipment"] != nil || got["deliveredAt"] != nil {
			t.Errorf("%s, tra đơn: %s", name, rec.Body.String())
		}
		for _, detail := range []string{"350000", "380000", "variantId", "sku"} {
			if strings.Contains(rec.Body.String(), detail) {
				t.Errorf("%s: tra đơn đã xóa còn chi tiết %q: %s", name, detail, rec.Body.String())
			}
		}
	}
	rec := c.get(c.readKey, ordersPath+"/"+keptRef)
	var kept webView
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &kept) != nil || kept.Status != "new" ||
		kept.DisplayStatus != "new" || !kept.Cancellable || len(kept.Lines) != 1 || kept.GrandTotal != 380000 {
		t.Errorf("đơn chưa xóa đổi hành vi: %d %s", rec.Code, rec.Body.String())
	}

	c.checkDeletedChanges(t0, []string{liveRef, cancelledRef}, keptRef)
}

// checkDeletedChanges kiểm luồng thay đổi sau mốc t0: đúng các đơn đã xóa deleted với trạng thái deleted; từ trước t0
// còn có đơn kept chưa xóa, trạng thái new như cũ.
func (c *cancelEnv) checkDeletedChanges(t0 time.Time, deleted []string, keptRef string) {
	t := c.t
	t.Helper()
	rec := c.get(c.readKey, ordersPath+"/changes?since="+url.QueryEscape(t0.Add(time.Second).Format(time.RFC3339)))
	var b changesBody
	if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &b) != nil || len(b.Items) != 2 || b.HasMore {
		t.Fatalf("luồng thay đổi sau lệnh xóa (mong đúng hai đơn đã xóa): %d %s", rec.Code, rec.Body.String())
	}
	seen := map[string]bool{}
	for _, it := range b.Items {
		seen[it.ExternalRef] = true
		if it.Status != "deleted" || it.DisplayStatus != "deleted" || it.ShipmentStatus != "" || it.DeliveredAt != nil ||
			!it.ChangedAt.After(t0) {
			t.Errorf("dòng thay đổi của đơn đã xóa %s: %+v", it.ExternalRef, it)
		}
	}
	for _, ref := range deleted {
		if !seen[ref] {
			t.Errorf("luồng thay đổi thiếu đơn đã xóa %s: %v", ref, seen)
		}
	}
	rec = c.get(c.readKey, ordersPath+"/changes?since="+url.QueryEscape(t0.Add(-time.Second).Format(time.RFC3339)))
	if json.Unmarshal(rec.Body.Bytes(), &b) != nil || len(b.Items) != 3 {
		t.Fatalf("luồng thay đổi từ trước t0: %s", rec.Body.String())
	}
	for _, it := range b.Items {
		if it.ExternalRef == keptRef && (it.Status != "new" || it.DisplayStatus != "new") {
			t.Errorf("đơn chưa xóa trong luồng thay đổi: %+v", it)
		}
	}
}

// Hai enum gửi website phải giữ đủ giá trị của enum gốc, cộng đúng một giá trị deleted (chép tay trong openapi.yaml:
// thêm trạng thái hay nhãn mới vào enum gốc mà quên bản của website thì test này đỏ).
func TestWebOrderEnumsCoverOrder(t *testing.T) {
	t.Parallel()
	status := map[string]bool{}
	for _, v := range gen.WebOrderStatus("").AllValues() {
		status[string(v)] = true
	}
	for _, v := range gen.OrderStatus("").AllValues() {
		if !status[string(v)] {
			t.Errorf("WebOrderStatus thiếu %q của OrderStatus", v)
		}
	}
	if !status[order.WebStatusDeleted] || len(status) != len(gen.OrderStatus("").AllValues())+1 {
		t.Errorf("WebOrderStatus phải là OrderStatus cộng deleted: %v", status)
	}
	label := map[string]bool{}
	for _, v := range gen.WebOrderLabel("").AllValues() {
		label[string(v)] = true
	}
	for _, v := range gen.OrderLabel("").AllValues() {
		if !label[string(v)] {
			t.Errorf("WebOrderLabel thiếu %q của OrderLabel", v)
		}
	}
	if !label[order.WebStatusDeleted] || len(label) != len(gen.OrderLabel("").AllValues())+1 {
		t.Errorf("WebOrderLabel phải là OrderLabel cộng deleted: %v", label)
	}
}
