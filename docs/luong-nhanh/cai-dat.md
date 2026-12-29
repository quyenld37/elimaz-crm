# Cài đặt: các màn của CRM Nhanh

Chụp từ Nhanh ngày 23/12/2026 (chỉ xem). Không ghi tên, email, khóa kết nối thật.

## Nhân viên

- **Tab:** Nhân viên, Phòng ban, Phân quyền (một người, có so sánh), Phân quyền nhóm, Phân quyền xem dữ liệu, Log profile.
- **Nhân viên:** lọc Kho, ID, Thông tin nhân viên, Quyền, Khóa, Đặc điểm, Phòng ban. Cột ID, Nhân viên, Phòng ban, Tên đăng nhập, Nhóm quyền, Kho, Trạng thái, Đăng nhập 2 yếu tố. Thao tác: Xuất dữ liệu, Xóa, Gắn thêm kho, Gỡ toàn bộ cửa hàng, Khóa, Mở khóa. Menu dòng: Sửa, Khóa/Mở khóa, Xóa, Log
  phân quyền.
- **Phòng ban (7):** Mã, Tên, Trạng thái, Số nhân viên, Người tạo.
- **Phân quyền nhóm:** bảng khoảng 555 chức năng × 14 nhóm (Nhập liệu, Kiểm soát viên, Đối soát viên, Kế toán, Cửa hàng trưởng, NV thu ngân, Trưởng nhóm CSKH, CSKH, NV thu mua, NV bán hàng, Thủ kho, NV kho, Giám đốc, Nhà cung cấp).
- **Log profile:** Username, Loại, Ngày, IP, trình duyệt.

## Cài đặt chung

- Sản phẩm: tự sinh mã vạch, đầu số cân, hiện tồn có thể bán khi gợi ý, ảnh sàn, lô theo hạn dùng, kiểu tìm.
- Kế toán (phiếu thu, hạn mức công nợ), Bảo hành, Xác thực SĐT, Open API, Bảo mật (2 yếu tố), Doanh nghiệp (quốc gia, tiền tệ, múi giờ, làm tròn).

## Bán hàng và xuất nhập kho

Bốn khối: Bán hàng, Thanh toán, Trả hàng, Xuất nhập kho. Gồm: chặn bán âm (theo tồn hoặc có thể bán), bắt nhập nhân viên bán, IMEI, lô, yêu cầu thông tin khách, quẹt thẻ, chuyển khoản, trả góp, đổi trả, cho xuất âm (nhà cung cấp, chuyển kho, sỉ, khác), ẩn giá nhập.

## Đơn hàng và vận chuyển

Mục: Khuyến mại vận chuyển; Cài đặt đơn hàng; Cài đặt vận chuyển; Tài khoản ngân hàng nhận COD; Hóa đơn phí vận chuyển; Cài đặt phí ship báo khách (Tên, Điều kiện, Phí, Độ ưu tiên, Trạng thái; Sửa, Xóa, Copy); Kết nối dịch vụ vận chuyển (GHN, Viettel Post, JT, SPX, EMS, Best, VNPost, Ahamove, Grab).

## Nguồn đơn hàng (16)

Lọc Tên/mã, Ngày tạo, Trạng thái. Cột ID, Tên, Người tạo, Ngày tạo, Trạng thái. Menu dòng: Sửa, Xóa. Thêm mới: popup chỉ có ô Tên*; hoặc Nhập excel.

## Mẫu in

Chi tiết ở `docs/plan/cai-dat.md`, việc Mẫu in.

## Các màn khác

- **Cài đặt nhãn (0 dòng):** ID, Tên nhãn, Thứ tự, Trạng thái.
- **Zalo:** tab Tài khoản, Thư viện mẫu, Danh sách mẫu, Hành động gửi tin (Hành động, Điều kiện, ZBS template ID, Zalo duyệt, Giá, Shop xác nhận, Trạng thái, Người tạo), Gửi tin, Người quan tâm, Lịch sử, Thống kê, Đánh giá. **Email** (SMTP). **SMS** (tài khoản, hành động, định kỳ).
- **Thanh toán:** MoMo, Tài khoản ngân hàng (0 dòng). **Chi nhánh (0 dòng). Đại lý (1):** Tên, SĐT, Địa chỉ, Thời gian mở cửa. **Hạn sử dụng.**
- **Nhập từ excel:** nhóm Sản phẩm, Đơn hàng, Xuất nhập kho, Kế toán, Khác.

## Chưa mở xem

Form Thêm nhân viên; từng ô trong Cài đặt đơn hàng, Cài đặt vận chuyển; Business Tools.

## Đơn hàng và vận chuyển, xem từng ô tối 23/12/2026 (chỉ xem)

Không ghi mã tài khoản, số điện thoại.

**Cài đặt đơn hàng** (giá trị shop đang để):
- Số ngày tạm giữ: 20 ngày. Số ngày đang chuyển: 180 ngày. Số ngày cho phép nhân viên sửa đơn hàng từ ngày tạo đơn: để trống.
- Công tắc, đều đang tắt ở phần đã thấy: Chặn đặt hàng theo số có thể bán; Cho phép cập nhật đơn hàng thành công về trước ngày hiện tại; Hiện số lượng "Chờ nhập" khi xem tồn ở màn thêm đơn; Hiện số lượng "Đặt trước" khi xem tồn ở màn thêm đơn.
- Các mục khác (chưa đọc đang bật hay tắt): Yêu cầu nhập thông tin khách hàng (có Cài đặt nâng cao); Tắt tự động nhận diện tỉnh, phường xã khi dán vào ô địa chỉ; Trạng thái đơn hàng khi tạo đơn hàng trả lại; Tự động gắn nhân viên bán hàng theo Facebook page tạo từ Vpage; Tự động gắn nhân viên bán hàng là người tạo nếu không điền; Tự động gắn nhân viên bán hàng nếu khách có nhân viên phụ trách; Cho phép lọc ID đơn hoặc khách khi đang lọc kho; Không cho thêm sản phẩm cùng một lô; Chỉ cho nhân viên xem báo cáo đơn hàng của mình; Tạo phiếu xuất kho thủ công cho đơn hàng.
- **Không có** mục duyệt giảm giá, không có mục khoảng thời gian tính đơn trùng, không có mục thời hạn đơn nháp.

**Cài đặt vận chuyển:**
- Khai giá hàng hóa: đang để "Không dùng dịch vụ khai giá". Hàng dễ vỡ. Giao hàng một phần: đang để "Chọn giao hàng một phần theo từng đơn".
- Tự động thêm ghi chú cho tất cả đơn khi gửi sang hãng. Cho khách xem hàng: đang để "Cho xem, không thử hàng".
- Lấy SĐT của nhân viên tạo đơn thay cho SĐT cửa hàng. Cho phép chọn kho lấy hàng khác địa chỉ kho xử lý đơn.
- Gửi đơn sang hãng bị lỗi thì trạng thái đơn: đang để "Giữ nguyên trạng thái trước khi gửi".
- Trạng thái đơn sau khi gửi hãng: "Chờ thu gom". Trạng thái đơn sau khi hãng báo Đã chuyển hoàn: "Đang hoàn".
- Shop tự mang hàng ra bưu cục. Thu phí khi khách từ chối nhận hàng: "Áp dụng cho tất cả đơn" hoặc "Lựa chọn theo từng đơn", kèm
  số tiền. Shop đang bật, áp dụng cho tất cả đơn, 30.000đ (xem 28/12/2026).
- **Không có** mục cân nặng mặc định mỗi món, không có mục số giờ coi là chuyển chậm, không có mục ai trả phí.

**Cài đặt phí ship báo khách:** áp cho đơn tạo ở Nhanh, website, Vpage. Điều kiện theo giá trị đơn, số lượng sản phẩm, tỉnh thành. Nhiều cài đặt cùng thỏa thì lấy theo độ ưu tiên 1 đến 30. Cột: Tên cài đặt, Điều kiện, Phí ship báo khách, Độ ưu tiên. Shop có 1 dòng: phí cố định 30.000 cho ba hãng Viettel, Best Express, Shopee Express.

**Kết nối dịch vụ vận chuyển:** chọn hiện bảng giá của Nhanh, của shop, hoặc cả hai. Shop đang nối tài khoản riêng của **ba hãng: Viettel Post, SPX Express, Best Express**. Danh sách đơn tối 23/12 có đơn đi cả ba hãng.

**Khác:** Khuyến mại vận chuyển (mã của Ahamove, Grab); Tài khoản ngân hàng nhận tiền COD; Thông tin xuất hóa đơn phí vận chuyển.

## Nhân viên, Nguồn đơn hàng, Mẫu in, xem lại tối 23/12/2026 (chỉ xem)

- **Nhân viên:** đúng 6 tab, 7 ô lọc và các cột đã ghi ở trên; 27 tài khoản. **Thêm nhân viên** có hai khối: "Tạo mới tài khoản" (Phân quyền*, Cửa hàng, Phòng ban, Tên đăng nhập*, Mật khẩu*, Tên đầy đủ*) và "Gắn tài khoản nhân viên đã có sẵn trên hệ thống" (Tài khoản, Phân quyền).
- **Nguồn đơn hàng:** lọc "Tên hoặc mã", Ngày tạo, Trạng thái; nút Thêm mới, Xuất dữ liệu; cột ID, Tên, Người tạo, Ngày tạo, Trạng thái; 16 nguồn.
- **Mẫu in:** tab Thiết kế mẫu in, Lịch sử mẫu in; nút Từ khóa; ô Cửa hàng, loại phiếu (44 loại, có Phiếu gửi hàng A4 | A5, Phiếu gửi hàng K80, 4 phiếu gửi 1 trang A4, Phiếu trả hàng, In nhãn đơn hàng), Mẫu in, Số bản in 1 đến 5, Hiển thị thêm thông tin; ô soạn có thanh định dạng; Bản xem trước; nút Quay về dùng mẫu in mặc định, Lưu. Khớp plan việc 5.

## Phí ship báo khách, Mẫu in, xem lại 25/12/2026 (chỉ xem, không lưu)

**Form Thêm mới phí ship báo khách** (popup):
- Đầu form: Tên cài đặt*, Độ ưu tiên*, Trạng thái* (mặc định Hoạt động).
- Khối Điều kiện: Ngày bắt đầu* (điền sẵn hôm nay), Ngày kết thúc, Kênh bán (Admin, Website, Vpage; chọn nhiều); bốn công tắc: Giá trị đơn hàng, Số lượng sản phẩm, Khối lượng đơn hàng (mỗi cái ô Từ, Đến), Địa chỉ nhận hàng (Địa chỉ 2 cấp hoặc 3 cấp; Tỉnh/Thành phố, Quận/huyện).
- Khối Phí ship báo khách*: Lấy theo bảng giá hãng vận chuyển, Miễn phí vận chuyển, Phí cố định, Liên hệ sau; kèm ô số tiền.
- Khối Hãng vận chuyển: Chọn HVC. Không chọn thì hiện bảng giá mọi hãng; đơn tự động từ Vpage, API lấy hãng theo thứ tự từ trên xuống.
- Đơn lấy một mức phí thỏa tất cả điều kiện, theo độ ưu tiên. Nhanh không nói số 1 hay số 30 đứng trước.

**Mẫu in:** hai tab Thiết kế mẫu in, Lịch sử mẫu in. Từ khóa có dạng `{__TEN_KHACH__}`, chèn từ hộp "Danh sách từ khóa" chia nhóm, mỗi dòng có nút Chọn. Thanh soạn có nút xem mã nguồn. Bản xem trước dùng dữ liệu mẫu của Nhanh. Phiếu gửi hàng A4 | A5 có thêm ô Hãng vận chuyển; Phiếu gửi hàng có khoảng 140 từ khóa. Các loại phiếu của đơn: Phiếu gửi hàng A4 | A5, Phiếu gửi hàng K80, 4 phiếu gửi 1 trang A4, Phiếu trả hàng, In nhãn đơn hàng.
