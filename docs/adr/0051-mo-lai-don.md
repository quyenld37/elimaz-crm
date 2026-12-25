# ADR-51 — Mở lại đơn đã hủy

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/don-hang-may-chu.md`, PR 9 (chủ shop 24, 26/12/2026).
Ngày: 26/12/2026
Kiểm bằng: `internal/modules/order/reopen_test.go`, `reopen_race_test.go`, `internal/modules/cash/reopen_test.go`,
`internal/httpapi/handlers_order_reopen_test.go`.

## Bối cảnh

Nhanh cho xác nhận lại đơn đã hủy. CRM coi `cancelled` là điểm cuối: hàng đã nhả, lượt mã đã trả, khoản phải hoàn cho
khách đã mở. Hai khóa duy nhất chặn làm lại lần hai: `stock_reservations_item_key` (mỗi dòng đơn một dòng giữ hàng) và
`refund_obligations_source_key` (mỗi đơn một khoản hoàn do hủy).

## Quyết định

1. **Một lệnh, một transaction:** `cash.Service.ReopenOrder` khóa đơn (nhóm 7), khép khoản hoàn do hủy (nhóm 9), gọi
   `order.Writer.Reopen` (mã giảm giá nhóm 10, tồn nhóm 11), rồi tính lại tiền đã thu và COD. Lỗi ở đâu cũng lùi hết.
2. **Đơn mở lại sang thẳng `confirmed`** qua cạnh `cancelled → confirmed`, cạnh này chỉ `Reopen` mở được. Giờ hủy, lý
   do, kiểu hủy trên đơn về trống; lần hủy cũ còn ở lịch sử trạng thái. Đóng gói về "chưa đóng": hàng đã xếp lại kệ.
3. **Giữ hàng là dòng mới.** Khóa duy nhất chỉ còn áp cho dòng chưa `released`. Sổ tồn ghi theo mã dòng giữ hàng nên
   không trùng bước. Đơn nhân viên lên được bán âm (PR 10); đơn khác hết hàng thì từ chối, đơn không đổi.
4. **Mã giảm giá:** lượt đã trả thì dùng lại theo luật hiện hành; bị từ chối thì đơn không đổi, nhân viên chọn bỏ mã
   (`dropCoupon`) rồi mở lại, tổng tiền tính lại. Mã tắt `release_on_cancel` vẫn giữ lượt nên giữ nguyên phần giảm.
5. **Khoản hoàn do hủy:** `reopened_at` đánh dấu khoản đã khép. Chưa chi thì đóng (`waived`, `order_reopened`), tiền khách
   trả tính lại vào đơn. Đã chi thì phần đã chi không còn là tiền đã thu, COD tăng lên tương ứng. Hủy lần nữa: dùng
   lại đúng dòng đó, số tiền = đã chi + phần phải hoàn mới, trở về `open`. `reopened_paid` nhớ phần đã chi cho các lần hủy
   trước, để không trừ nhầm vào tiền hoàn của phiếu trả sau này.
6. **Sự kiện hủy tới muộn:** consumer khóa đơn và chỉ mở khoản hoàn khi đơn còn `cancelled`.
7. **Không mở lại được** (`invalid_transition`): đơn chờ hãng xác nhận hủy, đơn đổi hàng (tiền cấn trừ đã trả về đơn gốc),
   đơn trả hàng, đơn có dòng flash sale. Đơn đã xóa coi như không có. Đơn thiếu địa chỉ lấy địa chỉ mặc định của khách
   như lúc xác nhận, vẫn thiếu thì `address_incomplete`.
8. **Quyền `order.confirm`**, không phải `order.update` như plan viết: mở lại là xác nhận đơn, và menu đã chốt dùng khóa này.

## Hệ quả

- Hoa hồng CTV, thống kê khách, cặp đơn trùng tính lại từ `order.updated`, `order.confirmed` mà `Reopen` phát.
- Đọc giữ hàng theo dòng đơn có thể ra nhiều dòng `released`; câu nào cần dòng đang giữ phải lọc `state`.
