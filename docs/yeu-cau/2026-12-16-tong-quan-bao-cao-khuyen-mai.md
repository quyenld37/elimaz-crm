# Yêu cầu chức năng — Tổng quan, Báo cáo, Khuyến mãi (phiên 2, mockup ux-1612)

Nguồn: `docs/giao-viec/2026-12-16-phien-2-tong-quan-bao-cao.md`, mockup `docs/mockups/ux-1612/` (chủ shop chốt 16/12,
các dòng "đổi hành vi" đã OK).

## Phần chủ shop điền

**Mục tiêu:** chủ shop và nhân viên mở Tổng quan biết ngay việc gấp và bán được bao nhiêu; báo cáo cho biết mẫu nào cần
nhập thêm, đơn rơi ở bước nào, chiến dịch và quà sinh nhật mang về bao nhiêu.

**Ai dùng, ở màn nào:** Tổng quan, Báo cáo › Bán chạy, Báo cáo › Đơn, Khuyến mãi › Chiến dịch, Khuyến mãi › Quà sinh nhật.

## Phần agent điền

### Đã có sẵn ở máy chủ (không làm lại)

| Mockup cần | Đã có | Nguồn |
|---|---|---|
| So cùng giờ hôm qua | `previous.sameHourUntil`, các ô của kỳ trước cắt tới cùng giờ | Task 636 |
| Biểu đồ giờ hôm nay / hôm qua | `byHour`, `previous.byHour` | Task 587 |
| Tồn hiện tại mỗi mẫu (Bán chạy) | `available` khi gửi `warehouseId` | Task 587 |
| Sắp hết, đang bán chạy | ghép `getSalesBestSellers` 7 ngày mức SKU + `available`, lọc phía màn | không cần API mới |
| Tin chưa trả lời, đơn kẹt, gọi lại, chờ gửi hãng | `getTodo` | Task 576 |
| Phễu Báo cáo đơn (đơn lên → không hủy → giao xong / hoàn) | đã vẽ trên `ui-1612` | commit 8b765fcd |

### Việc, chia task (số 700–704 để khỏi trùng số phiên 1 đang lấy từ 695)

| Task | Máy chủ | Màn |
|---|---|---|
| 700 | (đổi khi làm: không đổi `getTodo`; màn đọc `countOrders` nhãn Mới và `listBirthdayTodo`, vì thêm enum bị oasdiff coi là phá vỡ) `OrderSettings.dailyRevenueTarget` (đồng, 0 = chưa đặt; migration thêm cột) | Tổng quan theo mockup: 6 ô việc bấm mở danh sách, ô doanh số nổi bật + so cùng giờ + thanh mục tiêu, cột theo giờ, theo kênh, 3 khối dưới; ô mục tiêu trong Cài đặt đơn |
| 701 | `getSalesBestSellers` thêm tóm tắt: tổng cái đã bán và kỳ trước, số mẫu "bán chạy sắp hết" (đủ bán < 10 ngày), số mẫu còn tồn mà 0 cái; mỗi dòng mức mẫu thêm số bán theo size | Bán chạy: 3 ô, cột Còn, Đủ bán (đỏ < 3, vàng < 10), size dưới tên |
| 702 | Báo cáo đơn thêm số "đã gửi hãng" (đơn lên trong kỳ đã có vận đơn bàn giao hãng) | Phễu thêm bước Đã gửi hãng |
| 703 | Danh sách chiến dịch thêm kết quả: số đơn chưa hủy, doanh số dòng hàng có `web_campaign_id` | Cột Kết quả |
| 704 | Quà sinh nhật thêm doanh số của đơn chưa hủy dùng mã sinh nhật năm nay | Số "mang về … doanh số" (bố cục do phiên 1 làm) |

### Các ca (mỗi ca một test)

| # | Task | Tình huống | Kết quả |
|---|---|---|---|
| 1 | 700 | 8 đơn mới chưa xác nhận, người có `order.read` | `getTodo` có `pending_confirm` = 8 |
| 2 | 700 | Người không có `order.read` | không có `pending_confirm` |
| 3 | 700 | 3 quà sinh nhật chờ nhắn tay, người có quyền xem quà sinh nhật | `birthday_manual` = 3; không quyền thì không có mục |
| 4 | 700 | Đặt mục tiêu 25.000.000 đ, doanh số 18.450.000 đ | thanh 74%, chữ "mục tiêu ngày 25tr: đạt 74%" |
| 5 | 700 | Mục tiêu 0 (chưa đặt) | không có thanh, không có chữ mục tiêu |
| 6 | 700 | Mục tiêu âm hay quá 100 tỷ | 422 `setting_out_of_range` |
| 7 | 700 | Bấm ô "Đơn chờ xác nhận" | mở danh sách đơn lọc chờ xác nhận |
| 7a | 700 | Hôm nay 5 khách có đơn chưa hủy đầu tiên, 1 khách có đơn thứ hai | `newCustomers` = 5 |
| 7b | 700 | Khách sinh nhật hôm nay có nhãn "VIP" do shop tạo | dòng sinh nhật có chip "VIP" |
| 8 | 701 | Mẫu tồn 4, bán 62 cái trong 14 ngày | Đủ bán "dưới 1 ngày", đỏ |
| 9 | 701 | Tồn 9, bán 21/14 ngày (6 ngày) / tồn 14, bán 19 (10 ngày) | vàng "6 ngày" / xanh "10 ngày" |
| 10 | 701 | Tồn 0 / tồn âm | "hết hàng", đỏ |
| 11 | 701 | 23 mẫu còn tồn mà 0 cái trong kỳ | ô "Mẫu không bán được" = 23 |
| 12 | 701 | Không gửi kho (không quyền tồn) | không có cột Còn, Đủ bán, không có 2 ô cần tồn |
| 13 | 702 | 226 đơn lên, 214 đã bàn giao hãng | bước "Đã gửi hãng" 214 (95%) |
| 14 | 703 | Chiến dịch có 182 đơn chưa hủy, 41,2tr; 1 đơn đã hủy | "182 đơn · 41,2tr" (không tính đơn hủy) |
| 15 | 703 | Chiến dịch hẹn giờ, chưa có đơn | "—" |
| 16 | 704 | 41 mã đã dùng, đơn chưa hủy tổng 18,2tr; 1 đơn dùng mã đã hủy | "mang về 18,2tr doanh số" (không tính đơn hủy) |

**Không làm:** Khách hàng (Đợt 3), Hướng dẫn, bố cục Quà sinh nhật (phiên 1), giờ hãng lấy hàng ("hãng lấy hàng lúc
16:00": máy chủ chưa có số này, bỏ dòng phụ).

**Câu hỏi cho chủ shop:** xem mục Quyết định, dòng "chờ chốt".

**Chủ shop duyệt:** trả lời 2 câu ngày 16/12 (VIP theo cấu hình; giữ kỳ và nút cơ sở ở Bán chạy); giao việc đã OK làm

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 16/12 | Ô "Đơn chờ đóng gói" dùng số `awaiting_shipment` đang có (xác nhận + đang gói + đã gói), đặt tên "Chờ gửi hãng" | không thêm truy vấn | khác chữ mockup một chút | 0 | tách thêm kind "chờ đóng gói" (xác nhận + đang gói): thêm 1 truy vấn, ước 1 giờ |
| 16/12 | Mục tiêu ngày là một số cho mọi ngày, nằm trong Cài đặt đơn (quyền `order.settings.manage`) | một ô, dùng lại khóa version, idempotency có sẵn | không đặt riêng theo thứ (cuối tuần cao hơn) | ước 2–3 giờ (migration, API, màn) | mục tiêu theo từng thứ: 7 ô, ước gấp đôi |
| 16/12 | Sắp hết đang bán chạy ghép ở màn từ 2 API có sẵn | không thêm API | thêm 1 lần gọi mỗi 60 s | 0 máy chủ | API riêng: ước 0,5 ngày |
| 16/12 (chủ shop: "VIP hay không do t quy định và cấu hình") | Khách đáng chú ý không tự định nghĩa VIP: 3 dòng sinh nhật hôm nay, khách "Lâu không mua" chi nhiều nhất (ngưỡng ở Cài đặt nhóm), số khách mua lần đầu hôm nay; mỗi khách hiện nhãn của họ (nhãn VIP do chủ shop tạo bằng quy tắc) | VIP theo đúng cấu hình của shop, đổi ngưỡng không cần sửa code | shop chưa tạo nhãn VIP thì không có chip VIP | dòng 1, 2 dùng API có sẵn; dòng 3 thêm `newCustomers` vào tổng quan, ước 2 giờ | mã cứng VIP = nhóm Mua nhiều: trái ý chủ shop |
| 16/12 (chủ shop chọn) | Bán chạy giữ kỳ đang có và nút "Đơn lên chưa hủy / Đơn thành công"; thêm 14 ngày, 30 ngày | không mất cách xem nào | hàng nút dài hơn mockup | ước 30 phút | theo đúng mockup: bỏ 2 cách xem |

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|
| 1–7, 7b | bảng bằng chứng của docs/tasks/task-700.md | qua, CI xanh run 49748202244 |
| 7a | chưa làm (cần số mới ở tổng quan) | còn lại |
