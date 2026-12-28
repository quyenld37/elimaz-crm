# Tiến độ Sản phẩm, Kho hàng, Khách hàng

Luật đánh trạng thái: `luat-chung-3-module.md`. `⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng`. Chỉ đánh ✅ khi đã kiểm và có bằng chứng.

**Bảng tổng 12 module nằm ở một chỗ duy nhất: `docs/plan/trang-thai.md`, mục "Đang ở đâu".** Tệp này chỉ giữ từng task và bằng chứng.

## Sản phẩm

Plan: `san-pham-man-hinh.md`, `san-pham-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Danh sách, bộ lọc, phân trang | Sonnet | ✅ Đã pass | 24/12 | Commit `1e3490e5`; tsc, eslint sạch; vitest 221 test đạt; điều phối tự xem 1512, 768, 375 |
| Màn 2 | Thêm, sửa sản phẩm | Sonnet | ✅ Đã pass | 24/12 | Commit `662d1659`; tsc, eslint sạch; vitest 239 test đạt; điều phối tự xem 1512, 768, 375 |
| Màn 3 | Chi tiết sản phẩm | Sonnet | ✅ Đã pass | 24/12 | Commit `0343bb76`; tsc, eslint sạch; vitest 250 test đạt; điều phối tự xem 1512, 375 và đối chiếu Nhanh |
| Màn 8 | Danh mục | Sonnet | ✅ Đã pass | 24/12 | Commit `6fbe1a58`, `35696725`; tsc, eslint sạch; vitest 257 test đạt; điều phối tự xem 1512, 1000, 375 |
| Màn 9 | Thuộc tính | Sonnet | ✅ Đã pass | 24/12 | Commit `afa6fbf1`; tsc, eslint sạch; vitest 263 test đạt; điều phối tự xem 1512, 375 |
| Màn 7 | Xóa sản phẩm, Đã xóa | Sonnet | ✅ Đã pass | 25/12 | Commit `66d51aa1`; tsc, eslint sạch; vitest 265 test đạt; điều phối tự xem 1512, 375. Máy chủ chưa trả ảnh ở danh sách đã xóa: bổ sung khi nối API |
| Màn 4 | Menu Sản phẩm | Haiku | ✅ Đã pass | 25/12 | Commit `209ecc8c`; tsc, eslint sạch; vitest 266 test đạt; điều phối tự xem 1512, 768 |
| Màn 5 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Commit `5ef66ab0`; tsc, eslint sạch; vitest 884 test đạt; đủ 3 luồng ở 1512, 768, 375; điều phối bấm lại phần sửa ở 1512. Chờ chủ shop chốt giao diện |
| Sửa sau xem thử | Bốn điểm chủ shop duyệt: trùng màu khác dấu, Enter ở ô chọn màu, hỏi khi bấm Back, thuộc tính ở tab Thông tin | Sonnet | ✅ Đã pass | 25/12 | Màn hình: commit `5d6c29d1`, `a26b5ed9`; tsc, eslint sạch; vitest đạt; điều phối tự xem 1512, 375. Máy chủ: pull request 27, CI xanh, đã gộp |
| SP-1 | Bốn trạng thái bán | Opus | ✅ Đã pass | 25/12 | Pull request 23: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| SP-2 | Quyền xem giá nhập, giá vốn | Opus | ✅ Đã pass | 25/12 | Pull request 34: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| SP-3 | Danh sách kèm màu, size, tồn | Sonnet | ✅ Đã pass | 25/12 | Pull request 47: CI xanh đủ 8 phần test; đã gộp. Reviewer ĐẠT tại `9df11d2f`; phần tăng tốc sửa sau đó chưa soát lại |
| SP-4 | Sửa, xóa thuộc tính | Sonnet | ✅ Đã pass | 24/12 | Pull request 20: reviewer ĐẠT, CI xanh; đã gộp |
| SP-5 | Số sản phẩm theo danh mục | Sonnet | ✅ Đã pass | 24/12 | Pull request 17: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| Màn 6 | Nối API thật | Sonnet | ✅ Đã pass | 25/12 | Pull request 104: CI xanh, đã gộp; vitest 1.041 test đạt; điều phối tự bấm thêm, sửa, xóa, XNK trên dữ liệu giả ở 1512, xem danh sách 768, 375. Chưa chạy với máy chủ thật; ảnh tab Đã xóa làm ở pull request máy chủ riêng |
| Lỗi nhỏ | Ảnh tab Đã xóa; giá dòng mới, xuống dòng tên dài, chữ tìm kiếm | Opus | ✅ Đã pass | 27/12 | Pull request 116 (reviewer ĐẠT), 147: CI xanh, đã gộp |
| Màu, Size | Tạo sẵn thuộc tính Màu sắc, Kích thước: thiếu hai mục này thì máy chủ thật không thêm được sản phẩm | Opus | ✅ Đã pass | 27/12 | Pull request 163: reviewer ĐẠT tại `d03b4507`, CI xanh đủ 8 phần test; đã gộp; lên máy chủ 27/12, bản `df93b03e` |
| Nghiệm thu | Thêm, sửa, xóa, khôi phục `[TEST]` trên máy chủ thật | Opus | ✅ Đã pass phần đã thử | 27/12 | `docs/plan/bang-chung/san-pham/README.md`: đạt, kể cả tải ảnh, tồn đầu, mất mạng; tìm ra hai lỗi ở form, đã sửa, thử lại trên CRM thật đạt 28/12; đối chiếu nốt với plan 28/12: đạt; một lỗi lưu sản phẩm con cùng ảnh đã sửa (PR 224), thử lại trên CRM thật đạt; còn chưa thử đăng nhập vai trò nhân viên, điện thoại thật |
| SP-6 | Điều kiện hiện lên website | Opus | ✅ Đã pass | 28/12 | Pull request 274: reviewer ĐẠT, CI xanh, đã gộp; lên máy chủ 29/12, bản `d0878cac5` |
| Màn 13 | Tab Website của sản phẩm | Opus | ✅ Đã pass, chủ shop chốt màn | 28/12 | Pull request 274; tsc, eslint sạch; vitest 313 test đạt; điều phối tự xem 1512, 375 bằng dữ liệu giả: bài 10 ảnh, khối trống, thiếu ảnh, hiện, ẩn, người khác vừa sửa. Thử trên CRM thật 29/12: đạt. Website chưa vẽ bài viết chi tiết, đã chuyển phiên web |

## Kho hàng

Plan: `kho-hang-man-hinh.md`, `kho-hang-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Danh sách phiếu | Sonnet | ✅ Đã pass | 25/12 | Commit `2ffa1427`; tsc, eslint sạch; vitest 348 test đạt; điều phối tự xem 1512, 375 |
| Màn 2 | Nhập kho | Sonnet | ✅ Đã pass | 25/12 | Commit `53e6c2bc`; tsc, eslint sạch; vitest 361 test đạt; điều phối tự nhập thử một phiếu ở 1512, xem 375 |
| Màn 3 | Xuất kho | Sonnet | ✅ Đã pass | 25/12 | Commit `47479e86`; tsc, eslint sạch; vitest 363 test đạt; điều phối tự thử xuất quá số còn ở 1512 |
| Màn 4 | Xem một phiếu | Sonnet | ✅ Đã pass | 25/12 | Commit `e020cafc`; tsc, eslint sạch; vitest 363 test đạt; điều phối tự xem phiếu 60 dòng ở 1512, 375 |
| Màn 4b | Sửa, xóa phiếu | Sonnet | ✅ Đã pass | 25/12 | Commit `d281eec5`; tsc, eslint sạch; vitest 378 test đạt; điều phối tự thử sửa, xóa phiếu ở 1512, xem 375 |
| Màn 8 | Kiểm kho | Sonnet | ✅ Đã pass | 25/12 | Commit `e5add566`, `38f17774`; tsc, eslint sạch; vitest 382 test đạt; điều phối tự quét, gõ số, bù trừ ở 1512, xem phiếu 200 mã ở 375 |
| Màn 9 | Sản phẩm xuất nhập kho | Sonnet | ✅ Đã pass | 25/12 | Commit `8ca253e9`; tsc, eslint sạch; vitest 383 test đạt; điều phối tự xem 1512, 375, ca thiếu quyền giá, đường vào từ Sản phẩm |
| Màn 5 | Menu Kho hàng | Haiku | ✅ Đã pass | 25/12 | Commit `d1e70314`; tsc, eslint sạch; vitest 383 test đạt; điều phối tự xem 1512, đường cũ chuyển về Xuất nhập kho |
| Màn 6 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | `593ab0e7`, `0b440e5d`; 941 test màn hình đạt; đi 6 luồng ở 1512, 768, 375, còn vài ca nhỏ chưa thử; chủ shop đã chốt giao diện 25/12 |
| KHO-1 | Loại phiếu, dòng phiếu, quyền ghi sổ | Sonnet | ✅ Đã pass | 25/12 | PR 44 đã gộp, reviewer ĐẠT, CI xanh |
| KHO-2 | Giá vốn bình quân | Opus | ✅ Đã pass | 25/12 | Pull request 52: reviewer ĐẠT, CI xanh; đã gộp. Lệnh `crm recompute-variant-costs` chưa chạy tay |
| KHO-3 | Danh sách gộp mọi phiếu | Opus | ✅ Đã pass | 25/12 | Pull request 56: reviewer ĐẠT, CI xanh; đã gộp |
| KHO-4 | Lịch sử từng lần nhập xuất | Sonnet | ✅ Đã pass | 25/12 | Pull request 75: reviewer ĐẠT, CI xanh; đã gộp |
| KHO-5 | Sửa, xóa phiếu đã ghi sổ | Opus | ✅ Đã pass | 25/12 | Pull request 77: reviewer ĐẠT, CI xanh; đã gộp |
| KHO-6 | Nhiều phiếu kiểm cùng mở | Opus | ✅ Đã pass | 25/12 | Pull request 24: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| Màn 7 | Nối API thật | Sonnet | ✅ Đã pass | 25/12 | PR 110, CI xanh, đã gộp; vitest 1.101 test đạt; bấm thử trên dữ liệu giả, chưa chạy với máy chủ thật |
| Nghiệm thu | Mọi luồng Kho trên máy chủ thật với hàng giả, và xem trang thật | Opus | ✅ Đã pass | 28/12 | 46/46 bước trình duyệt trên `main` 28/12 (lượt GitHub 52338372186): phiếu, kiểm kho, bù trừ, 14 nhóm quyền, giấu giá nhập với Kiểm soát viên, iPhone và Android giả lập. Trang thật, mẫu TEST-NV2812: nhập, sửa, xóa NK-000043; xuất quá số bị chặn, xuất XK-000044; quét và bù trừ KK-000005; tồn về đúng 20 và 9. Lỗi tìm thấy đã sửa ở pull request 160, 170. Chưa kiểm: máy quét và điện thoại cầm tay thật |

## Khách hàng

Plan: `khach-hang-man-hinh.md`, `khach-hang-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Danh sách, tab, bộ lọc | Sonnet | ✅ Đã pass | 25/12 | Commit `930de280`; tsc, eslint sạch; vitest 210 test đạt; điều phối tự xem 1512, 375. Ổ khóa trong nút Cột chờ nhánh Sản phẩm vào main |
| Màn 2 | Xem một khách | Sonnet | ✅ Đã pass | 25/12 | Commit `8cf180c5`; tsc, eslint sạch; vitest 210 test đạt; điều phối tự xem 1512, 375 |
| Màn 3 | Thêm, sửa khách | Sonnet | ✅ Đã pass | 25/12 | Commit `11bfd7ba`; test đỏ trước 7/7 rồi xanh; tsc, eslint sạch; vitest 217 test đạt; điều phối tự xem 1512, 375 |
| Màn 4 | Tạo đơn cho khách | Sonnet | ✅ Đã pass | 25/12 | Commit `91482012` và một commit sửa địa chỉ; tsc, eslint sạch; vitest 224 test đạt; điều phối tự xem 1512, 375 xem ảnh agent |
| Màn 11 | Xóa khách, Đã xóa | Sonnet | ✅ Đã pass | 25/12 | Commit `6cadb6c3`; tsc, eslint sạch; vitest 224 test đạt; điều phối tự bấm xóa, khôi phục ở 1512, xem ảnh 375 |
| Màn 5 | Menu Khách hàng | Haiku | ✅ Đã pass | 25/12 | Commit `5711314b`; tsc, eslint sạch; vitest 235 test đạt; điều phối tự xem 1512 |
| Màn 6 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Commit `630e046f`; ba luồng đạt ở 1512, 768, 375; tsc, eslint sạch; vitest 235 test đạt; chờ chủ shop chốt giao diện |
| KH-1 | Ngày mua đầu, cuối, chu kỳ | Sonnet | ✅ Đã pass | 25/12 | Pull request 28: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| KH-2 | Tab lọc như Nhanh, thêm cột | Sonnet | ✅ Đã pass | 25/12 | Pull request 42: reviewer ĐẠT, CI xanh đủ 8 phần test, tìm tên phổ biến dưới 300 ms; đã gộp |
| KH-3 | Lịch sử mua theo từng món | Sonnet | ✅ Đã pass | 25/12 | Pull request 37: reviewer ĐẠT, CI xanh đủ 8 phần test; đã gộp |
| Màn 7 | Nối API thật | Sonnet | ✅ Đã pass | 25/12 | PR 73, gộp khi CI xanh; vitest 958 test đạt; đối chiếu API bằng cách đọc mã, chưa chạy với máy chủ thật |
