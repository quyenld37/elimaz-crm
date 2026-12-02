# Task 633 — Băng Đã nhắn SPX theo trạng thái

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Không có Go; chỉ console. `ReturnMessageBox` (1 chỗ dùng: ShipmentCard.tsx:206) đổi câu băng "Đã nhắn"; hàm mới `messagedLine` nội bộ tệp
- Không áp dụng (không đổi Go)
- Không; đọc `Shipment.status`, `returnMessage` đã có
- Thẻ vận đơn (ShipmentCard) → ReturnMessageBox
- Không
- vitest ShipmentCard.test.tsx, tsc, eslint

## Tái dùng

- Thành phần có sẵn: lớp `box box-err/box-soft` đang dùng trong băng; không tạo thành phần mới
- Dùng lại nguyên băng; chỉ đổi câu theo status

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x/6.x không áp dụng: chỉ đổi câu chữ vẽ ở màn hình, không database, tiền, quyền, hàng đợi, không đổi nghiệp vụ.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| shipping/delivery_failed/returning/returned đổi đúng câu | `đã nhắn mà vận đơn %s` (4 ca) | `npx vitest run src/screens/shipping/ShipmentCard.test.tsx` | 45 passed |
| delivered: băng cảnh báo box-err | `đã nhắn mà SPX vẫn giao` | như trên | passed |
| tsc, eslint sạch | — | `npx tsc --noEmit`; `npx eslint ReturnMessageBox.tsx` | EXIT 0 cả hai |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- Biến thể "SPX báo đã hoàn, chờ kho nhận hàng": dữ liệu console không có trường nào tách "hãng báo hoàn" với "kho đã nhận" (status `returned` = "Đã hoàn về kho", chỉ đặt qua nhận hàng hoàn), nên KHÔNG vẽ biến thể này; thêm trường máy chủ trái yêu cầu "không thêm trường nếu không cần". Phương án khác: thêm trường server (để việc sau nếu chủ shop muốn).
- `delivery_failed` dùng câu "chờ hãng chuyển hoàn" như đang đi. Băng delivered đổi câu cảnh báo (box-err); tin chép sẵn và nút Chép nội dung vẫn hiện, vô hại.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1; không phát hiện cần sửa; đã đọc đủ ReturnMessageBox.tsx và các ca test mới trong ShipmentCard.test.tsx)
