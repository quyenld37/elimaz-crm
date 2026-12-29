# ADR-52 — Đơn trả hàng là một đơn riêng

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/don-hang-may-chu.md`, PR 6 (chủ shop 23, 24, 26/12/2026).
Ngày: 26/12/2026
Kiểm bằng: `internal/modules/order/return_order_test.go`, `internal/httpapi/handlers_order_return_order_test.go`,
`tests/arch/return_order_readers_test.go`.

## Bối cảnh

Trên Nhanh, mỗi phiếu khách trả sinh một đơn trả: có mã riêng, nằm trong danh sách đơn, "Thu người nhận" là số âm, sang
Thành công thì kho mới nhập hàng. CRM mới có phiếu trả (`ord.returns`), chưa có đơn trả và phí trả hàng.

## Quyết định

1. **Đơn trả là một dòng `ord.orders`, `order_type = 'customer_return'`.** Phiếu `customer_return` tạo mới sinh đơn trả
   trong cùng transaction, nối bằng `ord.returns.return_order_id` (duy nhất). Đơn gốc suy ra từ `returns.order_id`. Phiếu
   cũ, phiếu đổi, phiếu hoàn của hãng không có đơn trả.
2. **"Đang chuyển" là trạng thái `confirmed`.** `orderview.Label` trả `shipping` cho đơn trả `confirmed`; không thêm trạng
   thái, không tạo vận đơn giả. **"Thành công"** là `confirmed → delivered`, chỉ xảy ra khi kho nhận phiếu, cùng
   transaction với nhập kho. Hủy phiếu thì đơn trả sang `cancelled`.
3. **Tiền không âm trong database.** Đơn trả có tiền hàng của món trả (đơn giá, giảm giá lúc mua), `cod_amount = 0`;
   `orders_cod_prepaid_check` nới cho loại này. API trả `collectAmount = −returns.refund_amount`.
4. **Phí trả hàng** ở `ord.returns.return_fee`, từ 0 tới tiền hàng trả. Số trả khách mặc định là tiền hàng trừ phí, nhân
   viên sửa được trong khoảng 0 tới tiền hàng. Nhận thiếu món: `floor(số đã chốt × tiền hàng nhận ÷ tiền hàng trả)`.
   `return_items.refund_amount` vẫn là tiền hàng của dòng; số phải trả khách là `returns.refund_amount`.
5. **Đơn trả không phát sự kiện đơn.** Không giữ hàng, không mã giảm giá, không phí ship. Tồn, khoản phải hoàn, thống kê
   chạy theo sự kiện của đơn gốc (`order.partially_returned`, `order.returned`) như trước; đơn trả chỉ ghi lịch sử trạng
   thái và báo hiệu màn hình.
6. **Mọi lệnh của nhân viên trên đơn trả bị từ chối** (`invalid_transition`): xác nhận, sửa, hủy, xóa, mở lại, tạo phiếu
   trả, gửi hãng, gắn vận đơn, đóng gói, thu tiền. Đường duy nhất là phiếu trả.
7. **Nơi đọc đơn phải chọn có tính đơn trả không.** Báo cáo, thống kê khách, hoa hồng, đơn trùng, đã bán 30 ngày, tự gửi
   hãng loại đơn trả; danh sách đơn thì hiện. Test arch bắt mọi câu mới phải chọn.
8. **Xóa đơn gốc** không đụng phiếu và đơn trả: hủy phiếu được. Từ 29/12/2026 kho chỉ nhận phiếu khi đơn gốc `delivered`
   (chủ shop), nên phiếu của đơn đã xóa không nhận được nữa.
9. **Khóa** (ADR-46 nhóm 7): đơn gốc, đơn thay thế, đơn trả theo id tăng dần, rồi phiếu.

## Hệ quả

- Doanh thu không đổi cách tính: hàng trả vẫn trừ qua dòng phiếu. Phí trả hàng có cột để báo cáo Doanh thu dùng.
- `returns.refund_amount` không còn luôn bằng tổng `return_items.refund_amount`.
- Đường lui: bản cũ thấy đơn trả là đơn đã xác nhận chưa có vận đơn, có thể gửi hãng nhầm. Tắt tự gửi hãng trước khi lùi
  bản, và không gửi tay các đơn có `order_type = 'customer_return'`.

## Phương án đã loại

- Bảng đơn trả riêng: danh sách đơn, tìm theo mã, lọc phải ghép hai nguồn.
- Lưu tiền âm: mọi CHECK và câu cộng tiền của đơn phải xét lại.
- Vận đơn "tự vận chuyển" giả: lẫn vào báo cáo hãng và đối chiếu COD.
