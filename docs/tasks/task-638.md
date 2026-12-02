# Task 638 — UI ux-2911 UI-DON: nhóm Đơn D1–D23

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không áp dụng — task chỉ sửa console (TypeScript), không chạm Go. Ký hiệu TS xuất ra: `OrderQuickView` (1 chỗ dùng: OrderList), `ShipmentCard` (1: ShippingPanel/Timeline), `ReturnsCard` (1: OrderDetail), `OrderDetail` (route), `OrderSettings`/`TrafficSources`, `RequestDetail`/`StatusPanel`; chữ ký props giữ nguyên.
- Gói phụ thuộc ngược: không áp dụng (không có gói Go đổi).
- Operation OpenAPI bị chạm: không có. Dùng đúng các operation đang có (confirmOrder, approveDiscount, cancelReturn, updateOrder, changeRequestStatus…). Phần cần API mới của SV-A (Task 635) chưa vào ui-2911 nên không dùng.
- Chỗ dùng trên màn hình: /don (OrderList + khung xem nhanh), /don/:id (OrderDetail, ShipmentCard, ReturnsCard), /don/yeu-cau (RequestDetail), cài đặt đơn (OrderSettings, TrafficSources). Hộp thoại ở đơn dùng lại thành phần `ui/` có sẵn.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp `*.test.tsx` của screens/don, shipping, order-requests, cai-dat-don (chỉ tệp đổi); `npx tsc --noEmit`; eslint tệp đổi. Không Playwright, không tests/e2e. ci-task một lần ở cuối (tĩnh: console lint/tsc/vitest ở bể).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` là danh mục Go, không áp dụng cho TS; đã đọc `console/src/ui/index.ts` (ActionMenu, FormDialog, confirm/confirmDelete, SaveBar, useUnsavedGuard, Segmented, Tabs, Notice, Drawer, DataTable, FilterBar).
- Dùng lại / viết mới vì: dùng lại toàn bộ thành phần `ui/`. Không viết thành phần dùng chung mới (ui/ chỉ của Task 634). Thiếu ở ui/ → xem "Việc phát hiện thêm".

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x (khớp kiến trúc): không áp dụng cho máy chủ — chỉ đổi cách trình bày/điều khiển ở console; mọi ghi vẫn qua `useWriteAction` (khóa chống trùng) và gửi `version` đã đọc như cũ; không thêm gọi API mới.
- 6.x (đồng thời): thao tác ghi giữ nguyên hợp đồng 409 `version_conflict` → câu "Đơn đã thay đổi, tải lại" + nút tải lại; hộp xác nhận hủy phiếu trả khóa nút khi đang chạy (không gửi hai lần); nút chính ở khung xem nhanh gửi `version` của đơn đang xem và dùng chung `sendAct`.
- Quyền: nút/mục menu theo quyền như cũ (mục không có quyền ẩn hoặc mờ kèm lý do như mã hiện tại); máy chủ vẫn kiểm.

## Quyết định thay chủ shop

- QĐ-638-a (phạm vi): đề bài D1–D23 rất rộng (~19 nghìn dòng màn đơn). Làm trước các mục chỉ cần thành phần `ui/` đang có và lệnh máy chủ đang có: D1, D2, D3, D4, D6–D11, D15–D19, D21, D22 (và D20, D23 đã có trong mã). **Giữ lại**: D5 (nhấn lâu chọn nhiều trên điện thoại, cần cử chỉ chạm, `DataTable` chưa có), D12–D14 (Lên đơn: thanh lưu dính đáy, nút "?" trên thanh trên thuộc UI-HT, ô chọn địa chỉ đã lưu) — ghi ở "Việc phát hiện thêm". Vì sao: giữ mỗi commit nhỏ, review được, không phá bản đang chạy. Phương án khác: làm hết trong một task (rủi ro vỡ, review không xuể).
- QĐ-638-b (D2): `FilterBar` (ui/) không có chỗ đặt ô chọn kỳ cạnh ô tìm và ui/ không được sửa ở task này; đặt ô chọn kỳ ngay trên dòng bộ lọc, sát `FilterBar`, bỏ khỏi khung Lọc. Phương án khác: chờ Task 634 thêm khe `extra`.
- QĐ-638-c (D3): `DataTable` chưa có `onRowClick`; bắt sự kiện bấm ở khung bọc bảng, bỏ qua bấm vào ô tích, nút, liên kết. Ghi thiếu ui/ để T0 thêm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| D1–D4 danh sách đơn, xem nhanh, nút chính theo bước | OrderList.test.tsx, orderStep.test.ts | `npx vitest run src/screens/don` | 19 tệp / 272 test qua |
| D6–D11 chi tiết đơn (nút chính, dòng tiền có điều kiện, nhật ký gộp, chủ đơn/nguồn) | OrderDetail.test.tsx | như trên | qua |
| D15–D19 yêu cầu đơn (tab Đã đóng, nút từng trạng thái, kiểm gửi lại) | RequestList.test.tsx, RequestDetail.test.tsx | `npx vitest run src/screens/order-requests` | qua |
| D21–D22 vận chuyển/trả hàng (menu Thêm, xác nhận hủy phiếu trả) | ShipmentCard.test.tsx, CorrectionDialog.test.tsx | `npx vitest run src/screens/shipping src/screens/returns` | qua |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint <tệp đổi>` | 0 lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- D5 (nhấn lâu chọn nhiều), D12–D14 (Lên đơn: thanh lưu dính đáy, nút "?", ô địa chỉ đã lưu) chưa làm, xem QĐ-638-a.
- ui/ thiếu: `DataTable.onRowClick`, khe `extra` của `FilterBar` (cho Task 634).
- Phần cần API Task 635 chưa vào ui-2911.

- D1: mới bỏ nút "Đơn trùng"; số đơn trùng chưa đưa vào menu trái (badge của route.tsx thuộc UI-HT/643) — việc của 643.
- Có từ trước: OrderList đổi bộ lọc không gọi resetSelection nên thao tác hàng loạt có thể gồm đơn bị lọc khuất.

E2E viết sẵn, chưa chạy: không có (chủ shop cấm Playwright).

## Reviewer

Kết luận: ĐẠT (2 lượt). Lượt 1 theo diff; lượt 2 đọc TOÀN TỆP: don/OrderDetail.tsx, OrderList.tsx, OrderQuickView.tsx, orderStep.ts, ReturnsCard.tsx, order-requests/RequestList.tsx, StatusPanel.tsx, shipping/ShipmentCard.tsx, don/route.tsx, ui/ActionMenu.tsx và các test OrderDetail, orderStep, RequestDetail, RequestList, ShipmentCard. Không có phát hiện ảnh hưởng tính đúng.
