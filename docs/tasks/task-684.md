# Task 684 — Xử lý đơn tại chỗ: component chung + màn Đơn hàng

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task chỉ chạm `console/src`).
- Gói phụ thuộc ngược (go list): không áp dụng (không sửa Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; màn gọi các operation có sẵn: `confirmOrder`, `approveOrderDiscount`, `updateOrder`, `getOrder`, `cancelOrder`, `requestShippingQuotes`, `listShippingQuotes`, `createShipment`, `getShipment`, `cancelShipment`, `createLabelBatch`, `setPackingStatus`, `listOrderShipments`.
- Chỗ dùng trên màn hình: `ui/BulkBar` (đổi props: thêm `count`/`more`, bỏ hiện `disabledReason` dưới nút) dùng ở `screens/don/OrderList.tsx` và `screens/bo-component/GalleryTables.tsx` (2 chỗ, grep `BulkBar`); `ShippingPanel` thêm prop `compact` (không truyền thì như cũ: `OrderDetail.tsx` giữ nguyên); `OrderQuickView.tsx` viết lại thành khung làm việc; `Drawer` không đổi (khung làm việc dựng từ cùng lớp CSS khung bên phải nhưng không phủ màn). `ui/Steps.tsx` (chữ bước bọc trong `span.ui-step-t` để giấu trên điện thoại; màu bước Chàm áp mọi màn có Steps, theo DESIGN.md); `.ui-dt tr.is-open` nền Chàm nhạt áp mọi bảng có dòng đang mở (Góp ý), theo DESIGN.md. Mới: `ui/WorkPanel.tsx` (WorkSplit, WorkPanel, WorkActions, useWorkQueue), `ui/BulkResult.tsx`, `screens/don/BulkShipDialog.tsx`, `screens/don/OrderWorkSteps.tsx`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `ui/Layout.test.tsx` (BulkBar), `ui/WorkPanel.test.tsx`, `ui/BulkResult.test.tsx` (mới), `screens/don/OrderList.test.tsx`, `screens/don/OrderWork.test.tsx` (mới), `screens/shipping/ShippingPanel.test.tsx`, `screens/don/OrderDetail.test.tsx`, `screens/bo-component/ComponentGallery.test.tsx`; rồi cả `npx vitest run`, `tsc`, `eslint`, `check-ui`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (ui: BulkBar, Drawer, Dialog, confirm, Notice, Steps, ActionMenu, InfoList); grep "khung", "kết quả", "hàng loạt", "next" trong `console/src/ui` và `screens/`: chưa có khung làm việc có ‹ › hay khung báo kết quả nhiều mục (màn Đơn và Kho › Đóng gói mỗi màn tự vẽ Notice/toast riêng).
- Dùng lại / viết mới vì: dùng lại `BulkBar` (sửa), `Dialog`/`confirm` cho hộp hỏi, `CancelDialog` (hủy đơn), `EditOrderDialog` (sửa địa chỉ, món, thu hộ), `ShippingPanel` (Compose giữ nguyên logic so phí, quote_stale, đơn đổi; chỉ thêm cách vẽ gọn), `LabelBatchDialog` (in nhãn), `packingMessage`-luật của `setPackingStatus`, `buildRows`/`resolvePick`/`isPriced` của QuoteTable (chọn phí rẻ nhất cho gửi nhiều đơn), `nextStep`, `errorMessage` (câu `shipment_not_cancellable` đã có). jscpd (lượt ci-task đầu đỏ, 11 đoạn trùng mới) đã gỡ hết: `addressLine` dùng lại bản ở `shipping/AddressChangeDialog.tsx` (cùng mục đích, cùng lý do đổi), testkit Đơn dùng lại `SETTINGS` của `shippingTestkit`, thêm `onlyWrite` vào `donTestkit` và các hàm dựng ca trong test (`pickOneConflict`, `pickInPackTab`, `sendTwo`, `openSendStep`, `cancelShipmentFrom`), gọn hộp sửa/hủy trong `OrderQuickView`; chạy lại jscpd tại máy: 0 đoạn trùng mới. Viết mới `WorkPanel` và `BulkResult` trong `ui/` vì luật chủ shop 12/12: thành phần chung ở `ui/`, Kho › Đóng gói (phần 3) sẽ dùng lại.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.5, 5.7, 5.8, 5.10: không áp dụng: không sửa máy chủ, không dữ liệu mới, không module Go.
- 5.6: gửi SPX qua `createShipment` có sẵn (máy chủ chạy lệnh tạo nền, `in_doubt` → createState `unknown`); màn không tự gửi lại: đơn chưa rõ kết quả ghi "chưa rõ kết quả, CRM đang tra lại", lỗi mạng ghi "chưa rõ kết quả", không lặp.
- 5.9: mọi lần ghi qua `useWriteAction` (khóa `Idempotency-Key` sinh khi bấm; mỗi đơn của thao tác nhiều đơn một khóa riêng).
- 5.11: không thêm thư viện.
- 5.12: theo mẫu màn (`console/src/ui/` cho component chung, client sinh cho API).
- 6.1: mỗi lệnh gửi `version` đã đọc (xác nhận nhiều đơn đọc lại đơn trước khi gửi); 409 hiện lý do trong khung kết quả, không ghi đè.
- 6.2: bấm đúp: nút đang chạy khóa; đơn kế tiếp mở ra thì nút chính khóa tới khi đơn mới đọc xong từ máy chủ (ca 8).
- 6.3–6.11: không áp dụng: không chạm database, hàng đợi, tiền ở máy chủ (màn chỉ hiện phí, COD đọc từ API).
- 6.12: không đưa SĐT, địa chỉ vào log; màn chỉ hiện cho nhân viên có quyền đọc đơn.
- 6.13: nút hiện theo quyền trong `/me` (không quyền thì không hiện ở thanh chọn nhiều, trong khung hiện lý do một dòng); máy chủ vẫn kiểm từng đơn.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M (mockup docs/mockups/ux-1212/ trang a-xac-nhan, a-chon-nhieu, b-gui-hang, b2-hoi-lai, c-dong-goi, e-gui-lai; chủ shop chốt 12/12/2026)
- Việc chính: sale làm trọn một đơn (xác nhận → gửi SPX → in nhãn → đóng gói, sửa/hủy khi nhầm) trong khung bên phải, không rời danh sách
- Bớt: thanh chọn nhiều chỉ còn nút làm được (k/n), bỏ chữ xám dưới nút, việc ít dùng vào ⋯; khung chỉ hiện việc của bước hiện tại; danh sách ẩn cột Món, Phụ trách, Lúc khi khung mở
- Ảnh sau: `docs/tasks/anh-684/khung-1512.png`, `khung-390.png` (khung mở, hồ sơ kho: tên 120 ký tự, số lớn), `the-390.png` (thẻ đơn có ô tích). Chụp bằng `CRM_QA_CLICK="Đầmsuông" npm run check-ui -- --route /don --widths 1512,390 --profiles kho --shots …` (bấm mã đơn đầu tiên mở khung); script tạm `console/qa/_t684.ts` đã xóa.
- check-ui (CRM_QA_PORT=5164) /don, /bo-component × 1512,390 × 4 hồ sơ: TỔNG 12 lỗi (trước) → TỔNG 12 lỗi (sau), cùng 12 lỗi cũ (tab "Nhóm đơn" cuộn ngang ở 390, mục lục cài đặt, toast che ở bo-component). Khung mở (hồ sơ kho): 1512 còn 1 "khung cuộn ngang (soát)" — tab "Nhóm đơn" cuộn ngang trong cột giữa 672 px (như ở 390; mockup cùng bố cục); 390 còn 4 "bị che" do khung phủ toàn màn che thanh trên và danh sách sau nó (đúng mockup: khung phủ inset 0).
- impeccable: lượt 1 (phiên trước) ra F1–F18; phiên này sửa F1–F5, F7–F10, F12–F14, F17, F18 và lệch token; lượt critique ngắn cuối (so ảnh với ux-1212 a-xac-nhan-cham, a-chon-nhieu 390): không còn P0/P1. Còn P2: ô tích đang chọn màu mực (DESIGN: Chàm; component chung, xem Việc phát hiện thêm); nút "Sửa" màu mực (mockup Chàm); F6 thanh chọn nhiều điện thoại khi có hơn 3 nút xuống dòng 2 (chưa gom vào ⋯); F11, F15, F16.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1: chọn 4 đơn lẫn trạng thái → "Xác nhận 2/4", "Giao cho…", không In nhãn/Đã đóng gói, không chữ xám | OrderList.test.tsx "ca 1, 2: chọn 4 đơn lẫn trạng thái…"; Layout.test.tsx "ca 1 (ux-1212): chỉ hiện nút làm được…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 2: bấm Xác nhận 2/4 gửi đúng 2 đơn, không hỏi; khung "Đã xác nhận 2 đơn" | OrderList.test.tsx "ca 1, 2…"; BulkResult.test.tsx "ca 2…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 3: 1 đơn bị 409 → tóm tắt + mã kèm lý do, bấm mã mở khung, không "tải lại", danh sách tự tải lại | OrderList.test.tsx "ca 3: 1 đơn bị máy chủ từ chối (409)…"; BulkResult.test.tsx "ca 3, 11…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 4: khung ghim bên phải, dòng tô nền, ẩn cột Món/Phụ trách/Lúc | OrderList.test.tsx "ca 4: bấm mã đơn mở khung ghim…"; WorkPanel.test.tsx "ca 4…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 5: đơn Mới: Giao tới (Sửa), Sản phẩm 6 món hiện 3 + Xem thêm 3, Thanh toán, Xác nhận đơn, Hủy đơn (hộp hỏi lý do) | OrderWork.test.tsx "thấy Giao tới (Sửa)…", "Sửa ở Giao tới mở hộp sửa đơn có sẵn" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 6: Kiểm trước khi gửi SPX, "= tổng đơn", Sửa từng dòng, Gửi SPX · phí chạy luôn | OrderWork.test.tsx "ca 6: đơn đã xác nhận chưa có vận đơn…", "ca 6: Sửa cân nặng…"; ShippingPanel.test.tsx (nhánh cũ giữ nguyên) | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 7: tự mở đơn kế, n/N đúng; bỏ tích thì ở lại | OrderWork.test.tsx "ca 7…"; WorkPanel.test.tsx "ca 7…" (2 test) | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 8: bấm đúp không gửi đơn kế (khóa tới khi đơn mới tải xong) | OrderWork.test.tsx "ca 8…"; WorkPanel.test.tsx "ca 8, 17…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 9: tab Đóng gói chọn 5: Gửi SPX 2/5, In nhãn, Đã đóng gói, ⋯ In phiếu nhặt, k/n đúng | OrderList.test.tsx "ca 9: tab Đóng gói…", "ca 9: In nhãn chỉ gửi vận đơn in được…"; Layout.test.tsx "ca 9…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 10: hộp hỏi gửi SPX: từng đơn + phí, tổng ước, số bỏ qua; Thôi không gửi; Gửi 2 đơn gửi lần lượt | OrderList.test.tsx "ca 10…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 11: SPX không trả lời → "chưa rõ kết quả, CRM đang tra lại", không tự gửi lại | OrderList.test.tsx "ca 11…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 12: đã gửi SPX: mã vận đơn, phí, nhãn; In nhãn, Đã đóng gói (1 đơn chạy luôn), Gửi nhầm? Hủy vận đơn | OrderWork.test.tsx "ca 12…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 13: Hủy vận đơn hỏi lại → chờ SPX xác nhận → về bước gửi, báo xanh, "Gửi lại SPX · phí" | OrderWork.test.tsx "ca 13…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 14: shipment_not_cancellable → lời dễ hiểu, vận đơn giữ nguyên | OrderWork.test.tsx "ca 14…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 15: Đã đóng gói 3 đơn hỏi lại, 1 đơn chạy luôn | OrderList.test.tsx "ca 15…" | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Ca 17: điện thoại: thanh nổi đáy 2 dòng; khung phủ toàn màn, ‹ Danh sách, nút chính dính đáy, không tràn chữ | Layout.test.tsx "ca 17…"; OrderWork.test.tsx "ca 17…"; ảnh 390 (hồ sơ kho, thuong) bằng check-ui | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Quyết định 1: từ 1000 px khung là cột thứ ba cao cả màn, nút chính luôn thấy | chỉ ảnh, không có test (hành vi CSS): `anh-684/khung-1512.png` (nút "Xác nhận đơn" ở đáy màn ngay khi mở) | check-ui như mục Giao diện | khớp mockup a-xac-nhan-cham |
| Quyết định 2: nhãn đã in → "Đã đóng gói" nút chính, "In lại nhãn" nút phụ | OrderWork.test.tsx "nhãn đã in: 'Đã đóng gói' là nút chính…" | `cd console && npx vitest run src/screens/don/OrderWork.test.tsx` | PASS |
| Quyết định 3: điện thoại có ô tích trong thẻ (giữ lâu vẫn chạy) | chỉ ảnh, không có test cho ô tích trong thẻ (CSS): `anh-684/the-390.png`; giữ lâu: test cũ của DataTable vẫn qua | `cd console && npx vitest run` | PASS |
| F8: đơn đã hủy không hiện thanh bước | OrderWork.test.tsx "đơn đã hủy: không hiện thanh bốn bước" | như trên | PASS |
| F9: × và Esc đóng khung (không đóng khi hộp thoại mở); sang đơn kế con trỏ về tiêu đề | WorkPanel.test.tsx "× và Esc đóng khung…", "sang mục kế bằng ›: con trỏ…" | `cd console && npx vitest run src/ui/WorkPanel.test.tsx` | PASS |
| F10, F14: mã ở khung kết quả mở được đơn đã rời danh sách, đầu khung "Đã rời <tab>"; lỗi chung không thành nút | OrderList.test.tsx "ca 3: mã đơn trong khung kết quả mở được cả khi…"; WorkPanel.test.tsx "mục đã rời danh sách…"; BulkResult.test.tsx "lỗi chung…" | `cd console && npx vitest run <tệp>` | PASS |
| Ca 18: không quyền → nút không hiện ở thanh; trong khung lý do một dòng | OrderList.test.tsx "ca 18…"; OrderWork.test.tsx "ca 18…" (2 test) | `cd console && npx vitest run <tệp>` | PASS (xem dòng tổng dưới) |
| Cổng task | `ci-task.sh` (scripts/agent) | từ xa trên GitHub, run 48964049055 | CI-TASK XANH (lượt đầu đỏ jscpd + prettier, đã sửa) |
| Tổng | cả bộ màn hình | `cd console && npx vitest run && npx tsc --noEmit && npx eslint <tệp đổi>` | 258 tệp, 3096/3096 test qua; tsc sạch; eslint sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Ca 13: máy chủ hủy vận đơn bất đồng bộ (vận đơn chờ thu gom → "Đang yêu cầu hủy", SPX xác nhận rồi mới gỡ khỏi đơn; `internal/modules/fulfillment/internal/cancel/cancel.go` ActRequestCarrier). Khung hiện "Đang chờ SPX xác nhận hủy vận đơn …" ở giữa, rồi (báo hiệu order.changed) về bước gửi, báo xanh "Đã hủy vận đơn …", nút "Gửi lại SPX · phí". Chỉ vẽ hành vi máy chủ thật làm.
- Thanh chọn nhiều nền xám nhạt như mockup ux-1212 (trước nền đen); bỏ `BulkAction.disabledReason` và `phoneMain` (nút không làm được thì không hiện).

## Quyết định (chủ shop 12/12 giao tự quyết theo mockup ux-1212)

- (1) Từ 1000 px khung làm việc là cột thứ ba của khung app, cao cả màn như mockup. Sửa khung app tối thiểu: chỉ CSS `.app:has(.ui-work-split.is-open)` thêm cột 520 px; khung `position: fixed` vào đúng cột đó. Được: nút chính luôn thấy, danh sách cuộn khung đứng yên. Mất/rủi ro: dựa vào `:has()` (trình duyệt hiện hành đều có; màn khác không đổi vì chỉ áp khi khung mở). Tốn: ~40 dòng CSS. Cách khác: chỉ chỉnh `top/max-height` của khung dính trong cột nội dung — rẻ hơn nhưng khung bắt đầu dưới đầu trang, không giống mockup.
- (2) Nhãn đã in (`labelPrintedAt` của dòng) thì "Đã đóng gói" là nút chính, "In lại nhãn" là nút phụ.
- (3) Điện thoại: ô tích hiện ở đầu mỗi thẻ đơn (chỉ màn Đơn, `.o-list` trong don.css) như mockup; giữ lâu vẫn chọn được. Màn khác giữ cách Task 646 (chỉ giữ lâu) để không đổi hành vi ngoài phạm vi.
- Cỡ chữ theo DESIGN.md: tiêu đề khung (mã đơn) Mulish 800 20 px (tiêu đề trang cỡ điện thoại), tiêu đề khối Mulish 700 16 px; mockup vẽ 20/700 và 600/14 không có trong thang.
- Màu Chàm: bước đang làm/đã qua (mọi Steps), dòng đang mở (nền Chàm nhạt + vạch trái), viền khối bước hiện tại, viền thanh chọn nhiều (mau-cham.css).

## Việc phát hiện thêm

- Ô tích đang chọn (`.ui-box-on`) vẫn màu mực; DESIGN.md (Task 683) ghi ô tích dùng Chàm. Đổi ở component chung, áp mọi màn — để task riêng.
- Nút chữ "Sửa" màu mực; mockup ux-1212 tô Chàm cho nút chữ (kieu-1.css `.btn-text`). Áp mọi nút chữ — để task riêng.
- Thanh chọn nhiều trên điện thoại khi có hơn 3 nút (vd. tab Tất cả chọn lẫn trạng thái) xuống dòng 2 thay vì gom vào ⋯ (F6); cần hook bề ngang chung trong `ui/` (hiện có hai bản ở `inventory/m7Parts.tsx` và `reports/PhoneFilters.tsx`).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, 2 lượt trên `git diff --cached`; lượt 2 sau khi gỡ đoạn trùng jscpd). Không có phát hiện phải sửa. Ghi chú không bắt buộc: Quyết định 1, 3 chỉ có ảnh (đã ghi rõ trong bảng); `BulkShipDialog` hỏi phí lại các đơn còn lại khi danh sách tự tải lại giữa lúc gửi (không gửi sai, chỉ thêm lệnh đọc); `OrderList.tsx` còn nút viết tay `ui-btn`/`o-qchip` có từ trước (lint qua).
