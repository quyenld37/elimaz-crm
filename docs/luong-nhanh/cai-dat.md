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
