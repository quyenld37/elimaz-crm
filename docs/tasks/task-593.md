# Task 593 — Lý do hủy HVC, tỷ lệ nhận của khách, ảnh món chi tiết đơn (API)

Kế hoạch: không có trong tệp PLAN; brief điều phối 29/11 (backend còn thiếu sau Task 564 M2, rà UI 29/11 đối chiếu Nhanh, bảng `de-xuat-task-ui-2911.md` mục "Đối chiếu Nhanh" quyết định 3) theo mốc M5 `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md`; spec `10-thuat-ngu.md` mục "Nhãn trạng thái đơn theo Nhanh", `05-du-lieu-erd.md` mục 2 (B1: hủy vận đơn đưa đơn về confirmed). Loại việc (quy trình mục 3): A

Phạm vi: (0) review bổ sung các màn đơn của Task 564 (commit riêng); (1) đơn hủy qua hãng hiện "HVC hủy"; (2) "Nhận 3/5" dưới tên khách ở danh sách đơn; (3) ảnh món từng dòng ở chi tiết đơn. Nối màn tối thiểu cho ba điểm (nhãn, ô khách, ảnh dòng) theo mockup đã chốt `docs/mockups/ux-2911/man-chinh.html` mục 3.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi chữ ký:
  - `order.Order.CancelledViaCarrier bool` (trường mới; `Order` dựng bằng literal có tên trường ở `orderFromBase` và các test → không gãy).
  - `queries.OrderListRow.CustomerDelivered`, `CustomerReturned int` (trường mới; chỉ `handlers_order_read.go` đọc).
  - `queries.OrderItemImages(ctx, tx, sellerID, orderID) (map[uuid.UUID]OrderThumb, error)` mới; `orderThumbsSQL` tách đoạn chọn ảnh dùng chung `variantImageJoin` (không đổi kết quả).
  - Câu sqlc `ClearShipmentOfCancelled` thêm `cancelled_via_carrier = true`; `GetOrderBase` thêm cột cuối → `store.GetOrderBaseRow` thêm trường (mã sinh, chỉ `orderFromBase` đọc).
- Gói phụ thuộc ngược (go list): `internal/modules/order` ← httpapi, fulfillment, cash, customer…, cmd/crm, tests (chỉ thêm trường, không ai phải sửa); `internal/queries` ← httpapi, cmd/crm, tests.
- Operation OpenAPI bị chạm, oasdiff: chỉ thêm trường tùy chọn ở thân trả về: `Order.cancelledViaCarrier` (mọi operation trả `Order`, gồm `getOrder`), `OrderItem.thumbnail` (chỉ `getOrder` điền), `OrderListItem.cancelledViaCarrier`, `customerDeliveredCount`, `customerReturnedCount` (`listOrders`). Không đổi tham số, không mã lỗi mới. Console `src/api/types.gen.ts` sinh lại bằng `make gen`.
- Chỗ dùng trên màn hình: `console/src/screens/don/labels.ts` (`rowChip`: đơn hủy qua hãng → "HVC hủy"), `OrderList.tsx` (ô Khách: "SĐT · Nhận d/n"), `OrderDetail.tsx` (chip, ảnh món ở bảng sản phẩm), `OrderQuickView.tsx` (dùng `rowChip`, tự theo). Bước 0 (commit riêng): `OrderDetail.tsx`, `donTestkit.tsx`, `order-requests/RequestList.tsx`, `Thread.tsx`, `order-requests.css`, `requestTestkit.tsx`, `len-don/OrderForm.tsx`, `CustomerPicker.tsx` và test của chúng.
- Câu sqlc, bảng, pha migration: migration `0550_order_cancelled_via_carrier.sql` (số trống kế tiếp: main tới 0548, nhánh task-583/598 giữ 0549) — pha mở rộng: `ADD COLUMN cancelled_via_carrier boolean NOT NULL DEFAULT false`, `GRANT UPDATE` cột, `CREATE OR REPLACE VIEW ord.orders_v` nối cột vào cuối. Câu sqlc `queries/ord/cancel.sql` (`ClearShipmentOfCancelled`), `queries/ord/orders_base.sql` (`GetOrderBase`). SQL dựng lúc chạy: `orders_dynsql.go` (đọc `r.delivered_count`, `r.returned_count` của khách gốc, `o.cancelled_via_carrier`), `order_counts_dynsql.go` (`OrderItemImages`).
- Test sẽ chạy (lẻ trong lúc làm, đủ gói ở ci-task): `TestCancel_ViaCarrierFlag` (order), `TestApply_CancelConfirmedReleasesStock`, `TestApply_CarrierCancelledWithoutRequest` (fulfillment, thêm kiểm cờ), `TestOrderList_CustomerDeliveryAndCarrierCancel`, `TestOrderItemImages` (queries), `TestOrderRead_ListDeliveryCounts`, `TestOrderRead_DetailItemThumbnails` (httpapi); vitest `src/screens/don`, `src/screens/order-requests`, `src/screens/len-don`; tsc, eslint. Không e2e, không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có hàm ảnh dòng đơn); `queries.OrderLineThumbs` + `orderThumbsSQL` (Task 576, ảnh của 2 dòng đầu, chọn ảnh cùng màu); `catalog.ResolveImages`, `thumbnailsOut`/`imageVariantsOut` (httpapi); `customer.customers_v.delivered_count/returned_count` (số M2 đã tính, như `DeliveryStats`); `ord.order_status_history`; `ui/ProductThumb`, `coverPicture`, `StatusChip`.
- Dùng lại / viết mới vì: ảnh dòng ở chi tiết dùng lại đúng đoạn chọn ảnh của Task 576 (tách const `variantImageJoin` cho cả hai câu, không chép) và `catalog.ResolveImages`; viết mới `OrderItemImages` vì câu cũ gom theo đơn, giới hạn 2 dòng và không trả mã dòng. "Nhận d/n" đọc nguyên số của M2 ở khách gốc (không tính lại). Cờ hủy qua hãng ghi ở đúng câu sqlc đã chạy khi đơn hủy còn vận đơn hiện hành (`ClearShipmentOfCancelled`), không thêm đường ghi riêng.

## Soát thiết kế

- 5.1 Chủ dữ liệu: `cancelled_via_carrier` là cột của `ord.orders` (module order), chỉ order ghi. Số nhận/hoàn là của customer, đọc qua view `customer.customers_v`. Ảnh là của catalog, đọc qua `catalog.variants_v`, `product_images_v`.
- 5.2 Không ghi bảng module khác: fulfillment vẫn chỉ gọi public API của order (`OnShipmentCancelConfirmed`, `DetachShipment`) như mọi móc nối vận đơn (G-M2-3); order tự đặt cờ trong transaction đó.
- 5.3 Đọc qua view: `orders_v` nối cột mới vào cuối (CREATE OR REPLACE giữ tên, thứ tự, kiểu cột cũ, giữ GRANT, `security_invoker`); `docs/views.md` thêm cột.
- 5.4 Việc nền: không thêm. 5.5 Sự kiện: không thêm topic; hãng xác nhận hủy vẫn đi đường áp sự kiện vận đơn có sẵn (chống trùng theo `event_key` của `shipment_events`; vận đơn không còn hiện hành → không đổi gì). 5.6 Gọi ra ngoài: không.
- 5.7 Ngữ cảnh shop: mọi câu trong `tenancy.WithTenant` + `seller_id` (ADR-29); `OrderItemImages` lọc `seller_id` ở dòng đơn và biến thể; test tenant khác, người bán khác không thấy ảnh/đơn.
- 5.8 Nghiệp vụ không biết HTTP: chỉ httpapi đổi sang `gen`. 5.9 Đường ghi: không thêm đường ghi HTTP; hủy đơn qua `cancelOrder` (đã có `Idempotency-Key`) và đường hãng trả lời (chống trùng theo sự kiện, savepoint có sẵn). 5.10 PostgreSQL là nguồn sự thật. 5.11 Không thêm thư viện. 5.12 Theo module mẫu (đọc: handler mỏng + view; ghi: câu sqlc có điều kiện version).
- 6.1 Hai yêu cầu cùng lúc: cờ ghi trong cùng câu UPDATE có điều kiện `version` dưới khóa dòng đơn (ADR-46 nhóm 7, đơn khóa trước) của đường hủy có sẵn; không thêm khóa, không đổi thứ tự khóa. 6.2 Gửi lại: sự kiện hãng lặp → vận đơn không còn hiện hành → `applied=false`, không đặt cờ lần hai (vẫn true). 6.3 RetryTx: không có biến cộng dồn mới. 6.4–6.9 không áp dụng: không bảng mới, không hàng đợi, không lệnh ra ngoài, không đồng hồ mới. 6.10 Tiền: không đổi. 6.11 Migration: chỉ thêm (ADD COLUMN có mặc định hằng, không viết lại bảng; view nối cột cuối). 6.12 Dữ liệu cá nhân: số nhận/hoàn không phải dữ liệu cá nhân; không log mới. 6.13 Quyền: dùng `order.read` có sẵn của `listOrders`, `getOrder`.

## Quyết định thay chủ shop

- **QĐ-593-1 ("HVC hủy" là cờ, không ghi đè lý do):** chủ shop chốt 29/11 (đối chiếu Nhanh, quyết định 3) "HVC hủy" = hủy do hãng / qua cancel_requested. Spec 05 mục 2 (B1): hãng tự hủy vận đơn đưa đơn về `confirmed` để gửi hãng khác (test `TestApply_CarrierCancelledWithoutRequest`), nên đơn chỉ thành `cancelled` qua hãng khi đang `cancel_requested` và hãng xác nhận (hay lệnh tạo vận đơn chết chắc chắn chưa có kiện). Chọn thêm cột `cancelled_via_carrier` (đặt true đúng lúc đơn hủy còn vận đơn hiện hành), GIỮ `cancel_reason` nhân viên chọn (báo cáo lý do hủy và dòng "Lý do" ở chi tiết vẫn đúng). Màn: đơn hủy có cờ → "HVC hủy", còn lại theo lý do như 564. Phương án khác: (a) thêm giá trị `carrier_cancelled` vào CHECK `cancel_reason` và ghi đè → mất lý do của nhân viên; (b) hãng tự hủy thì hủy luôn đơn → trái B1, nhả hàng ở vùng rủi ro cao; (c) suy ra từ `order_status_history` lúc đọc → không cần migration nhưng phụ thuộc một bất biến ngầm và tốn câu con mỗi dòng. Dễ đảo ngược: cột chỉ thêm, màn chỉ một dòng ở `rowChip`.
- **QĐ-593-2 (đơn cũ):** không điền lại cờ cho đơn đã hủy trước migration (CRM chưa chạy dữ liệu thật, như 0509/0547); đơn cũ hiện theo lý do.
- **QĐ-593-3 ("Nhận d/n"):** d = số đơn giao xong, n = giao xong + hoàn của khách gốc (số M2 ở `customers_v`, cùng mẫu số với tỷ lệ hoàn); n = 0 thì không hiện. "Hay hoàn" (mức rủi ro theo ngưỡng cài đặt vận chuyển) chưa đưa vào danh sách: cần ngưỡng của fulfillment cho từng trang, ghi ở Việc phát hiện thêm. Chi tiết đơn đã có số nhận/hoàn (`customer.stats`) nên chỉ thêm cho danh sách.
- **QĐ-593-4 (ảnh dòng):** mỗi dòng của `getOrder` có `thumbnail` (ảnh cùng màu với biến thể, không có thì ảnh đầu của mẫu — cùng luật Task 576); dòng không có ảnh thì bỏ trường. Các operation khác trả `Order` (ghi, xác nhận…) không điền ảnh (màn đọc lại `getOrder` sau mỗi lệnh ghi).
- **QĐ-593-5 (bước 0, nút khóa):** theo mockup mục 4 ("nút không dùng được thì ẩn; lý do hiện khi mở Thêm"): "Xác nhận" khi chưa dùng được (nháp thiếu địa chỉ, chờ duyệt mà người xem không duyệt được) chuyển vào "Thêm" thành mục khóa kèm lý do; "Thêm" khóa khi một lệnh ghi đang chạy. "Tạo phiếu trả/đổi" lúc đang tải phiếu trả vẫn khóa tạm trên thanh (trạng thái tải, không phải "không dùng được").

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Bước 0: "Thêm" khóa khi đang ghi; "Xác nhận" không dùng được nằm trong "Thêm" kèm lý do | `OrderDetail.test.tsx` "đang gửi Xác nhận: nút Thêm khóa…", "chờ duyệt, người xem chỉ có quyền xác nhận…", "đơn nháp chờ duyệt…" (sửa) | `cd console && npx vitest run src/screens/order-requests src/screens/don/OrderDetail.test.tsx src/screens/len-don` | 10 files, 366 passed |
| Bước 0: ô tìm yêu cầu cắt 100 ký tự, "Bỏ mọi bộ lọc" làm rỗng ô | `RequestList.test.tsx` "tìm quá 100 ký tự…" | như trên | passed |
| Bước 0: chip viết tay → `StatusChip`; dòng đóng mờ, dòng lỗi Lên đơn tô đỏ trên `ui-dt` | `OrderForm.test.tsx` (chọn `.ui-chip`), `RequestList.test.tsx` ca "đóng thì mờ" | như trên; `npx tsc --noEmit`; `npx eslint` các tệp sửa | passed; không lỗi |

## Test bị xóa hoặc tắt

(không có). Bước 0 sửa kỳ vọng vì hành vi đổi theo mockup: `OrderDetail.test.tsx` ca nháp thiếu địa chỉ (Xác nhận không còn trên thanh, mục khóa trong "Thêm"); `OrderForm.test.tsx` chọn chip mã khách bằng `.ui-chip` thay `.chip` (chip chuyển sang `StatusChip`).

## Khác kế hoạch

Task không nằm trong tệp PLAN (brief điều phối). Có thêm phần màn tối thiểu để ba trường mới hiện đúng chỗ mockup đã chốt.

## E2E viết sẵn, chưa chạy

(không có: CRM nội bộ, chủ shop 28/11 không Playwright/console-e2e; kiểm bằng test Go của gói + vitest)

## Việc phát hiện thêm

- "Hay hoàn" dưới tên khách ở danh sách đơn: cần mức rủi ro theo ngưỡng `fulfillment.ReturnRisk` cho cả trang.
- "HVC hủy" cho đơn mà hãng tự hủy vận đơn rồi nhân viên hủy hẳn (không gửi lại): hiện theo lý do nhân viên chọn; nếu chủ shop muốn, thêm lựa chọn lý do "Hãng hủy" ở hộp hủy.
- Bước 0, ghi chú của reviewer (không phải lỗi đúng/sai): `ui/Steps` chưa có tông "bước cần xử lý tô đỏ"; nút "Thêm" là biểu tượng ⋯ (mockup có chữ "Thêm ▾"); thứ tự nút khác mockup; cột "Giảm dòng" riêng; `ReturnDialog` còn nút bật/tắt "Loại phiếu" tự làm; Lên đơn hiện hai kiểu đơn vị tiền ("đ" ở bảng, "₫" ở TotalsPanel).

## Reviewer

Commit 1 (bước 0, review bổ sung 564): ĐẠT. Hai lượt review bổ sung trước đó (đọc hết từng tệp): nhóm A `don/OrderDetail.tsx`, `OrderDetail.test.tsx`, `CancelDialog.tsx`, `DuplicatePairs.tsx`, `EditOrderDialog.tsx`, `OrderQuickView.tsx`, `ReceiveReturnDialog.tsx`, `ReturnDialog.tsx`, `ReturnDialog.test.tsx`, `ReturnsCard.tsx`, `donTestkit.tsx`, `warehouse/ReturnReceiptPage.test.tsx` — CẦN SỬA 2 (Thêm không khóa khi đang ghi; nút khóa trên thanh trái mockup); nhóm B `len-don/AddressFields.tsx`, `CouponField.tsx`, `CustomerPicker.tsx`, `OrderForm.tsx`, `order-requests/RequestDetail.tsx`, `RequestDetail.test.tsx`, `RequestList.tsx`, `RequestList.test.tsx`, `StatusPanel.tsx`, `Thread.tsx`, `requestRules.ts`, `ui/DataTable.tsx`, `DataTable.test.tsx`, `ui.css` — CẦN SỬA 5 (ô tìm không rỗng khi bỏ lọc; mất giới hạn 100 ký tự; dòng đóng không mờ; dòng lỗi Lên đơn không tô đỏ; chip/nút viết tay). Đã sửa cả 7 (nút "Mở ảnh" chuyển sang `Button href` ở commit 2 sau khi gộp main). Reviewer lượt sửa đọc hết `OrderDetail.tsx`, `RequestList.tsx`, `Thread.tsx`, `CustomerPicker.tsx` (phần Picked), `OrderForm.tsx` (phần đổi, diff -w), test liên quan: không phát hiện phải sửa; ghi chú: CSS chỉ kiểm được lớp trong jsdom, "Sửa đơn" chưa khóa khi đang ghi (máy chủ chặn bằng version).

Commit 2 (Task 593): CHƯA REVIEW
