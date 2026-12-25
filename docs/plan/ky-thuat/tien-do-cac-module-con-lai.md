# Tiến độ các module còn lại

Tiến độ Sản phẩm, Kho hàng, Khách hàng: `tien-do-3-module.md`. Luật đánh trạng thái: `luat-chung-3-module.md`.
`⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng` · `🔒 Khóa`. Chỉ phiên điều phối sửa tệp này; chỉ đánh ✅ khi có ngày và bằng chứng.

## Tổng

| Module | Màn hình đã pass | Chủ shop chốt giao diện | Máy chủ đã pass | Nối API |
|---|---|---|---|---|
| Đơn hàng | 6/6 | Phần A chốt 23/12; còn lại ⬜ | 5/13 | 0/2 |
| Tổng quan | 0/4 | ⬜ Chưa | 0/3 | ⬜ Chưa |
| Báo cáo | 6/6 | ✅ Đã pass, chờ chủ shop chốt | 0/5 | ⬜ Chưa |
| **Cả ba** | **12/16** | | **5/21** | |

| Module chưa có plan chi tiết | Việc đã pass |
|---|---|
| Khuyến mãi | 0/5 |
| Cài đặt | 0/8 |
| Phân quyền | 0/8 |
| Hộp chat | 0/10 |
| CTV | 0/9 |

Live, Sổ kế toán, Tiền COD, Website, Kênh bán: `🔒 Khóa`, không chia task.

## Đơn hàng

Plan: `don-hang-man-hinh.md`, `don-hang-may-chu.md`. Các dòng dưới xếp theo thứ tự làm.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Menu Đơn hàng | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| Màn 2 | Danh sách, tên trạng thái, Copy đơn | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| Màn 3 | Hết hàng, lọc theo mã vận đơn và sản phẩm | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| Màn 4 | Hủy đơn, Xóa đơn, Lịch sử sửa xóa | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| Màn 5 | Phiếu trả hàng, đơn trả | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| Màn 6 | Lịch trình, hành trình giao hàng | Sonnet | ✅ Đã pass | 24/12 | Pull request 11, 18: tsc, eslint sạch; vitest đạt; chi tiết ở Nhật ký `trang-thai.md` |
| PR 1 | Bỏ duyệt giảm giá | Opus | ✅ Đã pass | 24/12 | Pull request 13: reviewer ĐẠT, CI xanh; đã gộp |
| PR 2 | Kiểu hủy, lý do hủy | Opus | ✅ Đã pass | 24/12 | Pull request 13: reviewer ĐẠT, CI xanh; đã gộp |
| PR 3 | Xóa đơn, Lịch sử sửa xóa | Opus | ✅ Đã pass | 24/12 | Pull request 13: reviewer ĐẠT, CI xanh; đã gộp |
| PR 4 | Danh sách đủ thông tin, đếm theo hãng | Opus | ✅ Đã pass | 24/12 | Pull request 13: reviewer ĐẠT, CI xanh; đã gộp |
| Nối API đợt 1 | Hủy, xóa, lịch sử xóa, danh sách | Sonnet | ⬜ Chưa |  |  |
| PR 5 | Phiếu trả ở mọi trạng thái | Opus | ✅ Đã pass | 25/12 | Pull request 40: reviewer ĐẠT, CI xanh; đã gộp |
| PR 7 | Sửa giá bán từng dòng | Opus | ⬜ Chưa |  |  |
| PR 8 | Điền địa chỉ mặc định | Sonnet | ⬜ Chưa |  |  |
| PR 10 | Cho bán âm ở đơn nhân viên lên | Opus | ⬜ Chưa |  |  |
| PR 9 | Mở lại đơn đã hủy | Opus | ⬜ Chưa |  |  |
| PR 6 | Đơn trả là đơn riêng, phí trả hàng | Opus | ⬜ Chưa |  |  |
| PR 12 | Danh sách phiếu trả đủ thông tin | Sonnet | ⬜ Chưa |  |  |
| PR 13 | Bốn việc nhỏ của form và danh sách | Sonnet | ⬜ Chưa |  |  |
| PR 11 | SPX: giá, dịch vụ, mã chia | Opus | ⛔ Dừng |  | Chờ gọi API SPX thật một lần |
| Nối API đợt 2 | Phần còn lại, chạy thử trọn luồng | Sonnet | ⬜ Chưa |  |  |

## Tổng quan

Plan: `tong-quan-man-hinh.md`, `tong-quan-may-chu.md`. Khối Bán chạy chờ thêm BC-3 của Báo cáo.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Khung trang, bảng Kênh bán | Sonnet | ⬜ Chưa |  |  |
| Màn 2 | Biểu đồ doanh thu | Sonnet | ⬜ Chưa |  |  |
| Màn 3 | Khối Đơn hàng, Đơn mới, Bán chạy, Tồn kho | Sonnet | ⬜ Chưa |  |  |
| Màn 4 | Tự kiểm trọn luồng | Opus | ⬜ Chưa |  |  |
| TQ-1 | Số theo kênh, theo ngày | Opus | ⬜ Chưa |  |  |
| TQ-2 | Đếm và lọc đơn theo nhóm trạng thái | Sonnet | ⬜ Chưa |  |  |
| TQ-3 | Tổng tồn, giá trị tồn | Opus | ⬜ Chưa |  |  |
| Màn 5 | Nối API thật | Sonnet | ⬜ Chưa |  |  |
| Lợi nhuận, %DT | Hai cột của bảng Kênh bán |  | 🔒 Khóa |  | Đối số trên Nhanh 25/12: không khớp báo cáo Doanh thu |

## Báo cáo

Plan: `bao-cao-man-hinh.md`, `bao-cao-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Trang danh sách, khung chung | Sonnet | ✅ Đã pass | 25/12 | `ee7257b8`: tsc, eslint sạch; xem 1512, 375 |
| Màn 2 | Doanh thu theo thời gian | Sonnet | ✅ Đã pass | 25/12 | `6fda0362`: tsc, eslint sạch; cộng tay 7 ngày, 30 ngày khớp dòng Tổng |
| Màn 3 | Trạng thái; Kênh bán và nguồn | Sonnet | ✅ Đã pass | 25/12 | `f2552b02`: tsc, eslint sạch; test so mọi ô với danh sách đơn mở ra |
| Màn 4 | Bán chạy | Sonnet | ✅ Đã pass | 25/12 | `dea9b706`: tsc, eslint sạch; Doanh thu = Tổng bán − Tổng trả − Chiết khấu ở mọi dòng |
| Màn 5 | Tồn kho theo sản phẩm | Sonnet | ✅ Đã pass | 25/12 | `90afd773`: tsc, eslint sạch; xem 1512, 375 |
| Màn 6 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | vitest 928/928; 1512, 768, 375; 1 ngày, 30 ngày, không số, lỗi, kỳ dài; thiếu 6 kiểu quyền; ảnh ở `bang-chung/bao-cao/` |
| BC-1 | Lưu giá vốn lúc giao xong | Opus | ⬜ Chưa |  |  |
| BC-2 | Doanh thu theo ngày, tháng | Opus | ⬜ Chưa |  |  |
| BC-3 | Bán chạy | Opus | ⬜ Chưa |  |  |
| BC-4 | Trạng thái; Kênh bán và nguồn | Opus | ⬜ Chưa |  |  |
| BC-5 | Tồn kho: tìm theo tên, giá trị | Sonnet | ⬜ Chưa |  |  |
| Màn 7 | Nối API thật | Sonnet | ⬜ Chưa |  |  |
| Việc 8, 9, 10 | Xuất Excel, In; báo cáo khác |  | 🔒 Khóa |  |  |

## Khuyến mãi

**Chưa có plan chi tiết.** Nội dung: `docs/plan/khuyen-mai.md`. Model ghi khi viết plan chi tiết.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Việc 1 | Danh sách coupon |  | ⬜ Chưa |  |  |
| Việc 2 | Thêm, sửa coupon |  | ⬜ Chưa |  |  |
| Việc 3 | Xem một coupon |  | ⬜ Chưa |  |  |
| Việc 4 | Menu, tự kiểm |  | ⬜ Chưa |  |  |
| Việc 5 | Nối API thật |  | ⬜ Chưa |  |  |
| Việc 6 | Chiến dịch giảm giá website |  | 🔒 Khóa |  |  |
| Việc 7 | Flash sale |  | 🔒 Khóa |  |  |
| Việc 8 | Quà sinh nhật |  | 🔒 Khóa |  |  |
| Việc 9 | Các màn máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Cài đặt

**Chưa có plan chi tiết.** Nội dung: `docs/plan/cai-dat.md`. Model ghi khi viết plan chi tiết.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Việc 1 | Trang Cài đặt và menu |  | ⬜ Chưa |  |  |
| Việc 2 | Nhân viên, nhóm quyền (phiên Phân quyền dựng) |  | ⬜ Chưa |  |  |
| Việc 3 | Đơn hàng và vận chuyển |  | ⬜ Chưa |  |  |
| Việc 4 | Cài đặt chung |  | ⬜ Chưa |  |  |
| Việc 5 | Mẫu in |  | ⬜ Chưa |  |  |
| Việc 6 | Nguồn đơn hàng |  | ⬜ Chưa |  |  |
| Việc 7 | Tự kiểm |  | ⬜ Chưa |  |  |
| Việc 8 | Nối API thật |  | ⬜ Chưa |  |  |
| Việc 10 | Nhật ký thao tác, Việc nền lỗi |  | 🔒 Khóa |  |  |
| Việc 11 | Các mục máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Phân quyền

**Chưa có plan chi tiết.** Nội dung: `docs/plan/phan-quyen.md`. Model ghi khi viết plan chi tiết.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Việc 1 | Thiếu quyền thì ẩn |  | ⬜ Chưa |  |  |
| Việc 2 | Tab Nhân viên |  | ⬜ Chưa |  |  |
| Việc 3 | Phân quyền nhóm |  | ⬜ Chưa |  |  |
| Việc 4 | Quyền riêng từng người |  | ⬜ Chưa |  |  |
| Việc 5 | Phân quyền xem dữ liệu |  | ⬜ Chưa |  |  |
| Việc 6 | Tự kiểm bằng 4 tài khoản |  | ⬜ Chưa |  |  |
| Việc 7 | Máy chủ (thiết kế trước khi code) |  | ⬜ Chưa |  |  |
| Việc 8 | Chạy thử trọn luồng |  | ⬜ Chưa |  |  |

## Hộp chat

**Chưa có plan chi tiết.** Nội dung: `docs/plan/hop-chat.md`. Model ghi khi viết plan chi tiết.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Việc 1 | Khung ba cột, danh sách |  | ⬜ Chưa |  |  |
| Việc 2 | Đọc, trả lời |  | ⬜ Chưa |  |  |
| Việc 3 | Tab Thông tin |  | ⬜ Chưa |  |  |
| Việc 4 | Tab Tạo đơn |  | ⬜ Chưa |  |  |
| Việc 5 | Bình luận |  | ⬜ Chưa |  |  |
| Việc 6 | Mẫu trả lời, nhãn |  | ⬜ Chưa |  |  |
| Việc 7 | Kênh kết nối |  | ⬜ Chưa |  |  |
| Việc 8 | Tự kiểm |  | ⬜ Chưa |  |  |
| Việc 9 | Nối API, mở gửi tin thật (chủ shop OK riêng) |  | ⬜ Chưa |  |  |
| Việc 9b | Gỡ luồng cũ (chủ shop OK danh sách xóa) |  | ⬜ Chưa |  |  |
| Việc 10 | Khách chưa trả lời |  | 🔒 Khóa |  |  |
| Việc 11 | Tự động |  | 🔒 Khóa |  |  |

## CTV

**Chưa có plan chi tiết.** Nội dung: `docs/plan/ctv.md`. Model ghi khi viết plan chi tiết.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Việc 1 | Danh sách, thêm CTV |  | ⬜ Chưa |  |  |
| Việc 2 | Hồ sơ CTV |  | ⬜ Chưa |  |  |
| Việc 3 | Thông tin nhận tiền |  | ⬜ Chưa |  |  |
| Việc 4 | Sổ hoa hồng, Cần xem |  | ⬜ Chưa |  |  |
| Việc 5 | Kỳ chi |  | ⬜ Chưa |  |  |
| Việc 6 | Cài đặt CTV |  | ⬜ Chưa |  |  |
| Việc 8 | Tự kiểm |  | ⬜ Chưa |  |  |
| Việc 10 | Test máy chủ 6 đường tiền (trước khi chạy kỳ thử) |  | ⬜ Chưa |  |  |
| Việc 9 | Nối API, chạy kỳ thử |  | ⬜ Chưa |  |  |
| Việc 7 | Báo cáo CTV |  | 🔒 Khóa |  |  |
