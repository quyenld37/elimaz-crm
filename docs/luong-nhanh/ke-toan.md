# Nhanh: Sổ kế toán

Xem ngày 23/12/2026, chỉ xem. **Chưa bấm "Tạo sổ"** nên chưa thấy sổ có số liệu. Nhanh không có module kế toán riêng; phần này nằm ở Báo cáo → Sổ kế toán.

Menu có 6 sổ, theo Thông tư 152/2025/TT-BTC (sổ cho hộ kinh doanh):

| Sổ | Tên trên Nhanh | Bộ lọc | Dòng tổng | Cột |
|---|---|---|---|---|
| S1a | Doanh thu từ 1 tỷ trở xuống (một chỗ khác trong menu còn ghi 500 triệu) | Thời gian (tháng), Cửa hàng, Kênh bán | Tổng doanh thu trong kỳ | ID chứng từ, Ngày tháng, Kênh bán, Diễn giải, Số tiền |
| S2a | Doanh thu trên 1 tỷ đến 3 tỷ | thêm Nhóm ngành nghề, Thuế GTGT (%), Thuế TNCN (%) | Tổng doanh thu, Tổng thuế GTGT, Tổng thuế TNCN | Chứng từ (Số hiệu, Ngày tháng), Kênh bán, Diễn giải, Số tiền, Thuế GTGT, Thuế TNCN |
| S2b | Doanh thu trên 3 tỷ | thêm Nhóm ngành nghề, Thuế GTGT (%) | Tổng doanh thu, Tổng thuế GTGT | Như S2a, không có Thuế TNCN |
| S2c | Sổ chi tiết doanh thu, chi phí | Thời gian, Cửa hàng, Kênh bán | Tổng doanh thu, Tổng chi phí, Chênh lệch, Tổng số thuế TNCN | Chỉ hiện sau khi tạo sổ |
| S2d | Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa | Thời gian, Cửa hàng, Sản phẩm, Kênh bán | Số dư đầu kỳ, Nhập, Xuất, Số dư cuối kỳ | Chỉ hiện sau khi tạo sổ |
| S2e | Sổ chi tiết tiền | Thời gian, Cửa hàng | Thu / Gửi vào, Chi / Rút ra | Chứng từ (Số hiệu, Ngày tháng), Diễn giải, Số tiền (Thu / Gửi vào, Chi / Rút ra) |

- Mọi sổ có: nút **Tạo sổ**, Xuất dữ liệu, In báo cáo; phần "Header" thu gọn, mở ra là đầu sổ (Hộ, cá nhân kinh doanh, Địa chỉ, Mã số thuế, Mẫu sổ, Kỳ kê khai, Đơn vị tính). Trừ S2e, các sổ có tab "Bộ lọc" và "Báo cáo đã lưu".
- "Báo cáo đã lưu" ở 5 sổ đều là **0**: shop chưa lưu sổ nào trên Nhanh.
- Nhóm ngành nghề: Phân phối cung cấp hàng hóa; Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu; Dịch vụ, xây dựng không bao thầu nguyên vật liệu; Cung cấp sản phẩm và dịch vụ nội dung thông tin số; Cho thuê bất động sản.

## Mẫu gốc trong Thông tư 152/2025/TT-BTC

Đọc từ bản đăng Công báo số 51 ngày 23/01/2026.

- **Dùng sổ nào do cách nộp thuế quyết định:** không phải nộp thuế → chỉ S1a. Nộp GTGT và TNCN theo % doanh thu → chỉ S2a. Nộp GTGT theo % doanh thu, TNCN theo thu nhập → đủ bốn sổ S2b, S2c, S2d, S2e. Thông tư không ghi mức 1 tỷ hay 3 tỷ.
- S1a: Ngày tháng, Diễn giải, Số tiền. S2a, S2b: Số hiệu, Ngày tháng, Diễn giải, Số tiền; thuế là **dòng** ở cuối mỗi nhóm ngành nghề, không phải cột.
- S2c: doanh thu; 6 nhóm chi phí (hàng hóa, vật liệu; tiền lương, bảo hiểm; khấu hao; dịch vụ mua ngoài; lãi vay; chi khác); chênh lệch; thuế TNCN.
- S2d: mỗi mặt hàng một sổ; Đơn vị tính, Đơn giá, Nhập, Xuất, Tồn (số lượng, thành tiền), Ghi chú. Đơn giá xuất = (giá trị tồn đầu kỳ + giá trị nhập) ÷ (số lượng tồn đầu kỳ + số lượng nhập).
- S2e: tiền mặt và từng tài khoản ngân hàng; đầu kỳ, thu vào, chi ra, cuối kỳ.
- Còn S3a cho hộ chịu thuế khác (xuất nhập khẩu, tiêu thụ đặc biệt…). Nhanh không có sổ này.
