# Tiến độ các module còn lại

Tiến độ Sản phẩm, Kho hàng, Khách hàng: `tien-do-3-module.md`. Luật đánh trạng thái: `luat-chung-3-module.md`.
`⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng` · `🔒 Khóa`. Chỉ phiên điều phối sửa tệp này; chỉ đánh ✅ khi có ngày và bằng chứng.

## Tổng

| Module | Màn hình đã pass | Chủ shop chốt giao diện | Máy chủ đã pass | Nối API |
|---|---|---|---|---|
| Đơn hàng | 6/6 | Phần A chốt 23/12; còn lại ⬜ | 5/13 | 0/2 |
| Tổng quan | 4/4 | ✅ Chốt 25/12 | 3/4 | 🔄 Đang làm |
| Báo cáo | 6/6 | ✅ Đã pass, chờ chủ shop chốt | 2/5 | ⬜ Chưa |
| Phân quyền | 0/7 | ⬜ Chưa | 0/8 | ⬜ Chưa |
| Cài đặt | 1/6 | ⬜ Chưa | 0/3 | ⬜ Chưa |
| Khuyến mãi | 0/4 | ⬜ Chưa | 0/3 | ⬜ Chưa |
| **Cả sáu** | **17/33** | | **10/36** | |

| Module chưa có plan chi tiết | Việc đã pass |
|---|---|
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
| Màn 1 | Khung trang, bảng Kênh bán | Sonnet | ✅ Đã pass | 25/12 | Commit `7fa3fe23`; tsc, eslint sạch; vitest 153 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 2 | Biểu đồ doanh thu | Sonnet | ✅ Đã pass | 25/12 | Commit `7a10717c`; tsc, eslint sạch; vitest 155 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 3 | Khối Đơn hàng, Đơn mới, Bán chạy, Tồn kho | Sonnet | ✅ Đã pass | 25/12 | Commit `ea913901`; tsc, eslint sạch; vitest 247 test đạt; số bấm vào bằng số đơn trong danh sách; điều phối xem ảnh 1512, 375 |
| Màn 4 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Commit `9eacbbcf`; tsc, eslint sạch; vitest 247 test đạt; tự bấm ở 1512, 768, 375, sửa 4 lỗi. Còn: bảng Kênh bán cuộn ngang ở 1512 khi doanh thu một kỳ rất lớn (48 tỷ thì tràn, 9,9 tỷ còn vừa) hoặc bật thêm cột SL SP trung bình |
| TQ-1 | Số theo kênh, theo ngày | Opus | ✅ Đã pass | 25/12 | Pull request 41: reviewer ĐẠT, CI xanh; đã gộp |
| TQ-2 | Đếm và lọc đơn theo nhóm trạng thái | Sonnet | ✅ Đã pass | 25/12 | Pull request 43: reviewer ĐẠT, CI xanh; đã gộp |
| TQ-3 | Tổng tồn, giá trị tồn | Opus | ✅ Đã pass | 25/12 | Pull request 45: reviewer ĐẠT, CI xanh; đã gộp |
| Màn 5 | Nối API thật | Sonnet | 🔄 Đang làm | 25/12 | Pull request 64: đã nối Kênh bán, biểu đồ, Đơn hàng, Đơn mới, Tồn kho. Còn Lợi nhuận (TQ-4), Bán chạy (BC-3), đối số thật |
| TQ-4 | Lợi nhuận theo kênh | Opus | ⬜ Chưa |  | Chủ shop 25/12: phải hiện Lợi nhuận, %DT. Chờ KHO-2 gộp |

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
| BC-1 | Lưu giá vốn lúc giao xong | Opus | 🔄 Đang làm | 25/12 | Pull request 71: reviewer ĐẠT, chờ CI |
| BC-2 | Doanh thu theo ngày, tháng | Opus | ⬜ Chưa |  |  |
| BC-3 | Bán chạy | Opus | ⬜ Chưa |  |  |
| BC-4 | Trạng thái; Kênh bán và nguồn | Opus | ✅ Đã pass | 25/12 | Pull request 60: reviewer ĐẠT, CI xanh; đã gộp. Chưa đo kỳ 366 ngày |
| BC-5 | Tồn kho: tìm theo tên, giá trị | Sonnet | ✅ Đã pass | 25/12 | Pull request 63: reviewer ĐẠT, CI xanh; gộp cùng dòng này. Chưa đo tốc độ tìm theo tên |
| Màn 7 | Nối API thật | Sonnet | ⬜ Chưa |  |  |
| Việc 8, 9, 10 | Xuất Excel, In; báo cáo khác |  | 🔒 Khóa |  |  |

## Khuyến mãi

Plan: `khuyen-mai-man-hinh.md`, `khuyen-mai-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Danh sách coupon | Sonnet | ⬜ Chưa |  |  |
| Màn 2 | Thêm, sửa coupon | Sonnet | ⬜ Chưa |  |  |
| Màn 3 | Xem một coupon | Sonnet | ⬜ Chưa |  |  |
| Màn 4 | Menu, tự kiểm trọn luồng | Opus | ⬜ Chưa |  |  |
| KM-1 | Số lần sử dụng, tự nhập nhiều mã | Opus | ⬜ Chưa |  |  |
| KM-2 | Sửa, tắt, xóa một đợt | Opus | ⬜ Chưa |  |  |
| KM-3 | Danh sách gộp, trạng thái từng mã | Opus | ⬜ Chưa |  |  |
| Màn 5 | Nối API thật | Sonnet | ⬜ Chưa |  |  |
| Việc 6 | Chiến dịch giảm giá website |  | 🔒 Khóa |  |  |
| Việc 7 | Flash sale |  | 🔒 Khóa |  |  |
| Việc 8 | Quà sinh nhật |  | 🔒 Khóa |  |  |
| Việc 9 | Các màn máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Cài đặt

Plan: `cai-dat-man-hinh.md`, `cai-dat-may-chu.md`. Số việc theo plan module; việc 2 (Nhân viên, nhóm quyền) nằm ở Phân quyền.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Trang Cài đặt và menu | Sonnet | ✅ Đã pass | 25/12 | Commit `f5dc26c4`: tsc, eslint sạch; vitest 149 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 3 | Đơn hàng và vận chuyển, phí ship báo khách | Sonnet | 🔄 Đang làm | 25/12 | `feat/cai-dat-man-hinh-2512` |
| Màn 4 | Cài đặt chung | Sonnet | ⬜ Chưa |  |  |
| Màn 5 | Mẫu in | Opus | ⬜ Chưa |  |  |
| Màn 6 | Nguồn đơn hàng | Sonnet | ⬜ Chưa |  |  |
| Màn 7 | Tự kiểm trọn luồng | Opus | ⬜ Chưa |  |  |
| CD-1 | Thông tin shop | Sonnet | 🔄 Đang làm | 25/12 | `feat/cd-1-thong-tin-shop-2512` |
| CD-2 | Phí ship báo khách | Opus | ⬜ Chưa |  |  |
| CD-3 | Mẫu in và lịch sử | Opus | ⬜ Chưa |  |  |
| Màn 8 | Nối API thật | Sonnet | ⬜ Chưa |  |  |
| Việc 10 | Nhật ký thao tác, Việc nền lỗi |  | 🔒 Khóa |  |  |
| Việc 11 | Các mục máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Phân quyền

Plan: `phan-quyen-man-hinh.md`, `phan-quyen-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Thiếu quyền thì ẩn | Sonnet | 🔄 Đang làm | 25/12 | Nhánh `feat/phan-quyen-man-hinh-2512` |
| Màn 2 | Tab Nhân viên | Sonnet | ⬜ Chưa |  |  |
| Màn 3 | Tab Phân quyền nhóm | Sonnet | ⬜ Chưa |  |  |
| Màn 4 | Tab Phân quyền từng người | Sonnet | ⬜ Chưa |  |  |
| Màn 5 | Tab Phân quyền xem dữ liệu | Sonnet | ⬜ Chưa |  |  |
| Màn 6 | Đăng nhập, Sửa thông tin tài khoản | Sonnet | ⬜ Chưa |  |  |
| Màn 7 | Tự kiểm trọn luồng | Opus | ⬜ Chưa |  |  |
| PQ-1 | Tách khóa: Đơn hàng, Khách hàng, Báo cáo | Opus | 🔄 Đang làm | 25/12 | Nhánh `feat/pq-1-tach-khoa-ban-hang-2512` |
| PQ-2 | Tách khóa: Sản phẩm, Kho hàng, Cài đặt | Opus | ⬜ Chưa |  |  |
| PQ-3 | Mỗi người một nhóm, 14 nhóm mẫu | Opus | ⬜ Chưa |  |  |
| PQ-4 | API bảng tích, quyền riêng | Opus | ⬜ Chưa |  |  |
| PQ-5 | Giới hạn xem đơn | Opus | ⬜ Chưa |  |  |
| PQ-6 | Che SĐT | Opus | ⬜ Chưa |  |  |
| PQ-7 | Mật khẩu, phiên đăng nhập | Opus | ⬜ Chưa |  |  |
| PQ-8 | Tạo tài khoản, chuyển cách đăng nhập | Opus | ⬜ Chưa |  |  |
| Màn 8 | Nối API thật, chạy thử | Sonnet | ⬜ Chưa |  |  |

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
