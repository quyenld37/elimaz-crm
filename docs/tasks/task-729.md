# Task 729 — Giao diện bước 4: Kho

Kế hoạch: `../../docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md` (bước 4, đợt 1). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Màn gọi (thân gửi giữ nguyên như màn cũ): listBalances, listWarehouses, searchVariants, listStockDocuments, getStockDocument, createStockDocument, replaceStockDocumentLines, postStockDocument, cancelStockDocument, listSuppliers, createSupplier, updateSupplier, archiveSupplier, deleteSupplier, restoreSupplier, listDeletedSuppliers, listStocktakes, startStocktake, getStocktake, recordStocktakeCount, applyStocktake, cancelStocktake, incrementStocktakeLine, createOpeningStocktake, listOpeningStocktakes, getOpeningStocktake, postOpeningStocktake, checkOpeningStocktake, createUpload, completeUpload, createStocktakeCountImport, getStocktakeCountImport, createLegacyReturn, getLegacyReturn, listLegacyReturns, listReturns, getReturn, receiveReturn, getOrder, getShipment.
- Chỗ dùng trên màn hình: `/kho/ton` (Balances), `/kho/phieu` (DocumentList + DocumentPanel ở `?mo=`, `?mo=moi&kind=`), `/kho/phieu/:id` chuyển sang `?mo=` (DocumentRedirect; VariantGrid còn dùng đường cũ), `/kho/nha-cung-cap` (Suppliers, SupplierPicker trong phiếu nhập), `/kho/kiem-kho`, `/kho/kiem-kho/:id` (Stocktake), `/kho/mo-so`, `/kho/mo-so/:id` (opening/*), `/kho/hang-hoan-cu` (legacy/*), `/warehouse/returns/receive[/:returnId]` (ReturnReceiptPage, TrackingScan). Đổi cấu trúc ngoài Kho: `screens/len-don/SearchPick.tsx` dời sang `shared/khung/search-pick.tsx` (AddressBlock, CustomerBlock, ProductsBlock, NewOrder.test đổi import); `foldVN` vào `shared/khung/format.ts` (inbox AssigneePill dùng); `shared/DeletedItems.tsx` mới (ProductList, Suppliers dùng); `shared/khung` `ErrorLine` (CustomerTools bỏ bản riêng); `don/ReceiveSplit.tsx` tách phần đếm Tốt / Hỏng / Thiếu khỏi hộp nhận của `don/OrderReturns.tsx`; `don/orderData` usePerms trả thêm `grants`. `qa/manThat.ts`: ca inventory, warehouse (Nhận hàng hoàn).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run` (cả console, vì dời mã chung), `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check src qa`, `make jscpd`, `make catalog`; ci-task; do-vo trên GitHub.

## Tái dùng

- Đã kiểm `shared/khung` (ListDetail, DataTable, PageHeader, Section, FilterBar, FormDialog, ConfirmDialog, StatusBadge, ErrorBlock, EmptyBlock, ForbiddenBlock, LoadingLines, Code, Num, OneLine, useCursorPages, useOpenParam, useIsNarrow, formatDateTime, formatCount), `app/errors` listState, `app/idempotency` useWriteAction, `don/orderData` usePerms, `imports/importRules`, `products/useUpload` xhrPut, shadcn Tabs, ToggleGroup, Select, DropdownMenu, Collapsible, Sheet, Progress, RadioGroup, Field, Table.
- Dùng lại luật cũ `stocktakeRules.ts`, `useBarcodeScan.ts`, `opening/openingRules.ts`, `opening/useScanQueue.ts`, `legacy/legacyRules.ts`, `documentRules.ts`, `supplierRules.ts`, `stockRules.ts`, `warehouse/warehouseRules.ts`, `don/receiveRules.ts`; phần ghi (tạo phiếu, ghi sổ, hủy, áp dụng kiểm kho, đăng mở sổ, nhập hàng hoàn, nhận hàng hoàn) chép nguyên logic của màn cũ. Viết mới phần vẽ vì màn cũ dựng trên bộ `src/ui` đã xóa (Task 719b).
- Gộp vì cùng việc, cùng lý do đổi (jscpd báo hoặc dùng ở ≥ 2 chỗ): ô tìm-chọn `SearchPick` (Lên đơn, Nhà cung cấp) → `shared/khung`; `foldVN` (Kiểm kho, Hộp chat) → `shared/khung/format.ts`; danh sách Đã xóa có Khôi phục (Sản phẩm, Nhà cung cấp) → `shared/DeletedItems.tsx`; dòng báo lỗi đỏ (Khách, Phiếu kho, Kho) → `ErrorLine`; phần đếm nhận hàng trả (chi tiết đơn, Nhận hàng hoàn) → `don/ReceiveSplit.tsx`; quyền theo kho → `useInventoryPerms().canAt` dùng `stocktakeRules.canAt`; ô chọn kho, số đếm có − / +, thanh nút dính đáy (Kiểm kho, Mở sổ, Hàng hoàn cũ) → `inventory/parts.tsx`. `make jscpd`: 0 đoạn trùng mới.

## Soát thiết kế

- 5.x: chỉ màn hình, gọi API qua client sinh, không `as` trên dữ liệu API, mọi lệnh ghi qua useWriteAction có Idempotency-Key (giữ khóa khi tự gửi lại); mục Go, SQL, migration, module: không áp dụng.
- 6.x: ghi sổ, hủy phiếu, áp dụng và hủy kiểm kho gửi version đã đọc; 409 version_conflict → báo, có nút Tải lại, không tự gửi lại; thiếu hàng khi ghi sổ hiện bảng thiếu; đếm kiểm kho gửi số tuyệt đối kèm lineVersion, xung đột thì lấy số máy chủ (useBarcodeScan, giữ nguyên); quét mở sổ gửi +1/−1 từng lần, mất mạng thì chờ và gửi lại cùng khóa (useScanQueue, giữ nguyên); đang ghi thì khóa nút; Nhập 0 chỉ khi mã chưa có số đếm. Mục khóa, transaction, hàng đợi phía máy chủ: không áp dụng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tồn kho: lọc nhanh có số, kho, tìm mã (≤ 100), theo mẫu / theo mã, mở nhóm, xem thêm mã, cách tính, phân trang con trỏ, chip sắp hết / hết / thiếu so với phần giữ, rỗng có nút tạo phiếu nhập | `inventory/Balances.test.tsx` (25 ca) | `npx vitest run src/screens/inventory/Balances.test.tsx` | 25 ca qua |
| Phiếu kho: danh sách theo trạng thái, kho, loại; Tạo phiếu 5 loại mở `?mo=moi&kind=`; soạn dòng, quét, nhà cung cấp; ghi sổ hỏi lại, 409, thiếu hàng, hủy; 404, 403; `/kho/phieu/:id` → `?mo=` | `DocumentEdit.test.tsx`, `DocumentList.test.tsx`, `documentRules.test.ts` | `npx vitest run src/screens/inventory/DocumentEdit.test.tsx src/screens/inventory/DocumentList.test.tsx src/screens/inventory/documentRules.test.ts` | 34 ca qua |
| Nhà cung cấp: thẻ Đang dùng / Đã lưu trữ / Đã xóa có số, tìm, menu ⋯, sửa, lưu trữ, dùng lại, xóa có Hoàn tác, khôi phục; ô chọn có thêm nhanh một lần, trùng tên | `Suppliers.test.tsx`, `SupplierPicker.test.tsx`, `supplierRules.test.ts` | `npx vitest run src/screens/inventory/Suppliers.test.tsx src/screens/inventory/SupplierPicker.test.tsx src/screens/inventory/supplierRules.test.ts` | 31 ca qua |
| Kiểm kho: kho theo phạm vi quyền, Mở sổ theo quyền, các lần kiểm gần đây, phiên 404; chênh lệch, Áp dụng gửi version + khóa, không quyền áp dụng, Hủy phiên; quét, lưu sau 800 ms, xung đột | `Stocktake.test.tsx` (10 ca), `stocktakeRules.test.ts`, `useBarcodeScan.test.ts` | `npx vitest run src/screens/inventory/Stocktake.test.tsx src/screens/inventory/stocktakeRules.test.ts src/screens/inventory/useBarcodeScan.test.ts` | 52 ca qua |
| Kiểm kho mở sổ: tạo phiên và các từ chối, quét +1/−1 mỗi lần một khóa, mã lạ, mã trùng người bán, mất mạng, Nhập 0, Đăng khóa kèm lý do, hỏi lại, lỗi đăng, kiểm lại mốc A; nhập Excel hai chế độ, lỗi từng dòng, tệp sai | `opening/*.test.ts(x)` | `npx vitest run src/screens/inventory/opening` | 54 ca qua |
| Hàng hoàn đơn cũ: mã chuẩn hóa, quét cộng, tình trạng, ghi chú, hỏi lại, nhập một lần (409 xem lần cũ), danh sách theo ngày | `legacy/LegacyReturn.test.tsx`, `legacyRules.test.ts` | `npx vitest run src/screens/inventory/legacy` | 32 ca qua |
| Nhận hàng hoàn: phiếu chờ nhận hai loại, Tất cả tốt, − / +, thiếu, vượt, gửi ba số và version, 409, đã hủy, mở theo mã vận đơn, camera | `warehouse/ReturnReceiptPage.test.tsx`, `warehouseRules.test.ts` | `npx vitest run src/screens/warehouse` | 19 ca qua |
| Mã chung dời / gộp không đổi hành vi (Lên đơn, Sản phẩm, Khách, Hộp chat, chi tiết đơn nhận hàng trả), ca màn thật | các test của các màn đó, `qa/manThat.test.ts` | `npx vitest run src/screens/don src/screens/len-don src/screens/products src/screens/khach src/screens/inbox src/shared qa/manThat.test.ts` | 635 ca qua |
| Cả console, kiểu, lint, định dạng, trùng, danh mục | — | `npx vitest run`, `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check src qa`, `make jscpd`, `make catalog` | 1442 ca qua; 0 lỗi; 0 đoạn trùng mới; danh mục sinh lại |

## Test bị xóa hoặc tắt

Các tệp test dưới đây bị xóa ở Task 719b (bỏ màn cũ trên bộ `src/ui`), cùng nhánh `ui/don-1812`, lý do đã ghi ở
`docs/tasks/task-719.md`; chép lại vì test-guard đọc tệp task đang chạy. Task 729 không xóa thêm tệp test nào; lấy lại từ 41cddb47 và sửa theo màn mới: `inventory/Balances.test.tsx`, `DocumentEdit.test.tsx`, `DocumentList.test.tsx`, `Stocktake.test.tsx`, `SupplierPicker.test.tsx`, `Suppliers.test.tsx`, `stocktakeRules.test.ts`, `useBarcodeScan.test.ts`, `legacy/LegacyReturn.test.tsx`, `opening/CountImport.test.tsx`, `opening/OpeningStocktakePage.test.tsx`, `warehouse/ReturnReceiptPage.test.tsx` (chỉ đổi cách tìm phần tử: lớp CSS và bộ thử `ui/*Testkit` cũ → vai, chữ, nhãn; hộp hỏi là `alertdialog`; giờ `dd/mm hh:mm` của khung; đường phiếu `/kho/phieu?mo=`; ca ẩn/hiện nút theo menu ⋯). Không lấy lại: `inventory/WarehouseSelect.test.ts` (ô chọn kho cũ, thay bằng `parts.tsx` WarehouseField dùng Select shadcn), `inventory/m7.css.test.ts` (tệp CSS của màn cũ đã bỏ, khung không dùng CSS riêng). `Stocktake.test.tsx` thêm 3 ca phiên (chênh lệch, áp dụng gửi version + khóa, không quyền áp dụng, hủy) thay phần e2e `stocktake.phone.spec.ts` đã xóa.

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

Kho không có màn mẫu trong `src/mau1812`: làm theo khung như Đơn, Sản phẩm.
- Phiếu kho: danh sách + khung phải `?mo=` (như Đơn); `/kho/phieu/:id` cũ chuyển sang `?mo=`; tạo phiếu mở `?mo=moi&kind=<loại>`.
- Nhà cung cấp: không có khung chi tiết; sửa trong hộp như màn cũ, thao tác dòng trong menu ⋯; xóa có nút Hoàn tác ở dòng trạng thái thay toast.
- Tồn kho: phân trang con trỏ của khung thay "Tải thêm".
- Kiểm kho: "Các lần kiểm gần đây" thành bảng phân trang con trỏ thay 10 dòng; bỏ nút hướng dẫn ở đầu màn (khung chưa có).
- Kiểm kho mở sổ: nhập Excel trong khung bên (Sheet), chọn tệp bằng nút, bỏ kéo thả; nút Đăng khóa thì lý do hiện ở chữ thanh nút dưới.
- Hàng hoàn đơn cũ: giữ "Xem thêm" (danh sách nhóm theo ngày ở cột hẹp); liên kết phiếu đi thẳng `?mo=`; lý do nút Nhập kho khóa ở chữ thanh nút.
- Nhận hàng hoàn: giữ hai cột và "Tải thêm" (hai danh sách theo loại gộp một); thẻ nhận dùng chung phần đếm với hộp nhận ở chi tiết đơn; điện thoại mở phiếu thì ẩn cột trái, có nút Về danh sách phiếu.

## Việc phát hiện thêm

- `products/VariantGrid.tsx` còn liên kết `/kho/phieu/moi?kind=…` (đi qua DocumentRedirect, vẫn đúng): đổi sang `?mo=` khi chạm lại Sản phẩm.

## Đang dở

- Xong trên cây (chưa commit), chờ ci-task và do-vo.

## Reviewer

Kết luận: CHƯA REVIEW
