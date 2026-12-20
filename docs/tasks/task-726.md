# Task 726 — Giao diện bước 4: Yêu cầu đơn, Cài đặt đơn, khung cài đặt

Kế hoạch: `../../docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md` (bước 4, đợt 1; mục 4: khung cài đặt chung). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; màn gọi listOrderRequests, countOrderRequests, getOrderRequest, setOrderRequestStatus, replyOrderRequest, getOrder, getOrderSettings, updateOrderSettings, listTrafficSources, createTrafficSource, updateTrafficSource (thân gửi giữ nguyên như màn cũ).
- Chỗ dùng trên màn hình: `/don/yeu-cau` (RequestList + RequestPanel ở `?mo=`), `/don/yeu-cau/:id` chuyển sang `?mo=` (RequestRedirect), số cạnh menu (RequestNavCount), `/cai-dat/don` (OrderSettings, TrafficSources). Dùng chung mới: `shared/khung/settings.tsx` (SettingsPage, SettingRow), `shell/SettingsToc.tsx` + `shell/Layout.tsx` (mục lục bọc quanh mọi màn cài đặt trừ `/cai-dat`). `qa/manThat.ts`: ca order-requests, cai-dat-don.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run src/screens/order-requests src/screens/cai-dat-don src/shell qa/manThat.test.ts`, `npx tsc --noEmit`, `npx eslint .`; ci-task; do-vo trên GitHub.

## Tái dùng

- Đã kiểm `shared/khung` (ListDetail, DataTable, PageHeader, Section, FilterBar, FormDialog, StatusBadge, ErrorBlock, EmptyBlock, LoadingLines, Code, Money, Num, OneLine, LongText, useCursorPages, useOpenParam, formatDateTime), `don/orderData` (usePerms, useSources, useOrderSettings), `app/idempotency` useWriteAction, `shell/settingsGroups` (nhóm, thứ tự, mô tả), shadcn Tabs, ToggleGroup, InputGroup, Select.
- Dùng lại luật cũ `requestRules.ts`, `requestData.ts`, `RequestNavCount.tsx`, `settingsRules.ts`, dòng lịch sử (`requestHistory.ts`, tách từ History.tsx cũ). Viết mới các màn vì màn cũ dựng trên bộ `src/ui` đã xóa (Task 719b). `settingsRules.ts` chép hai hàm nhỏ (`groupDigits`, `percentInput`/`percentOrZero`) vì `ui/fieldFormat` và `ma-giam-gia/couponRules` đã xóa; Task 731 lấy lại couponRules thì cân nhắc gộp.
- jscpd báo trùng Góp ý ↔ Yêu cầu đơn (trạng thái bảng, thuộc tính pager) và NewOrder.test ↔ RequestList.test (`pickSelect`): cùng việc, cùng lý do đổi → gộp thành `listState` (`app/errors.ts`), `useCursorPages().pager` (`shared/khung/pager.tsx`), `pickSelect` (`app/screenTestkit.tsx`); Đơn, Sản phẩm, Khách còn khối cũ (khác dạng: chọn nhiều, hai bảng), để nguyên.
- Khung cài đặt mới thay cho `SettingsToc` cũ (cùng việc); màn cài đặt của 727, 730, 732, 733, 735 dùng `SettingsPage` + `SettingRow` + `Section`.

## Soát thiết kế

- 5.x: chỉ màn hình, gọi API qua client sinh, không `as` trên dữ liệu API, lệnh ghi qua useWriteAction có Idempotency-Key; mục Go, SQL, migration, module: không áp dụng.
- 6.x: đổi trạng thái gửi version đã đọc; 409 version_conflict → báo, tải lại, giữ chữ đang gõ, không tự gửi lại; đang ghi (cả gửi tin) khóa mọi nút; cài đặt đơn gửi version, 409 có nút Tải lại, 422 setting_out_of_range báo dưới đúng ô; nguồn đơn đổi chỗ bằng các PATCH lần lượt, lỗi thì dừng và đọc lại. Mục khóa, transaction, hàng đợi: không áp dụng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách: cột, thanh trạng thái có số, Đã đóng có thanh con, lọc loại, tìm (≤ 100 ký tự), con trỏ 50 dòng, báo hiệu tải lại, 403, rỗng có nút, số cạnh menu, bấm dòng mở `?mo=` | `order-requests/RequestList.test.tsx` (10 ca) | `npx vitest run src/screens/order-requests` | 40 ca qua |
| Chi tiết: chữ khách nguyên văn, món, ảnh link ký, đơn và khách, báo hiệu đúng yêu cầu, trả lời khách/nội bộ, trạng thái kế tiếp, các hộp, 409, quyền, đã đóng, hủy đơn đã gửi hãng, không tìm thấy | `order-requests/RequestDetail.test.tsx` (24 ca) | như trên | qua |
| Cài đặt đơn: giá trị, đơn vị, 422 đúng ô, 409, ô sai; nguồn đơn thêm, đổi tên, đổi chỗ, tắt, bật | `cai-dat-don/OrderSettings.test.tsx`, `settingsRules.test.ts` | `npx vitest run src/screens/cai-dat-don` | 17 ca qua |
| Mục lục cài đặt: nhóm, mục đang mở, số đỏ, màn khác không có | `shell/settings.test.tsx` | `npx vitest run src/shell qa/manThat.test.ts` | 84 ca qua |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check src qa` | 0 lỗi |

## Test bị xóa hoặc tắt

Các tệp test dưới đây bị xóa ở Task 719b (bỏ màn cũ trên bộ `src/ui`), cùng nhánh `ui/don-1812`, lý do đã ghi ở
`docs/tasks/task-719.md`; chép lại vì test-guard đọc tệp task đang chạy. Task 726 không xóa thêm tệp test nào; lấy lại từ 41cddb47 và sửa theo màn mới `order-requests/RequestList.test.tsx`, `RequestDetail.test.tsx`, `requestRules.test.ts`, `cai-dat-don/OrderSettings.test.tsx`, `settingsRules.test.ts` (chỉ đổi cách tìm phần tử: lớp CSS cũ → vai, chữ, `data-who`, `data-cat-chu`; đường đơn `/don/<id>` → `/don?mo=<id>`; giờ `dd/mm hh:mm` của khung; hộp kiểm khi bấm Gửi thay cho nút khóa). `DetailInList.test.tsx` (hộp `?yc=` của Task 714) không lấy lại: chi tiết giờ ở khung phải `?mo=`, ca mở/đóng nằm trong `RequestList.test.tsx`.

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

Phần của Task 722:

- `OrderForm.test.tsx`, `OrderPage.test.tsx` cũ đã mất cùng form cũ ở Task 719; ca của chúng chuyển vào
  `NewOrder.test.tsx`, trừ ca chế độ sửa đơn và ca hội thoại M4 (form mới không có hai phần đó, xem dưới).
- Ca A-05 cũ dùng số `0987 654 321` (đã thuộc hồ sơ KH001877) mà vẫn mong thấy ô "Số này là của khách": chỉ qua nhờ chạy
  nhanh hơn lượt tra chủ số. Ca mới dùng số chưa ai giữ; luật màn giữ nguyên (số đã có chủ thì không có ô đó).


## Khác kế hoạch

- Trang `/cai-dat` (Tất cả cài đặt) để Task 735 theo bảng "Màn trong Cài đặt → task" của kế hoạch (test `qa/manThat.test.ts` giữ bảng đó); 726 dựng khung chung: `SettingsPage`, `SettingRow` và mục lục bọc quanh mọi màn cài đặt (laptop: cột trái; hẹp: ô chọn "Mục cài đặt").
- Chi tiết yêu cầu mở ở khung phải (`?mo=<id>`) thay hộp `?yc=` (Task 714); `/don/yeu-cau/:id` cũ chuyển sang `?mo=`; liên kết tới đơn là `/don?mo=<id>`.
- Hộp đổi trạng thái theo FormDialog của khung: nút Gửi luôn bấm được, bấm thì báo lỗi tại ô và không gửi (màn cũ khóa nút).
- Dòng yêu cầu đã đóng không mờ trên bảng (DataTable của khung không có lớp theo dòng); thẻ trên điện thoại vẫn mờ.
- Thanh "Đã đóng": thẻ Tất cả đứng riêng ở thanh chính; thanh con có "Mọi trạng thái đã đóng", Hoàn tất, Từ chối, Khách đã hủy.
- 403 của danh sách hiện khối "Bạn chưa có quyền xem" của khung (không có nút Thử lại).

## Việc phát hiện thêm

- (không có)

## Đang dở

- Xong trên cây (chưa commit), chờ do-vo đợt 1.

## Reviewer

Kết luận: CHƯA REVIEW
