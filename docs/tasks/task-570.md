# Task 570 — S1 xóa mềm 30 ngày: sản phẩm, khách, nhà cung cấp (HV23)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

Nguồn: bảng đề xuất task rà UI 29/11 (dòng S1, ngoài tệp PLAN), HV23 ở `docs/mockups/ux-2911/bo-component.html`
(chủ shop chốt vòng 3). Phạm vi S1: backend + migration. Spec 05 mục 0: "Xóa mềm (`deleted_at`) cho dữ liệu danh mục".
Thiết kế: `docs/adr/0049-xoa-mem-30-ngay.md` (viết trước mã).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences):
  - Mới: `catalog.Writer.DeleteProduct`, `catalog.Writer.RestoreProduct`, `catalog.ListDeletedProducts`,
    `catalog.PurgeDeleted`, `catalog.DeletedProduct`, `catalog.ErrCodeDeleted`;
    `customer.Writer.DeleteCustomer`, `customer.Writer.RestoreCustomer`, `customer.ListDeleted`, `customer.PurgeDeleted`,
    `customer.DeletedCustomer`, `customer.ErrCustomerDeleted`, `customer.ErrIdentityTaken`, `customer.ErrRestoreExpired`;
    `inventory.DeleteSupplier`, `inventory.RestoreSupplier`, `inventory.ListDeletedSuppliers`,
    `inventory.PurgeDeletedSuppliers`, `inventory.DeletedSupplier`, `inventory.ErrSupplierInUse`,
    `inventory.ErrRestoreExpired`, `inventory.SoftDeleteDays`, `customer.SoftDeleteDays` (catalog dùng lại
    `catalog.RestoreDays` của ảnh). Mã khôi phục trùng SĐT dùng lại `customer.ErrIdentityTaken` /
    `*customer.IdentityTakenError` có sẵn (409 `identity_taken` kèm `ownerId`), không thêm mã `customer_identity_taken`.
  - Đổi hành vi, giữ chữ ký: `catalog.Writer.CreateProduct` (mã của mẫu đã xóa → `ErrCodeDeleted`);
    `inventory.ListSuppliers`, `inventory.UpdateSupplier`, `inventory.CreateDocument` (nhà cung cấp đã xóa: không liệt
    kê, sửa/gắn phiếu → `ErrNotFound`); `customer.FindOrCreateForOrder` (CustomerID đã xóa → `ErrCustomerDeleted`);
    các đường ghi của nhân viên lên hồ sơ khách (`UpdateCustomer`, `AddIdentity`, `AddAddress`/`UpdateAddress`/
    `DeleteAddress`, `AttachChannelIdentity` qua `lockOwner`; `AddTag`/`RemoveTag`, `AddNote` qua `liveRootOf`;
    `MergeCustomers`, `UndoMerge` qua `LockCustomers.deleted`) → khách đã xóa là `ErrNotFound`; `SetDoNotContact`,
    `MergeCandidates` không đổi (vô hại: nhóm đã xóa không còn danh tính nên không thành ứng viên gộp); `customer.Search`, `customer.List` (bỏ khách đã xóa); `customer.Customer` thêm trường
    `DeletedAt *time.Time` (struct literal ở chỗ khác dùng tên trường nên không gãy).
  - Nơi gọi ở module khác của các hàm đổi hành vi: `FindOrCreateForOrder` từ `order/create_m2.go` (lên đơn),
    `order/returns.go:318` (đơn đổi hàng của đơn cũ), `conversation/internal/live/claim.go:327` (ghi nhận comment
    live) → khách đã xóa nhận 409 `customer_deleted` (thao tác của nhân viên, khôi phục khách trước);
    `AttachChannelIdentity` từ `conversation/internal/send/private_reply.go` (tin riêng đã gửi): khách đã xóa →
    bỏ gắn PSID, tin vẫn sent (sửa sau review, `TestPrivateReply_RecipientOfDeletedCustomer`).
  - Không đổi `customer.RootOf`, `customer.LockRoot`, đường chỉ số (đơn đang giao của khách vừa xóa vẫn cập nhật chỉ
    số) — cố ý, xem ADR-49 mục 1.
- Gói phụ thuộc ngược (go list): `internal/modules/catalog`, `customer`, `inventory` ← `internal/httpapi`, `cmd/crm`,
  `internal/modules/order`, `conversation`, `promotion`, `reporting`, `internal/wiring/*`, `internal/queries`. Chỉ
  `httpapi`, `cmd/crm` gọi ký hiệu mới.
- Operation OpenAPI bị chạm, oasdiff: thêm (không phá) `deleteProduct`, `restoreProduct` (POST
  `/api/v1/catalog/products/{id}/delete|restore`), `listDeletedProducts` (GET `/api/v1/catalog/deleted-products`),
  `deleteCustomer`, `restoreCustomer`, `listDeletedCustomers` (`/api/v1/deleted-customers`), `deleteSupplier`,
  `restoreSupplier`, `listDeletedSuppliers` (`/api/v1/inventory/deleted-suppliers`); schema `Customer` thêm `deletedAt`
  (tùy chọn); schema mới `SoftDeleteRequest`, `DeletedItem`; `x-error-codes` thêm `product_code_deleted`,
  `customer_deleted`, `supplier_in_use` (`restore_expired`, `identity_taken`, `supplier_name_taken` có sẵn). Hằng
  `codeRestoreExpired` dời từ errors_catalog.go sang errors.go (nhiều vùng dùng).
- Chỗ dùng trên màn hình: `console/src/api/**` sinh lại; câu tiếng Việt cho 3 mã lỗi mới (`restore_expired` đã có câu) ở `console/src/app/errors.ts`.
  Nút xóa, thư mục "Đã xóa", khôi phục trên màn Sản phẩm/Khách/Nhà cung cấp: **không làm ở S1** (S1 = backend +
  migration; màn đi theo M4 Sản phẩm + Kho, M5 Khách của bảng rà UI) — ghi ở "Khác kế hoạch".
- Câu sqlc, bảng, pha migration: migration `0544_soft_delete_30d.sql` (số trống kế tiếp sau 0543 trên main; đã kiểm mọi
  nhánh `task-*`) và `0743_customers_v_deleted_at.sql` (view phải định nghĩa lại sau 0605, xem QĐ-570-9). Mở rộng: cột `deleted_by`, `purged_at` cho `catalog.products`; `deleted_at`, `deleted_by`,
  `purged_at` cho `customer.customers`, `inventory.suppliers`; bảng mới `customer.customer_deleted_identities`; nối
  `deleted_at` vào cuối `customer.customers_v` (0743); GRANT cột, `GRANT DELETE ON customer.birthday_profiles` (dọn). Thu hẹp (có dòng `-- contract:`): thay unique
  `suppliers_name_key` bằng unique từng phần cùng tên (`WHERE deleted_at IS NULL`).
  Câu sqlc mới/sửa: `queries/catalog/products.sql` (xóa, khôi phục, danh sách đã xóa, dọn, mã đã xóa),
  `queries/catalog/sellers.sql` (`ListSellerIDs`), `queries/customer/softdelete.sql` (mới), `queries/customer/write.sql`
  (`LockCustomer` trả `live`), `queries/customer/merge.sql` (`LockCustomers` trả `deleted`),
  `queries/customer/customers_base.sql` (`deleted_at`), `queries/customer/search.sql` (`ListRoots`, `ListSearchRoots`
  lọc), `queries/customer/tagrules.sql` (`LockRootsAfter` lọc), `queries/inventory/suppliers.sql` (lọc + câu mới),
  `queries/conversation/followups.sql`, `queries/webcatalog/flash_current.sql`;
  `internal/modules/reporting/customers_export_dynsql.go`. Đã xem và cố ý không đổi: `promotion/flash.sql#VariantSeller`
  (sau đó `catalog.VariantForSale` đã từ chối mẫu đã xóa), `ord/requests.sql#RequestWantVariants` (hiển thị yêu cầu cũ:
  lịch sử), `ord/fallback.sql#FallbackVariantsBySKU` (tạo đơn kiểm `sellable`), `catalog/imports.sql` (lỗi "mã thuộc
  mẫu đã xóa" đã có ở importer), `promotion/birthday.sql` (hồ sơ sinh nhật đã dừng khi xóa khách).
  Không lọc (lịch sử theo mã, cố ý): đơn cũ, phiếu kho, sổ tồn, báo cáo quá khứ, `webcatalog/changes.sql`; kho vẫn
  nhập/xuất/kiểm biến thể của mẫu đã xóa (hàng thật còn trên kệ).
- Test sẽ chạy: test mới ở `internal/modules/catalog` (`softdelete_test.go`), `customer` (`softdelete_test.go`),
  `inventory` (`suppliers_softdelete_test.go`), `internal/httpapi` (`handlers_softdelete_test.go`),
  `reporting` (`TestCustomerRows_SkipsDeleted`), `webcatalog` (`flash_softdelete_test.go`), `conversation/automation`
  (`followup_softdelete_test.go`), `cmd/crm` (`softdelete_test.go`), `errors_snapshot_test.go`, test di trú cũ
  (`TestMigrateM1CashData`, `TestMigrateM1Data`, `TestReturnItemsQty_BackfillM2`, `TestMigration0605CustomersView`,
  `TestSchemaViewsAndRules`), `tests/arch` (ci-task); ci-task chạy toàn bộ test (migration có dòng `-- contract:`);
  `console` `errors.test.ts`, tsc, eslint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (schedules.CleanupFunc,
  db.Savepoint, tenancy), mẫu xóa mềm có sẵn: ảnh mẫu (`catalog.DeleteImage`/`RestoreImage`, `RestoreDays = 30`,
  `ErrRestoreExpired` → `restore_expired` 410), chiến dịch web (`deleteWebCampaign`), nhãn hội thoại; hàm dọn theo
  tenant `order.FallbackFilesCleanup` (lịch `platform.cleanup_tenant`).
- Dùng lại / viết mới vì: test HTTP dùng lại `customerAPIEnv` (tách `serve()` khỏi `newCustomerAPIEnv`, đổi cấu trúc,
  không đổi hành vi) để không lặp đoạn dựng máy chủ; `inventory.lockSupplier` mới gom đoạn khóa + so version của
  `UpdateSupplier` và `DeleteSupplier` (jscpd báo trùng). dùng lại `schedules.CleanupFunc` + `RegisterTenantCleanup` cho việc dọn 30 ngày (không lịch
  mới); mã lỗi `restore_expired`, `version_conflict`, `not_found`, `supplier_name_taken` có sẵn; `Writer.productChanged`
  + `audit` của catalog. Viết mới hàm xóa/khôi phục trong từng module (logic nghiệp vụ ở lại module, ba lý do thay đổi
  khác nhau: tem barcode, danh tính khách, phiếu nháp); hằng 30 ngày khai ở mỗi module (catalog đã có `RestoreDays`
  của ảnh, dùng lại chính hằng đó cho mẫu).

## Soát thiết kế

5.1 Chủ dữ liệu: cột, bảng mới nằm trong schema của chủ (catalog, customer, inventory). 5.2 Không ghi bảng module khác:
mỗi module tự xóa/khôi phục/dọn; httpapi chỉ gọi public API. 5.3 Module khác đọc qua view: conversation, promotion,
reporting lọc bằng cột mới `customers_v.deleted_at` (nối cuối, docs/views.md cập nhật); webcatalog, promotion, order
lọc mẫu qua `products_v.deleted_at`/`variants_v.sellable`. 5.4 Nguyên tử: xóa khách = đặt mốc cho cả nhóm + dời danh
tính + dừng hồ sơ sinh nhật trong một transaction. 5.5 Sau commit: `product.updated` qua `events.Emit` (website gỡ
mẫu). 5.6 Gọi ra ngoài: không áp dụng. 5.7 Tenant: mọi câu trong WithTenant/WriteTx; bảng mới có RLS, unique, khóa
ngoại ghép tenant_id; test tenant khác 404. 5.8 Module không nhập net/http. 5.9 Đường ghi mới có `IdempotencyKey`,
`x-permission` (catalog.manage, customer.write, inventory.suppliers.manage). 5.10 Valkey: không áp dụng. 5.11 Không
thư viện mới. 5.12 Theo mẫu: catalog Writer (version, event, audit), sentinel trong module, đổi HTTP ở errors_<vùng>.go.

6.1 Đồng thời: xóa/khôi phục khóa dòng (`FOR UPDATE`) rồi so `version`; hai người cùng version → đúng một người
thành công (test). Khôi phục khách chèn lại danh tính: unique `customer_identities_value_key` là trọng tài; đụng →
`ErrIdentityTaken`, savepoint lùi, không đổi gì. 6.2 Gửi lại: khóa chống trùng. 6.3 Thứ tự khóa: khách khóa nhóm theo
id tăng dần (cùng `LockCustomers` của gộp) → `customer_identities` → `customer_deleted_identities` (thêm vào ADR-46 nhóm
5 ngay sau `customer_identities`) → `birthday_profiles`; nhà cung cấp `suppliers` → `stock_documents` (nhóm 11, đọc
phiếu nháp không khóa sau khi giữ dòng nhà cung cấp; tạo phiếu nhập giữ `FOR SHARE` nhà cung cấp nên không chen được);
mẫu chỉ khóa một dòng `products`. Dọn: `FOR UPDATE SKIP LOCKED`, tối đa 500 dòng mỗi loại mỗi lần. 6.4 Lỗi tạm: WriteTx
có sẵn chạy lại; hàm dọn gán lại biến trong thân. 6.5 READ COMMITTED + khóa dòng. 6.6 Việc dọn lỗi: lịch cleanup thử ở
kỳ sau. 6.7, 6.8 không áp dụng: không gọi ra ngoài. 6.9 Câu có index (`*_deleted` từng phần). 6.10 Tiền: không áp dụng.
6.11 Quy luật: "dòng đã xóa không hiện ở danh sách/tìm; khôi phục trong 30 ngày đưa về đúng như trước" — test bảng ca.
6.12 Dữ liệu cá nhân: audit xóa khách chỉ mang mã khách, không tên/SĐT; dọn xóa SĐT đã cất, địa chỉ, tên, hồ sơ sinh
nhật. 6.13 Quyền: kiểm ở API qua `x-permission`; test 403 cho vai trò thiếu quyền.

## Quyết định thay chủ shop

- QĐ-570-1: Mã mẫu, SKU, barcode của mẫu đã xóa vẫn giữ chỗ (kể cả sau dọn); tạo trùng → `product_code_deleted`.
  Vì tem barcode đã in. Phương án khác: unique từng phần (không làm được với SKU/barcode ở bảng biến thể).
- QĐ-570-2: Xóa khách nhả SĐT/PSID ngay (dời sang `customer_deleted_identities`); khôi phục đụng danh tính đã thuộc
  khách khác → từ chối `identity_taken` (mã có sẵn, kèm `ownerId`). Phương án khác: giữ danh tính tại chỗ (đơn mới dính vào hồ sơ ẩn),
  tự khôi phục khi SĐT quay lại (trái ý người xóa).
- QĐ-570-3: Tên nhà cung cấp chỉ duy nhất giữa các nhà cung cấp chưa xóa; khôi phục trùng tên → `supplier_name_taken`.
- QĐ-570-4: Không chặn xóa mẫu còn tồn (hàng thật vẫn nhập/xuất/kiểm được, báo cáo tồn vẫn thấy); chặn xóa nhà cung
  cấp đang có phiếu nhập nháp (`supplier_in_use`). Không chặn xóa khách có đơn (đơn giữ bản chụp).
- QĐ-570-5: Dọn sau 30 ngày = đặt `purged_at` (hết khôi phục), không `DELETE` dòng (khóa ngoại của chứng từ); khách:
  xóa SĐT đã cất, hồ sơ sinh nhật, xóa sạch địa chỉ, tên thành "Khách đã xóa"; nhà cung cấp: SĐT, ghi chú rỗng.
- QĐ-570-6: Quyền dùng quyền sửa có sẵn (catalog.manage, customer.write, inventory.suppliers.manage), không thêm quyền
  mới: 30 ngày lấy lại được và có audit.
- QĐ-570-7: Màn hình "Đã xóa" và nút xóa để cho M4/M5 (chuyển màn sang ui/), S1 chỉ làm API.
- QĐ-570-8: Câu trên đường lên đơn/khóa khách (`LockCustomer`, `GetLiveRootOf`, `LockCustomers`) đọc trạng thái xóa
  bằng `to_jsonb(c) ->> 'deleted_at'` thay vì nhắc cột: test di trú dữ liệu cũ (cash, fulfillment, order) dựng đơn bằng
  mã hiện tại trên lược đồ trước 0544, cùng luật Task 516 ("không nhắc cột mới trên đường dựng dữ liệu"). Kiểm "đã
  xóa" làm dưới khóa dòng (`LockCustomer` FOR UPDATE), xóa song song phải chờ. Phương án khác: sửa ba test di trú
  (không làm: test của task khác, đúng ý đồ của chúng).
- QĐ-570-9: `customers_v` nối cột ở migration riêng số 0743 (ngoài dải 05xx của M5): view có bản mới nhất ở 0605;
  database dựng mới chạy 0544 trước 0605 sẽ lỗi "cannot drop columns from view". Đã kiểm 0743 trống trên main và mọi
  nhánh `task-*`. Phương án khác: bỏ cột view, module khác JOIN bảng (cấm: chỉ đọc view công bố).
- QĐ-570-10: Hàm dọn khách khóa cả nhóm bằng `SKIP LOCKED` (không bao giờ chờ khóa) và chỉ dọn nhóm khóa được đủ hồ
  sơ: tránh deadlock với khôi phục (khóa theo id tăng dần). Test `TestPurgeDeleted_SkipsGroupWithLockedMember`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mẫu: xóa ẩn khỏi đọc, không bán được (`variants_v.sellable`), "Đã xóa" có, khôi phục về như trước, mỗi lần một `product.updated` + audit; sửa/xóa lần hai mẫu đã xóa → not found | `TestDeleteProduct_HidesThenRestores` (catalog) | `go test -race -count=1 -run '^(TestDeleteProduct_HidesThenRestores\|TestDeleteProduct_VersionTenantSeller\|TestDeleteProduct_ConcurrentOnce\|TestCreateProduct_CodeHeldByDeleted\|TestRestoreProduct_ExpiredAndPurge)$' ./internal/modules/catalog/` | `ok elimaz.com.vn/crm/internal/modules/catalog 2.146s` |
| Mẫu: version lệch, người bán khác, tenant khác (xóa, Đã xóa, khôi phục) | `TestDeleteProduct_VersionTenantSeller` | như trên | ok |
| Mẫu: hai người xóa cùng lúc → đúng một người thành công | `TestDeleteProduct_ConcurrentOnce` | như trên | ok |
| Mẫu: mã của mẫu đã xóa giữ chỗ → `ErrCodeDeleted` | `TestCreateProduct_CodeHeldByDeleted` | như trên | ok |
| Mẫu: quá 30 ngày không hiện, không khôi phục (`ErrRestoreExpired`); dọn đặt purged_at, chạy lại 0 dòng | `TestRestoreProduct_ExpiredAndPurge` | như trên | ok |
| Nhà cung cấp: ẩn ở danh sách (cả lưu trữ), không sửa, không gắn phiếu; tên dùng lại được; khôi phục trùng tên → `ErrSupplierNameTaken` không đổi gì; khôi phục đủ dữ liệu | `TestSupplierSoftDelete_HideRestoreNameReuse` | `go test -race -count=1 -run '^(TestSupplierSoftDelete_HideRestoreNameReuse\|TestSupplierSoftDelete_InUseByDraft\|TestSupplierSoftDelete_TenantExpiredPurge\|TestSupplier_OnImportOnly)$' ./internal/modules/inventory/` | `ok elimaz.com.vn/crm/internal/modules/inventory 2.205s` |
| Nhà cung cấp: còn phiếu nhập nháp → `ErrSupplierInUse`; phiếu đã ghi sổ vẫn đọc ra tên | `TestSupplierSoftDelete_InUseByDraft` | như trên | ok |
| Nhà cung cấp: tenant khác, quá hạn, dọn xóa SĐT, ghi chú, giữ tên | `TestSupplierSoftDelete_TenantExpiredPurge` | như trên | ok |
| Khách: xóa từ hồ sơ con → cả nhóm; SĐT nhả (đơn mới cùng SĐT tạo khách mới); không ở tìm/danh sách; đọc theo mã có `DeletedAt`; sửa, thêm SĐT, gộp hai chiều, xóa lần hai → not found; lên đơn với mã khách → `ErrCustomerDeleted`; khôi phục trùng SĐT → `IdentityTakenError` không đổi gì; khôi phục đưa danh tính, sinh nhật (chỉ hồ sơ dừng vì lần xóa) về | `TestDeleteCustomer_GroupHiddenPhoneReleasedRestore` (+ `checkDeletedHidden`, `checkDeletedRefusesWrites`, `checkRestoreAfterPhoneReuse`) | `go test -race -count=1 -run '^(TestDeleteCustomer_GroupHiddenPhoneReleasedRestore\|TestDeleteCustomer_TenantExpiredPurge\|TestDeleteCustomer_ConcurrentOnce\|TestPurgeDeleted_SkipsGroupWithLockedMember\|TestUpdateCustomer\|TestUpdateCustomerConcurrent)$' ./internal/modules/customer/` | `ok elimaz.com.vn/crm/internal/modules/customer 2.544s` |
| Khách: tenant khác; quá hạn; dọn xóa danh tính đã cất, địa chỉ, sinh nhật, tên "Khách đã xóa" | `TestDeleteCustomer_TenantExpiredPurge` | như trên | ok |
| Khách: xóa đồng thời đúng một lần; dọn không chờ khóa (nhóm có hồ sơ bị giữ để kỳ sau) | `TestDeleteCustomer_ConcurrentOnce`, `TestPurgeDeleted_SkipsGroupWithLockedMember` | như trên | ok |
| API: quyền (403), tenant khác (404), version (409), `product_code_deleted`, `identity_taken` kèm `ownerId`, `supplier_name_taken`, `supplier_in_use`, `restore_expired` (410), Đã xóa theo tenant | `TestSoftDeleteAPI_Product`, `TestSoftDeleteAPI_Customer`, `TestSoftDeleteAPI_Supplier` | `go test -race -count=1 -run '^TestSoftDeleteAPI_' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 2.548s` |
| Bảng lỗi: mã mới đúng HTTP | `TestDomainErrorSnapshot`, `TestDomainErrorSnapshot_TableMembership`, `TestDomainErrorSnapshot_Order` | `go test -count=1 -run '^(TestDomainErrorSnapshot\|TestDomainErrorSnapshot_TableMembership\|TestDomainErrorSnapshot_Order\|TestErrorCodes_DeclaredInContract)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 0.760s` |
| Màn hình có câu tiếng Việt cho mã mới | `src/app/errors.test.ts` | `cd console && npx vitest run src/app/errors.test.ts` | `Tests 17 passed (17)` |
| Website: món flash sale của mẫu đã xóa không ra | `TestFlashCurrent_SkipsDeletedProduct` | `go test -race -count=1 -run '^TestFlashCurrent_SkipsDeletedProduct$' ./internal/queries/webcatalog/` | `ok elimaz.com.vn/crm/internal/queries/webcatalog 2.108s` |
| Nhắn lại khách bỏ khách đã xóa | `TestFollowUps_SkipsDeletedCustomer` | `go test -race -count=1 -run '^(TestFollowUps_SkipsDeletedCustomer\|TestFollowUps_List)$' ./internal/modules/conversation/internal/automation/` | `ok …/conversation/internal/automation 2.330s` |
| Xuất khách bỏ khách đã xóa | `TestCustomerRows_SkipsDeleted` | `go test -race -count=1 -run '^(TestCustomerRows_SkipsDeleted\|TestCustomerRows_Keyset)$' ./internal/modules/reporting/` | `ok elimaz.com.vn/crm/internal/modules/reporting 2.248s` |
| Tin riêng (private reply) gửi xong khi khách của hộp thư đã xóa: vẫn sent, đổi khóa luồng, không gắn PSID cho hồ sơ ẩn (phát hiện của reviewer lượt 1; bỏ chỗ sửa thì test đỏ: trạng thái `checking`) | `TestPrivateReply_RecipientOfDeletedCustomer` | `go test -race -count=1 -run '^(TestPrivateReply_RecipientOfDeletedCustomer\|TestPrivateReply_RecipientIdentity\|TestPrivateReply_CH05)$' ./internal/modules/conversation/internal/send/` | `ok …/conversation/internal/send 2.285s` |
| Ba hàm dọn nối vào lịch platform.cleanup_tenant | `TestSoftDeleteCleanups_AllThreeModules` | `go test -count=1 -run '^TestSoftDeleteCleanups_AllThreeModules$' ./cmd/crm/` | `ok elimaz.com.vn/crm/cmd/crm 0.760s` |
| Lược đồ cũ vẫn dựng được đơn (QĐ-570-8); cột view 0605/0743 | `TestMigrateM1CashData`, `TestMigrateM1Data`, `TestReturnItemsQty_BackfillM2`, `TestMigration0605CustomersView`, `TestSchemaViewsAndRules`, `TestM2Contract_ViewsDoc` | `go test -count=1 -run '^<tên>$'` ở từng gói | ok (cash 2.206s, order 1.741s, fulfillment 2.170s, reporting 2.014s, customer 2.280s) |
| Mọi cổng tĩnh (lint, jscpd, gen, test kiến trúc, gitleaks, oasdiff) + toàn bộ test `-race` (toàn bộ vì migration có `-- contract:`) | ci-task | ci-task.sh của scripts/agent: lượt 1 đỏ (lint, jscpd, test di trú — đã sửa), lượt 2 xanh trước review, lượt 3 đỏ lint sau sửa review (nolint thừa — đã sửa), lượt 4 xanh `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46234830877` | lượt 2 (toàn bộ test): `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46232316691`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 65a1082c…)`; static success 11 phút, test (1)–(6) success |

## E2E viết sẵn, chưa chạy

(không có: S1 không có test e2e trong kế hoạch; đủ ca nằm ở test gói và httpapi)

## Test bị xóa hoặc tắt

Không xóa, không tắt, không nới test nào. Hai test có sẵn sửa vì view nối thêm cột (không nới):
- `TestSchemaViewsAndRules` (internal/modules/customer/schema_test.go) và `TestM2Contract_ViewsDoc`
  (tests/arch/m2contract_test.go): danh sách cột mong đợi của `customer.customers_v` nối `deleted_at` (đúng 0743).
- `TestMigration0605CustomersView` (internal/modules/reporting/customers_export_test.go): migrate tới hết 0605
  (`MigrateBefore(..., "0606")`) thay vì tới cuối, để vẫn kiểm đúng "0605 nối đúng một cột return_rate_bp" khi mốc sau
  nối thêm cột.

## Khác kế hoạch

- S1 không có trong tệp PLAN; phạm vi lấy từ bảng đề xuất rà UI 29/11. Màn hình để M4/M5 (QĐ-570-7).
- Migration thứ hai số 0743 ngoài dải M5 (QĐ-570-9).
- Lượt ci-task đầu (trước khi sửa) đẩy nhầm tệp nhị phân `crm` (90 MB, do `go build ./cmd/crm/` để lại ở thư mục
  gốc) vào commit tạm của nhánh `ci/task-570` (công khai, ci-task tự xóa nhánh sau lượt chạy). Tệp không chứa bí mật;
  đã xóa khỏi worktree, không nằm trong commit của task.

## Việc phát hiện thêm

- Hội thoại đã gắn với khách vừa xóa vẫn trỏ hồ sơ cũ (conversation lưu customer_id); lên đơn từ hội thoại đó nhận
  `customer_deleted` cho tới khi khôi phục khách. Gắn lại hội thoại sang khách mới: việc của module conversation.
- Nhập Excel mẫu: SKU thuộc mẫu đã xóa vẫn khớp biến thể của mẫu đó (sửa giá biến thể của mẫu đang ẩn); nên báo lỗi
  "SKU thuộc mẫu đã xóa" như mã mẫu. Việc của catalog importer.
- Dọn 30 ngày chưa xóa dữ liệu cá nhân ở ghi chú khách (chỉ ghi thêm), bản chụp SĐT/địa chỉ trên đơn, tin nhắn, bảng
  `legacy_customers`: thuộc quy trình "xóa dữ liệu khách theo yêu cầu" (spec 04 mục audit), task riêng.

## Reviewer

Kết luận: ĐẠT (lượt 2, 29/11/2026).

- Lượt 1: CẦN SỬA — `conversation/internal/send/private_reply.go` `attach` trả `customer.ErrNotFound` khi khách của hộp
  thư đã xóa mềm → lần ghi done lùi, lệnh tin riêng thành `in_doubt` dù tin đã tới Meta. Đã sửa: coi là "không gắn
  PSID", vẫn đổi khóa luồng, tin sent; test `TestPrivateReply_RecipientOfDeletedCustomer` (bỏ chỗ sửa thì đỏ). Ghi chú
  không bắt buộc cũng đã sửa: số migration 0743 ở docs/views.md, m2contract_test; mã `identity_taken` ở QĐ-570-2;
  `restore_expired` ở ADR-49; thêm nơi gọi `order/returns.go`, `live/claim.go`, `private_reply.go` vào Ảnh hưởng.
- Lượt 2: ĐẠT, không phát hiện phải sửa. Ghi chú tài liệu (bỏ `catalog.SoftDeleteDays` khỏi danh sách ký hiệu mới;
  "3 mã lỗi mới" thay "4") đã sửa trong tệp này. Reviewer xác nhận: thứ tự khóa khớp ADR-46 nhóm 5, 11; audit không có
  dữ liệu cá nhân; migration 0544 có dòng `-- contract:`; không test nào bị tắt hay nới.

## Gộp vào main

Phiên gộp tuần tự 29/11/2026, main ở 688664a0, nhánh task-570 ở 10a1d656.

- Xung đột nguồn duy nhất: `openapi/openapi.yaml`, cùng chỗ chèn sau `createCustomer` — main thêm
  `/api/v1/customers/counts` (Task 576), nhánh thêm `/customers/{id}/delete`, `/customers/{id}/restore`,
  `/deleted-customers`. Giữ cả hai khối (khối của main trước), mỗi khối có `default: Error` riêng.
- Mã sinh xung đột (`console/src/api/*`, `internal/httpapi/gen/oas_{router,schemas,validators}_gen.go`): không sửa tay,
  lấy một bên rồi `make gen` từ openapi đã giải.
- **Trùng số migration**: main đã có `0544_channel_page_picture.sql` (Task 561, gộp sau khi nhánh tách), nhánh thêm
  `0544_soft_delete_30d.sql` → goose báo trùng phiên bản. Đổi tên phía nhánh thành `0545_soft_delete_30d.sql` (số trống,
  chưa có ở main); hai migration độc lập (bảng channel vs catalog/customer/inventory), thứ tự với 0545..0742 giữ như
  trên nhánh. Sửa chú thích "migration 0544"/"lược đồ trước 0544" → 0545 ở `queries/catalog/products.sql`,
  `queries/inventory/suppliers.sql`, `queries/customer/write.sql`, `queries/customer/softdelete.sql`,
  `docs/adr/0046-thu-tu-khoa.md`, rồi `make gen` (chú thích sqlc). Phần QĐ/Ảnh hưởng ở trên nhắc 0544 là bản ghi lúc
  làm task; số thật trên main là 0545.
- `errors*.go`, `errors_snapshot_test.go`, `cmd/crm/main.go`, `routes_gen.go`, `*_pending.txt`: gộp tự động, không
  xung đột (nhánh không đổi tệp pending).
- Kiểm trên máy: `go build ./...` và `go vet` các gói chạm (httpapi, cmd/crm, customer, catalog, inventory,
  conversation/internal/{send,automation}, reporting, queries/webcatalog, tests/arch) → BUILD-VET-OK.
- Test từ xa: `merge-test.sh` tree c0dbfe8b trên HEAD 688664a0, 13 mẫu gói (cmd/crm, httpapi, catalog, conversation,
  customer, inventory, reporting, order, fulfillment, cash, channel, queries/webcatalog, tests/arch), -race cho httpapi,
  catalog, customer, inventory → `MERGE-TEST XANH (github)`, run 46238751241 (static + 6 phần test xanh, 66 phút máy).
  Không có test chập chờn.
- Reviewer bản gộp: ĐẠT, không phát hiện phải sửa (openapi giữ đủ hai bên; mã sinh khớp nguồn; 0545 và 0743 không trùng,
  không sai thứ tự, runner cho phép out-of-order; errorMapping đủ dòng đúng thứ tự, `codeRestoreExpired` một chỗ khai ở
  errors.go; main.go giữ M3/M7 Cleanups và thêm softDeleteCleanups; không thao tác nào của Task 570 trong *_pending).
