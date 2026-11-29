# Task 594 — Giao diện còn thiếu M2/M3: HVC hủy, In phiếu hàng loạt, Nhận 3/5, legacy → ui/

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (bảng số task: `danh-so-task-toan-cuc.md`). Mockup: `docs/mockups/ux-2911/man-chinh.html` (HV14 chọn nhiều đơn, mục 3 dưới tên khách, mục 9 danh sách vận hành). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `fulfillment.ReviewCounts` thêm trường `CarrierCancelled` (struct, thêm trường; tham chiếu: `Service.OpsCounts`, `handlers_shipment_lists.go` dựng `gen.ShipmentReviewCounts`, `ListForReview` đọc cùng struct). Không xóa, không đổi chữ ký hàm.
- Gói phụ thuộc ngược (go list): `internal/modules/fulfillment` ← `internal/httpapi` (và `cmd/crm`); không gói nào khác dùng `ReviewCounts`.
- Operation OpenAPI bị chạm: `listShipmentsForReview` (GET /api/v1/shipments/review) — schema `ShipmentReviewCounts` thêm trường bắt buộc `carrierCancelled` (int32). Thêm trường vào phản hồi: không phá hợp đồng (oasdiff). `getOrder`, `listOrders`: không đổi (Task 593).
- `listOrders` thêm trường phản hồi `customerOftenReturns` (OrderListItem, tùy chọn); Go thêm hàm xuất `customer.RiskOfCounts` (1 chỗ gọi: `handlers_order_read.go`), `ListOrders` đọc thêm `fulfillment.LoadSettings` trong cùng tx đọc.
- Chỗ dùng trên màn hình: `OpsTabs` (thẻ HVC hủy đơn có số), `OrderList` (thanh hàng loạt thêm In nhãn, In phiếu nhặt; nhãn Hay hoàn), `PaymentsBox`, `OrderRefundsCard` (chuyển sang `ui/`), `CallbackDrawer` ("Gọi lại lúc" dùng `DateTimeField` mới của `ui/`), ba hộp thoại Giao hàng `CancelDialog`, `AddressChangeDialog`, `ManualStatusDialog` (sang `FormDialog`), nhãn "Đang hoàn" ở `shipmentRules.ts`, `carrierRules.ts`, `CorrectionDialog.tsx`; trang Bộ component (`GalleryFields`).
- Câu sqlc, bảng, pha migration: câu `ReviewCounts` (queries/fulfillment/lists.sql) thêm một cột đếm `carrier_cancelled` (đọc `fulfillment.shipments` qua index sẵn có, cùng phạm vi kho). Migration `0552_shipments_carrier_cancelled_index.sql` (số trống kế tiếp, kiểm main và mọi nhánh task-*): pha mở rộng, chỉ thêm chỉ mục từng phần `shipments_carrier_cancelled` cho vận đơn hãng hủy (ci lượt 1: `TestStuck_PlanUsesIndexes` đỏ vì câu đếm mới Seq Scan). Không bảng mới.
- Test sẽ chạy: Go `TestCarrierCancelledAPI`, `TestShipmentListsAPI`, `TestOrderRead_ThumbnailFallsBackToFirstProductImage`, `TestOrderRead_DeliveryCountsCarrierCancelThumbnails`; vitest `src/screens/{don,ops-lists,shipping,payments,carriers,returns,bo-component}`, `src/ui/DateFields.test.tsx`; tsc, eslint; ci-task (bể) chạy phần còn lại.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có việc "in nhãn" của danh sách đơn; tìm `createLabelBatch`, `LabelBatchDialog`, `pickingListPath` (kho: Đóng gói và in nhãn); `BulkBar`, `Button`, `Notice`, `StatusChip`, `FormDialog`, `DateField` của `console/src/ui`.
- Dùng lại / viết mới vì: In nhãn / In phiếu nhặt ở danh sách đơn **dùng lại** `LabelBatchDialog` và `pickingListPath` của kho (cùng API, cùng quyền `fulfillment.print`), không viết lại. `DateTimeField` **viết mới** trong `ui/DateFields.tsx` vì `ui/` chưa có ô ngày giờ (chỉ `DateField`, `DateRange`); cùng khung `FieldBox`/`useField` với `DateField`. `ReviewCounts.carrierCancelled` thêm vào câu đếm sẵn có thay vì một operation đếm riêng (một lần đọc đã trả mọi số của khung vận hành).

## Soát thiết kế

5.1–5.12 (khớp kiến trúc): không áp dụng cho 5.1–5.9 và 5.11–5.12 (không bảng, không migration, không module mới, không đường ghi mới, không gọi ngoài; chỉ thêm một số đếm đọc). 5.10 (hợp đồng): trường mới ở phản hồi `listShipmentsForReview`, màn là bên dùng duy nhất; `console/src/api` sinh lại bằng `make gen`.
6.1–6.13 (đúng khi chạy đồng thời): không áp dụng cho ghi (không đường ghi mới ở Go). Số đếm là một `SELECT count(*)` cùng ảnh chụp với các số khác của câu `ReviewCounts` (một câu, một snapshot); phạm vi kho theo cùng tham số `all_warehouses`/`warehouse_ids` như các số cũ (kiểm bằng test kho w2 = 0). Màn: In nhãn tạo lô qua `createLabelBatch` với `Idempotency-Key` sinh bởi `useWriteAction` (bấm lại cùng nhóm đơn dùng lại khóa, máy chủ chống trùng); nút khóa khi đang chạy (`BulkBar busy`); không có quyền `fulfillment.print` thì nút mờ kèm lý do; đơn chưa có vận đơn bị bỏ qua và nút mờ nếu không đơn nào có.

## Quyết định thay chủ shop

- **QĐ-594-1 "Hay hoàn"** (sửa sau reviewer lượt 1): KHÔNG dùng ngưỡng riêng của màn. Máy chủ trả `customerOftenReturns` ở `listOrders`, tính bằng `customer.RiskOfCounts` (cùng `classify` với `getCustomerDeliveryStats`) và ngưỡng `returnRisk` của Cài đặt vận chuyển; màn chỉ hiện nhãn khi cờ true, nên danh sách đơn và màn Lên đơn luôn cùng kết quả và đổi theo cài đặt. Phương án đã bỏ: ngưỡng cứng ≥ 2 hoàn và ≥ 40% trong màn.
- **QĐ-594-2 lý do "Hãng hủy" ở hộp hủy đơn: KHÔNG thêm giá trị enum mới**. Chip "HVC hủy" đã hiện đúng nhờ cờ `cancelledViaCarrier` (Task 593) bất kể lý do nhân viên chọn; thêm enum cần migration thu hẹp/mở CHECK `cancel_reason`, đổi hợp đồng và mọi chỗ map lý do, mà không thêm thông tin nào cho người dùng. Dễ làm sau nếu chủ shop muốn thấy lý do này ở báo cáo. Phương án khác: thêm `carrier_cancelled` vào enum + chọn sẵn khi vận đơn hiện hành đã do hãng hủy.
- **QĐ-594-3 "In phiếu" của mockup = hai nút**: "In nhãn" (lô nhãn theo hãng, mở hộp lô như trang Đóng gói) và "In phiếu nhặt" (trang in phiếu nhặt mở tab mới). Vì kho đã có hai việc in riêng và đã duyệt; không gộp thành một nút mơ hồ.
- **QĐ-594-4 số đếm thẻ HVC hủy đơn** = mọi vận đơn hãng đã hủy trong phạm vi kho (khớp danh sách, không giới hạn ngày). Phương án khác: chỉ 30 ngày gần nhất (lệch danh sách).
- **QĐ-594-5 đổi nhãn "Đang chuyển hoàn" → "Đang hoàn"** chỉ ở chữ hiển thị của màn (vận đơn, ngưỡng kẹt ở Cài đặt hãng, hộp sửa trạng thái). Chuỗi lý do đã ghi vào sổ tiền ("…sang Đang chuyển hoàn", `cash/consumer.go`) và nhãn báo cáo của máy chủ **giữ nguyên**: là dữ liệu lịch sử, đổi sẽ lệch sổ cũ.
- **QĐ-594-6 `ShippingPanel`** không nằm trong `eslint-legacy-ui.json` (đã đạt luật `ui/` từ Task 571) nên không còn gì để chuyển; chỉ `PaymentsBox` và `OrderRefundsCard` được gỡ khỏi danh sách.
- **QĐ-594-7 hộp thoại cũ của Giao hàng sang `FormDialog`**: ba hộp dùng `Dialog` của `staffData` (Hủy/đổi hãng, Đổi địa chỉ, Sửa trạng thái tay). Nút chính mất kiểu "danger" của hộp hủy (FormDialog chỉ có nút chính một kiểu).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Thẻ HVC hủy đơn có số đếm (toàn shop 1, kho w2 0) | `TestCarrierCancelledAPI` | `go test -race -count=1 -run '^(TestCarrierCancelledAPI\|TestShipmentListsAPI)$' ./internal/httpapi/` | ok |
| Thẻ hiện số 7, số 0 không vẽ | `OtherLists.test.tsx` "thẻ HVC hủy đơn hiện số…" | `npx vitest run src/screens/ops-lists` | qua |
| Ảnh món cùng màu, màu chưa có ảnh lấy ảnh đầu của mẫu (593b) | `TestOrderRead_ThumbnailFallsBackToFirstProductImage` | `go test -race -count=1 -run '^TestOrderRead_ThumbnailFallsBackToFirstProductImage$' ./internal/httpapi/` | ok |
| Hay hoàn theo ngưỡng cài đặt (3/2 → có, 9/2 → không), Nhận d/n (593a) | `TestOrderRead_DeliveryCountsCarrierCancelThumbnails`; `OrderList.test.tsx` "khách máy chủ báo customerOftenReturns…" | `go test -race -count=1 -run '^TestOrderRead_DeliveryCountsCarrierCancelThumbnails$' ./internal/httpapi/`; `npx vitest run src/screens/don` | ok / qua |
| In nhãn gửi đúng mã vận đơn, khóa không quyền, In phiếu nhặt mở tab | `OrderList.test.tsx` "In phiếu (Task 594)…" | như trên | qua |
| "Đang hoàn" ở vận đơn, cài đặt hãng | `carrierRules.test.ts`, `FulfillmentSettingsPage.test.tsx`, `CorrectionDialog.test.tsx` | `npx vitest run src/screens/carriers src/screens/returns` | qua |
| Gọi lại lúc dùng DateTimeField của ui/ | `DateFields.test.tsx` "DateTimeField", `CallbacksPage.test.tsx` | `npx vitest run src/ui/DateFields.test.tsx src/screens/ops-lists` | qua |
| Ba hộp Giao hàng sang FormDialog | `ShipmentCard.test.tsx` (61 ca cùng ShippingPanel.test) | `npx vitest run src/screens/shipping` | qua |
| PaymentsBox, OrderRefundsCard sang ui/, gỡ khỏi legacy | `PaymentsBox.test.tsx`, `OrderRefundsCard.test.tsx` + eslint | `npx vitest run src/screens/payments`; `npx eslint src/screens/payments` | qua, eslint sạch |
| Câu đếm mới không Seq Scan trên 50.000 vận đơn | `TestStuck_PlanUsesIndexes` | ci-task từ xa (github, run 46293532580) | xanh |
| Cổng tĩnh (lint, jscpd, console-check, test kiến trúc) | — | ci-task từ xa | CI-TASK XANH |
| Kiểu | tsc | `npx tsc --noEmit` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Số đếm `carrierCancelled` thêm vào API (kế hoạch giao chỉ nói "số đếm cho thẻ"): cần một cột đếm ở máy chủ.
- Không thêm enum "Hãng hủy" (QĐ-594-2).

## E2E viết sẵn, chưa chạy

Không viết Playwright (chủ shop 28/11: CRM không dùng Playwright).

## Việc phát hiện thêm

- `console/e2e/carriers.spec.ts` (9 ca đỏ từ Task 571) chưa sửa: không chạy được Playwright theo luật chủ shop; màn Hãng/Cài đặt vận chuyển (`carriers/*`, còn trong legacy) chưa chuyển sang `ui/` và chưa soát mockup. Cần một task riêng.
- Các hộp thoại còn dùng `Dialog` của `staffData` (payments, returns, carriers…) chưa chuyển FormDialog.

## Reviewer

Lượt 1: CẦN SỬA (ngưỡng "Hay hoàn" lệch cài đặt) → đã sửa theo QĐ-594-1.
Lượt 2: ĐẠT. Không còn phát hiện; Ảnh hưởng, QĐ-594-1 và bảng bằng chứng khớp mã. Tệp màn hình reviewer đã đọc đầy đủ (lượt 1): don/OrderList.tsx, labels.ts, OrderDetail.tsx; ops-lists/OpsTabs.tsx, CallbackDrawer.tsx; payments/PaymentsBox.tsx, OrderRefundsCard.tsx; shipping/CancelDialog.tsx, AddressChangeDialog.tsx, ManualStatusDialog.tsx, shipmentRules.ts; carriers/carrierRules.ts; returns/CorrectionDialog.tsx; ui/DateFields.tsx, FormDialog.tsx. Ghi nhận: nút hủy mất kiểu danger (QĐ-594-7); CorrectionDialog còn Dialog cũ (Việc phát hiện thêm).

### Lượt đổi số migration 0551 → 0552 (30/11)
Reviewer: ĐẠT. Rename 100% (nội dung SQL không đổi), không còn tham chiếu sai, 0552 trống ở main và mọi nhánh, `//go:embed *.sql` tự nhận. Chưa chạy migration thật (reviewer chỉ đọc); `go build ./...` qua.
Quyết định thay chủ shop: commit phần đổi tên trước rồi mới gộp main (git từ chối gộp khi còn thay đổi chưa commit); sau gộp kiểm lại không còn hai tệp cùng thêm cột `cancelled_via_carrier` (0550 của 593 ở worktree so với 0551 ở main).

## Gộp vào main

- Gộp `task-594` (50402189) vào main 593d8e62 bằng `git merge --no-ff --no-commit`. Lần gộp tự động trước bị chặn chỉ vì tệp `docs/tasks/task-594.md` chưa track (do `new-task.sh` tạo) trùng tệp của nhánh; xóa bản mẫu chưa track, giữ bản của nhánh, gộp không còn xung đột nội dung.
- Hai bên kể từ điểm tách 4459b7ac (main thêm Task 599, 600, 598, 586) không chạm chung tệp nào (`comm` danh sách tệp đổi hai phía: rỗng). Migration: `0552_shipments_carrier_cancelled_index.sql` không trùng số trên main.
- `make gen` sau gộp: không chênh. `go build ./...` qua; `go vet` fulfillment, customer, httpapi, migrations qua.
- Test từ xa: `scripts/ci/merge-test.sh <tree> HEAD` gói cmd/crm, internal/httpapi, internal/modules/{fulfillment,customer}, migrations, tests/arch (-race: fulfillment, customer, httpapi) + cổng tĩnh: `MERGE-TEST XANH (github)`, run 46309273413 (static, plan, test 1–6 đều success; 54 phút máy). Không có test chập chờn.
- Reviewer (bản gộp): ĐẠT. Không phát hiện phải sửa; mã sinh khớp nguồn, 0552 không trùng, `ReviewCounts` chỉ dựng một chỗ, `FormDialog.submitVariant` của 598 tương thích ngược với ba hộp Giao hàng. Ghi chú: sau gộp 598, `CancelDialog` có thể dùng lại `submitVariant="danger"` (QĐ-594-7) — việc phát hiện thêm, không làm ở lần gộp.
