# ADR-56 — Giá chiến dịch ở đơn nhân viên lên

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/khuyen-mai-may-chu.md`, PR KM-5 (chủ shop 28/12/2026).
Ngày: 29/12/2026
Kiểm bằng: `internal/modules/order/staff_campaign_test.go`, `internal/httpapi/handlers_staff_campaigns_test.go`,
`TestLiveClaim_Campaign`.

## Bối cảnh

Chiến dịch giảm giá chỉ có tác dụng trên website. Khách nhắn tin, xem live thì nhân viên phải tự giảm tay cho bằng giá
web: dễ sai, cần quyền giảm giá, và doanh số không tính về chiến dịch.

## Quyết định

1. **Chỉ chiến dịch có Nơi áp "Mọi đơn"** (`applies_to = 'all_orders'`) vào đơn nhân viên và đơn chốt live. Website lấy
   mọi chiến dịch. Một chỗ lọc: `promotion.ActiveForVariants`.
2. **Màn hình nêu, máy chủ tính lại.** Dòng đơn gửi mã chiến dịch và số giảm mỗi cái nhân viên đang thấy. Khớp thì ghi;
   lệch hoặc đã hết thì 409 `campaign_changed` kèm giá mới, không ghi gì. Nhân viên xem giá mới rồi lưu lại. Không gửi thì
   theo giá nhân viên gõ.
3. **Một dòng chỉ một kiểu giảm:** chiến dịch hoặc giảm tay. Gửi cả hai là `invalid_input`.
   Riêng hóa đơn tại quầy (kênh `store`, `docs/plan/ky-thuat/kenh-ban-quay-may-chu.md` PR Q-3) được giảm tay thêm trên giá
   chiến dịch, vì màn hình bán cho giảm từng dòng; phần giảm tay vẫn cần quyền `order.discount`.
4. **Giảm chiến dịch không phải giảm tay:** không cần quyền `order.discount`, không tính vào ngưỡng duyệt giảm giá.
5. **Giá đã chốt với khách thì giữ.** Sửa đơn: dòng cũ giữ số giảm mỗi cái đã lưu kể cả khi chiến dịch đã hết, đổi số
   lượng thì nhân lại. Đổi giá hay giảm dòng thì dòng mất dấu chiến dịch. Dòng mới theo luật tạo đơn.
6. **Chốt live tự áp**, vì không có người xem giá.
7. **Chiến dịch cấm mã:** dòng của nó nằm ngoài phần được áp mã giảm giá, cùng cách tính với đơn web (`couponBases`).
8. **Không áp** ở đơn đổi hàng, đơn khách trả. Đơn web giữ nguyên luật cũ. Trả hàng thì hoàn theo giá sau giảm.

Dấu chiến dịch dùng bốn cột `web_campaign_*` và `no_coupon` có sẵn của `ord.order_items`, nên báo cáo doanh số chiến dịch
tính luôn đơn nhân viên, không cần đổi database.

## Cách khác đã bỏ

- Máy chủ lặng lẽ áp giá mới khi lệch: khách bị báo một giá, đơn ra giá khác.
- Màn hình tự tính rồi gửi như giảm tay: cần quyền giảm giá, doanh số không về chiến dịch.
