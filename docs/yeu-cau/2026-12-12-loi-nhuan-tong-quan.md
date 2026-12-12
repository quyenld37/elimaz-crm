# Yêu cầu chức năng — Lợi nhuận gộp ở Tổng quan

Chủ shop duyệt bằng lời ngày 12/12/2026 ("có thêm cột lợi nhuận nhé"). Các lựa chọn thiết kế bên dưới do agent chọn, ghi rõ
đánh đổi để chủ shop sửa nếu không đồng ý.

## Phần chủ shop

**Mục tiêu:** chủ shop mở Tổng quan thấy **Lợi nhuận gộp** của kỳ đang xem, kèm so sánh với kỳ trước (tăng xanh, giảm đỏ),
để biết bán được bao nhiêu tiền lãi chứ không chỉ doanh số.

**Ai dùng, ở màn nào:** người có quyền xem doanh số (`report.sales.read`) mở Tổng quan; ô mới nằm cạnh ô doanh số.

**Các ca**

| # | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Kỳ có 2 đơn chưa hủy. Đơn A: 2 áo, giá bán 300.000, giá vốn 180.000, không giảm giá. Đơn B: 1 váy, giá bán 500.000, giá vốn 320.000, giảm 50.000 | Lợi nhuận gộp = (2×300.000 − 2×180.000) + (500.000 − 50.000 − 320.000) = 240.000 + 130.000 = **370.000** |
| 2 | Khó | Đơn C có 1 dòng thiếu giá vốn (biến thể chưa nhập giá vốn), 1 dòng có giá vốn | Dòng thiếu giá vốn **không** tính vào lợi nhuận; ô ghi "n dòng chưa có giá vốn" để không hiểu nhầm là lãi |
| 3 | Khó | Đơn đã hủy trong kỳ | Không tính vào lợi nhuận (cùng quy tắc "đơn chưa hủy" của doanh số) |
| 4 | Khó | Không có dòng nào có giá vốn | Ô hiện "Chưa có giá vốn" (không hiện 0 đ, vì 0 đ là lãi bằng 0) |
| 5 | Lỗi / bị chặn | Người không có quyền xem doanh số | Không thấy ô Lợi nhuận, API không trả số lợi nhuận |
| 6 | Thường | Kỳ trước lãi 200.000, kỳ này lãi 370.000 | Ô hiện mức tăng +85% màu xanh; ngược lại giảm thì đỏ |

**Không làm:** lợi nhuận theo kênh, theo ngày, theo sản phẩm; chụp giá vốn lúc bán; trừ phí ship, phí sàn, chi phí khác.

**Anh sẽ bấm thử thế nào trên crm-thu:** mở Tổng quan, chọn kỳ có đơn; thấy ô "Lợi nhuận gộp" cạnh doanh số; vào Sản phẩm
sửa giá vốn một biến thể rồi tải lại Tổng quan thấy số đổi.

## Phần agent

**Câu hỏi cho chủ shop:** (đã chọn mặc định, sửa nếu không đồng ý)
1. Giá vốn lấy theo **giá vốn hiện tại** của biến thể (đơn không lưu giá vốn lúc bán). Khi anh sửa giá vốn, lợi nhuận của
   đơn cũ đổi theo. Muốn lợi nhuận cũ đứng yên thì phải thêm cột chụp giá vốn lúc lên đơn (việc lớn hơn, đổi vùng đơn).
2. "Lợi nhuận gộp" = tiền hàng sau giảm − giá vốn, **chưa** trừ ship, phí sàn, chi phí khác.

**Kế hoạch:** thêm một câu truy vấn riêng cho ô "đơn chưa hủy" (cùng tập đơn và quyền xem như doanh số): tổng
`order_items.net_amount` trừ tổng `quantity × variants.cost_price` của các dòng **có** giá vốn, kèm số dòng thiếu giá vốn.
Thêm hai trường `grossProfit`, `linesMissingCost` vào báo cáo Tổng quan và vào phần kỳ trước (để so sánh). Màn Tổng quan
thêm một ô KPI dùng lại kiểu ô doanh số (mũi tên xanh/đỏ có sẵn).

| Phương án | Được | Mất / rủi ro | Tốn |
|---|---|---|---|
| A (chọn): giá vốn hiện tại, một câu truy vấn thêm | gọn, không đổi vùng đơn, không migration | lợi nhuận đơn cũ đổi khi sửa giá vốn | một lần: nửa ngày; mỗi lần mở Tổng quan thêm một truy vấn nhỏ (ước, chưa đo) |
| B: chụp giá vốn lúc lên đơn | lợi nhuận cũ đứng yên, đúng nghiệp vụ kế toán hơn | đổi vùng đơn (migration, tạo đơn, sửa đơn, đơn từ web, nhập đơn cũ), rủi ro cao | một lần: vài ngày; mỗi lần: không đáng kể |

**Chủ shop duyệt:** OK ngày 12/12/2026 cho ô Lợi nhuận; phương án A (agent chọn, chưa hỏi lại).

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 12/12/2026 | Lợi nhuận gộp theo giá vốn hiện tại, chỉ tổng toàn kỳ | gọn, không đổi vùng đơn | số đơn cũ đổi khi sửa giá vốn | nửa ngày (ước) | chụp giá vốn lúc bán (phương án B) |

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|
