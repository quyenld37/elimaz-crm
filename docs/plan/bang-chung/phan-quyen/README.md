# Phân quyền: bằng chứng phần màn hình (25/12/2026)

Đi thử và chụp trên **màn giả**, mọi tên, đơn, số đều bịa. **Chủ shop chưa chốt.**

## Tự mở

`cd console && npm run dev:gia`, mở `http://localhost:5163/nhan-vien`. Đổi người bằng cách thêm vào địa chỉ:

| Thêm vào địa chỉ | Là ai |
|---|---|
| `?as=chu` | Chủ shop, đủ quyền |
| `?as=giamdoc` | Giám đốc, quyền của nhóm |
| `?as=thukho` | Thủ kho, quyền của nhóm |
| `?as=banhang` | Nhân viên bán hàng, có quyền riêng giống bộ của Thủ kho |
| `?as=rieng` | Quyền riêng: chỉ "Danh sách đơn đặt hàng" |

Mật khẩu thử ghi trong `console/qa/matKhauThu.ts`. Góc tài khoản hiện `qa@qa.invalid` với người không quản lý nhân
viên: màn giả chỉ có email này.

## Xem ảnh theo thứ tự

Mỗi ảnh có bản `-1512` và `-375`; ảnh 01 đến 05 có thêm `-768`.

| Ảnh | Xem gì |
|---|---|
| `01-nhan-vien` | Danh sách 26 nhân viên, có tên rất dài |
| `02-phan-quyen-nhom`, `03-phan-quyen-nhom-don-hang` | Bảng 14 nhóm, tích là lưu ngay |
| `04-quyen-rieng-mot-nguoi` | Quyền riêng một người, so với nhóm |
| `05-phan-quyen-xem-du-lieu` | Công tắc giới hạn đơn được xem |
| `06-thu-kho-tong-quan`, `07-thu-kho-don-hang` | Thủ kho thấy gì |
| `08-thu-kho-menu-don`, `09-giam-doc-menu-don` | Cùng một đơn, hai người thấy menu khác nhau |
| `10-thu-kho-them-don` | Thủ kho thêm đơn: gõ khách, không gợi ý khách cũ |
| `11-chi-tich-in-nhan`, `12-thu-kho-chi-con-tong-quan`, `13-khong-co-quyen` | Chỉ tích "In nhãn đơn hàng" cho Thủ kho |
| `14-chi-don-minh-tao-7-ngay`, `15-don-nguoi-khac-chi-doc` | Chỉ thấy đơn mình tạo trong 7 ngày; đơn người khác chỉ đọc |
| `16-hai-nguoi-cung-tich`, `17-mat-mang-luc-tich`, `18-het-phien-luc-len-don` | Ca lỗi |

## Đã sửa khi đi thử

| Lỗi | Nay |
|---|---|
| Điện thoại: tích một ô là trang nhảy về đầu | Đứng yên tại ô vừa tích |
| Thủ kho thấy doanh thu, lợi nhuận, biểu đồ ở Tổng quan dù không được tích "Báo cáo doanh thu" | Mỗi khối, mỗi báo cáo theo đúng ô tích của nó |
| Thủ kho được thêm đơn nhưng mở đường link `/don/moi` bị chặn; gõ SĐT thì gọi tìm khách, máy chủ sẽ từ chối | Mở được; không có quyền xem khách thì chỉ gõ, không tìm |
| Đơn chờ hãng trả lời: "Sửa", "Hủy đơn", "Xóa" hiện mờ cả với người không có quyền | Ẩn hẳn |
| Người không xem được sản phẩm mở "In & đóng gói" thì màn vẫn hỏi tồn kho | Không hỏi nữa |
| Tự bỏ quyền của chính nhóm mình thì tab, menu cũ còn đó tới khi bấm tiếp | Đổi ngay |
| Máy tính bảng: cột tích quyền riêng nằm khuất bên phải | Thấy đủ ba cột |
| Điện thoại, dùng bàn phím: ô đang chọn bị thanh dưới che | Luôn thấy |

## Đã kiểm gì

- 5 tài khoản ở 1512, 768, 375: mở các trang Tổng quan, Đơn hàng, Khách hàng, Báo cáo, Nhân viên. Đối chiếu mọi lượt
  gọi máy chủ khi đi thử với bảng quyền: không lượt nào thiếu quyền; không trang nào cuộn ngang.
- Menu "Thao tác" và các tab của 22 loại đơn, với Chủ, Giám đốc, Thủ kho, quyền riêng (1512, 375).
- Copy đơn rồi lưu, mở form trả hàng, danh sách trả hàng: Chủ, và Thủ kho sau khi được tích thêm (cả ba cỡ).
- Ba phép thử của Nhanh, thử trên 292 đơn:

| Cài | Thủ kho thấy | Nhân viên bán hàng thấy |
|---|---|---|
| Không giới hạn | 292 | 292 |
| Chỉ đơn mình tạo | 55 | 52 |
| Riêng nhóm Thủ kho, ô ngày và ô mặc định đều trống | 55 | 292 |
| Riêng nhóm Thủ kho, ô ngày trống, mặc định 7 | 13 | 292 |
| Riêng nhóm Thủ kho 3 ngày, mặc định 7 | 5 | 292 |
| Nhân viên bán hàng chỉ thấy đơn gắn cho mình | 292 | 68 |

- Ca lỗi: bị gỡ quyền lúc đang sửa đơn (báo lỗi, tab sửa biến mất, chữ đang gõ dở mất theo); hai người cùng tích; mất
  mạng lúc tích (ô về như cũ); hết phiên lúc lên đơn (chữ còn nguyên); tích 12 ô liền rồi đổi tab (lưu đủ 12); rời màn
  khi còn ô chưa lưu và bấm Back khi sửa dở (có hỏi); tự bỏ quyền nhóm mình; đăng xuất rồi bấm Back (về trang đăng nhập).
- Bàn phím: Tab qua hết 1.176 ô ở máy tính, ô nào cũng thấy vòng focus; nhãn đọc màn hình là "tên nhóm: tên dòng".
- Đơn chỉ đọc đã gửi hãng: không còn "Kiểm tra với hãng", in xong không đổi trạng thái đơn.
- Lệnh: `tsc`, `eslint`, `prettier` không lỗi; `vitest run src qa` 1.243 ca qua; `npm run build` xong; `make jscpd` 0 đoạn trùng.

## Cần chủ shop xem

| | Hiện đang thế nào | Muốn khác thì |
|---|---|---|
| a | "Báo hãng vận chuyển hủy đơn" cần cả "Hủy đơn hàng đã gửi HVC" lẫn quyền hủy đơn. Trên Nhanh, Thủ kho vẫn thấy dù không tích | Bỏ đòi quyền, ai xem đơn cũng thấy |
| b | 19 dòng Hộp chat, Cộng tác viên, Live, Tiền hoàn do ta đặt tên và ô tích sẵn. "Xem số tài khoản nhận tiền" đang tích cho Giám đốc và Cửa hàng trưởng | Đổi tên dòng, đổi ô tích sẵn |
| c | Nhóm Nhân viên bán hàng mặc định không có "Danh sách đơn đặt hàng" (như Nhanh) | Tích sẵn dòng này |
| d | Ô số ngày của nhóm để trống thì lấy số mặc định; mặc định cũng trống thì không giới hạn ngày | Cho trống nghĩa là không giới hạn |
| e | Đơn không có người tạo (website, Hộp chat): người bị giới hạn không thấy | Cho mọi người thấy đơn loại này |
| f | Mặc định không nhóm nào, kể cả Giám đốc, vào được mục Nhân viên (như Nhanh) | Tích sẵn cho Giám đốc |
| g1 | "Tạo phiếu trả hàng" và trang Trả hàng ẩn với mọi nhóm, kể cả Giám đốc, vì không nhóm nào được tích sẵn. Nhanh vẫn hiện nút dù không tích | Tích sẵn cho nhóm cần làm trả hàng |
| g2 | Menu của Thủ kho có 5 mục, Nhanh có 8: thiếu Khách hàng (không được tích), Website, Kênh bán (chưa làm, chỉ chủ thấy) | Tích thêm "Danh sách khách hàng"; hai mục kia chờ làm |
| g3 | Giám đốc không có Xác nhận đơn, Copy, Sửa ghi chú, sửa chiết khấu; đơn chưa xác nhận thì không gửi hãng được | Tích sẵn cho Giám đốc |
| g4 | "Ghi hoàn tiền cho khách" chỉ Kế toán có, nhưng Kế toán không xem được đơn và phiếu trả | Tích thêm quyền xem cho Kế toán |
| g5 | Thủ kho không thấy tổng doanh thu, nhưng bảng "Sản phẩm bán chạy" vẫn có cột Doanh thu từng sản phẩm | Ẩn cột này khi không có "Báo cáo doanh thu" |
| g6 | Tự bỏ quyền "Phân quyền nhân viên" của chính nhóm mình thì mất ngay, không hỏi lại; chỉ chủ shop tích lại được | Thêm một câu hỏi trước khi bỏ |

## Chưa kiểm gì

- Chưa nối máy chủ thật: bảng tích, quyền riêng, công tắc xem dữ liệu, đăng nhập đều là máy chủ giả.
- Chưa thử trên điện thoại thật, Safari, trình đọc màn hình thật.
- Chưa bấm "Tạo phiếu" trả hàng, xóa đơn, hủy đơn, gửi hãng với từng tài khoản; mới kiểm nút hiện đúng.
- Người chỉ có một trong hai quyền "Theo nguồn", "Theo kênh bán": chưa thử báo cáo Kênh bán.
- In đơn đọc địa chỉ kho. Khi máy chủ siết quyền này, người chỉ có quyền in có thể thấy câu báo chưa đọc được địa chỉ.
- Gõ thẳng `/cai-dat` khi không có quyền thì hiện "Màn này đang làm lại", chưa phải câu "không có quyền".
- Màn Sản phẩm và Kho còn ẩn nút theo khóa cũ, làm ở Màn 8.
