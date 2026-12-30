# Tích điểm, hạng thành viên: nội dung module (bước 1)

Soạn 30/12/2026. Trạng thái: **chủ shop đã chốt 30/12/2026** ("Chốt, viết plan"): cả 9 câu theo đề xuất. Plan: `docs/plan/tich-diem.md`.

Nguồn: màn của Nhanh xem ngày 30/12/2026 (chỉ xem, không lưu gì); backend CRM đang có; phần Nhanh không có thì là đề xuất,
ghi rõ "Đề xuất". Chưa mở xem phần mềm cùng loại nào khác.

## Nhanh đang có gì

Shop **chưa dùng tích điểm** trên Nhanh: chưa nhập tỷ lệ tích, 0 chương trình tích điểm, 0 chương trình đổi điểm. Chỉ có
5 cấp độ khách đã tạo sẵn.

### Khuyến mại → Tích điểm

Một trang, tab Tất cả, Đang khuyến mại, Sắp khuyến mại, Chưa kích hoạt, Ngừng khuyến mại.

- **Khối "Cài đặt quy định và tỷ lệ tích điểm, tiêu điểm":**
  - Tỷ lệ tích điểm: `… VNĐ = 1 điểm thưởng` (đang trống).
  - Tỷ lệ tiêu điểm: `1 điểm = 1.000 VNĐ` (số có sẵn). Không đặt thì lấy tỷ lệ tích.
  - Một lần tiêu cần tối thiểu … điểm. Một lần tiêu tối đa … điểm. Tự động tiêu khi khách có từ … điểm.
  - 7 công tắc, đều đang tắt: Không tích cho hóa đơn có chiết khấu; Không tích cho sản phẩm có chiết khấu; Không tích cho
    hóa đơn có tiêu điểm; Yêu cầu có thẻ khách hàng mới được tích; Cho phép tích sản phẩm dịch vụ; Làm tròn xuống điểm;
    Xác minh tiêu điểm qua SMS (gửi OTP cho khách, cần tài khoản SMS).
- **Danh sách chương trình:** lọc Tên chương trình; cột Chương trình, Ưu tiên, Mô tả, Áp dụng, Thời hạn, Trạng thái, Người tạo.
- **Thêm mới** mở hộp chọn một trong ba kiểu: theo giá trị hóa đơn, theo danh mục sản phẩm, theo sản phẩm.
- **Form "Tích điểm theo giá trị hóa đơn":** Trạng thái*, Tên*, Từ ngày*, Đến ngày, Ghi chú; Ưu tiên*, Áp dụng*, Cửa hàng.
  Bảng nhiều dòng, mỗi dòng: Giá trị tối thiểu, Giá trị tối đa, Nhóm khách, **Cấp độ khách**, Kiểu tích điểm, Giá trị
  tích điểm. Nghĩa là mỗi hạng tích theo một mức riêng. Chưa mở xem ô chọn Áp dụng và Kiểu tích điểm có những gì; lời
  mẫu của Nhanh cho thấy có hai kiểu: số điểm cố định và % giá trị hóa đơn.

### Khuyến mại → Đổi điểm

Nhanh ghi: "tính năng mới phục vụ cho webapp (Zalo mini app, Momo mini app, Website_V2)". Danh sách: Tên chương trình,
Thời hạn, Trạng thái, Người tạo. Form: Tên*, Từ ngày*, Đến ngày, Ghi chú; mỗi Quy định có Điểm đổi*, Giới hạn lượt đổi
trên một khách, quà là sản phẩm (tên quà, mô tả, ảnh, số lượng). Khách đổi quà thì Nhanh tự tạo một đơn để giao quà.

### Khách hàng → Cấp độ

| Cấp độ | Cách tính | Nhỏ nhất | Lớn nhất |
|---|---|---|---|
| Phổ thông | Tổng tiền mỗi tháng | 200.000 | 500.000 |
| Bạc | Tổng tiền mỗi tháng | 501.000 | 1.000.000 |
| Vàng | Tổng tiền mỗi tháng | 1.001.000 | 1.500.000 |
| Kim cương | Tổng tiền mỗi tháng | 1.501.000 | 3.000.000 |
| Private | Tổng tiền mỗi tháng | 3.001.000 | không giới hạn |

Cột còn lại: Sắp xếp, Hạn mức điểm tối thiểu (trống cả 5 dòng), Trạng thái, Người tạo. Có nút "Cập nhật lại cấp độ khách
hàng". Kiểu tính có ba lựa chọn: Mức trung bình theo tháng, Tổng tiền tích lũy, Tổng tiền mỗi tháng.

### Chỗ khác có điểm

- Danh sách và chi tiết khách: cột Điểm, Cấp độ; thao tác Tặng/trừ điểm, Tính lại điểm (`khach-hang.md`).
- Báo cáo doanh thu: cột Tiêu điểm (`tong-quan-bao-cao.md`).
- Quyền: "Cài đặt tích điểm", "Cho phép bỏ tích điểm tự động khi lập hóa đơn bán hàng" (`phan-quyen.md`).

## CRM đang có gì

- **Chưa có điểm.** Không có bảng, không có API nào về điểm hay hạng. Phải làm mới, và đây là vùng tiền (điểm đổi ra
  tiền giảm trên đơn).
- **Có sẵn để dùng lại:** mỗi khách đã có tổng chi, số đơn, số đơn đã giao, số đơn hoàn, ngày mua gần nhất. Nhóm khách
  có điều kiện tự gắn và mức giảm mặc định khi tặng mã (Chăm sóc khách). Coupon. Lên đơn đã có chiết khấu cả đơn và mã
  giảm giá.
- **Đang để ổ khóa, chờ module này:** Tích điểm, Đổi điểm ở menu Khuyến mãi; Cấp độ, Thẻ khách hàng ở menu Khách hàng;
  cột Điểm, Cấp độ và thao tác Tặng/trừ điểm ở Khách hàng; cột Tiêu điểm ở Báo cáo.
- **Website mới:** chưa có tài khoản khách, nên khách chưa tự xem điểm được.

## Luồng của CRM (đề xuất)

Đơn giao thành công → máy cộng điểm cho khách theo số tiền khách thực trả và hạng của khách → tổng chi tăng thì máy tự
nâng hạng → lần mua sau, nhân viên lên đơn thấy điểm của khách, gõ số điểm muốn tiêu → đơn được giảm đúng số tiền đó →
đơn trả hàng hay hoàn thì máy trừ lại điểm đã cộng và trả lại điểm đã tiêu.

Mọi lần cộng, trừ đều thành một dòng trong **sổ điểm** của khách: ngày, lý do, đơn nào, ai làm, số dư sau đó. Không sửa
dòng cũ; sai thì thêm dòng điều chỉnh.

## So từng mục với nguồn

| Mục | Nguồn | Đề xuất |
|---|---|---|
| Tỷ lệ tích, tỷ lệ tiêu | Nhanh | **Làm** |
| Tiêu tối thiểu, tối đa mỗi lần | Nhanh | **Làm** |
| Làm tròn xuống điểm | Nhanh | **Làm**, bật cứng: luôn làm tròn xuống |
| Không tích cho đơn có chiết khấu, có tiêu điểm | Nhanh | **Làm**, hai công tắc |
| Cộng điểm khi đơn giao thành công; trừ lại khi trả, hoàn | Đề xuất (Nhanh tích lúc lập hóa đơn, CRM không có hóa đơn quầy) | **Làm** |
| Tích theo số khách thực trả, không tính phí ship | Đề xuất | **Làm** |
| 5 hạng như Nhanh, tự nâng hạng | Nhanh | **Làm** |
| Mỗi hạng tích một mức riêng | Nhanh (cột Cấp độ khách trong chương trình) | **Làm**, gọn thành một ô "hệ số tích" trên từng hạng |
| Tiêu điểm khi lên đơn trong CRM | Nhanh | **Làm** |
| Cột Điểm, Cấp độ, lọc theo Cấp độ ở Khách hàng | Nhanh | **Làm**, mở khóa |
| Sổ điểm trong chi tiết khách | Đề xuất | **Làm** |
| Tặng/trừ điểm tay, bắt ghi lý do | Nhanh | **Làm** |
| Cột Tiêu điểm ở Báo cáo doanh thu | Nhanh | **Làm**, mở khóa |
| Quyền "Cài đặt tích điểm", quyền tặng/trừ điểm | Nhanh | **Làm** |
| Tin tự động báo khách vừa được cộng điểm, lên hạng | Đề xuất | **Khóa**, làm cùng module Tin tự động |
| Khách tự xem điểm, tự tiêu điểm trên website | Nhanh (webapp) | **Khóa**, cần tài khoản khách trên web trước |
| Đổi điểm lấy quà | Nhanh (webapp) | **Khóa** |
| Chương trình tích theo danh mục, theo sản phẩm; nhiều chương trình có ưu tiên, thời hạn | Nhanh | **Khóa** |
| Điểm nhân đôi theo đợt (sinh nhật, ngày hội) | Đề xuất | **Khóa** |
| Giảm giá thẳng theo hạng | Đề xuất | **Khóa**; đang làm được bằng nhóm khách và tặng mã |
| Điểm hết hạn | Nhanh không có ô này | **Khóa** |
| Thẻ khách hàng, yêu cầu có thẻ mới tích | Nhanh, 0 dòng | **Khóa** |
| Xác minh tiêu điểm qua SMS | Nhanh | **Khóa**, shop bán online, không có thu ngân |
| Tự động tiêu khi đủ điểm | Nhanh | **Khóa** |
| Tích điểm sản phẩm dịch vụ | Nhanh | **Bỏ**, shop không bán dịch vụ (câu 9) |
| Tính lại điểm cả shop | Nhanh | **Khóa**; sổ điểm đã đủ để dò |

## Màn hình sẽ có

1. **Khuyến mãi → Tích điểm:** công tắc bật chương trình (tắt sẵn), tỷ lệ tích, tỷ lệ tiêu, tối thiểu, tối đa, hai công
   tắc. Có dòng ví dụ tự tính: "Đơn 450.000đ, khách hạng Vàng được … điểm".
2. **Khách hàng → Cấp độ:** bảng 5 hạng, sửa được tên, mức tiền, hệ số tích. Nút Cập nhật lại cấp độ.
3. **Khách hàng:** cột Điểm, Cấp độ; lọc theo Cấp độ. Chi tiết khách có khối điểm, hạng, còn thiếu bao nhiêu để lên
   hạng, và tab Sổ điểm. Thao tác Tặng/trừ điểm.
4. **Lên đơn, sửa đơn:** dưới ô mã giảm giá có dòng "Khách có … điểm" và ô Tiêu điểm. Chi tiết đơn ghi rõ điểm đã tiêu,
   điểm sẽ được cộng.
5. **Báo cáo doanh thu:** cột Tiêu điểm.

## Luật phải giữ (vùng tiền)

- Điểm không bao giờ âm. Tiêu quá số đang có thì chặn.
- Mỗi đơn chỉ cộng điểm một lần, dù trạng thái nhảy đi nhảy lại.
- Trả hàng một phần thì trừ điểm theo phần tiền trả. Đơn hoàn, hủy: trừ hết điểm đã cộng, trả lại điểm đã tiêu.
- Khách đã tiêu mất điểm rồi mới trả hàng, số dư không đủ để trừ: số dư về 0, phần thiếu ghi vào sổ để nhân viên biết.
- Điểm tiêu là giảm giá của shop: doanh thu và lợi nhuận tính theo số tiền sau khi trừ điểm.
- Hoa hồng CTV tính trên số tiền nào khi đơn có tiêu điểm: xem câu 6 dưới.
- Tặng/trừ tay phải có quyền riêng và lý do, ghi vào nhật ký thao tác.
- Hai hồ sơ cùng một khách (cùng nhóm SĐT) dùng chung một số điểm.
- Tắt chương trình: ngừng cộng, ngừng tiêu, điểm đang có giữ nguyên.

## Câu đã chốt

**Chủ shop chốt 30/12: cả 9 câu theo đề xuất.** Riêng câu 2, mức tiền của 5 hạng chủ shop chưa cho số; plan để số tạm.

1. **Tỷ lệ tích và tiêu.** Đề xuất: 10.000đ = 1 điểm, 1 điểm = 100đ, tức hoàn 1% cho hạng thấp nhất.
   Được: dễ nói với khách, chi phí thấp. Mất: 1% ít hấp dẫn. Cách khác: 1 điểm = 200đ (hoàn 2%).
2. **Hạng tính theo gì.** Nhanh đang để "Tổng tiền mỗi tháng" với mức 200.000 đến 3.001.000. Đề xuất: tính theo **tổng
   tiền đã mua trong 12 tháng gần nhất**, giữ 5 tên hạng, chủ shop cho lại mức tiền.
   Được: khách mua đều thì giữ hạng, bỏ lâu thì tụt. Mất: phải đặt lại 5 mốc. Cách khác: tổng tiền từ trước tới nay,
   không bao giờ tụt hạng.
3. **Hệ số tích theo hạng.** Đề xuất: Phổ thông ×1, Bạc ×1,5, Vàng ×2, Kim cương ×2,5, Private ×3.
   Cách khác: mọi hạng tích như nhau, hạng chỉ để nhận diện.
4. **Tiêu tối đa mỗi đơn.** Đề xuất: không quá 20% tiền hàng của đơn, tối thiểu 100 điểm mới được tiêu.
   Cách khác: không giới hạn.
5. **Đơn có mã giảm giá, có chiết khấu có được tích điểm không.** Đề xuất: vẫn tích, theo số khách thực trả. Đơn có tiêu
   điểm vẫn tích trên phần tiền còn lại.
6. **Hoa hồng CTV khi đơn có tiêu điểm.** Đề xuất: tính trên số tiền sau khi trừ điểm, giống cách đang tính với mã
   giảm giá.
7. **Khách cũ.** CRM chạy thật bằng dữ liệu sạch, nên mọi khách bắt đầu từ 0 điểm, hạng thấp nhất. Đề xuất: giữ vậy.
   Cách khác: nhập tay điểm khởi đầu cho một số khách quen bằng Tặng điểm.
8. **Khách dưới mức thấp nhất** (chưa mua đủ 200.000 theo bảng Nhanh). Đề xuất: bỏ mức sàn, ai có đơn giao thành công
   đều là Phổ thông.
9. **Bỏ hẳn một mục của Nhanh:** công tắc "Cho phép tích điểm sản phẩm dịch vụ". Đề xuất: bỏ, không hiện.

## Phụ thuộc và thứ tự

- Làm được ngay trong CRM, không chờ module nào.
- Phần khách tự xem điểm trên website chờ tài khoản khách (phiên web).
- Tin báo cộng điểm chờ module Tin tự động.
- Backend là vùng rủi ro: có test, qua `reviewer` trước khi mở pull request.
