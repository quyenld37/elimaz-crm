package httpapi

import (
	"bytes"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// DS-3 (chủ shop 30/12/2026): tài khoản mang đúng quyền của nhóm Kế toán mặc định (identity.DefaultRoles, không phải vai
// trò cũ "accountant" của các test khác) đi hết luồng đối soát qua HTTP: tạo phiên tải → tải tệp → hoàn tất → nhập bảng
// kê → chốt, đều 2xx. Điều chỉnh sổ COD (xem trước và ghi) → 403: vẫn chỉ chủ shop.
func TestAccounting_CanImportEndToEnd(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	const email = "ke-toan-mac-dinh@elimaz.test"
	i := slices.IndexFunc(identity.DefaultRoles, func(r identity.RoleDef) bool { return r.Key == "accounting" })
	perms := make([]string, 0, len(identity.DefaultRoles[i].Permissions))
	for _, p := range identity.DefaultRoles[i].Permissions {
		perms = append(perms, string(p))
	}
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), perms, "all", "")

	shop, user := e.newCodShop()
	sid := e.codShipment(shop, user, 100000, []string{"picked_up", "delivered"})
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE fulfillment.shipments SET tracking_code = 'FK0009', carrier_account_id = $2,
			carrier_key = $3, status = 'delivered', partial = false, delivered_at = now() WHERE id = $1`,
			sid, shop.Account, shiptest.CarrierKey)
		return err //nolint:wrapcheck // test
	})

	body := []byte("ma_van_don,tien_cod,phi_van_chuyen,phi_khac,thuc_nhan\nFK0009,100000,10000,0,90000\n")
	code, up := e.send(http.MethodPost, "/api/v1/files/uploads", email,
		fmt.Sprintf(`{"purpose":"cod_statement","fileName":"bk.csv","contentType":"text/csv","sizeBytes":%d}`, len(body)))
	if code != http.StatusCreated && code != http.StatusOK {
		t.Fatalf("tạo phiên tải: %d %v", code, up)
	}
	fileID, err := uuid.Parse(fmt.Sprint(up["fileId"]))
	if err != nil {
		t.Fatalf("fileId: %v", up)
	}
	if err := e.files.Put(t.Context(), files.BucketTmp, files.TmpKey(e.tenant, fileID), bytes.NewReader(body),
		int64(len(body)), "text/csv"); err != nil {
		t.Fatal(err)
	}
	if code, b := e.send(http.MethodPost, "/api/v1/files/"+fileID.String()+"/complete", email, ""); code != http.StatusOK {
		t.Fatalf("hoàn tất tải: %d %v", code, b)
	}
	code, st := e.send(http.MethodPost, "/api/v1/cod-statements", email, importBody(shop.Account, fileID, ""))
	if code != http.StatusAccepted {
		t.Fatalf("nhập: %d %v", code, st)
	}
	id, _ := st["id"].(string)
	e.staff.DrainJobs(t, queue.NewWorker(e.staff.App, e.events.JobHandlers(), queue.WorkerOptions{
		WorkerID: "w-" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, e.cash.CommandHandlers()),
	}))
	version := matchedVersion(t, e, email, id)
	code, got := e.send(http.MethodPost, "/api/v1/cod-statements/"+id+"/confirm", email, fmt.Sprintf(`{"version":%d}`, version))
	if done, _ := got["statement"].(map[string]any); code != http.StatusOK || done["status"] != "confirmed" {
		t.Fatalf("chốt: %d %v", code, got)
	}
	for _, path := range []string{"/api/v1/cod/adjustments/preview", "/api/v1/cod/adjustments"} {
		if code, b := e.send(http.MethodPost, path, email, `{}`); code != http.StatusForbidden || b["error"] != "forbidden" {
			t.Errorf("%s: %d %v, mong 403 forbidden", path, code, b)
		}
	}
}

// matchedVersion đọc bảng kê id như email, đòi trạng thái matched và trả version để chốt.
func matchedVersion(t *testing.T, e *m3Env, email, id string) int64 {
	t.Helper()
	code, got := e.send(http.MethodGet, "/api/v1/cod-statements/"+id, email, "")
	head, _ := got["statement"].(map[string]any)
	if code != http.StatusOK || head["status"] != "matched" {
		t.Fatalf("sau khi đọc tệp: %d %v, mong matched", code, head)
	}
	version, _ := head["version"].(float64)
	return int64(version)
}
