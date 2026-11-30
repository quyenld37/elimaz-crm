# Task 612 — OutOfStockError ở nhập đơn dự phòng

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có. Thêm `FallbackRefusal` chỉ trong `export_test.go` (bọc `fallbackRefusal`, 1 chỗ gọi: test mới).
- Gói phụ thuộc ngược: không đổi mã sản xuất; chỉ test gói `order`.
- OpenAPI: không chạm.
- Màn hình: không chạm.
- sqlc, bảng, migration: không chạm.
- Test: `TestFallbackRefusal_OutOfStockByOrderError`; ci-task chạy gói order.

## Tái dùng

- Đã kiểm: `grep OutOfStock internal` — `fallbackRefusal` (`fallback_run.go`) đã dùng `errors.AsType[*OutOfStockError]`; `create_m2.go:180` đã đổi `*inventory.InsufficientError` sang `*OutOfStockError`.
- Dùng lại `fallbackRefusal`; chỉ viết thêm test khóa hành vi.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: không đổi mã sản xuất (không database, tiền, quyền, hàng đợi); chỉ thêm test thuần hàm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Thiếu hàng nhận bằng `*OutOfStockError` (trực tiếp và bị bọc), trả đúng biến thể; lỗi kho chưa đổi và sentinel trần không bị nhận | `TestFallbackRefusal_OutOfStockByOrderError` | `go test -race -count=1 -run '^TestFallbackRefusal_OutOfStockByOrderError$' ./internal/modules/order/` | `ok elimaz.com.vn/crm/internal/modules/order 1.637s` |
| Đường thật qua order.Create | `TestFallbackImport_LastUnitAndNotSellable` (có sẵn) | ci-task (remote) | GitHub run 46338125866 xanh: static, test 1–3 |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Brief nói "viết test đỏ trước rồi sửa", nhưng mã đã đúng từ Task 268 (grep ở mục Tái dùng) nên không có gì để sửa và test mới qua ngay. Giữ test như chốt chặn hồi quy; không đổi hành vi.

## Quyết định thay chủ shop

- Chọn: chỉ thêm test khóa hành vi, không sửa mã sản xuất. Vì: mã đã theo `errors.AsType[*OutOfStockError]`. Phương án khác: đóng task không thêm gì (mất chốt chặn hồi quy).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (agent reviewer, phần đã stage sau ci-task xanh run 46338125866). Phát hiện phải sửa: không có. Ghi chú: đã điền ô bằng chứng và dòng Reviewer.
