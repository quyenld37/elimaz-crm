# Task 639 — UI ux-2911 UI-GH: nhóm Giao hàng G1–G15

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ sửa console, không đụng Go).
- Gói phụ thuộc ngược (go list): không áp dụng, không có gói Go đổi.
- Operation OpenAPI bị chạm: không có (G11 cần máy chủ thêm, bản này không làm).
- Chỗ dùng trên màn hình: screens/ops-lists (G1–G3, G13, G14), dispatch-review (G5, G6), auto-dispatch (G7, G8), don/ReceiveReturnDialog + warehouse (G10), carriers + web-carriers (G12, G15). Đã đổi opsTabs: bỏ hàng thẻ 5 danh sách, chuyển bằng menu con.
- Câu sqlc, bảng, migration: không có.
- Test sẽ chạy: vitest các thư mục ops-lists, dispatch-review, auto-dispatch, warehouse, web-carriers, carriers, don (30 tệp, 320 ca); tsc; eslint tệp đổi.

## Tái dùng

- Đã kiểm console/src/ui (ActionMenu, FilterBar, Tabs, Drawer, Dialog/confirm, Notice).
- Dùng lại ActionMenu cho ⋯ của dòng, Drawer cho khung gọi, hộp xác nhận chung cho G8. Viết mới chỉ lớp CSS `.q3-step` cho nút −/+ (G10).

## Soát thiết kế

Mục 5.x/6.x: không áp dụng: chỉ đổi giao diện console, không đụng database, tiền, hàng đợi hay quyền mới. Quyền giữ nguyên: Nhận việc/Giao cho theo quyền cũ, G8 chỉ Chủ tắt chạy bóng như cũ.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| G1–G3, G13, G14 | CallbacksPage/OtherLists tests | `npx vitest run src/screens/ops-lists` | 5 tệp, 43 ca qua |
| G5, G6 | DispatchReviewPage.test | vitest dispatch-review | qua |
| G7, G8 | AutoDispatchPage.test, ShadowReport.test | vitest auto-dispatch | qua |
| G10 | ReturnReceiptPage.test (Tất cả tốt, −/+) | vitest warehouse | qua |
| G12, G15 | WebCarriers.test, carriers | vitest web-carriers carriers | qua |
| Tổng | 7 thư mục | vitest + `npx tsc --noEmit` + eslint | 30 tệp/320 ca qua; tsc sạch; eslint sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- QĐ-639-a: G11 (quét mã vận đơn) cần máy chủ thêm, mockup ghi không bắt buộc → không làm. G13–G15 mockup ghi "code đã có" → không đổi; không đụng REVIEW_KIND/nhãn loại Cần xem/opsRules.ts.
- QĐ-639-b: G9 (thanh đáy dính trên điện thoại) cần sửa ui/BulkBar thuộc T0 → không tự sửa.

## Việc phát hiện thêm

- G9: BulkBar trong ui/ cần kiểu dính đáy ở màn hẹp (T0/634).

## E2E viết sẵn, chưa chạy

(không có; CRM không dùng Playwright)

## Reviewer

Kết luận: ĐẠT (reviewer, 02/12). Không có phát hiện phải sửa. Đã đọc toàn tệp: AutoDispatchPage, DispatchReviewPage, CallbacksPage, CallbackDrawer, OpsTabs, StuckPage, ReviewPage, CarrierCancelledPage, AgedHoldsPage, ops-lists/route, ReceiveReturnDialog, CarrierAccountsPage, FulfillmentSettingsPage, carriers/route; đọc diff: WebCarriers, 3 tệp css, các test. Ghi chú nhỏ chưa sửa: comment đầu WebCarriers.tsx còn nhắc "cuộn tới thẻ (focus)".
