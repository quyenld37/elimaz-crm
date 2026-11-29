# Task 560 — U1 xóa chữ nội bộ lộ ra màn nhân viên (rà UI 29/11)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ sửa chữ trong 3 tệp console: `don/OrderList.tsx`, `don/ReturnsCard.tsx`, `len-don/OrderPage.tsx`).
- Gói phụ thuộc ngược: không có (không đụng Go).
- Operation OpenAPI bị chạm: không có.
- Chỗ dùng trên màn hình: /don (dòng chú thích dưới nhãn), thẻ Phiếu đổi trả trong chi tiết đơn, đầu trang /don/moi. Chỉ bỏ chữ ghi chú nội bộ ("thêm ở M3", "cấn trừ ... ở M3", "dùng lại cạnh hội thoại ở M4"); không đổi cách dùng. Phần gom nhãn HV5 và số đơn trên nhãn không thuộc task này.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/don`, `src/screens/len-don`; tsc; eslint tệp sửa.

## Tái dùng

- Đã kiểm: chỉ sửa chữ; grep "ở M\d" trong console/src chỉ còn chú thích mã (không hiện ra màn).
- Không viết mới thành phần; thêm 3 test vào test sẵn có (OrderList, OrderDetail) và một tệp OrderPage.test.tsx mới.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: chỉ đổi chữ hiển thị trên màn hình, không chạm database, tiền, quyền, hàng đợi hay đồng thời (5.x, 6.x đều không áp dụng).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| /don không còn "thêm ở M3", còn câu nhãn viền đỏ | OrderList.test.tsx "không lộ chữ ghi chú nội bộ..." | `npx vitest run src/screens/don src/screens/len-don` | 13 tệp, 380 test qua (trước sửa: 2 đỏ) |
| Thẻ phiếu trả không còn "ở M3", còn câu về tồn | OrderDetail.test.tsx "không lộ chữ ghi chú nội bộ..." | như trên | qua |
| /don/moi không còn "ở M4", "Khung này" | OrderPage.test.tsx | như trên | qua |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint <tệp sửa>` | không lỗi |

## Test bị xóa hoặc tắt

(không có)


## Khác kế hoạch

Task 560 không có trong tệp PLAN; theo bảng đề xuất UI 29/11 dòng U1 và mockup `docs/mockups/ux-2911/index.html` (chép vào commit).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11). Không có phát hiện phải sửa. CI từ xa xanh: run 46227012861 (cổng tĩnh gồm console-check).
