# Đơn SPX báo mất hoặc hỏng, tab Sự cố giao hàng

Trạng thái: **đợt 1 đã duyệt, đã làm** (chủ shop 30/12/2026). Đợt 2 chưa làm. Mockup: `hang-mat-hong-mockup.html`.

## Đang hở gì

SPX báo mất (5003) hay hỏng (5002) thì CRM giữ nguyên trạng thái đơn và mở một việc trong "Cần xem". Tab đó còn khóa, đơn
lại vẫn ghi "Đang giao", nên nhân viên không thấy và không khép được: tồn, tiền thu hộ, tiền khách trả trước bị treo.

## Đề xuất

1. **Mở từ đâu:** tab con "Sự cố giao hàng" (mục dưới), hoặc mở thẳng đơn.
2. **Hiện gì:** khối Vận chuyển của đơn có băng đỏ "SPX báo mất hàng", nút **Ghi hàng mất/hỏng** và nút Kiểm tra với hãng.
3. **Bấm từng bước:** chọn một trong hai, ghi chú nếu cần, xác nhận.

| Chọn | CRM làm gì |
|---|---|
| Hàng không về kho | Đơn sang Đã hoàn. Mọi món ghi thất lạc, trừ tồn. Thôi thu hộ. Khách đã trả trước thì đơn vào Cần hoàn tiền |
| Hàng có về kho | Đơn sang Đang hoàn. Khi hàng về, bấm Nhận hàng hoàn rồi đếm tốt, hỏng, thiếu như hiện nay |

4. **Khóa gì:** ghi tiền SPX bồi thường, để cùng Đối soát COD. Gửi lại hàng cho khách thì dùng Copy đơn hàng.
   Đơn đã ghi mất/hỏng (kể cả khi hãng đang chở về) không tính vào tỉ lệ hoàn của khách: lỗi của hãng
   (`ord.returns.carrier_fault`).
5. **Khi lỗi:** hãng vừa báo giao thành công hay người khác vừa ghi thì báo và tải lại đơn, không ghi gì. Đơn đã khép mà
   hãng báo khác thì vào Cần xem, không tự đổi đơn.
6. **API và cách kiểm:** một API mới, dùng lại luật hoàn và ghi thất lạc sẵn có. Test: mất và hỏng; COD và trả trước; từ
   Chờ lấy hàng, Đang giao, Giao lỗi, Đang chờ hủy; bấm hai lần; hai người cùng bấm; không có quyền; đơn có mã giảm giá, CTV.

**Quyền:** ô "Sự cố giao hàng" ở Phân quyền; tích sẵn cho Cửa hàng trưởng, Giám đốc (chủ shop 30/12/2026). **Vùng rủi ro:** tiền, tồn, đơn; qua `reviewer`.

- **Được:** khép được đơn, tồn và tiền đúng, nhân viên thấy việc.
- **Mất:** nhân viên có thêm một tab phải xem hằng ngày.
- **Tốn:** một API, một popup, một tab.
- **Cách khác:** để nguyên, theo dõi tay. Tồn và tiền của các đơn đó sẽ sai tới khi sửa bằng tay.

## Tab "Sự cố giao hàng" (tên cũ: Cần xem, đang khóa)

Đơn **không bị chuyển đi**: vẫn ở tab theo trạng thái, có thêm nhãn sự cố. Tab này là danh sách việc. Xử lý xong thì việc
tự biến mất. Một đơn có thể có nhiều việc.

- **Mỗi dòng:** đơn và khách · chuyện gì · cần làm gì · đã chờ bao lâu · đúng một nút. Lọc theo nhóm.
- **Ba kiểu nút, dùng cho mọi loại việc:**

| Kiểu | Khi nào | Loại việc |
|---|---|---|
| Ghi kết quả | Kết quả làm đổi đơn, tồn hay tiền | mất/hỏng, giao một phần, chưa rõ đã tạo, chưa rõ đã hủy, hủy tay |
| Đã xử lý | Chỉ cần làm việc với hãng rồi ghi chú | thiếu món, hãng giữ hàng, thiếu tồn, hủy mà vẫn giao, trạng thái lạ… |
| Mở đơn | Việc có nút riêng trên đơn | nhắn nhóm hãng yêu cầu hoàn |

- **Thêm loại mới sau này:** khai một dòng gồm tên, nhóm, câu "cần làm", kiểu nút. Loại chưa khai vẫn hiện là "Việc khác",
  không bị giấu.
- **Đợt 1:** danh sách, nút Đã xử lý, Ghi kết quả cho mất/hỏng, chưa rõ đã tạo, chưa rõ đã hủy, hủy tay. **Đợt 2:** giao một
  phần; tới lúc đó dòng này có nút Mở đơn.
- **Quyền:** xem theo quyền vận đơn; thiếu quyền xử lý thì không có nút.
