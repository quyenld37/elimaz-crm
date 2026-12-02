# Task 649 — UI ux-2911 G11 quét mã vận đơn nhận hàng hoàn

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `order.ReturnFilter` thêm trường `ShipmentIDs []uuid.UUID` (nil/rỗng = không lọc; handler trả trang rỗng sớm khi mã không khớp vận đơn nào) (đã dùng 2 chỗ: handlers_order_returns.go, returns_test.go; thêm trường không phá chỗ cũ); `order.Return` thêm `TrackingCode string` (điền ở httpapi, không ở order). Thêm mới `queries.NormalizeTrackingCode`, `queries.ShipmentIDsByTrackingCode`, `queries.TrackingCodesOfShipments` (internal/queries, đọc `fulfillment.shipments_v`; order không được gọi fulfillment nên đi qua gói queries như `TrackingCodeOfOrder`, Task 162).
- Gói phụ thuộc ngược: `order` (httpapi nhập); `queries` (httpapi nhập). Không đổi chữ ký hàm cũ.
- Operation OpenAPI: `listReturns` thêm query `trackingCode`; schema `Return` thêm `trackingCode` (tùy chọn, chỉ điền ở danh sách và chi tiết khi phiếu có vận đơn có mã). Thêm trường nên oasdiff không phải breaking.
- Chỗ dùng trên màn hình: `console/src/screens/warehouse/ReturnReceiptPage.tsx` (nhận hàng hoàn), ô quét/nhập mã (`TrackingScan.tsx` mới, `warehouseTestkit.tsx` fake nhận `trackingCode`).
- Câu sqlc, bảng, migration: sửa `ListReturnRows` (thêm điều kiện `r.shipment_id = ANY(...)`); không bảng, không migration. Hai câu SQL tĩnh mới nằm ở `internal/queries/*_dynsql.go` (đọc view đã công bố, ghi thêm vào docs/views.md cột "Được dùng bởi").
- Test sẽ chạy: `TestReturnAPI_TrackingFilter` (httpapi), `TestShipmentIDsByTrackingCode` (queries), `TestListReturns_ShipmentFilter` (order), vitest `ReturnReceiptPage.test.tsx`, tsc, eslint tệp đổi.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và `internal/queries` (mẫu `TrackingCodeOfOrder`): chưa có hàm tìm vận đơn theo mã, nên viết mới cùng kiểu, cùng gói.
- Console: dùng lại `Button`, ô nhập của `ui/`; BarcodeDetector là API trình duyệt, không thêm thư viện (không có trong phu-thuoc). Chuẩn hóa mã (hoa, bỏ khoảng trắng) ở máy chủ, màn chỉ gửi nguyên văn gõ/quét.

## Soát thiết kế

- 5.x (kiến trúc): order không gọi fulfillment → lọc theo mã đọc qua view `fulfillment.shipments_v` ở `internal/queries` (đã công bố trong docs/views.md), httpapi ghép, truyền danh sách id vào order; không nhập chéo module. Không mã lỗi mới.
- 5 (tiền, hàng đợi, sự kiện, audit): không áp dụng: chỉ đọc.
- 6.x (đồng thời): chỉ đọc trong một `readAsDefaultSeller` (cùng tx, cùng tenant, RLS); không khóa. Mã vận đơn unique theo hãng chứ không toàn shop → có thể nhiều vận đơn trùng mã: trả mọi phiếu khớp, giới hạn 50 vận đơn.
- Quyền: giữ `order.read` như danh sách hiện có; test 403 không quyền. Mã vận đơn không phải dữ liệu cá nhân nhưng không đưa vào log.
- Giới hạn đầu vào: `trackingCode` tối đa 64 ký tự; rỗng sau chuẩn hóa → bỏ lọc? Không: coi như không lọc (giống tham số vắng).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Lọc theo mã: hoa/thường, khoảng trắng, không khớp một phần, người bán/tenant khác | `TestShipmentIDsByTrackingCode` | `go test -race -count=1 -run '^TestShipmentIDsByTrackingCode$' ./internal/queries/` | ok 7.9s |
| API lọc + trackingCode trong danh sách/chi tiết + 403 không quyền + mã lạ trang rỗng | `TestReturnAPI_TrackingFilter` (cùng `TestReturnAPI_Flow` không vỡ) | `go test -race -count=1 -run '^(TestReturnAPI_TrackingFilter\|TestReturnAPI_Flow)$' ./internal/httpapi/` | ok 4.2s |
| Màn: gõ mã → nhảy tới phiếu; không có → "Không có phiếu chờ nhận cho mã …"; có BarcodeDetector → quét; không có → chỉ ô nhập | 4 test mới trong `ReturnReceiptPage.test.tsx` | `npx vitest run src/screens/warehouse` | 38 passed |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/screens/warehouse` | sạch |

## Quyết định thay chủ shop

- QĐ-649-a: lọc theo mã đọc qua view `fulfillment.shipments_v` trong `internal/queries` (order không được gọi fulfillment); vì sao: đúng ranh giới module, như `TrackingCodeOfOrder`. Khác: join trong SQL của order (phá luật arch).
- QĐ-649-b: chuẩn hóa so sánh bằng `upper(regexp_replace(mã,'\s','','g'))`, không thêm index/migration (quét theo người bán; quy mô shop đủ). Khác: thêm cột/index chuẩn hóa (cần migration, để sau nếu chậm).
- QĐ-649-c: mã khớp nhiều vận đơn (trùng giữa hãng) → màn liệt kê để chọn; một phiếu → nhảy thẳng; mã toàn khoảng trắng → không lọc ở máy chủ, màn khóa nút.
- QĐ-649-e (reviewer vòng 1): màn tra mã gọi hai lần theo `kind` (carrier_return, partial_delivery) để không mở nhầm phiếu khách trả/đổi hàng mang vận đơn gốc; máy chủ vẫn lọc theo mã bất kể loại (API dùng chung).
- QĐ-649-d: quét bằng BarcodeDetector + getUserMedia (camera sau), không thêm thư viện; trình duyệt không hỗ trợ (vd. Safari cũ) → không hiện nút Quét, chỉ ô nhập.

## E2E viết sẵn, chưa chạy

(không có: chủ shop 28/11 không Playwright)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Chưa có thành phần `ui/` cho ô quét camera; `TrackingScan.tsx` đặt trong screens/warehouse. Ghi cho T0 (634) nếu muốn đưa vào ui/.

## Reviewer

Kết luận: ĐẠT (vòng 2). Vòng 1 CẦN SỬA: màn tra mã không lọc loại phiếu (phiếu khách trả/đổi mang vận đơn gốc có thể mở nhầm) → đã gọi hai lần theo kind + test; ref cho onCode của camera; sửa mục Ảnh hưởng. Đã đọc hết: ReturnReceiptPage.tsx, TrackingScan.tsx, ReturnReceiptPage.test.tsx, warehouseTestkit.tsx, handlers_order_returns.go, return_tracking_dynsql.go (+test), returns_tracking_test.go, returns.go, returns.sql, openapi.yaml, views.md. ci-task XANH trên github (run 46918972236).
