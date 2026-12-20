# Task 724 — Giao diện bước 4: Khách hàng

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; màn gọi listCustomers, countCustomers, listCustomerTags, getCustomer, getCustomerTimeline, listCustomerMergeCandidates, listDeletedCustomers, createCustomer, updateCustomer, deleteCustomer, restoreCustomer, add/removeCustomerIdentity, add/removeCustomerTag, addCustomerNote, mergeCustomer, undoCustomerMerge, listOrders(customerId), listFeedback, countFeedback, updateFeedback.
- Chỗ dùng trên màn hình: `/khach` (CustomerList: bảng, hồ sơ CustomerPanel, gộp MergePane, thêm NewCustomer ở `?mo=`), `/khach/:id` và `/khach/:id/gop` chuyển sang `/khach?mo=id` (CustomerRedirect), `/khach/gop-y` (FeedbackList). `qa/fakeApi.ts`: hồ sơ "khong-quyen" trả `/me` không quyền (đổi cả ca khong-quyen của Đơn, Lên đơn: router vẽ trang thiếu quyền). `qa/manThat.ts`: ca khach, feedback.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npm test` (cả bộ), `npx tsc --noEmit`, `npx eslint .`; ci-task; do-vo + mau-giao-dien trên GitHub qua `ci/mau-1812`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `shared/khung` (ListDetail, DataTable, FilterBar, PageHeader, Section, FormBar, ErrorSummary, FormDialog, ConfirmDialog, ConfirmPopover, OneLine, Clamp, LongText, Money, Num, Phone, StatusBadge, ORDER_HUE, states, useOpenParam, usePageSize), `app/idempotency` useWriteAction, `app/useNow`, `len-don/orderRules` cleanPhone, `don/labels` STATUS_TEXT, `don/orderData` usePerms.
- Dùng lại / viết mới vì: luật khách, góp ý lấy lại từ màn cũ (`git show 41cddb47`), chỉ đổi Tone sang Hue của khung. Viết mới các màn vì màn cũ dựng trên bộ `src/ui` đã xóa (Task 719b). jscpd báo trùng đoạn phân trang con trỏ ở Đơn, Khách, Góp ý (cùng việc, cùng lý do đổi): gộp thành `useCursorPages` trong `shared/khung/pager.tsx`, ba màn dùng chung. Trùng khối import với ArticleEditor: chỉ là danh sách import, đổi chỗ dòng `cn`, không gộp. Testkit `khach/khachTestkit.tsx` riêng như `don/donTestkit.tsx` (API giả theo màn, không gộp: khác đường, khác dữ liệu).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x: chỉ màn hình, gọi API qua client sinh, không `as` trên dữ liệu API (trạng thái đơn trong timeline kiểm bằng `isStatus`), mọi lệnh ghi qua useWriteAction có Idempotency-Key; mục về Go, SQL, migration, module: không áp dụng (không chạm máy chủ).
- 6.x: ghi trùng: nút khóa khi đang ghi, khóa giữ khi thử lại; version_conflict thì tải lại (hồ sơ) hoặc báo và giữ chữ đang gõ (góp ý); gộp gửi đúng thân như màn cũ (`mergeCustomer` lên hồ sơ giữ, `{mergedId, matchedBy}`), không đổi logic gửi API. Mục khóa, transaction, hàng đợi: không áp dụng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Bảng, tìm, hồ sơ, thêm, gộp, đường cũ, thiếu quyền | `khach/Khach.test.tsx` | `cd console && npm test` | 118 tệp, 1197 ca qua |
| Menu Công cụ theo quyền; ngưỡng gửi version; quy tắc kiểm giá trị; xuất chỉ gửi bộ lọc chọn, ngày ngược thì chặn | `khach/CustomerTools.test.tsx` (5 ca) | `npx vitest run src/screens/khach` | qua |
| API giả: chi tiết khớp dòng, chỉ số khớp, lọc `?customerId=`, `khong-quyen` chỉ còn catalog.read | `qa/fakeApi.test.ts` | `npx vitest run qa` | qua |
| Kiểu, lint | — | `npx tsc --noEmit`, `npx eslint .` | 0 lỗi |

## Test bị xóa hoặc tắt

Các tệp test dưới đây bị xóa ở Task 719b (bỏ màn cũ trên bộ `src/ui`), cùng nhánh `ui/don-1812`, lý do đã ghi ở
`docs/tasks/task-719.md`; chép lại vì test-guard đọc tệp task đang chạy. Task 724 không xóa thêm tệp test nào; lấy lại `khach/customerRules.test.ts`, `feedback/feedbackRules.test.ts` (luật dùng lại), viết mới `feedback/FeedbackList.test.tsx` (cùng tên tệp cũ) và `khach/Khach.test.tsx`.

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

(không có)

## Việc phát hiện thêm

- Nút "Nhắn Zalo" ở hồ sơ (mẫu có) chưa làm: chưa có đường mở hội thoại Zalo theo khách; cần API hoặc quyết định của chủ shop.
- "Gộp khách trùng" toàn shop (mẫu cũ có nút) bỏ: máy chủ chỉ có gợi ý trùng theo từng khách.
- Menu Công cụ (Ngưỡng nhóm, Nhãn khách + quy tắc, Nhập Excel, Xuất) làm trong Task 724 (`khach/CustomerTools.tsx`), lấy nguyên phần gửi API từ màn cũ. Xuất xong báo "xem ở Báo cáo › Tệp xuất" (màn Tệp xuất làm ở Task 734); mục chỉ hiện theo `can()`, không kiểm phạm vi toàn shop ở màn (máy chủ kiểm).
- Nút "Xem cả N đơn" (mẫu V1 mục 12) chưa làm: màn Đơn chưa có lọc theo khách (`?khach=`); thẻ Đơn hàng ghi "8 đơn gần nhất trong N đơn". Cần thêm lọc customerId ở màn Đơn (việc riêng).
- Hồ sơ "khong-quyen" của API giả (gộp với Task 723): `/me` chỉ còn `catalog.read`; Sản phẩm mở được mà nút ghi ẩn, màn khác router chặn.
- Góp ý không có API đọc một góp ý theo id: mở `?mo=` của góp ý không có trên trang đang xem thì báo "không có trên trang đang xem".

## Đang dở

- Xong trên cây (chưa commit): màn Khách, Góp ý, menu Công cụ, API giả lọc `?customerId=` (thẻ Đơn hàng của hồ sơ), đã gộp `ui/san-pham-2012` (fast-forward). Chờ do-vo của điều phối.

## Reviewer

Kết luận: CHƯA REVIEW
