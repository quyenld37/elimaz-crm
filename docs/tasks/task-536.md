# Task 536 — Phạm vi kho ở đường đọc địa chỉ lấy hàng

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (task điều phối giao, không có trong
tệp PLAN; số toàn cục 536; nguồn: mục "Việc phát hiện thêm" của `docs/tasks/task-531.md`); nền: kế hoạch M3
`../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (Task M3-09, M3-41). Loại việc (quy trình mục 3): B
(nghi lỗ bảo mật: xác minh trước; kết quả: không phải lỗ, thêm test hồi quy khóa hành vi đúng)

## Chẩn đoán

Nghi vấn (Task 531): `GET /api/v1/inventory/warehouses/{id}/pickup` đọc qua `catalogRead` mà không kiểm phạm vi kho,
nên nhân viên chỉ được giao một kho có thể đọc địa chỉ, SĐT lấy hàng của kho khác.

Xác minh trên mã:

- Cả GET và PUT của route khai `x-permission: fulfillment.settings.manage` (`openapi.yaml`).
- Quyền đó là `identity.ScopeShop` (`internal/modules/identity/permissions.go:89`, test `permissions_test.go:108`):
  chỉ grant phạm vi `all` có hiệu lực; `identity.Can` bỏ qua grant theo kho, theo Page của quyền ScopeShop
  (`permissions.go:226-230`).
- Guard (`internal/httpapi/guard.go:19`) gọi `identity.Can(u, perm, nil)` trước handler → người chỉ có grant theo
  kho bị 403 trước khi tới `catalogRead`; người qua guard có quyền cài đặt vận chuyển **toàn shop**, nên không có
  "kho ngoài phạm vi" để chặn. Tenant khác: `catalogRead` chạy trong `tenancy.WithTenant`, RLS ẩn kho → 404 (đã có ca
  "kho lạ" nhưng chưa có ca tenant khác).
- Chỗ khác dùng địa chỉ lấy hàng: `fulfillment.Service.account` (`accounts.go:542`) chỉ dựng `Account` gửi hãng, không
  trả qua API. `CarrierOptions.pickup` là cờ boolean, không phải địa chỉ.

Kết luận: **không có lỗ**. Thiếu test giữ hành vi: không ca nào cho grant theo kho của `fulfillment.settings.manage`
hay tenant khác ở route này; nếu ai đổi quyền sang ScopeByTarget (hay route sang quyền theo kho) thì không test nào đỏ.

Rà các đường đọc kho khác cùng loại (mọi operation có tham số kho, `openapi.yaml`):

| Operation | Quyền (loại) | Kiểm kho |
|---|---|---|
| listWarehouses | inventory.read (ByTarget) | chỉ kho có quyền (`handlers_inventory.go`) |
| listBalances | inventory.read (ByTarget) | `canAt` bắt buộc (`handlers_lists.go:182`) |
| listProducts `?warehouseId` | catalog.read (None) | `canAt(inventory.read)` khi lọc kho (`handlers_lists.go:91`) |
| listStockDocuments | inventory.read (ByTarget) | `canAt` hoặc `readableWarehouses` |
| listAgedReservations | inventory.aged.read (ByTarget) | `canAt` (`handlers_inventory_aged.go:95`) |
| getInventoryStock, getInventoryMovements | report.inventory.read (ByTarget) | `reporting.DataScope` |
| listLegacyReturns | inventory.legacy_return.create (ByTarget) | `canAt` / `readableWarehouses` |
| listOpeningStocktakes | inventory.read (ByTarget) | nhánh này: chưa làm (`ErrNotImplemented`); bản trên main (Task 262) do 262 kiểm |
| listOrders, listCarrierAccounts `?warehouseId` | quyền None | không trả dữ liệu kho; đã có phạm vi riêng |

Không thấy đường đọc kho nào bỏ kiểm phạm vi.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không (chỉ thêm test).
- Gói phụ thuộc ngược (go list): không đổi mã sản xuất; chỉ `internal/httpapi` (test).
- Operation OpenAPI bị chạm, oasdiff: không (chỉ test getWarehousePickup, setWarehousePickup).
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: test mới `TestWarehousePickupAPI_ScopeAndTenant` (`internal/httpapi/carrier_accounts_test.go`), cùng
  `TestWarehousePickupAPI`, `TestWarehousePickupAPI_Get`; ci-task chạy gói httpapi.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `newCAEnv`, `caEnv.send`, `testkit.Staff.Grant`
  (phạm vi `warehouse`), `Staff.Tenant`, `caEnv.count`.
- Dùng lại / viết mới vì: dùng lại hết; không thêm helper.

## Soát thiết kế

Chỉ chạm test và tài liệu. 5.1–5.6, 5.8–5.12: không áp dụng (không đổi mã sản xuất). 5.7 ngữ cảnh shop: test kiểm
tenant B không thấy kho của tenant A (RLS qua `tenancy.WithTenant`). 6.1–6.12: không áp dụng (không đổi đường ghi,
khóa, tiền). 6.13 quyền: test kiểm mặc định từ chối với grant theo kho của quyền ScopeShop ở cả GET và PUT, PUT bị từ
chối không ghi gì (version, audit không đổi).

## Quyết định thay chủ shop

- QĐ-536-1: không đổi mã sản xuất, chỉ thêm test hồi quy và ghi threat model. Lý do: quyền của route là ScopeShop nên
  phạm vi kho không áp dụng (người được phép là người cài đặt vận chuyển toàn shop, đúng spec 04 mục 11 và luật Task
  315). Phương án khác: chuyển route sang quyền theo kho (vd `fulfillment.ship` + `canAt`) — đổi loại phạm vi của quyền
  đã có là trái luật `permissions.go` ("không đổi loại phạm vi của quyền đã có") và mở rộng ai được sửa địa chỉ lấy
  hàng; không làm.
- QĐ-536-2: test "đỏ trước" không có được vì không có lỗi. Thay bằng kiểm đột biến: tạm đổi
  `fulfillment.settings.manage` sang `ScopeByTarget` trên máy, test mới đỏ; trả lại, test xanh (bằng chứng dưới).
- QĐ-536-3: không `git merge main` trước reviewer. Điều phối dặn chỉ gộp main sau khi 527, 531 vào main; lúc làm
  (`git merge-base --is-ancestor`) cả hai chưa có trên main (main 3b9caaa0). Task chỉ thêm một test và một dòng tài
  liệu, nên xung đột khi điều phối gộp gần như không có. Cũng vì vậy ci-task chạy với `CRM_BASE_BRANCH=task-531`
  (lượt đầu so với main chọn `ALL` vì gồm cả phần 527/531, bị dừng giữa chừng do giới hạn 10 phút của lệnh nền,
  chưa có kết quả). Phương án khác: gộp main ngay — trái lời dặn điều phối, kéo 527/531 vào bản review.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Grant `fulfillment.settings.manage` theo kho (đúng kho MAIN) → 403 ở GET và PUT; PUT không ghi (`pickup_phone` vẫn rỗng, 0 audit `inventory.warehouse.pickup`); quản lý toàn shop của A vẫn đọc được, version 1 | `TestWarehousePickupAPI_ScopeAndTenant` (2 ca đầu + 3 kiểm cuối) | `go test -race -count=1 -run '^(TestWarehousePickupAPI_ScopeAndTenant\|TestWarehousePickupAPI_Get\|TestWarehousePickupAPI)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 4.154s` |
| Tenant B (quản lý toàn shop) đọc, ghi kho của A → 404, thân trả không có địa chỉ | `TestWarehousePickupAPI_ScopeAndTenant` (ca "tenant B, đọc/ghi") | như trên | như trên |
| Test bắt được đột biến: đổi tạm quyền sang `ScopeByTarget` → đỏ; trả lại → xanh | `TestWarehousePickupAPI_ScopeAndTenant` | `sed` đổi `permissions.go:89`, `go test -count=1 -v -run '^TestWarehousePickupAPI_ScopeAndTenant$' ./internal/httpapi/`, rồi trả lại (git status: `permissions.go` không đổi) | `theo kho, đọc: 200 …`, `theo kho, ghi: 200 …`, `có audit ghi địa chỉ: 1`, `--- FAIL: TestWarehousePickupAPI_ScopeAndTenant` |
| Cổng tĩnh + test gói httpapi (-race) | cả gói `internal/httpapi` | `CRM_BASE_BRANCH=task-531 scripts/agent/ci-task.sh` | `REMOTE-TEST XANH …/runs/46189931273`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh ec57b5fd…)` (static 6 ph 52 s, test 2 ph 35 s) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1). Không có phát hiện về tính đúng hay an toàn. Reviewer kiểm độc lập: hợp đồng GET/PUT khai
`fulfillment.settings.manage` (ScopeShop), `identity.Can` bỏ grant không phải `all`, guard chặn trước handler; chỉ hai
câu SQL đọc địa chỉ lấy hàng (`queries/inventory/pickup.sql`, `queries/fulfillment/accounts.sql`), câu thứ hai chỉ dựng
`Account.Pickup` làm điểm gửi cho hãng; bảng rà đường đọc theo kho khớp mã, không đường nào bỏ sót. Ghi chú không bắt
buộc (giữ nguyên): kiểm `strings.Contains(raw, "Hàng Bài")` ở ca 403/404 ít sức nặng vì kho A chưa ghi địa chỉ; chốt
thật là mã trạng thái và các kiểm "không ghi".
