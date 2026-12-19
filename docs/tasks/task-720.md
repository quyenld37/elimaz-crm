# Task 720 — Bỏ test giao diện bộ cũ khỏi lệnh chạy, cổng kiểm chỉ chạy test liên quan tệp đổi

Kế hoạch: `docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md` (mục 1.3, mục 3 Đợt 0, chủ shop duyệt 19/12). Loại việc (quy
trình mục 3): A. Cấu hình test màn hình (`console/vite.config.ts`, `console/qa`) và cổng kiểm (`Makefile`,
`scripts/ci/static-gates.sh`); không chạm module, OpenAPI, SQL, mã màn.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có. Chỉ thêm một khẳng định vào `TestStaticGates_Steps`
  (`tests/deploy/remote_ci_test.go`).
- Gói phụ thuộc ngược (go list): không áp dụng: không đổi mã Go ngoài test.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không đổi mã màn. `vite.config.ts` thêm `test.exclude` = mặc định của vitest + danh sách cố
  định `qa/testCu.ts` (151 tệp). `npx vitest run` còn 138 tệp (trước 289).
- Cổng kiểm: `make console-check` nhận `VITEST_ARGS` (mặc định rỗng: `make ci`, merge-test chạy cả bộ còn lại);
  `scripts/ci/static-gates.sh` (job static của `test-remote.yml` và cổng kiểm của task dùng chung) truyền
  `VITEST_ARGS=--changed=<BASE>`: vitest chỉ chạy test có nhập (trực tiếp hay gián tiếp) tệp đổi so với điểm tách nhánh;
  đổi cấu hình vite/vitest, `package.json` thì vitest tự chạy cả bộ. Thêm `--passWithNoTests` chỉ khi có `VITEST_ARGS` (đổi tệp console mà
  không test nào nhập thì không đỏ; `make ci` không có cờ này nên loại hết test vẫn đỏ). Giới hạn đã biết (reviewer):
  test đọc tệp bằng `fs`/glob (`qa/lopKhung.test.ts` đọc theme, `src/lint-guard.test.ts`, `src/app/screens.test.tsx`
  đọc `docs/quyen.md`, `src/app/errors.test.ts` đọc `openapi.yaml`) không chạy ở cổng của task khi chỉ tệp chúng đọc đổi;
  `make ci`, merge-test vẫn chạy đủ. Job static lấy mã `fetch-depth: 0` nên có BASE.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run qa/testCu.test.ts`, cả bộ `npx vitest run`, `npx tsc --noEmit`, `npx eslint`,
  `prettier --check`; `go test ./tests/deploy/ -run 'TestStaticGates_Steps|TestMakeCI_RunsEveryGate'`; cổng kiểm của
  task (`ci-task.sh`).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `configDefaults.exclude` của vitest, cờ `--changed` có
  sẵn của vitest, `has()`/`step` của `static-gates.sh`, `staticDry` của `tests/deploy`.
- Dùng lại / viết mới vì: dùng `--changed` của vitest (vitest tự dò đồ thị nhập), không tự viết bảng tệp → test. Danh
  sách là tệp cố định (không mẫu tên như `[A-Z]*.test.tsx`) để test của màn mới viết ở bước 4 đặt tên thế nào cũng chạy.

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module, dữ liệu, transaction, API, quyền máy chủ.
5.11: không thêm thư viện.
5.12: danh sách ở `console/qa` cạnh các công cụ kiểm khác; không thêm tầng.
6.1–6.13: không áp dụng: không ghi dữ liệu, không chạy đồng thời.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách chỉ gồm test vẽ giao diện bộ cũ (`.tsx` có Testing Library, hay test CSS cũ), không có test luật, hook, vỏ, khung, màn mẫu; tệp còn có thật, không trùng | `qa/testCu.test.ts` (2 ca đầu) | `npx vitest run qa/testCu.test.ts` | 3 passed (ca chặn `renderHook` đỏ với WorkPanel trước khi bỏ khỏi danh sách) |
| vitest bỏ đúng các tệp đó, giữ mặc định | `qa/testCu.test.ts` "vitest bỏ đúng các tệp đó…" | như trên; thử bỏ dòng `exclude` | bỏ `exclude`: 1 failed; có `exclude`: passed |
| Cả bộ còn lại xanh | — | `npx vitest list --filesOnly`; `npx vitest run --passWithNoTests --changed=<điểm tách>` (đổi vite.config nên chạy cả bộ) | lượt đầu 137 tệp, 1411 test passed (run 50454592559); sau sửa reviewer 138 tệp, `npx vitest run qa/testCu.test.ts src/ui/WorkPanel.test.tsx` 16 passed |
| Cổng của lượt truyền `--changed=<BASE>`; `make ci` vẫn có `npx vitest run` | `TestStaticGates_Steps`, `TestMakeCI_RunsEveryGate` | `go test -count=1 -run 'TestStaticGates_Steps\|TestMakeCI_RunsEveryGate' ./tests/deploy/` | đỏ trước khi sửa `static-gates.sh`; sau: ok |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`; `npx eslint qa/testCu.ts qa/testCu.test.ts vite.config.ts`; `npx prettier --check qa vite.config.ts` | 0 lỗi; sạch |
| Cổng kiểm của task | — | `ci-task.sh` (từ xa) | lần 1 run 50452766758 đỏ test-guard (`so-anh.spec.ts` của Task 718, đã ghi mục dưới); lần 2 run 50454592559 `CI-TASK XANH`, console-check chạy `npx vitest run --passWithNoTests --changed=6c702684…`: 137 passed; lần 3 sau sửa reviewer run 50456178823 `CI-TASK XANH` (cây làm việc lúc đó có cả tệp chưa stage của Task 721, nên kiểm rộng hơn 720) |

## Test bị xóa hoặc tắt

Không xóa tệp nào; 151 tệp không chạy nữa (`test.exclude`, danh sách `console/qa/testCu.ts`). Lý do chung (kế hoạch bước 4
mục 1.3, chủ shop duyệt 19/12): đây là test vẽ giao diện của bộ cũ; màn làm lại viết mới từ đầu bằng khung, task của
module đó xóa hẳn test cũ và dòng ở danh sách. Hành vi mà các test này giữ (quyền, chặn, lỗi trên màn cũ) không còn được
kiểm tới khi module đó làm lại; test luật, tính tiền, nhãn của màn vẫn chạy.

- `src/ui/` (23 tệp, component của bộ cũ, không dùng cho việc mới, xóa ở bước 5): ActionMenu, BulkResult, Button,
  Calendar, Choice, Combobox, DataTable, DateFields, Dialog, Display, Fields, FileDrop, Form, FormDialog, Guide, Input,
  Layout, Notice, PageState, SaveBar, Stack, dialogHost, toast (mỗi tên là `<tên>.test.tsx`).
- `src/screens/` (128 tệp, test vẽ màn chưa chuyển sang khung: 125 tệp test component `*.test.tsx`, cộng
  `feedback/feedback640.test.tsx`, `khach/khach640.test.tsx` vẽ màn Góp ý, Khách theo mockup cũ ux-2911, và
  `inventory/m7.css.test.ts` kiểm luật CSS cũ của màn kho):
  - `audit/`: AuditLog
  - `auto-dispatch/`: AutoDispatchPage, BreakerCard, ShadowReport
  - `birthday-gifts/`: BatchList, BirthdayGifts, CustomersTab, SettingsTab
  - `bo-component/`: ComponentGallery
  - `cai-dat-don/`: OrderSettings
  - `carriers/`: CarrierAccountDetail, CarrierAccountsPage, FulfillmentSettingsPage
  - `cod/`: ImportDialog, ListsPage, StatementDetailPage, StatementsPage
  - `ctv/`: ActionDialog, CtvList, CtvProfile, LedgerPage, PayoutRuns, ProfileInList, ReportPage, SettingsPage
  - `don/`: DuplicatePairs, OrderDetail, OrderList, OrderWork, ReturnDialog
  - `errors/`: ErrorsPage
  - `feedback/`: FeedbackList, feedback640
  - `flash-sales/`: FlashSaleEditor, FlashSaleList
  - `imports/`: ImportPage
  - `inbox/`: ChatNavCount, ConversationList, FollowUps, InboxPage, conversation/AssigneePill,
    conversation/AttachmentView, conversation/CommentActions, conversation/Composer, conversation/ConversationView,
    conversation/MessageBubble, conversation/PostCard, conversation/SendStatus, conversation/TagBar,
    side-panel/CallResultDialog, side-panel/CustomerCard, side-panel/OrderPanel, side-panel/SidePanel
  - `inventory/`: Balances, DocumentEdit, DocumentList, Stocktake, SupplierPicker, Suppliers, legacy/LegacyReturn,
    m7.css (`.test.ts`), opening/CountImport, opening/OpeningStocktakePage
  - `jobs/`: JobsPage
  - `kenh/`: AutomationForms, ChannelsPage, FacebookCallback, SystemTokenForm, TemplatesPage
  - `khach/`: CustomerList, CustomerProfile, ImportDialog, MergeView, ProfileFeedback, ProfileInList, TagRuleEditor,
    khach640
  - `len-don/`: OrderForm, OrderPage
  - `live/`: ClaimPanel, LiveCommentList, PendingDraftsPage
  - `ma-giam-gia/`: CouponDetail, CouponList
  - `ops-lists/`: CallbackHistory, CallbacksPage, OtherLists
  - `order-requests/`: DetailInList, RequestDetail, RequestList
  - `payments/`: CodAdjustmentDialog, OrderRefundsCard, PaymentsBox, RefundObligationsPage
  - `products/`: ArticleEditor, ImageManager, ProductEdit, ProductList, VariantGrid
  - `reports/`: BestSellers, CarriersReport, Dashboard, DashboardCharts, DiscountsReport, DrilldownPanel,
    MovementsReport, OrdersReport, OrdersSummary, PeriodPicker, ProductsExportButton, ReportBanners, RunsPage,
    StockReport
  - `returns/`: CorrectionDialog
  - `service-keys/`: ServiceKeys
  - `shipping/`: AddressFeePreview, ShipmentCard, ShippingPanel
  - `warehouse/`: LabelBatchDialog, PickingListPrint, ReturnReceiptPage, ShipmentsToPackPage
  - `web-banners/`: BannerEditor
  - `web-campaigns/`: CampaignEditor, CampaignList
  - `web-carriers/`: WebCarriers
  - `web-intake/`: WebIntake
  - `web-looks/`: LookEditor

**Giữ lại vì không chắc là test giao diện (ghi theo dặn):**
- `screens/dispatch-review/DispatchReviewPage.test.tsx`: có khối `dispatchReviewData` (hàm thuần `sendBlockedReason`,
  `waitText`) chung tệp với test vẽ.
- `screens/inbox/conversation/PresenceBar.test.tsx`: có khối `usePresenceHeartbeat` (hook gửi tín hiệu có mặt).
- `screens/inbox/platform.test.tsx`: test hàm `platformOf`, `platformsOf` lẫn với vẽ ô chọn nền tảng.
- `src/ui/WorkPanel.test.tsx`: có khối `usePickQueue`, `useWorkQueue` (hook hàng đợi, `renderHook`) chung tệp với test
  vẽ (reviewer lượt 1 bắt; `qa/testCu.test.ts` nay chặn mọi tệp có `renderHook` trong danh sách).
- Hook vẽ qua `renderHook` hay component thử: `src/ui/useConflict`, `useLongPress`, `useUnsavedGuard`;
  `screens/**/use*.test.*` (7 tệp).
- Vỏ app `src/shell/*` (Layout, App, Banner, SearchPalette, settings): vỏ đã đổi sang khung ở Task 719 phần 1.
- `src/app/screens.test.tsx` (quy ước tự nạp màn), `src/app/idempotency.test.ts`, khung `src/shared/khung`, `mau1812`,
  `qa/*`; mọi test `.test.ts` luật, tính tiền, nhãn, `route.test.tsx` (không vẽ).

Không do task này thêm: `console/qa/so-anh.spec.ts` có `test.skip` khi một ca chưa có ảnh chuẩn chủ shop OK. Có từ
Task 718 (lý do ở `docs/tasks/task-718.md` mục này), chưa gộp vào main; test-guard so với điểm tách của main nên báo lại
ở đây (như Task 719).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- `console/e2e/*.spec.ts` (Playwright, chỉ chạy ở `make console-e2e` khi gộp mốc) cũng vẽ màn cũ; task này không đụng
  (cổng kiểm của task không chạy e2e). Bỏ hay giữ khi gộp mốc: chủ shop, phiên điều phối quyết.
- Năm tệp test màn Đơn hàng (`screens/don/*.test.tsx`) và bốn tệp màn Kho/Đóng gói nằm trong danh sách; task này không sửa
  tệp nào của các màn đó, chỉ bỏ khỏi lệnh chạy. Phiên Task 719 xóa chúng (và dòng ở `qa/testCu.ts`) khi làm lại Đơn.

## Reviewer

Lượt 1 (agent `reviewer`, Sonnet, 19/12): CẦN SỬA, 1 phát hiện: `src/ui/WorkPanel.test.tsx` có test hook `usePickQueue`,
`useWorkQueue` (`renderHook`) mà vẫn bị bỏ. Đã sửa: bỏ khỏi danh sách, ghi vào mục giữ lại, thêm khẳng định chặn tệp có
`renderHook` (đỏ trước khi sửa). Kèm ghi chú đã làm: `--passWithNoTests` chỉ khi có `VITEST_ARGS`; ghi giới hạn test đọc
tệp bằng `fs` ở mục Ảnh hưởng. Ghi chú chưa làm: đường chạy hẹp `--changed` chưa có lượt thật (task này đổi cấu hình nên
chạy cả bộ); xem ở task kế.

Lượt 2: ĐẠT, không phát hiện phải sửa.

Kết luận: ĐẠT
