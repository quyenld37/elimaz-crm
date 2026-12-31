# Tiến độ các module còn lại

Tiến độ Sản phẩm, Kho hàng, Khách hàng: `tien-do-3-module.md`. Luật đánh trạng thái: `luat-chung-3-module.md`.
`⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng` · `🔒 Khóa`. Chỉ đánh ✅ khi có ngày và bằng chứng.

**Bảng tổng 13 module nằm ở một chỗ duy nhất: `docs/plan/trang-thai.md`, mục "Đang ở đâu".** Tệp này chỉ giữ từng task và bằng chứng.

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
| Nối API đợt 1 | Hủy, xóa, lịch sử xóa, danh sách | Opus | ✅ Đã pass | 26/12 | Pull request 151: CI xanh; đã gộp |
| PR 5 | Phiếu trả ở mọi trạng thái | Opus | ✅ Đã pass | 25/12 | Pull request 40: reviewer ĐẠT, CI xanh; đã gộp |
| PR 7 | Sửa giá bán từng dòng | Opus | ✅ Đã pass | 25/12 | Pull request 82: reviewer ĐẠT, CI xanh; đã gộp. Tự gửi hàng có giữ đơn gõ giá thấp không: chủ shop để sau (26/12), nhắc lại trước khi bật tự gửi cho đơn nhân viên lên |
| PR 8 | Điền địa chỉ mặc định | Opus | ✅ Đã pass | 25/12 | Pull request 84: reviewer ĐẠT, CI xanh; đã gộp |
| PR 10 | Cho bán âm ở đơn nhân viên lên | Opus | ✅ Đã pass | 25/12 | Pull request 103: reviewer ĐẠT, CI xanh; đã gộp. Luật và ca: `docs/yeu-cau/ban-am.md` |
| PR 9 | Mở lại đơn đã hủy | Opus | ✅ Đã pass | 27/12 | Pull request 154: reviewer ĐẠT, CI xanh; đã gộp. ADR-51 |
| PR 6 | Đơn trả là đơn riêng, phí trả hàng | Opus | ✅ Đã pass | 27/12 | Pull request 157: reviewer ĐẠT, CI xanh; đã gộp. ADR-52 |
| PR 12 | Danh sách phiếu trả đủ thông tin | Opus | ✅ Đã pass | 27/12 | Pull request 175: reviewer ĐẠT, CI xanh; đã gộp |
| PR 13 | Bốn việc nhỏ của form và danh sách | Opus | ✅ Đã pass | 27/12 | Pull request 156: reviewer ĐẠT, CI xanh; đã gộp |
| PR 11 | SPX: giá, dịch vụ, mã chia | Opus | ✅ Đã pass | 28/12 | PR #221, reviewer ĐẠT, CI đầy đủ xanh ([lượt 52159109845](https://github.com/quyenld37/elimaz-crm/actions/runs/52159109845)); đã lên máy chủ. Đã gửi, xem mã chia trên phiếu, hủy với SPX bản thử |
| Nối API đợt 2 | Phần còn lại, chạy thử trọn luồng | Opus | ✅ Đã pass | 27/12 | Pull request 189 đã gộp, CI xanh; **chủ shop chốt giao diện 27/12**. tsc, eslint sạch; vitest 1369 test đạt. **Chạy trọn luồng với máy chủ thật trên GitHub 27/12, 25/25 bước đạt** (dữ liệu và hãng giả, có iPhone, Android): gửi hãng, hãng hủy, gửi lại lần hai, giao xong, trả hàng, hoàn tiền, ngắt mạng lúc bấm Xóa. Tìm ra và sửa hai lỗi: #185, #187. Chưa chạy với SPX thật |
| Nghiệm thu | Bấm thử trên máy chủ thật | Opus | ✅ Đã pass | 28/12 | Đạt các luồng thêm, sửa, hủy, mở lại, in, trả hàng, xóa; sửa 3 lỗi màn hình. **Chưa thử được gửi hãng** (địa giới chưa ghép mã hãng). Chi tiết: `../bang-chung/don-hang/README.md` |
| Màn 7 | Yêu cầu về đơn hàng | Sonnet | ✅ Đã pass, chủ shop chốt | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/275, https://github.com/quyenld37/elimaz-crm/pull/322. Trang thật: Hỏi, Đổi, Hủy gửi từ web, xử lý ở CRM đủ các bước; khách đọc được trả lời, không thấy ghi chú nội bộ. Ảnh khách gửi hiện và mở được. Web chỉ cho gửi Đổi, không có Trả nên chưa thử loại Trả |
| Màn 8 | Đặt cọc, Chuyển khoản ở form đơn | Opus | ✅ Đã pass, chủ shop chốt | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/287. Trang thật: trả trước quá tổng đơn bị chặn, bấm Lưu hai lần ra một đơn, thu hộ gửi hãng đúng số còn lại, hủy đơn có cọc thì vào Cần hoàn khách |
| Màn 9 | Cần gọi lại | Sonnet | ✅ Đã pass, chủ shop chốt | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/289, https://github.com/quyenld37/elimaz-crm/pull/322. Trang thật: đủ 5 kết quả, giao việc, lọc; đổi địa chỉ hãng tự giao ghi được kết quả. Chưa thử lệnh giao lại qua SPX |
| Màn 10 | Chuyển chậm | Sonnet | ✅ Đã pass, chủ shop chốt | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/289. Trang thật: hạ ngưỡng tạm, lượt quét 16:14 đưa đúng 2 đơn vào, lọc, mở đơn đạt; đã trả ngưỡng 48 giờ |
| PR 14 | Quyền cho các màn mở khóa 28/12, cả 3 module | Opus | ✅ Đã pass | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/272 đã gộp, CI xanh: reviewer ĐẠT |
| PR 15 | Đặt cọc, chuyển khoản lưu cùng đơn | Opus | ✅ Đã pass | 29/12 | https://github.com/quyenld37/elimaz-crm/pull/287 đã gộp, CI xanh: reviewer ĐẠT cả nhánh; trang thật đạt |
| Nghiệm thu đợt 28/12 | Bốn màn trên máy chủ thật | Opus | 🟡 Đạt, còn thử quyền CSKH | 29/12 | Bản `b30299caf`, `657b03781`. Hai lỗi tìm ra đã sửa ở https://github.com/quyenld37/elimaz-crm/pull/322 |

## Tổng quan

Plan: `tong-quan-man-hinh.md`, `tong-quan-may-chu.md`. Khối Bán chạy dùng BC-3 của Báo cáo.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Khung trang, bảng Kênh bán | Sonnet | ✅ Đã pass | 25/12 | Commit `7fa3fe23`; tsc, eslint sạch; vitest 153 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 2 | Biểu đồ doanh thu | Sonnet | ✅ Đã pass | 25/12 | Commit `7a10717c`; tsc, eslint sạch; vitest 155 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 3 | Khối Đơn hàng, Đơn mới, Bán chạy, Tồn kho | Sonnet | ✅ Đã pass | 25/12 | Commit `ea913901`; tsc, eslint sạch; vitest 247 test đạt; số bấm vào bằng số đơn trong danh sách; điều phối xem ảnh 1512, 375 |
| Màn 4 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Commit `9eacbbcf`; tsc, eslint sạch; vitest 247 test đạt; tự bấm ở 1512, 768, 375, sửa 4 lỗi. Còn: bảng Kênh bán cuộn ngang ở 1512 khi doanh thu một kỳ rất lớn (48 tỷ thì tràn, 9,9 tỷ còn vừa) hoặc bật thêm cột SL SP trung bình |
| TQ-1 | Số theo kênh, theo ngày | Opus | ✅ Đã pass | 25/12 | Pull request 41: reviewer ĐẠT, CI xanh; đã gộp |
| TQ-2 | Đếm và lọc đơn theo nhóm trạng thái | Sonnet | ✅ Đã pass | 25/12 | Pull request 43: reviewer ĐẠT, CI xanh; đã gộp |
| TQ-3 | Tổng tồn, giá trị tồn | Opus | ✅ Đã pass | 25/12 | Pull request 45: reviewer ĐẠT, CI xanh; đã gộp |
| Màn 5 | Nối API thật | Sonnet | ✅ Xong | 26/12 | Pull request 64, 130 đã gộp: đủ 6 khối đọc API thật, tự bấm Bán chạy ở 1512, 768, 375 bằng dữ liệu giả. Máy chủ dev 28/12: Doanh thu, số đơn, Lợi nhuận, 4 nhóm trạng thái, Bán chạy, Tồn kho khớp số cộng tay từ danh sách đơn và báo cáo; mọi lựa chọn kỳ, bấm số, bấm ngày, bấm mã đạt; 375 không tràn. Sửa một lỗi: Đơn mới hiện đơn khách trả như đơn bán. Bản sửa đã lên máy chủ 28/12, thử lại đạt. Dữ liệu chủ yếu là đơn thử. Chưa kiểm: điện thoại thật, Safari trên máy thật |
| TQ-4 | Lợi nhuận theo kênh | Opus | ✅ Xong | 25/12 | Pull request 69 đã gộp, reviewer ĐẠT, CI xanh (`TestOverview_Cost`, `TestReportsAPI_OverviewProfit`) |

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
| BC-1 | Lưu giá vốn lúc giao xong | Opus | ✅ Đã pass | 25/12 | Pull request 71: reviewer ĐẠT, CI xanh; đã gộp |
| BC-2 | Doanh thu theo ngày, tháng | Opus | ✅ Đã pass | 25/12 | Pull request 107: reviewer ĐẠT, CI xanh; đã gộp. Đổi hàng theo Nhanh: pull request 132. Phí trả hàng: pull request 176 đã gộp 27/12, reviewer ĐẠT; lên máy chủ dev 27/12 (`df93b03e0`), hai phiếu trả thử có phí khớp số tính tay. Đo tốc độ 27/12 (`TestSalesReportsPerf`, lần chậm nhất, kỳ 366 ngày): 100 đơn mỗi ngày 1,3 giây; 685 đơn mỗi ngày 16,5 giây |
| BC-3 | Bán chạy | Opus | ✅ Xong | 26/12 | Pull request 130 đã gộp, CI xanh (`TestSellers_SumEqualsRevenue`, `TestSellersAPI_CostHidden`); reviewer ĐẠT ở `ba7a7a195`, trước lần sửa luật SQL cuối. Kỳ 366 ngày: 0,9 giây (100 đơn mỗi ngày), 10,8 giây (685 đơn mỗi ngày) |
| BC-4 | Trạng thái; Kênh bán và nguồn | Opus | ✅ Đã pass | 25/12 | Pull request 60: reviewer ĐẠT, CI xanh; đã gộp. Kỳ 366 ngày: 0,2 giây (100 đơn mỗi ngày), 2,7 giây (685 đơn mỗi ngày) |
| BC-5 | Tồn kho: tìm theo tên, giá trị | Sonnet | ✅ Đã pass | 25/12 | Pull request 63: reviewer ĐẠT, CI xanh; gộp cùng dòng này. Chưa đo tốc độ tìm theo tên |
| Màn 7 | Nối API thật | Sonnet | ✅ Đã pass | 26/12 | Pull request 152 đã gộp, CI xanh: 5 màn gọi API thật, mỗi báo cáo mở theo khóa quyền riêng; tsc, eslint sạch, vitest 316 test đạt; tự xem 1512, 375 bằng dữ liệu giả. Máy chủ dev 27/12 (`037d2f5e`): 51 đơn có sẵn, đối 5 báo cáo với database, khớp; bấm số ra đúng 7 và 27 đơn; kỳ 1 năm dưới 0,2 giây (mới 51 đơn). Chưa kiểm: Lợi nhuận (đơn cũ chưa có giá vốn), so một tháng với Nhanh, từng vai trò, tốc độ khi nhiều đơn |
| Việc 8, 9, 10 | Xuất Excel, In; báo cáo khác |  | 🔒 Khóa |  |  |

Nghiệm thu trên máy chủ dev 27/12 (bản `df93b03e0`, chủ shop giao tự nghiệm thu): bấm đủ 6 màn, đạt.

- Trạng thái, Kênh bán: 275 ô số mở ra danh sách đơn đúng số đơn và đúng tiền. Bán chạy, Tồn kho: 78 phép so khớp. Tổng quan: 95 phép so khớp ở 8 kỳ.
- Lỗi 500, 403, 429, mất mạng, tính chạy nền thật, đường dẫn sai tham số, 375 và 768px, tài khoản Chủ và 4 vai trò: đạt.
- Lỗi tìm ra và đã sửa: mất mạng khi xem lại báo "chưa rõ đã lưu chưa" (`readErrorMessage`, sửa cho mọi khối "Chưa tải được…", pull request 202). Đã lên máy chủ dev 28/12, thử lại trên trang thật: đạt.
- Chạy lại 28/12 trên bản `401e338f6` (có giới hạn xem đơn của PQ-5): Trạng thái 195 ô, Kênh bán 81 ô, Bán chạy và Tồn kho 78, Tổng quan 96 phép so, lệch 0; 4 vai trò sai 0; mở đủ 6 màn trên trang thật.
- Nhóm CSKH bật "chỉ thấy đơn mình tạo": danh sách từ 67 còn 0 đơn, bốn báo cáo giữ nguyên số cả shop, đúng plan phân quyền. Đã trả cài đặt.
- 28/12, bản `cec48dc5`, chạy trên bản sao dữ liệu tách mạng (đã xóa):
  - Hai kho: kho 1 cộng kho 2 bằng tất cả ở cả 6 màn; 144 phép so với SQL, lệch 0. Nhân viên chỉ được kho 1 hỏi tồn kho 2 bị 403; bốn báo cáo đơn giới hạn theo Page, không theo kho.
  - Điện thoại: 6 màn trên WebKit giả lập iPhone 15 và iPhone SE, không tràn ngang, không lỗi. Chưa thử máy thật.
  - Tháng 11 so với Nhanh, khớp từng đồng: Trạng thái (Tổng của tháng), Doanh thu 30/30 ngày (Đơn thành công, Chiết khấu, Doanh thu), Bán chạy 139/139 mã (số lượng, Tổng bán, Doanh thu). Chưa so Giá vốn, Lợi nhuận.
  - Khác Nhanh, chủ shop chọn sửa theo Nhanh (28/12, PR #245, ✅ đạt trên máy chủ dev bản `7307331d`: API và màn hình khớp số tính riêng bằng SQL, cả hai kênh và từng ngày của tháng 12): cột Doanh thu ở Kênh bán (Nhanh trừ phiếu khách trả) và cột Đơn đặt ở Doanh thu (đang ẩn). Cách Nhanh tính: `../../luong-nhanh/tong-quan-bao-cao.md`.
- 28/12 đêm, trang thật, 11 đơn thử đủ ca (giao xong, hủy, đang chuyển, giao thất bại, mới, đang hoàn; khách trả chưa nhận, đã nhận, có phí, đã hủy phiếu; đổi hàng): Kênh bán, Doanh thu, Bán chạy khớp số tính tay từng đồng. Trạng thái, Tồn kho, Tổng quan xem trên màn hình, đúng.
  - Lỗi tìm ra: khách trả hàng rồi đơn bị đảo sang đang hoàn thì Kênh bán và cột Đơn đặt trừ đơn đó hai lần. ✅ Đã sửa (PR 280), 29/12 đối lại trên trang thật bản `d0878cac5`, đơn thử DH89862259: tiền phiếu bị trừ 1.070.000 về 770.000; tiền còn lại ở Kênh bán, Đơn thành công và cột Đơn đặt bằng đúng số trước khi đảo.
  - Lỗi ngoài Báo cáo: cùng ca đó, kho cộng món đã về thêm một lần (tồn 24 thành 25). ✅ Đã sửa (PR 288): đơn có phiếu khách trả hay đổi hàng chưa hủy thì không đảo Thành công sang Đang chuyển hoàn. 29/12 thử qua API trên trang thật: phiếu chưa nhận, đã nhận, đổi hàng đều bị chặn `correction_blocked`, tồn không đổi; hủy phiếu rồi thì không còn chặn; đơn có phiếu đã hủy đảo được, kho nhận hàng hoàn, tồn cộng đúng một. Đường hãng tự báo hoàn chỉ có test, chưa thử trên trang thật.
  - Còn lại: màn hình chưa có nút sửa trạng thái vận đơn (API có sẵn). Ca ngược (phiếu khách trả và phiếu Hãng hoàn cùng một đơn) đã chặn 29/12: PR 307 không cho lập, tiếp theo kho chỉ nhận phiếu khách trả khi đơn gốc Thành công.

## Khuyến mãi

Plan: `khuyen-mai-man-hinh.md`, `khuyen-mai-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Danh sách coupon | Sonnet | ✅ Đã pass | 25/12 | Pull request 68: tsc, eslint sạch, vitest đạt; ảnh 1512, 768, 375 ở `bang-chung/khuyen-mai/` |
| Màn 2 | Thêm, sửa coupon | Sonnet | ✅ Đã pass | 25/12 | Pull request 68: tsc, eslint sạch, vitest đạt; ảnh 1512, 768, 375 ở `bang-chung/khuyen-mai/` |
| Màn 3 | Xem một coupon | Sonnet | ✅ Đã pass | 25/12 | Pull request 68: tsc, eslint sạch, vitest đạt; ảnh 1512, 768, 375 ở `bang-chung/khuyen-mai/` |
| Màn 4 | Menu, tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Pull request 68: tsc, eslint sạch, vitest đạt; ảnh 1512, 768, 375 ở `bang-chung/khuyen-mai/` |
| KM-1 | Số lần sử dụng, tự nhập nhiều mã | Opus | ✅ Đã pass | 25/12 | Pull request 72: `reviewer` ĐẠT, CI xanh, đã gộp |
| KM-2 | Sửa, tắt, xóa một đợt | Opus | ✅ Đã pass | 25/12 | Pull request 85: `reviewer` ĐẠT, CI xanh, đã gộp |
| KM-3 | Danh sách gộp, trạng thái từng mã | Opus | ✅ Đã pass | 25/12 | Pull request 120: `reviewer` ĐẠT, CI xanh, đã gộp |
| Màn 5 | Nối API thật | Opus | ✅ Đã pass | 25/12 | tsc, eslint sạch; vitest 64 test đạt; trọn luồng với máy chủ thật ở `TestCouponFlow_ScreenToOrder` (CI); tự bấm trên dữ liệu giả ở 1512, xem 768, 375. Nghiệm thu với máy chủ thật 27/12: đạt 27 bước; bấm lại 28/12 trên bản mới nhất: đạt 31 bước, [lượt chạy 52145081841](https://github.com/quyenld37/elimaz-crm/actions/runs/52145081841) |
| KM-4 | Chiến dịch: nơi áp, danh mục con, báo trùng | Opus | ✅ Xong | 28/12 | Pull request mang dòng này: thêm Nơi áp (chưa có tác dụng ở đơn nhân viên tới khi KM-5 gộp), danh mục cha tính cả danh mục con, số sản phẩm trùng chiến dịch khác. Test chạy ở CI |
| KM-5 | Giá chiến dịch ở đơn nhân viên lên | Opus | ✅ Xong | 29/12 | Pull request mang dòng này: đơn nhân viên và chốt live lấy giá chiến dịch "Mọi đơn", lệch giá thì báo giá mới, sửa đơn giữ giá đã chốt (ADR-56). Form đơn chưa nối (Màn 6 Bước 3). Test chạy ở CI |
| Màn 6 | Chiến dịch giảm giá | Sonnet | 🟡 Chủ shop đã chốt, chờ nghiệm thu máy chủ thật | 29/12 | Kèm giá chiến dịch ở form đơn. tsc, eslint sạch; vitest đạt; bấm thử 1512, 375 bằng dữ liệu giả |
| KM-6 | Mã sinh nhật dùng ở đơn nhân viên | Sonnet | ✅ Xong | 28/12 | Pull request mang dòng này; `TestBirthdayCoupon_StaffOrder`, `TestBirthdayCoupon_WebStillWorks` |
| Màn 8 | Quà sinh nhật | Sonnet | 🟡 Chủ shop đã chốt, chờ nghiệm thu máy chủ thật | 29/12 | tsc, eslint sạch; vitest đạt; bấm thử 1512, 375 bằng dữ liệu giả |
| Màn 7 | Flash sale | Sonnet | 🟡 Chủ shop đã chốt, chờ nghiệm thu máy chủ thật | 29/12 | tsc, eslint sạch; vitest đạt; bấm thử 1512, 375 bằng dữ liệu giả |
| Nghiệm thu đợt 28/12 | Ba màn trên máy chủ thật và web mới | Opus | ⬜ Chưa |  |  |
| Việc 9 | Các màn máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Cài đặt

Plan: `cai-dat-man-hinh.md`, `cai-dat-may-chu.md`. Số việc theo plan module; việc 2 (Nhân viên, nhóm quyền) nằm ở Phân quyền.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Trang Cài đặt và menu | Sonnet | ✅ Đã pass | 25/12 | Commit `f5dc26c4`: tsc, eslint sạch; vitest 149 test đạt; điều phối xem ảnh 1512, 375 |
| Màn 3 | Đơn hàng và vận chuyển, phí ship báo khách | Sonnet | ✅ Đã pass | 25/12 | Commit `de1369f4`: tsc, eslint sạch; vitest 250 test đạt; bấm thử phí ship, SPX, form đơn; điều phối xem ảnh 1512, 375 |
| Màn 4 | Cài đặt chung | Sonnet | ✅ Đã pass | 25/12 | Commit `4b4a5abe`: tsc, eslint sạch; vitest 253 test đạt; bấm thử lưu, lỗi, 409, in phiếu; điều phối xem ảnh 1512, 375 |
| Màn 5 | Mẫu in | Opus | ✅ Đã pass | 25/12 | Commit `238d61a6`: tsc, eslint sạch; vitest 278 test đạt; 6 mẫu gốc đi rồi về đúng chuỗi trên Chrome, Safari (WebKit); điều phối xem ảnh 1512, 375. Chưa in ra máy in thật |
| Màn 6 | Nguồn đơn hàng | Sonnet | ✅ Đã pass | 25/12 | Commit `b984dbc5`: tsc, eslint sạch; vitest 290 test đạt; thêm nguồn giữa lúc lên đơn không mất ô nào; điều phối xem ảnh 1512, 375 |
| Màn 7 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 25/12 | Commit `d481e5aa`, `3def06a4`: tsc, eslint sạch; vitest 1089 test đạt; trọn luồng ở 1512, 768, 375; ảnh ở `docs/plan/bang-chung/cai-dat/` |
| CD-1 | Thông tin shop | Sonnet | ✅ Đã pass | 25/12 | Pull request 81: reviewer ĐẠT, CI xanh; đã gộp |
| CD-2 | Phí ship báo khách | Opus | ✅ Đã pass | 25/12 | Pull request 87: reviewer ĐẠT, CI xanh; đã gộp |
| CD-3 | Mẫu in và lịch sử | Opus | ✅ Đã pass | 25/12 | Pull request 97: reviewer ĐẠT, CI xanh; đã gộp |
| Màn 8 | Nối API thật | Sonnet | ✅ Đã pass | 25/12 | Pull request 136: CI xanh, đã gộp; vitest 1171 test đạt; trọn luồng trên bản giả ở 1512, 768, 375. Nghiệm thu trang thật 27/12: phí ship, mẫu in, địa chỉ kho, phiếu in 5 khổ đạt; lỗi tìm ra đã sửa ở pull request 199. Chưa thử SPX thật, in ra giấy |
| Việc 10 | Nhật ký thao tác, Việc nền lỗi |  | 🔒 Khóa |  |  |
| Việc 11 | Các mục máy chủ chưa có gì |  | 🔒 Khóa |  |  |

## Phân quyền

Plan: `phan-quyen-man-hinh.md`, `phan-quyen-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Thiếu quyền thì ẩn | Sonnet | ✅ Đã pass | 25/12 | Commit `698c0a95` đến `41fb472a`; tsc, eslint sạch; vitest 1040 test đạt; điều phối xem ảnh 4 tài khoản ở 1512, 375. Làm cả Đơn hàng và Khách hàng. Chưa kiểm máy chủ thật |
| Màn 2 | Tab Nhân viên | Sonnet | ✅ Đã pass | 25/12 | Commit `be9f6717`; tsc, eslint sạch; vitest 1049 test đạt; điều phối xem ảnh 1512, 375 (thêm, sửa, khóa, đặt lại mật khẩu, 409, lỗi, rỗng). Chưa kiểm 768, máy chủ thật |
| Màn 3 | Tab Phân quyền nhóm | Sonnet | ✅ Đã pass | 25/12 | Commit `90cb5bc8`; tsc, eslint sạch; vitest 1089 test đạt; đủ 438 dòng, Giám đốc 175 ô, Thủ kho 103 ô; mở tab khoảng 0,2 giây; điều phối xem ảnh 1512, 375. Chưa kiểm 768, bàn phím, máy chủ thật |
| Màn 4 | Tab Phân quyền từng người | Sonnet | ✅ Đã pass | 25/12 | Commit `e19c8fb2`, `b6dc708d` (copy đơn khi thiếu quyền sửa giá); tsc, eslint sạch; vitest 1102 test đạt; thử lại ca Thủ kho chỉ còn quyền in; điều phối xem ảnh 1512, 375. Chưa kiểm 768, nút Back khi đang sửa, máy chủ thật |
| Màn 5 | Tab Phân quyền xem dữ liệu | Sonnet | ✅ Đã pass | 25/12 | Commit `d8fcc848`; tsc, eslint sạch; vitest 1142 test đạt; lặp đúng ba phép thử của Nhanh trên dữ liệu giả; điều phối xem ảnh 1512, 375. Chưa kiểm 768, đơn chỉ đọc đã gửi hãng, máy chủ thật |
| Màn 6 | Đăng nhập, Sửa thông tin tài khoản | Sonnet | ✅ Đã pass | 25/12 | Commit `aac1c454`, dọn mã trùng `7b9278ce`; tsc, eslint, build sạch; vitest 1237 test đạt; jscpd 0 đoạn trùng; hết phiên khi đang gõ đơn không mất chữ; điều phối xem ảnh 1512, 375. Chưa kiểm 768, Safari, máy chủ thật |
| Màn 7 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 26/12 | Pull request 149 đã gộp (`7536a95b`): Màn 1 đến 7, CI xanh; vitest 1337 test đạt. **Chủ shop chốt giao diện 26/12**, ba chỗ sửa kèm theo đã xong. Màn Nhân viên chưa chạy được với máy chủ thật tới Màn 8 |
| PQ-1 | Tách khóa: Đơn hàng, Khách hàng, Báo cáo | Opus | ✅ Đã pass | 25/12 | Pull request 88 đã gộp (`91bcb7c1`): 14 khóa mới gồm quyền sửa giá bán; CI xanh, 8/8 phần test; reviewer ĐẠT. Chưa xem e2e trên main |
| PQ-2 | Tách khóa: Sản phẩm, Kho hàng, Cài đặt | Opus | ✅ Đã pass | 25/12 | Pull request 133 đã gộp (`ddbd59b3`): 24 khóa mới; CI xanh, 8/8 phần test; reviewer ĐẠT. Chưa xem e2e trên main |
| PQ-3 | Mỗi người một nhóm, 14 nhóm mẫu | Opus | ✅ Đã pass | 26/12 | Pull request 142 đã gộp (`4aff5afb`): migration 0833; CI xanh, 8/8 phần test; reviewer ĐẠT. Chưa chạy thử đường lui (ADR-50), phải làm trước deploy |
| PQ-4 | API bảng tích, quyền riêng | Opus | ✅ Đã pass | 27/12 | Pull request 155 đã gộp (`7110a18a`): CI xanh, 8/8 phần test; reviewer ĐẠT. Kế toán tích sẵn "Danh sách đơn đặt hàng" |
| PQ-5 | Giới hạn xem đơn | Opus | ✅ Đã pass | 27/12 | Pull request 182 đã gộp (`866a4057`): reviewer ĐẠT, CI xanh |
| PQ-6 | Che SĐT | Opus | ✅ Đã pass | 27/12 | Pull request 203 đã gộp (`2c56028b`): migration 0850; reviewer ĐẠT, CI xanh. Khi lên bản, nhóm chưa tích dòng xem SĐT chỉ thấy 4 số cuối |
| PQ-7 | Mật khẩu, phiên đăng nhập | Opus | ✅ Đã pass | 27/12 | Pull request 169 đã gộp (`081a9330`): CI xanh, 8/8 phần test; reviewer ĐẠT. Chưa bật, bật thật ở PQ-8 cần OK deploy |
| PQ-8 | Tạo tài khoản, đổi mật khẩu, chuyển cách đăng nhập | Opus | ✅ Đã pass | 27/12 | Pull request 190 đã gộp (`23b78b95`): reviewer ĐẠT, CI xanh. Đã diễn tập chuyển và đường lui trên GitHub 28/12 (pull request 223), trừ phần Cloudflare. Chưa bật, bật thật cần chủ shop OK |
| Màn 8 | Nối API thật, chạy thử | Sonnet | ✅ Đã pass | 28/12 | Đợt 1 đã gộp ở pull request 167 (`24d5a2ed`): nhân viên, bảng tích, quyền riêng. Đợt 2 đã gộp ở pull request 211 và 215 (`50705ea7`): CI xanh, vitest 1555 test đạt, thử trên bản giả ở 1512 và 375. Lên máy chủ dev ở `7307331df`. Thử 14 nhóm quyền trên bản CRM dựng riêng, dữ liệu giả ([lượt chạy](https://github.com/quyenld37/elimaz-crm/actions/runs/52274324495)): Chrome 602/604, WebKit (nhân của Safari, có cỡ iPhone) 427/431, gồm chờ thật 15 phút khóa tạm. Sáu mục chưa đạt: bốn do kịch bản (link cũ của Website), hai là menu rút chậm trên WebKit, đã sửa, thử lại 30/30. Trên máy chủ dev đã bật `password`, gỡ khóa cổng cũ, đường lui đạt; 5 tài khoản test đăng nhập thật, mỗi người 143 đường GET và 52 màn đúng quyền. Chưa thử: điện thoại thật, lệnh ghi theo nhóm trên trang thật |
| Thử luồng nhân viên | Thủ kho, CSKH, Kế toán, Giám đốc làm nối tiếp trên trang thật | Opus | ✅ Đã pass | 28/12 | Dữ liệu mới sau khi dọn đơn thử cũ. Nhập kho 30 cái, lên 2 đơn, gửi SPX thử, hủy 1 đơn, kiểm kho lệch 1, đối chiếu doanh thu 1.197.000đ và lợi nhuận 747.000đ đều khớp; việc ngoài quyền bị chặn ở máy chủ. Tìm ra 2 lỗi, đã sửa và lên trang thật bản `580f28df` ngày 29/12: PR 265 (SPX từ chối thì đơn báo lý do), PR 267 (trùng SĐT thì đơn gắn vào khách cũ, như Nhanh). Thử lại trên trang thật bằng tài khoản chủ, đơn DH38350593: gắn vào KH000102, số khách không tăng, tên hồ sơ giữ nguyên; SPX từ chối thì hiện dòng đỏ kèm lý do, gửi lại thì mất. Chủ shop chốt để CSKH thấy số đơn, tổng chi của khách ở chi tiết đơn. Chưa thử: hàng đi, giao, hoàn với SPX (bản thử không có shipper), điện thoại thật |

## Hộp chat

Plan: `hop-chat-man-hinh.md`, `hop-chat-may-chu.md`. Các dòng xếp theo thứ tự làm; hai làn chạy song song.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| HC-1 | ADR Pancake | Opus | ✅ Đã pass | 27/12 | `docs/adr/0055-pancake.md`; `TestErrorsHideToken` đạt. Chủ shop 27/12: làm Facebook trước; đọc thật page Zalo OA dời tới khi gói Pancake có Zalo OA |
| Màn 1 | Khung ba cột, danh sách hội thoại | Sonnet | ✅ Đã pass | 25/12 | Commit `f44e6cef`: tsc, eslint sạch; vitest 171 test đạt; điều phối xem ảnh 1512, 900, 375. Chủ shop 25/12: ba cột từ 1360, sửa cùng Màn 2 |
| Màn 2 | Đọc và trả lời | Opus | ✅ Đã pass | 25/12 | Commit `4fce9ccf`, `37669332`, `e02dd4bc`: tsc, eslint sạch; vitest 213 test đạt; bấm thử luồng chữ 41/41 ở 1512, 900, 375; ba cột từ 1360. Khóa: Ảnh/Video chờ HC-5, Mẫu chờ Màn 6. Còn: chưa có nút Đăng xuất nên bản nháp chỉ xóa khi người khác đăng nhập cùng tab |
| Màn 3 | Tab Thông tin | Sonnet | ✅ Đã pass | 25/12 | Commit `cb668182`, `7d77a1d6`: tsc, eslint sạch; vitest inbox và qa 113 test đạt; bấm thử 34/34 ở 1512, 1280, 375; thiếu quyền xem khách, xem đơn thì ẩn, máy chủ cũng chặn (HC-2). Nhắc việc quá 200 dòng có thể sót |
| Màn 5 | Bình luận | Sonnet | ✅ Đã pass | 25/12 | Commit `9d36022f`, `d0ade5e8`: tsc, eslint sạch; vitest inbox và qa 130 test đạt; bấm thử 66/66 ở 1512, 1280, 375. Khóa: Nhắn riêng chờ HC-3, Ẩn bình luận |
| Màn 6 | Mẫu trả lời, nhãn | Sonnet | ✅ Đã pass | 25/12 | Commit `21db71a4`, `2ca4a8d0`: tsc, eslint sạch; vitest 287 test đạt; bấm thử 140/140 ở 1512 và 1280, 119/119 ở 375. Khóa: ảnh trong mẫu |
| Màn 7 | Kênh kết nối, menu | Sonnet | ✅ Đã pass | 25/12 | Commit `b9769793`: tsc, eslint sạch; vitest cả bộ 1260 test đạt; bấm thử 71/71 ở 1512, 1280, 375. Khóa: Thêm trang. Bật gửi thật đi qua `goLivePage`, cần `channel.golive` (chủ shop, quản lý) |
| Màn 4 | Tab Tạo đơn | Opus | ✅ Đã pass | 27/12 | Commit `5f972d42`: tsc, eslint sạch; vitest cả bộ 1485 test đạt; bấm thử 52/52 ở 1512 và 1280, 51/51 ở 375; Thêm, Sửa, Copy ở màn Đơn hàng vẫn như cũ. Chủ shop chốt mockup bản gọn 27/12: làm lại xong, vitest cả bộ 1523 test đạt, gộp ở pull request 191 |
| Màn 8 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 27/12 | Commit `743c3cfb`: bốn luồng đạt ở 1512, 768, 375 bằng dữ liệu giả; tsc, eslint sạch; vitest cả bộ 1486 test đạt; sửa 4 lỗi; gói 35 ảnh ở `bang-chung/hop-chat/` trên nhánh `feat/hop-chat-man-hinh-2512` |
| HC-2 | Lọc nền tảng, khối Đơn chưa xác nhận | Sonnet | ✅ Đã pass | 27/12 | Reviewer ĐẠT tại `4f7ef2ee0`; `TestCard_OrderView`, `TestList_PlatformRespectsPages`; khối đơn theo giới hạn xem đơn (PQ-5); màn dùng kiểu sinh từ hợp đồng, vitest 246 test liên quan đạt |
| HC-3 | Nhắn riêng người bình luận | Opus | ✅ Đã pass | 27/12 | Gửi thật một tin đạt; `TestSend_PrivateReplyBody`, `TestSendPolicy_PrivateReply`, `TestPrivateReply_Pancake_OnlyOnce`, `TestPrivateReply_AfterAutoUnknown`; reviewer ĐẠT tại `e58dfcf6f`. Trước khi bật gửi thật: kiểm quy tắc tự trả lời bình luận có tin riêng trên page Pancake |
| HC-4 | Thẻ bài viết | Opus | ✅ Đã pass | 27/12 | Đọc thật bài Facebook có ảnh qua Pancake; `TestFetchPost`, `TestFetchPost_Missing`, `TestFetchPostPictureLink`; reviewer ĐẠT tại `888db8b86`. Sau khi deploy: xem thẻ bài thật đầu tiên |
| HC-5 | Gửi ảnh, video thẳng qua Pancake | Opus | ✅ Đã pass | 27/12 | Gộp ở pull request 186, CI xanh. Gửi thật 28/12: ảnh 479 KB, 614 KB đạt; video bị Facebook từ chối vì thiếu loại tệp, đã sửa (`TestUploadMedia_ContentType`); 29/12 chiều, bản `657b03781`: cả năm video thử tới khách, gồm 30 hình/giây và MOV kiểu iPhone; một tệp cũ tới dạng tệp đính kèm (ADR-54) |
| Màn 9 | Nối API thật, mở gửi tin thật | Opus | ✅ Đã pass | 28/12 | Nghiệm thu bằng dữ liệu giả 28/12: bốn luồng, mất mạng, từng quyền, ảnh, video, nhắn riêng ở 1512, 768, 375 đều đạt. Nghiệm thu trên máy chủ dev 28/12 (`cec48dc58`), trang Facebook chỉ xem: danh sách, lọc, nhận và trả hội thoại, tin riêng về đúng khách, kênh kết nối, quy tắc tự động đều tắt. Sửa: đơn từ chat trống nguồn (`TestOrderContext_DefaultSource`), nhãn liên kết. Thẻ bài thật có ảnh, gửi thật hai ảnh: đạt 28/12. Chủ shop bật gửi thật trang Nàng Công Sở 29/12 (chữ, ảnh; quy tắc tự động đều tắt). Nút gửi video đã mở từ PR 319, gửi thật đạt 29/12; tin tự đổi trạng thái khi Pancake trả lời muộn mới có test, chưa gặp thật (ADR-54). Mã xong: màn gọi client sinh, mở Ảnh/Video (theo `features.mediaUpload`) và Nhắn riêng; tắt gửi thật tắt luôn quy tắc tự động (`TestSetSendMode_DisablesRules`), bật gửi chỉ chạy quy tắc được chọn (`TestGoLivePage_LeftoverRulesOff`), ngắt trang thì về chỉ xem, trang đã ngắt không bật gửi được (`TestConnect_AfterDisconnectReadOnly`); nút Mở hồ sơ theo `customer.detail`. Còn: trước khi bật gửi thật, đếm trang cũ đã ngắt mà vẫn `send_mode = 'enabled'` (phải là 0); kiểm trên máy chủ dev sau khi deploy, gửi thật (chủ shop OK riêng từng việc) |
| Màn 9b | Gỡ luồng cũ trên giao diện | Sonnet | ⬜ Chưa |  | Chủ shop OK danh sách xóa |
| Việc 10 | Khách chưa trả lời |  | 🔒 Khóa |  | |
| Việc 11 | Tự động |  | 🔒 Khóa |  | |

## CTV

Plan: `ctv-man-hinh.md`, `ctv-may-chu.md`, `ctv-chong-gian-lan.md`. Các dòng xếp theo thứ tự làm; hai làn chạy song song.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| CTV-1 | Test 5 đường tiền chưa có test | Opus | ✅ Đã pass | 25/12 | Pull request 95: reviewer ĐẠT, CI xanh; đã gộp |
| Màn 1 | Danh sách, thêm CTV, menu | Sonnet | ✅ Đã pass | 25/12 | Commit `4f2485f8`: tsc, eslint sạch; vitest 135 test đạt; điều phối xem ảnh 1512, 375. Menu: Báo cáo CTV đứng sau Cài đặt CTV, khác thứ tự plan |
| Màn 2 | Hồ sơ CTV | Sonnet | ✅ Đã pass | 25/12 | Commit `81230b99`, `b477e9e1`: vitest 150 test đạt, bấm thử 24/24. Nút Sửa thông tin (chủ shop chốt 25/12): commit `3720fb2f0`; điều phối xem ảnh 1512, 375 |
| Màn 3 | Thông tin nhận tiền | Opus | ✅ Đã pass | 25/12 | Commit `24bb6c2d2`: tsc, eslint sạch; vitest 169 test đạt, có test số đầy đủ không còn trong trang và bộ đệm; điều phối xem ảnh 1512, 375 |
| Màn 4 | Sổ hoa hồng, Cần xem | Sonnet | ✅ Đã pass | 25/12 | Commit `333fc83d6`: tsc, eslint sạch; vitest 187 test đạt; điều phối xem ảnh 1512, 375. Tên quy tắc trong ngăn kéo chờ CTV-4 |
| Màn 5 | Kỳ chi | Opus | ✅ Đã pass | 25/12 | Commit `9c1a65b28`: tsc, eslint sạch; vitest 263 test đạt, có test bấm nhiều lần chỉ ghi một; điều phối xem ảnh 1512, 375 |
| Màn 6 | Cài đặt CTV | Sonnet | ✅ Đã pass | 27/12 | Commit `8a93192fa`, `e6ba57c90`: tsc, eslint sạch; vitest 241 test đạt; agent bấm tới bước cuối 17 ca ở 1512, 375; điều phối xem ảnh |
| Màn 8 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 27/12 | Commit `f7d3d45ba`: bốn luồng đạt ở 1512, 768, 375 bằng dữ liệu giả, cộng tay khớp từng đồng (`docs/plan/bang-chung/ctv/README.md` trên nhánh màn hình). Chưa chạy API thật; chờ chủ shop chốt giao diện |
| CTV-2 | Điều kiện duyệt hoa hồng | Opus | ✅ Đã pass | 25/12 | Pull request 114 đã gộp: reviewer ĐẠT, CI xanh |
| CTV-5 | Lưu lý do "Không tính", giữ khoản chi lỗi khi hủy kỳ (thêm ngoài plan, chủ shop duyệt 25/12) | Opus | ✅ Đã pass | 25/12 | Pull request 119 đã gộp: reviewer ĐẠT, CI xanh |
| CTV-3 | Xóa bằng cờ, đăng ký lại | Opus | ✅ Đã pass | 25/12 | Pull request 105: reviewer ĐẠT, CI xanh; đã gộp |
| CTV-4 | Lọc nhóm, lọc Đã xóa, tổng số dòng | Sonnet | ✅ Đã pass | 25/12 | Pull request 131 đã gộp: reviewer ĐẠT, CI xanh |
| CTV-6 | Lưu lý do duyệt thông tin nhận tiền, tổng thuế kỳ chi (thêm ngoài plan, chủ shop duyệt 26/12) | Opus | ✅ Đã pass | 27/12 | Pull request 143 đã gộp: reviewer ĐẠT, CI xanh |
| CTV-7 | Một hàm xét đơn, mốc theo người nhận, xét lại (chủ shop chốt 5 luật 27/12) | Opus | ✅ Đã pass | 28/12 | Pull request 227 đã gộp: reviewer nêu một lỗi (chuỗi đổi hàng), đã sửa; CI xanh |
| CTV-8 | Đề nghị và người thứ hai duyệt | Opus | ✅ Đã pass | 28/12 | Pull request 232 đã gộp: reviewer nêu một lỗi cổng CI, đã sửa; CI xanh |
| CTV-9 | Trùng CCCD, phiếu hoàn muộn, số ở kỳ chi | Opus | ✅ Đã pass | 28/12 | Pull request 222 đã gộp: reviewer nêu hai lỗi test, đã sửa; CI xanh; bốn số kỳ chi làm ở CTV-8 |
| CTV-10 | Không duyệt chi cho CTV tạm dừng, đã đóng; ô tiền Excel là số (nghiệm thu tìm ra) | Opus | ✅ Đã pass | 28/12 | Pull request 235 đã gộp: reviewer ĐẠT, CI xanh |
| Màn 10 | Sửa màn theo 5 luật (làm trước Màn 9) | Opus | ✅ Đã pass | 28/12 | Pull request 234 đã gộp: vitest 1709 test đạt, jscpd 0; điều phối xem ảnh 1512, 375 |
| Màn 9 | Nối API thật, chạy kỳ thử | Opus | ✅ Đã pass | 28/12 | Pull request 234 đã gộp; nghiệm thu 100/100 bước, ba kỳ chi khớp sổ: https://github.com/quyenld37/elimaz-crm/actions/runs/52169286572. Trang CTV trên website mới kiểm API |
| CTV-11 | Đơn lúc tạm dừng, số Đang giữ, bỏ CTV khỏi đơn (plan việc 12, chủ shop duyệt 28/12) | Opus | ✅ Đã pass | 28/12 | Pull request mang dòng này; vitest 140 test CTV đạt; nghiệm thu trọn luồng trên máy chủ thử 139/139 bước (lượt 52275158915) |
| Màn 10 | Thử như thật trên trang thật | Opus | ✅ Đạt tới bước Được duyệt | 28/12 | 11 đơn thử tạo trong CRM: mua qua mã, tự mua, quá mốc giữ, sai mã, lúc tạm dừng, trả hàng, hủy đơn trả trước, bỏ CTV, hai người duyệt, máy tự duyệt; đối soát sổ Khớp. Đã xóa dữ liệu thử, cài đặt về Tắt, 14 ngày. Chưa thử: kỳ chi (tháng 12 lập được từ 1/1/2027), thông tin nhận tiền, đơn đặt từ website. Trước khi bật: thay quy tắc, điều khoản, xác nhận thuế bản thử; bật phần CTV trên web; sửa link giới thiệu đang trỏ web cũ |
| Màn 10 | Đặt đơn từ web, thiết lập như live, kỳ chi | Opus | ✅ Đạt trên trang thật tới kỳ thử | 28/12 | 4 đơn đặt từ web.elimaz.com.vn đạt (link, gõ mã, tự mua, mã sai). Cài đặt: quy tắc 10%, điều khoản 2026-12-28, chế độ Mở. Link giới thiệu theo tên miền website (pull request 266, trang thật chạy `7c5f3a05`). Kỳ chi trên trang thật: chặn tháng chưa hết, chặn kỳ thật khi chưa có kỳ thử, dồn khoản dưới 200.000đ, chặn khi thiếu hồ sơ nhận tiền. Trừ thuế, duyệt kỳ thật, ghi đã trả: đạt trên GitHub (run 52337584451, 138/139 bước; bước hỏng sửa ở pull request 281), chưa bấm trên trang thật. Đã xóa dữ liệu thử. Còn: hỏi kế toán về thuế, tài khoản khách trên web để CTV đồng ý điều khoản |
| Việc 7 | Báo cáo CTV |  | 🔒 Khóa |  | |

## Website

Plan: `website-man-hinh.md`, `website-may-chu.md`.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Menu, danh sách website, khung | Sonnet | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md` |
| Màn 2 | Banner trang chủ | Opus | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Lưu thử trên trang thật đạt |
| Màn 3 | Bộ phối | Opus | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Lưu thử trên trang thật đạt |
| Màn 4 | Hãng giao | Sonnet | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md` |
| Màn 5 | Nhận đơn | Sonnet | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Chưa bấm tạm dừng trên trang thật ở lượt nghiệm thu này |
| Màn 6 | Cài đặt website | Sonnet | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Lưu thử trên trang thật đạt |
| Màn 7 | Khóa kết nối | Opus | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Chưa tạo, thu hồi khóa trên trang thật |
| Màn 8 | Tự kiểm trọn luồng | Opus | ✅ Đã pass | 28/12 | Pull request 197 đã gộp: tsc, eslint sạch; vitest 1614 test đạt; bấm 12 bước ở 1512, 768, 375 trên dữ liệu giả; `bang-chung/website/README.md`. Chưa kiểm điện thoại thật, Safari |
| WS-1 | Bảng website, khóa gắn website, quyền | Opus | ✅ Đã pass | 28/12 | Pull request 210 đã gộp: reviewer ĐẠT, CI xanh |
| WS-2 | Banner, bộ phối, hãng giao, nhận đơn theo website | Opus | ✅ Đã pass | 28/12 | Pull request 228 đã gộp: reviewer ĐẠT, CI xanh |
| WS-3 | Đơn ghi website | Opus | ⬜ Chưa |  | Đơn chưa lưu đến từ website nào. Mới có một website nên chưa gấp |
| WS-4 | Cài đặt website | Sonnet | ✅ Đã pass | 28/12 | Pull request 233 đã gộp: reviewer ĐẠT, CI xanh |
| Màn 9 | Nối API thật | Sonnet | ✅ Đã pass | 28/12 | Pull request 197, 247 đã gộp; lưu, tải lại, xóa banner, bộ phối, cài đặt trên trang thật đạt (pull request 249) |
| Việc 10 | Website chuyển sang lấy dữ liệu từ CRM |  | 🔒 Khóa |  |  |
| Việc 11 | Website thứ hai, các khối khác |  | 🔒 Khóa |  |  |

## Tích điểm, hạng thành viên

Plan: `../tich-diem.md`, `tich-diem-may-chu.md`. Chủ shop giao triển khai 30/12 ("triển khai plan module Tích điểm"), coi là duyệt hai plan.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Cài đặt tích điểm | Sonnet | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `tichDiemRules.test.ts`; ảnh `01-cai-dat-*` |
| Màn 2 | Cấp độ khách hàng | Sonnet | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `tichDiemRules.test.ts`; ảnh `02-cap-do-*` |
| Màn 3 | Điểm và hạng ở Khách hàng, Sổ điểm | Sonnet | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `pointRules.test.ts`; ảnh `03-*` |
| Màn 4 | Tặng, trừ điểm tay | Sonnet | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `pointRules.test.ts`; ảnh `04-*` |
| Màn 5 | Tiêu điểm khi lên đơn, sửa đơn | Opus | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `redeemRules.test.ts`; ảnh `05-*`. Chưa xem: sửa đơn đã có điểm, khung cạnh Hộp chat |
| Màn 6 | Cột Tiêu điểm ở Báo cáo doanh thu | Haiku | 🔄 Đang làm: dựng xong bằng dữ liệu giả, chờ chốt | 30/12 | `reportRules.test.ts`, `fakeBaoCao.test.ts`; ảnh `06-*` |
| Màn 7 | Menu, quyền, tự kiểm | Opus | 🔄 Đang làm: đã tự kiểm, chờ chủ shop chốt | 30/12 | 24 ảnh ở `../bang-chung/tich-diem/` (1512 và 375) |
| TD-1 | Cài đặt và hai quyền | Sonnet | ✅ Đã pass | 30/12 | Pull request 356: reviewer ĐẠT, CI xanh (15 check), đã gộp. Migration `0879_loyalty_permissions.sql` |
| TD-2 | Hạng khách | Opus | 🔄 Đang làm | 30/12 | Pull request 367: reviewer ĐẠT, chờ CI |
| TD-3 | Sổ điểm, số dư, tặng/trừ tay | Opus | 🔄 Đang làm | 30/12 | Pull request 369: reviewer ĐẠT, chờ CI |
| TD-4 | Cộng, trừ điểm theo đơn | Opus | ✅ Đã pass | 30/12 | Pull request 377: CI xanh, đã gộp. Migration `0888_promotion_point_cause.sql` |
| TD-5 | Tiêu điểm trong đơn | Opus | ✅ Đã pass | 30/12 | Pull request 381: đã gộp. Migration `0890_order_points.sql` |
| TD-6 | Báo cáo doanh thu, kiểm hoa hồng CTV | Opus | ✅ Đã pass | 30/12 | Pull request 389: đã gộp. Migration `0893_orders_v_points.sql`. Cả module lên trang thật bản `0e2691348`, chạy thử trọn luồng đạt |
| Màn 9 | Nối API thật, chạy thử trọn luồng | Opus | ⬜ Chưa |  |  |

## Đối soát COD

Plan: `../tien-cod.md` bản 2, `doi-soat-may-chu.md`. Chủ shop bảo triển khai plan kỹ thuật máy chủ 30/12 ("triển khai plan Đối soát COD: doi-soat-may-chu.md").

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Menu và khung màn bốn tab | Haiku | ⬜ Chưa |  |  |
| Màn 2 | Danh sách đối soát, nhập tệp | Sonnet | ⬜ Chưa |  |  |
| Màn 3 | Xem, khớp và chốt | Opus | ⬜ Chưa |  |  |
| Màn 4 | Lệch đối soát | Opus | ⬜ Chưa |  |  |
| Màn 5 | Chưa chuyển tiền | Sonnet | ⬜ Chưa |  |  |
| Màn 6 | Tiền phải hoàn khách | Sonnet | ⬜ Chưa |  |  |
| Màn 7 | Tự kiểm | Opus | ⬜ Chưa |  |  |
| DS-1 | Ngày đối soát, Ghi chú, lọc và tổng | Sonnet | ✅ Xong | 30/12 | PR #355 (dòng này vào `main` cùng lúc PR gộp, CI xanh) |
| DS-2 | Tải tệp mẫu | Sonnet | ✅ Xong | 30/12 | PR #357 đã gộp, CI xanh |
| DS-3 | Quyền cho kế toán | Opus | ✅ Xong | 30/12 | PR #360 đã gộp, CI xanh |
| DS-4 | Chặn chốt bảng kê không ghi được dòng nào | Sonnet | ✅ Xong | 30/12 | PR #359 đã gộp, CI xanh |
| Màn 9 | Nối API thật, chạy thử trọn luồng | Opus | ⬜ Chưa |  |  |

## Kênh bán: bán tại quầy

Plan: `../kenh-ban.md` Phần A, `kenh-ban-quay-may-chu.md`. Màn A1 đến A8: chủ shop chốt 30/12 (pull request 352, 363, 365).

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Q-1 | Kênh `store` | Sonnet | ✅ Đã pass | 30/12 | Pull request 373: reviewer ĐẠT, CI xanh; đã gộp. Ba quyền chuyển sang Q-2, Q-3, Q-4 |
| Q-2 | Sổ ca | Opus | ✅ Đã pass | 30/12 | Pull request 375: reviewer ĐẠT, CI xanh; đã gộp |
| Q-3 | Lệnh bán, danh sách và chi tiết hóa đơn | Opus | ✅ Đã pass | 30/12 | Pull request 382: reviewer ĐẠT, CI xanh; đã gộp |
| Q-4 | Trả hàng tại quầy, đổi hàng | Opus | ✅ Đã pass | 30/12 | Pull request 387: reviewer ĐẠT, CI xanh; đã gộp |
| Q-5 | Kiểu phiếu kho, mẫu in | Sonnet | ✅ Đã pass | 30/12 | Pull request 390: reviewer đạt sau một lỗi đã sửa, CI xanh; đã gộp |
| Q-6 | Nối màn | Opus | ✅ Đã pass | 30/12 | Pull request 400: `pr-console` xanh, vitest 2185/2185; đã gộp |
| Q-7 | Chạy thử trọn luồng trên trang thật | Opus | ✅ Đã pass | 31/12 | Bản `64e9737e5` lên 10:06 (CI toàn bộ run 52880406890 xanh). Trang thật: mở ca 500.000đ; DH50515077 tiền mặt 200.000đ; DH55959724 chuyển khoản 280.000đ (giảm hóa đơn 20.000đ); phiếu trả TH0000101 trả 190.000đ (phí 10.000đ); đổi hàng DH70437911 trừ 190.000đ, thu thêm 110.000đ; chi phí 30.000đ; kết ca 780.000đ, chênh lệch 0. Kho ra đúng kiểu Bán lẻ, Trả hàng. Chưa thử: in ra giấy, mã giảm giá, khách có SĐT, tài khoản thiếu quyền, cỡ 768 và 375 trên trang thật |

## Thanh toán trực tuyến

Plan: `../thanh-toan-truc-tuyen.md` (chủ shop duyệt 30/12), `thanh-toan-truc-tuyen-man-hinh.md`, `thanh-toan-truc-tuyen-may-chu.md`. TT-0 làm ngày 31/12 trên Test mode của SePay; phần cần tiền thật chờ nối MBBank ở chế độ Live.

| Task | Việc | Model | Trạng thái | Ngày | Bằng chứng |
|---|---|---|---|---|---|
| Màn 1 | Cài đặt → Thanh toán → Tài khoản ngân hàng | Sonnet | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | c50d223ab |  |
| Màn 2 | Đơn chờ chuyển khoản: danh sách, chi tiết đơn | Opus | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | b79baf38f |  |
| Màn 3 | Tạo link thanh toán trên đơn | Sonnet | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | dad7d745b |  |
| Màn 4 | Màn Xác nhận thanh toán | Sonnet | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | 9fa6574d7, 3af7031ba |  |
| Màn 5 | Tab Cần xử lý: tiền về lệch | Opus | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | 789ef104c |  |
| Màn 6 | Tự kiểm trọn luồng | Opus | ✅ Dựng xong bằng dữ liệu giả, chủ shop chốt giao diện 30/12 | 762 test pass; xem 1512 và 375 |  |
| TT-0 | Gọi SePay thật một lần | Opus | ✅ Xong phần Test mode | 31/12 | `docs/carriers/sepay.md`, thân mẫu `internal/adapters/sepay/testdata/webhook_in_testmode.json`. Chưa kiểm: công thức chữ ký, tự gửi lại, API tra giao dịch, chuyển thật qua MBBank |
| TT-1 | Người ghi tiền là "Hệ thống" | Opus | ✅ Đã pass | 30/12 | Pull request 396: reviewer ĐẠT, CI xanh; đã gộp `a6b8ed564` |
| TT-2 | Đơn chờ thanh toán, lý do hủy quá hạn | Opus | ✅ Đã pass | 30/12 | Pull request 398: reviewer ĐẠT, CI xanh; đã gộp `d2b819d80` |
| TT-3 | Cài đặt và tài khoản nhà cung cấp | Opus | ✅ Đã pass | 30/12 | Pull request 399: reviewer ĐẠT, CI xanh; đã gộp `8ad6093a2` |
| TT-4 | Lượt thanh toán, chuỗi VietQR, API cho web, hết hạn | Opus | ✅ Đã pass | 31/12 | Pull request 405: reviewer ĐẠT, tự gộp khi CI xanh. Mẫu VietQR lấy từ tài liệu công khai, chưa đối chiếu chuỗi thật của SePay (chờ TT-0) |
| TT-5 | Giao dịch ngân hàng, webhook SePay | Opus | ✅ Đã pass | 31/12 | Pull request 416: reviewer ĐẠT, tự gộp khi CI xanh. Chưa kiểm: chữ ký thật của SePay, chuyển khoản thật (chờ nối MBBank) |
| TT-6 | Gọi SePay: tra giao dịch, tự hỏi lại, kiểm tra kết nối | Opus | ⬜ Chưa |  | Chờ TT-0 |
| TT-7 | Màn Xác nhận thanh toán và xử lý tiền lệch | Opus | ⬜ Chưa |  |  |
| TT-8 | Link thanh toán, Chuyển sang COD | Opus | ✅ Đã pass | 31/12 | Pull request 406: reviewer ĐẠT, tự gộp khi CI xanh |
| Màn 9 | Nối API thật | Opus | 🟡 Đợt một (màn 1–3) nối xong, chờ deploy để thử; màn 4–5 chờ TT-5, TT-7 | 31/12 | Pull request 409; chưa thử với API thật |
| Web 10 | Checkout, màn QR, chữ chính sách (phiên web) | | ⬜ Chưa |  |  |
| 11 | Chạy thử trọn luồng trên trang thật | Opus | ⬜ Chưa |  |  |
