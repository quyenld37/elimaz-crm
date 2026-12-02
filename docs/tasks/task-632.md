# Task 632 — Cần xem lệch loại + câu chữ SPX đã duyệt

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không (chỉ thêm test `review_console_test.go` trong gói `lists`, dùng `Kinds()` có sẵn). TS: `reviewKindLabel`, `openOrderOnly`, `orderActionLabel` (opsRules.ts) đổi khóa `partial_delivery`→`partial_reported` — tham chiếu: ReviewPage/ReviewDialogs gọi qua 3 hàm này, không so chuỗi trực tiếp.
- Gói phụ thuộc ngược (go list): không đổi mã Go ngoài test.
- Operation OpenAPI bị chạm, oasdiff: không (kind vẫn là chuỗi mở).
- Chỗ dùng trên màn hình: Cần xem (ops-lists/ReviewPage), hộp Yêu cầu hủy đơn (don/CancelDialog, dùng ở OrderDetail), câu mờ nút Hủy / đổi hãng (shipping/ShipmentCard).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest opsRules.test.ts, OtherLists.test.tsx, ShipmentCard.test.tsx, don/CancelDialog (test mới); go test -run TestReviewKindsCoveredByConsole ./internal/modules/fulfillment/internal/lists/.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `lists.Kinds()` (nguồn loại của máy chủ), `useCurrentShipment` (shipping/useShipment.ts), `carrierName`.
- Dùng lại / viết mới vì: dùng lại cả hai; test chặn lệch là test Go đọc opsRules.ts (không thêm enum OpenAPI để khỏi đổi hợp đồng, xem QĐ-632-1).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: không đổi database, tiền, quyền, hàng đợi, khóa; chỉ nhãn và câu chữ màn hình và một test đọc tệp.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mọi loại máy chủ có nhãn console, không loại thừa | TestReviewKindsCoveredByConsole (đỏ trước khi sửa: 6 loại thiếu + partial_delivery thừa) | go test -count=1 -run '^(TestReviewKindsCoveredByConsole|TestLabel_EveryKind)$' ./internal/modules/fulfillment/internal/lists/ | ok |
| partial_reported có nút Ghi giao một phần, nhãn 5 loại mới | opsRules.test.ts "Task 632", OtherLists.test.tsx "Cần xem" | npx vitest run src/screens/ops-lists | 7 file, 121 test qua (cùng lượt với 2 dòng dưới) |
| Câu SPX hộp Yêu cầu hủy; hãng khác / SPX chưa lấy giữ câu cũ | OrderDetail.test.tsx "yêu cầu hủy khi vận đơn SPX đang đi" (2 test) | npx vitest run src/screens/don/OrderDetail.test.tsx | qua |
| Câu mờ nút Hủy / đổi hãng SPX và hãng khác | ShipmentCard.test.tsx "Task 632: nút Hủy / đổi hãng mờ" | npx vitest run src/screens/shipping/ShipmentCard.test.tsx | qua |
| Kiểu, lint | | npx tsc --noEmit; npx eslint (các thư mục sửa) | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-632-1: chặn lệch bằng test Go đọc `console/src/screens/ops-lists/opsRules.ts` và so với `lists.Kinds()`; phương án khác (xuất enum vào OpenAPI + sinh mã) đổi hợp đồng nên bỏ. Cách này chạy trong ci-task, không cần gen.
- QĐ-632-2: hộp "Yêu cầu hủy" là `don/CancelDialog` (hủy đơn). Câu SPX hiện khi đơn đã gửi hãng và vận đơn hiện hành có `returnByMessage` và đang `shipping`/`delivery_failed`; vận đơn chưa lấy hàng hoặc hãng khác giữ câu cũ. Hộp "Khách hủy — yêu cầu hoàn" (ReturnRequestDialog) không đổi.
- QĐ-632-3: mục 8 không có dòng "8 đã chốt" → không làm.
- Kiểm câu 6 với Task 630 (apply_effects.go, docs/carriers/spx.md): hủy đơn khi hàng đi → đơn cancel_requested + vận đơn to_message; hãng hoàn → đơn về confirmed rồi phiếu hoàn, kho nhận → "Đã hoàn"; hãng giao 4001 → delivered_after_return (đơn Thành công). Khớp.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Câu mờ nút Hủy / đổi hãng (SPX) có thể nhắc nút "Khách hủy — yêu cầu hoàn" khi nút không hiện (returnRequestable=false); cân nhắc điều kiện chặt hơn nếu chủ shop muốn.
- Câu hộp Yêu cầu hủy cứng chữ "SPX": hãng thứ hai có returnByMessage thì cần đổi sang tên hãng.
- Mockup spx-cap-nhat.html dòng 387/390 còn nhãn "chờ chủ shop duyệt" dù brief ghi đã duyệt 02/12.
- Mục 8 (băng "Đã nhắn SPX") chưa làm: brief không có dòng "8 đã chốt".

## Reviewer

Kết luận: ĐẠT (lượt 1, không có phát hiện sửa). Tệp reviewer đã đọc hết: console/src/screens/don/CancelDialog.tsx, shipping/ShipmentCard.tsx, ops-lists/opsRules.ts, mockup spx-cap-nhat.html (360–412), area_cancel.go, return_request_command.go, lists/review.go; test và donTestkit qua git diff --cached. Ghi chú không bắt buộc: (a) câu mờ nút Hủy / đổi hãng có thể trỏ tới nút "Khách hủy — yêu cầu hoàn" không hiện khi returnRequestable=false (đã có yêu cầu hoàn / nhập tay) — giữ theo mockup, ghi ở Việc phát hiện thêm; (b) chữ "SPX" cứng trong câu hộp Yêu cầu hủy, đúng khi chỉ SPX có returnByMessage.
