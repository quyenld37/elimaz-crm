# Task 723 — Giao diện bước 4: Sản phẩm

Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (bước 4, module Sản phẩm). Loại việc (quy trình mục 3): A.
Chỉ màn hình (console); không chạm Go, OpenAPI, SQL. Chỗ lệch màn cũ – mẫu (V1, 17 điểm, gửi điều phối 20/12) ở tệp
ghi chú `task-723-v1.md` của nhóm phiên; làm theo đề xuất trong đó.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng: không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không có. Màn gọi các operation sẵn có qua client sinh: listProducts,
  countProducts, listDeletedProducts, restoreProduct, getProduct, getProductClassification, createProduct,
  updateProduct, deleteProduct, addVariant, updateVariant, reorderProductVariants, setProductClassification,
  attach/delete/restore/reorder/setColor ảnh, getOriginalImageUrl, createUpload/completeUpload/getFile, listBalances,
  listWarehouses, listCategories, listTags, listAttributes, các operation catalog import. Mỗi lần ghi một
  Idempotency-Key (`useWriteAction`).
- Chỗ dùng trên màn hình: màn mới `screens/products/{ProductList,ProductPanel,VariantGrid,ImageManager,ArticleEditor,
  ProductRedirect}.tsx`; quyền người xem dùng lại `usePerms` của `screens/don/orderData.ts`; `productRules.ts` lấy lại từ 41cddb47 (bỏ phần xem lưới ảnh, chip trạng thái
  dùng `Hue` của khung); `screens/imports/ImportPage.tsx` dựng lại bằng khung + shadcn, cùng logic và câu chữ. Logic thuần
  giữ nguyên: `editRules`, `imageRules`, `articleRules`, `useUpload`, `importRules`. Đường màn: `/san-pham` (danh sách,
  thêm, sửa, xem trong `?mo=`), `/san-pham/:id` chuyển về `/san-pham?mo=<id>`, `/nhap-excel` (`route.tsx` của products,
  imports; cùng path, nhãn, quyền). QA: `qa/fakeSanPham.ts` (dữ liệu khó Sản phẩm, chỉ hồ sơ `tron`), một dòng nối trong
  `qa/fakeApi.ts`, ca `sp-*`, `nx-*` trong `qa/manThat.ts` (chỉ khối products, imports).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run src/screens/products src/screens/imports qa`, `npx tsc --noEmit`,
  `npx eslint qa src/screens/products src/screens/imports`; cổng kiểm của task trên GitHub (gồm so ảnh, máy dò vỡ).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `shared/khung` (ListDetail, DataTable, Pager, PageHeader,
  FilterBar, Section, FormBar, ErrorSummary, ConfirmDialog, StatusBadge, cells, states, format); `app/idempotency`
  (`useWriteAction`), `app/errors`; mẫu cách làm `screens/don/OrderList.tsx` (phân trang con trỏ); shadcn Table, Tabs,
  Select, Popover, Sheet, DropdownMenu, Switch, Alert, AlertDialog, Card, Progress đã cài.
- Dùng lại / viết mới vì: dùng lại hết; logic nghiệp vụ lấy lại từ bộ cũ (41cddb47), chỉ phần vẽ viết mới. Không thêm
  thư viện, không đổi khung, theme, vỏ.
- jscpd lượt đầu (run 50518791130) báo 6 đoạn trùng mới, xử lý: `usePerms` trùng `don/orderData` → dùng lại bản đó, bỏ
  `productData.ts`; nút ⋯ Đưa lên/xuống lặp hai lần trong `VariantGrid` → hàm `menu`; đoạn lật trang con trỏ trùng
  `OrderList` → hàm thuần `turnPage` (productRules, có test; OrderList có thể dùng chung sau); hai khối import trùng mẫu
  `khung1812/FormsDemo.tsx` (mẫu đã chốt, bỏ khi xong bước 4) → thêm tệp đó vào `ignore` của `.jscpd.json` như tiền lệ
  `DonMau.tsx`; khối import trùng `OrderList` (chỉ là danh sách import shadcn) → đổi thứ tự import.

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module, dữ liệu, transaction, API, quyền máy chủ.
5.11: không thêm thư viện.
5.12: màn dựng bằng `shared/khung` + shadcn như mẫu bước 3; không nhập Radix thẳng, không thẻ thô (lint `crm/khoa-khung`).
6.1–6.12: các lần ghi dùng lại thứ tự bước và version của `editRules.savePlan` như bộ cũ (409 `version_conflict` → hộp
Ở lại / Tải lại mẫu, không đè; test "người khác vừa lưu"); lúc đang lưu khóa mọi thao tác (biến `lock`); mỗi lần ghi một
khóa chống trùng.
6.13: nút Thêm, Nhập Excel, Xóa mẫu, Khôi phục chỉ hiện khi có `catalog.manage` / `catalog.import`; không có quyền sửa thì
khung chỉ xem (test "chỉ có catalog.read"); 403 có khối thiếu quyền riêng; máy chủ vẫn kiểm quyền ở API.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách: tên 80 ký tự, Hết hàng theo kho, nút Thêm/Nhập theo quyền | `ProductList.test.tsx` "dòng tên 80 ký tự…", "chỉ có catalog.read…" | `npx vitest run src/screens/products src/screens/imports qa` | 22 tệp, 214 test qua |
| Shop rỗng, còn nextCursor, lỗi 500, 403 có trạng thái riêng | `ProductList.test.tsx` "shop chưa có mẫu…", "còn nextCursor…", "lỗi máy chủ…", "403…" | như trên | qua |
| Thẻ Đã xóa: rỗng; Khôi phục gửi version + Idempotency-Key | `ProductList.test.tsx` "thẻ Đã xóa…" | như trên | qua |
| `/san-pham/:id` → `/san-pham?mo=<id>` | `ProductList.test.tsx` "/san-pham/:id chuyển…" | như trên | qua |
| Lưu chỉ gửi trường đổi kèm version, Idempotency-Key | `ProductPanel.test.tsx` "đổi tên rồi Lưu…" | như trên | qua |
| 409 version_conflict → Ở lại / Tải lại mẫu | `ProductPanel.test.tsx` "người khác vừa lưu…" | như trên | qua |
| Chỉ xem khi thiếu catalog.manage; 404 báo riêng; mẫu mới thiếu tên không gửi | `ProductPanel.test.tsx` "chỉ có catalog.read…", "không tìm thấy mẫu…", "mẫu mới bỏ trống tên…" | như trên | qua |
| Nhập Excel: bước, quyền, sai loại tệp, 37 lỗi, hợp lệ → hỏi lại → áp dụng, trùng, lỗi | `ImportPage.test.tsx` (8 ca) | như trên | qua |
| Lật trang con trỏ | `productRules.test.ts` "turnPage" | như trên | qua |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit -p .`, `npx eslint qa src/screens/products src/screens/imports`, `npx prettier --check .` | sạch |
| Cổng kiểm task | — | `ci-task.sh` | lượt 1 ĐỎ (jscpd, test-guard, prettier; run 50518791130), sửa một đợt; lượt 2 `CI-TASK XANH` run 50520973237; sau rebase ad477c56 và đợt sửa do-vo/soát ảnh: `CI-TASK XANH` run 50525341020 |
| Máy dò vỡ, ảnh 390/1280/1512, soat-anh so với mau1812 | ca `sp-*`, `nx-*` trong `qa/manThat.ts` | nhánh `ci/mau-723` (điều phối đẩy) | do-vo 50523142859 (c083bcdd): lỗi Sản phẩm đã sửa (xem mục Máy dò vỡ); soat-anh lượt 1 CHƯA ĐẠT, đã sửa một đợt; do-vo 50525103196 (a25ff35a) điều phối kiểm; tiêu đề FormBar chờ khung |

## Test bị xóa hoặc tắt

Task 723 không xóa hay tắt test nào. Các tệp dưới đây do Task 719b xóa (đã có sẵn trên nhánh gốc `ui/don-1812`
mà nhánh này tách ra; test-guard so với `main` nên liệt kê lại). Chép nguyên mục của `docs/tasks/task-719.md`:

719b (222 tệp test, đọc lại bằng `git show 41cddb47:console/<đường>`). Trong đó 30 tệp là test nghiệp vụ (luật, tính
tiền, hook) nằm cạnh màn cũ, task làm lại module nên lấy lại khi dùng lại luật đó: `birthday-gifts/birthdayRules.test.ts`, `cai-dat-don/settingsRules.test.ts`, `carriers/carrierRules.test.ts`, `carriers/exampleFor.test.ts`, `cod/codRules.test.ts`, `feedback/feedbackRules.test.ts`, `flash-sales/flashRules.test.ts`, `inbox/conversation/conversationRules.test.ts`, `inventory/WarehouseSelect.test.ts`, `inventory/m7.css.test.ts`, `inventory/stocktakeRules.test.ts`, `inventory/useBarcodeScan.test.ts`, `jobs/jobsRules.test.ts`, `khach/customerRules.test.ts`, `live/useLiveComments.test.ts`, `ma-giam-gia/couponRules.test.ts`, `order-requests/requestRules.test.ts`, `payments/paymentRules.test.ts`, `products/productRules.test.ts`, `reports/cover.test.ts`, `roles/roleRules.test.ts`, `service-keys/serviceKeyRules.test.ts`, `shipping/SendForm.test.ts`, `shipping/shipmentRules.test.ts`, `warehouse/warehouseRules.test.ts`, `web-banners/ProductPicker.test.ts`, `web-banners/listEditor.test.ts`, `web-campaigns/campaignRules.test.ts`, `web-carriers/webCarrierRules.test.ts`, `web-looks/lookRules.test.ts`.
  - `console/e2e/cai-dat-don.spec.ts`, `console/e2e/carriers.spec.ts`, `console/e2e/cod.spec.ts`, `console/e2e/don.spec.ts`, `console/e2e/errors.spec.ts`, `console/e2e/health.spec.ts`, `console/e2e/hoi-thoai.spec.ts`, `console/e2e/imports.spec.ts`, `console/e2e/inbox.spec.ts`, `console/e2e/inventory.spec.ts`, `console/e2e/khach.spec.ts`, `console/e2e/len-don.spec.ts`, `console/e2e/lost-files.spec.ts`, `console/e2e/ma-giam-gia.spec.ts`, `console/e2e/mo-so-hang-hoan.phone.spec.ts`, `console/e2e/order-requests.spec.ts`, `console/e2e/product-article.spec.ts`, `console/e2e/product-edit.spec.ts`, `console/e2e/product-images.spec.ts`, `console/e2e/products.spec.ts`, `console/e2e/roles.spec.ts`, `console/e2e/staff.spec.ts`, `console/e2e/stock-documents.spec.ts`, `console/e2e/stocktake.phone.spec.ts`, `console/e2e/suppliers.spec.ts`, `console/e2e/van-chuyen-sau-gui.spec.ts`, `console/e2e/van-chuyen.spec.ts`, `console/e2e/warehouse.spec.ts`, `console/e2e/web-looks.spec.ts`
  - `console/qa/testCu.test.ts`
  - `console/src/screens/audit/AuditLog.test.tsx`
  - `console/src/screens/auto-dispatch/AutoDispatchPage.test.tsx`, `console/src/screens/auto-dispatch/BreakerCard.test.tsx`, `console/src/screens/auto-dispatch/ShadowReport.test.tsx`
  - `console/src/screens/birthday-gifts/BatchList.test.tsx`, `console/src/screens/birthday-gifts/BirthdayGifts.test.tsx`, `console/src/screens/birthday-gifts/CustomersTab.test.tsx`, `console/src/screens/birthday-gifts/SettingsTab.test.tsx`, `console/src/screens/birthday-gifts/birthdayRules.test.ts`
  - `console/src/screens/bo-component/ComponentGallery.test.tsx`
  - `console/src/screens/cai-dat-don/OrderSettings.test.tsx`, `console/src/screens/cai-dat-don/settingsRules.test.ts`
  - `console/src/screens/carriers/CarrierAccountDetail.test.tsx`, `console/src/screens/carriers/CarrierAccountsPage.test.tsx`, `console/src/screens/carriers/FulfillmentSettingsPage.test.tsx`, `console/src/screens/carriers/carrierRules.test.ts`, `console/src/screens/carriers/exampleFor.test.ts`
  - `console/src/screens/cod/ImportDialog.test.tsx`, `console/src/screens/cod/ListsPage.test.tsx`, `console/src/screens/cod/StatementDetailPage.test.tsx`, `console/src/screens/cod/StatementsPage.test.tsx`, `console/src/screens/cod/codRules.test.ts`
  - `console/src/screens/ctv/ActionDialog.test.tsx`, `console/src/screens/ctv/CtvList.test.tsx`, `console/src/screens/ctv/CtvProfile.test.tsx`, `console/src/screens/ctv/LedgerPage.test.tsx`, `console/src/screens/ctv/PayoutRuns.test.tsx`, `console/src/screens/ctv/ProfileInList.test.tsx`, `console/src/screens/ctv/ReportPage.test.tsx`, `console/src/screens/ctv/SettingsPage.test.tsx`
  - `console/src/screens/dispatch-review/DispatchReviewPage.test.tsx`
  - `console/src/screens/don/DuplicatePairs.test.tsx`, `console/src/screens/don/OrderDetail.test.tsx`, `console/src/screens/don/OrderList.test.tsx`, `console/src/screens/don/OrderWork.test.tsx`, `console/src/screens/don/ReturnDialog.test.tsx`
  - `console/src/screens/errors/ErrorsPage.test.tsx`
  - `console/src/screens/feedback/FeedbackList.test.tsx`, `console/src/screens/feedback/feedback640.test.tsx`, `console/src/screens/feedback/feedbackRules.test.ts`
  - `console/src/screens/flash-sales/FlashSaleEditor.test.tsx`, `console/src/screens/flash-sales/FlashSaleList.test.tsx`, `console/src/screens/flash-sales/flashRules.test.ts`
  - `console/src/screens/health/route.test.tsx`
  - `console/src/screens/imports/ImportPage.test.tsx`
  - `console/src/screens/inbox/ConversationList.test.tsx`, `console/src/screens/inbox/FollowUps.test.tsx`, `console/src/screens/inbox/InboxPage.test.tsx`, `console/src/screens/inbox/conversation/AssigneePill.test.tsx`, `console/src/screens/inbox/conversation/AttachmentView.test.tsx`, `console/src/screens/inbox/conversation/CommentActions.test.tsx`, `console/src/screens/inbox/conversation/Composer.test.tsx`, `console/src/screens/inbox/conversation/ConversationView.test.tsx`, `console/src/screens/inbox/conversation/MessageBubble.test.tsx`, `console/src/screens/inbox/conversation/PostCard.test.tsx`, `console/src/screens/inbox/conversation/PresenceBar.test.tsx`, `console/src/screens/inbox/conversation/SendStatus.test.tsx`, `console/src/screens/inbox/conversation/TagBar.test.tsx`, `console/src/screens/inbox/conversation/conversationRules.test.ts`, `console/src/screens/inbox/platform.test.tsx`, `console/src/screens/inbox/side-panel/CallResultDialog.test.tsx`, `console/src/screens/inbox/side-panel/CustomerCard.test.tsx`, `console/src/screens/inbox/side-panel/OrderPanel.test.tsx`, `console/src/screens/inbox/side-panel/SidePanel.test.tsx`
  - `console/src/screens/inventory/Balances.test.tsx`, `console/src/screens/inventory/DocumentEdit.test.tsx`, `console/src/screens/inventory/DocumentList.test.tsx`, `console/src/screens/inventory/Stocktake.test.tsx`, `console/src/screens/inventory/SupplierPicker.test.tsx`, `console/src/screens/inventory/Suppliers.test.tsx`, `console/src/screens/inventory/WarehouseSelect.test.ts`, `console/src/screens/inventory/legacy/LegacyReturn.test.tsx`, `console/src/screens/inventory/m7.css.test.ts`, `console/src/screens/inventory/opening/CountImport.test.tsx`, `console/src/screens/inventory/opening/OpeningStocktakePage.test.tsx`, `console/src/screens/inventory/stocktakeRules.test.ts`, `console/src/screens/inventory/useBarcodeScan.test.ts`
  - `console/src/screens/jobs/JobsPage.test.tsx`, `console/src/screens/jobs/jobsRules.test.ts`
  - `console/src/screens/kenh/AutomationForms.test.tsx`, `console/src/screens/kenh/ChannelsPage.test.tsx`, `console/src/screens/kenh/FacebookCallback.test.tsx`, `console/src/screens/kenh/SystemTokenForm.test.tsx`, `console/src/screens/kenh/TemplatesPage.test.tsx`
  - `console/src/screens/khach/CustomerList.test.tsx`, `console/src/screens/khach/CustomerProfile.test.tsx`, `console/src/screens/khach/ImportDialog.test.tsx`, `console/src/screens/khach/MergeView.test.tsx`, `console/src/screens/khach/ProfileFeedback.test.tsx`, `console/src/screens/khach/ProfileInList.test.tsx`, `console/src/screens/khach/TagRuleEditor.test.tsx`, `console/src/screens/khach/customerRules.test.ts`, `console/src/screens/khach/khach640.test.tsx`
  - `console/src/screens/len-don/OrderForm.test.tsx`, `console/src/screens/len-don/OrderPage.test.tsx`
  - `console/src/screens/live/ClaimPanel.test.tsx`, `console/src/screens/live/LiveCommentList.test.tsx`, `console/src/screens/live/PendingDraftsPage.test.tsx`, `console/src/screens/live/useLiveComments.test.ts`
  - `console/src/screens/ma-giam-gia/CouponDetail.test.tsx`, `console/src/screens/ma-giam-gia/CouponList.test.tsx`, `console/src/screens/ma-giam-gia/couponRules.test.ts`
  - `console/src/screens/ops-lists/CallbackHistory.test.tsx`, `console/src/screens/ops-lists/CallbacksPage.test.tsx`, `console/src/screens/ops-lists/OtherLists.test.tsx`
  - `console/src/screens/order-requests/DetailInList.test.tsx`, `console/src/screens/order-requests/RequestDetail.test.tsx`, `console/src/screens/order-requests/RequestList.test.tsx`, `console/src/screens/order-requests/requestRules.test.ts`
  - `console/src/screens/payments/CodAdjustmentDialog.test.tsx`, `console/src/screens/payments/OrderRefundsCard.test.tsx`, `console/src/screens/payments/PaymentsBox.test.tsx`, `console/src/screens/payments/RefundObligationsPage.test.tsx`, `console/src/screens/payments/paymentRules.test.ts`
  - `console/src/screens/products/ArticleEditor.test.tsx`, `console/src/screens/products/ImageManager.test.tsx`, `console/src/screens/products/ProductEdit.test.tsx`, `console/src/screens/products/ProductList.test.tsx`, `console/src/screens/products/VariantGrid.test.tsx`, `console/src/screens/products/productRules.test.ts`
  - `console/src/screens/reports/BestSellers.test.tsx`, `console/src/screens/reports/CarriersReport.test.tsx`, `console/src/screens/reports/Dashboard.test.tsx`, `console/src/screens/reports/DashboardCharts.test.tsx`, `console/src/screens/reports/DiscountsReport.test.tsx`, `console/src/screens/reports/DrilldownPanel.test.tsx`, `console/src/screens/reports/MovementsReport.test.tsx`, `console/src/screens/reports/OrdersReport.test.tsx`, `console/src/screens/reports/OrdersSummary.test.tsx`, `console/src/screens/reports/PeriodPicker.test.tsx`, `console/src/screens/reports/ProductsExportButton.test.tsx`, `console/src/screens/reports/ReportBanners.test.tsx`, `console/src/screens/reports/RunsPage.test.tsx`, `console/src/screens/reports/StockReport.test.tsx`, `console/src/screens/reports/cover.test.ts`
  - `console/src/screens/returns/CorrectionDialog.test.tsx`
  - `console/src/screens/roles/roleRules.test.ts`
  - `console/src/screens/service-keys/ServiceKeys.test.tsx`, `console/src/screens/service-keys/serviceKeyRules.test.ts`
  - `console/src/screens/shipping/AddressFeePreview.test.tsx`, `console/src/screens/shipping/SendForm.test.ts`, `console/src/screens/shipping/ShipmentCard.test.tsx`, `console/src/screens/shipping/ShippingPanel.test.tsx`, `console/src/screens/shipping/shipmentRules.test.ts`
  - `console/src/screens/warehouse/LabelBatchDialog.test.tsx`, `console/src/screens/warehouse/PickingListPrint.test.tsx`, `console/src/screens/warehouse/ReturnReceiptPage.test.tsx`, `console/src/screens/warehouse/ShipmentsToPackPage.test.tsx`, `console/src/screens/warehouse/warehouseRules.test.ts`
  - `console/src/screens/web-banners/BannerEditor.test.tsx`, `console/src/screens/web-banners/ProductPicker.test.ts`, `console/src/screens/web-banners/listEditor.test.ts`
  - `console/src/screens/web-campaigns/CampaignEditor.test.tsx`, `console/src/screens/web-campaigns/CampaignList.test.tsx`, `console/src/screens/web-campaigns/campaignRules.test.ts`
  - `console/src/screens/web-carriers/WebCarriers.test.tsx`, `console/src/screens/web-carriers/webCarrierRules.test.ts`
  - `console/src/screens/web-intake/WebIntake.test.tsx`
  - `console/src/screens/web-looks/LookEditor.test.tsx`, `console/src/screens/web-looks/lookRules.test.ts`
  - `console/src/ui/ActionMenu.test.tsx`, `console/src/ui/BulkResult.test.tsx`, `console/src/ui/Button.test.tsx`, `console/src/ui/Calendar.test.tsx`, `console/src/ui/Choice.test.tsx`, `console/src/ui/Combobox.test.tsx`, `console/src/ui/DataTable.test.tsx`, `console/src/ui/DateFields.test.tsx`, `console/src/ui/DateInput.test.ts`, `console/src/ui/Dialog.test.tsx`, `console/src/ui/Display.test.tsx`, `console/src/ui/Fields.test.tsx`, `console/src/ui/FileDrop.test.tsx`, `console/src/ui/Form.test.tsx`, `console/src/ui/FormDialog.test.tsx`, `console/src/ui/Guide.test.tsx`, `console/src/ui/Input.test.tsx`, `console/src/ui/Layout.test.tsx`, `console/src/ui/Notice.test.tsx`, `console/src/ui/PageState.test.tsx`, `console/src/ui/SaveBar.test.tsx`, `console/src/ui/Stack.test.tsx`, `console/src/ui/WorkPanel.test.tsx`, `console/src/ui/cn.test.ts`, `console/src/ui/deletedStatus.test.ts`, `console/src/ui/dialogHost.test.tsx`, `console/src/ui/fieldFormat.test.ts`, `console/src/ui/statusTone.test.ts`, `console/src/ui/toast.test.tsx`, `console/src/ui/useConflict.test.tsx`, `console/src/ui/useLongPress.test.tsx`, `console/src/ui/useUnsavedGuard.test.tsx`
- Sửa, không xóa: `shell/Layout.test.tsx` (bỏ 2 ca mục lục Cài đặt cũ; ca ⌘K theo hộp tìm mới; ca không có quyền đọc
  chữ thay vì heading; ca lề `.main` đổi thành không còn lề), `shell/settings.test.tsx` (bỏ 4 ca mục lục Cài đặt cũ),
  `shell/SearchPalette.test.tsx` (viết lại theo Command: 13 ca, thêm "chưa gõ → Đi tới màn", "ngừng gõ 0,3 giây tự
  tìm"), `src/lint-guard.test.ts` (bỏ 3 ca soát `src/ui` và CSS cũ), `screens/don/labels.test.ts` (bỏ kiểm `tone`),
  `screens/ops-lists/route.test.tsx` (chưa có số đếm).


- `shell/Layout.test.tsx` viết lại cho vỏ mới: bỏ các ca của vỏ cũ không còn (mục mở xuống của menu trái, ☰ và menu
  trượt, nút tài khoản trên điện thoại, đường dẫn `.top-trail` ở thanh trên); thay bằng ca hàng tab con, tấm "Thêm" (mở,
  đi tới màn, Esc trả focus), ảnh tài khoản, màn `khung: true`. `settings.test.tsx`: số trên mục Cài đặt và góc tài
  khoản đọc theo vỏ mới (aria-label thay lớp `.nav-n`, `.side-user`). `ui/Layout.test.tsx`: ca "ô #top-crumb đưa đường
  dẫn lên thanh trên" thay bằng ca đường dẫn trong trang (vỏ mới không có ô đó).
- `console/qa/so-anh.spec.ts`: `test.skip` khi một ca chưa có ảnh chuẩn chủ shop OK. Không do task này thêm: có từ
  Task 718 (commit 269e2ad8 trên nhánh gốc `ui/khung-1812`, chưa gộp vào main, lý do ghi ở `docs/tasks/task-718.md`
  mục này); test-guard so với điểm tách của main nên báo lại ở đây.


## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- V1 #5 Lưới ảnh (xem danh sách dạng lưới ảnh): để sau (điều phối duyệt 20/12 bỏ khỏi task này).
- V1 #6 Chọn nhiều, sửa hàng loạt: để sau, cần API sửa nhiều mẫu một lần (máy chủ chưa có).
- V1 #7 Xuất Excel: trả về ở Task 734.
- `usePerms` (đang ở `screens/don/orderData.ts`) và lật trang con trỏ (`turnPage`, productRules) Đơn và Sản phẩm cùng
  dùng: nên dời vào `shared/` (việc của người giữ khung, Thợ A).

## Máy dò vỡ và soát ảnh (do-vo 50523142859 trên c083bcdd, 20/12)

Sửa: nhãn thuộc tính dài ở cột phải (OneLine); tên và dòng "Xóa ngày…, khôi phục được tới …" của thẻ Đã xóa xuống
dòng thay vì cắt mất ngày; key trùng ở chip Size (bộ sinh lặp "Mẫu 1") → key theo vị trí, API giả thay size thật;
cột bảng chia lại (Danh mục w-32, Size w-48, Tồn w-36 để "Thiếu so với phần giữ" một dòng, Trạng thái w-36): cột Sản
phẩm ở 1280 có kho là 192px (mẫu không có ảnh 1280); bỏ hộp "Chưa lưu: có ô chưa đúng…" (trùng khối ErrorSummary), nhãn
lỗi có dấu ":" và ghi "sản phẩm"; dòng "Chưa có số đếm…" không hiện khi danh sách đã có khối lỗi/thiếu quyền. API giả:
hồ sơ "rong" số đếm 0; bản nhập "tron" có lỗi theo dòng, "mot" hợp lệ. Ca mới: `sp-bien-the` (cuộn tới Biến thể, Giá),
`nx-hop-le`.
Giữ, có lý do: tab xuống dòng ở 390 như Đơn (chủ shop đã duyệt trên 5163); ca "khong-quyen" của API giả trả quyền đủ ở
`/me` mà mọi API 403 nên nút Thêm/Nhập vẫn hiện (máy chủ thật không có cặp này); tiêu đề FormBar cắt chưa đánh dấu là
của khung (Thợ A sửa); "sửa lần cuối" không có vì `Product` không trả `updatedAt`.

Điều phối quyết (20/12, sau a25ff35a): cột Danh mục chỉ hiện từ 2xl (≥ 1536px); khung chỉ có `hideBelow: "xl"` nên
`ProductList` theo dõi mốc bằng `subscribeMedia` (shared). Ca "khong-quyen" đúng nghĩa: API giả (`meGrants` trong
`qa/fakeSanPham.ts`, gọi từ nhánh `/api/v1/me` của `qa/fakeApi.ts`) bỏ `catalog.manage`, `catalog.import` ở hồ sơ đó;
test `qa/fakeApi.test.ts` ca `/api/v1/me` đổi kỳ vọng theo (vẫn kiểm đủ quyền ở hồ sơ khác, thêm kiểm thiếu đúng 2 quyền).

do-vo 50525103196 (a25ff35a): lỗi Sản phẩm còn một: `sp-bien-the` 1024, 1280, ô SKU bị ô Giá bán đè (bảng biến thể
`table-fixed`, các cột cố định ~704px, khung chi tiết hẹp hơn). Sửa: `VariantGrid` theo bề ngang vùng chứa (`@container`),
bảng khi vùng ≥ 56rem (`@4xl`), không thì thẻ theo màu như điện thoại; khung chi tiết 1280 (520px) và 1512 (752px) hiện
thẻ, "Phóng to" hiện bảng.

## Điều phối duyệt (20/12)

17 chỗ V1 duyệt theo đề xuất (kể cả #5, #6, #11 dùng ⋯ Đưa lên/xuống); #1 tab giữ chữ của màn cũ. Sửa thêm theo điều
phối soi trên 5173: chip cột "Size còn bán được" cắt "…" (OneLine trong chip), tối đa 4 chip + "+N" (MoreTag), không
tràn cột; tên sản phẩm cột đầu 2 dòng có "…" (ô bảng shadcn `whitespace-nowrap` chặn Clamp, thêm `whitespace-normal`);
dòng phụ dưới tiêu đề chỉ còn số mẫu (bỏ tên kho); kho chọn sẵn giữ như màn cũ (41cddb47 `readFilters` lấy kho đầu
tiên); thẻ điện thoại ghi "Tồn n"; chữ "Thiếu so với phần giữ" xuống dòng trong cột Tồn.

## Reviewer

Kết luận: không chạy reviewer: task chỉ đổi màn hình (console) và công cụ QA, không chạm API, tiền, tồn kho, quyền máy
chủ; điều phối ghi cờ bỏ review cho Task 723 (20/12).
