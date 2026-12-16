# Yêu cầu chức năng — Số liệu máy chủ cho Kiểm kho, Phiếu kho, nhóm khách (ux-1612)

Nguồn: giao việc `docs/giao-viec/2026-12-16-phien-1-khach-kho.md` (việc 3 và phần máy chủ của việc 4), mockup
`docs/mockups/ux-1612/` chủ shop chốt 16/12 (dòng "Cần thêm dữ liệu từ máy chủ" của Kiểm kho, Phiếu kho), phần A của
`docs/yeu-cau/2026-12-16-cham-soc-khach-huong-dan.md`. Ba task, mỗi task một commit và một lượt reviewer. Số task
695–697 (694 đã dùng, phiên 2 giữ 700–704).

## Phần chủ shop điền

**Mục tiêu:** nhân viên kho xem lại các lần kiểm cũ và thấy ngay mỗi phiếu kho bao nhiêu cái, bao nhiêu tiền; chủ shop
thấy các nhóm khách mình tự cài thành tab trên màn Khách.

**Ai dùng, ở màn nào:** Kiểm kho (`/kho/kiem-kho`), Phiếu kho (`/kho/phieu`), Khách hàng (`/khach`).

**Các ca** (mỗi ca thành một test):

| # | Task | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|---|
| 1 | 695 | Thường | Kho Hà Đông có 3 phiên kiểm: KK-000006 ghi sổ 14/12 (212 mã đếm, tổng chênh −2 cái), KK-000005 hủy, KK-000004 đang mở | `listStocktakes` trả 3 phiên, mới nhất trước: mã, kho, trạng thái, giờ mở, giờ ghi sổ, người mở (tên), số mã đã đếm, tổng chênh (cái), số mã chênh |
| 2 | 695 | Khó | Phiên mở sổ (kind opening) cùng kho | Không có trong danh sách (đã có `listOpeningStocktakes` riêng) |
| 3 | 695 | Khó | Phiên chưa đếm mã nào | Số mã 0, chênh 0 (không NULL) |
| 4 | 695 | Bị chặn | Người chỉ có `inventory.read` ở kho Cầu Giấy | Chỉ thấy phiên của Cầu Giấy; không có quyền đọc kho nào → danh sách rỗng |
| 5 | 695 | Thường | 60 phiên | Trang 50 phiên + con trỏ; trang sau 10 phiên |
| 6 | 696 | Thường | Phiếu nhập PN-000128: 3 dòng 20, 18, 10 cái, giá nhập 180.000 ₫ | `listStockDocuments` mỗi phiếu có `totalUnits` = 48, `totalValue` = 8.640.000 |
| 7 | 696 | Khó | Phiếu điều chỉnh +3 và −5; phiếu xuất 2 dòng không giá | `totalUnits` = −2 (cộng có dấu) và 2; `totalValue` không có (chỉ phiếu có đủ giá nhập mới có) |
| 8 | 696 | Khó | Phiếu nháp chưa có dòng | `totalUnits` = 0, không có `totalValue` |
| 9 | 697 | Thường | Nhãn "VIP" có quy tắc (tổng chi ≥ 5tr), nhãn "Hay hỏi size" không | `listCustomerTags`: VIP `hasRule: true`, nhãn kia `false` |
| 10 | 697 | Thường (màn) | Có 2 nhãn có quy tắc | Màn Khách thêm 2 tab nhóm cạnh 5 nhóm dựng sẵn, mỗi tab có số khách (`countCustomers` theo nhãn); nút "Cài đặt nhóm" thấy ngay ở đầu danh sách |

**Không làm:** giá trị chênh lệch của lần kiểm (cần giá vốn từng mã, ghi "Việc phát hiện thêm"); phạm vi "Một nhóm hàng"
khi kiểm (hành vi mới, cần API mở phiên theo nhóm, việc riêng); % doanh số của nhóm (phần A sau); tổng số phiếu mỗi trạng
thái (tab chỉ đếm Nháp ở màn).

**Anh bấm thử trên crm-thu:** Kiểm kho → khung phải "Các lần kiểm gần đây" có phiên vừa ghi sổ, chênh đúng số; Phiếu kho
→ cột Số cái, Giá trị khớp tổng trong phiếu; Khách → cài một nhóm có điều kiện, tab nhóm hiện kèm số khách.

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop:**

1. Cột "Mã đã đếm" mockup ghi "212 / 212" (đã đếm / phải đếm). Kiểm kho thường không có danh sách "phải đếm" (chỉ phiên
   mở sổ có), nên đề xuất chỉ ghi số mã đã đếm, kèm "N mã chênh". Đồng ý không?
2. Giá trị phiếu: chỉ hiện khi mọi dòng có giá nhập (phiếu nhập); phiếu xuất, hàng lỗi, điều chỉnh để "—". Đồng ý không?

**Kế hoạch** (gọn nhất qua hết các ca):

- 695: thêm `GET /api/v1/inventory/stocktakes` (`listStocktakes`, `inventory.read`, lọc theo kho người gọi được đọc như
  `listOpeningStocktakes`), một câu sqlc gộp dòng đếm (`count`, `sum(delta)`, `count(*) FILTER (delta <> 0)`), phân trang
  con trỏ như danh sách phiếu kho. Không migration. Màn Kiểm kho thêm khung "Các lần kiểm gần đây".
- 696: `StockDocument` thêm `totalUnits` (int) và `totalValue` (đồng, chỉ khi đủ giá) ở danh sách; câu sqlc danh sách
  thêm gộp dòng. Không migration. Màn Phiếu kho thêm cột Số cái, Giá trị.
- 697: `CustomerTag` thêm `hasRule`; câu sqlc `listCustomerTags` thêm `EXISTS` quy tắc. Màn Khách thêm tab nhóm và nút.
- Mỗi task: test thất bại trước (database thật, chạy qua `ci-task.sh`), `make gen`, reviewer (695, 696 vùng kho: model
  opus), commit.

**Chủ shop duyệt:** OK 16/12 ("code đi"); hai câu hỏi theo đề xuất của agent (chỉ số mã đã đếm + số mã chênh; giá trị chỉ khi mọi dòng có giá nhập).

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 16/12 | (đề xuất) Gộp số đếm trong câu SQL lúc đọc, không thêm cột lưu sẵn | Không migration, số luôn khớp dòng đếm | Mỗi lần mở màn gộp dòng của 50 phiên (ước vài ms với chỉ mục `stocktake_lines_stocktake`, chưa đo) | Ước 1 ngày / gần 0 | Cột tổng lưu sẵn: đọc nhanh hơn, thêm migration và chỗ phải giữ khớp |
| 16/12 | (đề xuất) Tổng phiếu cũng gộp lúc đọc danh sách | Như trên | Danh sách 50 phiếu × số dòng (tối đa 500 dòng/phiếu) | Ước 0,5 ngày / gần 0 | Như trên |
| 16/12 | (đề xuất) Cờ `hasRule` trên nhãn thay vì gọi `getCustomerTagRule` từng nhãn | Một lần gọi | Đổi hợp đồng (thêm trường, không phá) | Ước 0,5 ngày / 0 | Màn gọi N lần: không đổi máy chủ, chậm khi nhiều nhãn |

## Kết quả

(chưa làm)
