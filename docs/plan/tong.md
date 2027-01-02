# Plan tổng: tất cả module

Ngày 23/12/2026. Trang này chỉ đường: mỗi module một tệp, thứ tự làm, quy ước chung. Chi tiết nằm trong từng tệp.

**Luật chung:** nội dung, tên gọi, thứ tự khối theo CRM Nhanh; giao diện đẹp và dễ dùng hơn theo `DESIGN.md`. Chỉ làm luồng chính. Cái chưa làm vẫn hiện, có ổ khóa, không bấm được, trừ mục shop không dùng thì bỏ hẳn (mục "Bỏ khỏi menu"). Không thêm, bớt, đổi tên khi chưa hỏi chủ shop.

**Cách đọc trang này (sửa 24/12, lượt rà trước khi code):** phiên code đọc từ đầu tới hết mục "Chờ chủ shop quyết". Mục "Nhật ký quyết định" ở cuối chỉ để tra vì sao; trong nhật ký dòng sau đè dòng trước, câu đã hết hiệu lực được gạch ngang. Khi nhật ký và plan của module nói khác nhau thì theo plan của module và mục "Quyết định đang hiệu lực".

## Bỏ khỏi menu (chủ shop 02/01/2027)

"Rà soát so với Nhanh, tab nào, menu nào không dùng hoặc không cần thiết thì bỏ đi", rồi "Rà và bỏ nốt". Các mục dưới đây không còn
dòng khóa trên menu. Tệp module nào còn ghi "khóa" cho các mục này thì theo bảng này. Nội dung việc vẫn giữ để dùng khi cần làm
lại. Phần Đơn hàng: bảng "Bỏ khỏi màn" trong `don-hang.md`. Số liệu xem trên Nhanh 02/01/2027, riêng Hình thức chăm sóc, Đổi điểm,
Tồn tổng công ty lấy từ lần xem tháng 12 (`docs/luong-nhanh/`).

| Menu | Bỏ | Vì sao |
|---|---|---|
| Sản phẩm | Nhà cung cấp, Lô sản phẩm | 0 dòng |
| Sản phẩm | Tồn kho | Shop có một kho; xem ở Danh sách sản phẩm, báo cáo Tồn kho theo sản phẩm |
| Sản phẩm | Thời gian lưu kho | Trang báo cáo, 0 báo cáo đã lưu (Nhanh không cho biết có ai mở xem), máy chủ chưa có |
| Sản phẩm | Chi tiết sản phẩm: bảng Kênh bán, tab API | CRM chỉ nối web mới, không nối sàn (chủ shop duyệt 02/01/2027) |
| Kho hàng | Chuyển kho, Phiếu nháp, Hạn mức tồn kho, Vị trí sản phẩm, Tồn tổng công ty, Hàng lỗi | 0 dòng |
| Kho hàng | Dự báo nhập hàng | Như Thời gian lưu kho |
| Kho hàng | Hàng giữ quá lâu | Nhanh không có |
| Kho hàng | Hàng hoàn của đơn cũ | Chủ shop đã bỏ 28/12/2026 |
| Khuyến mãi | Bảng giá, Chiết khấu, Quà tặng, Đổi điểm, Hoa hồng bán hàng | 0 dòng |
| Khách hàng | Nhóm khách hàng | 4 nhóm lập cùng ngày 15/09/2026, shop không dùng (chốt 23/12/2026); các tab danh sách khách thay |
| Khách hàng | Thẻ khách hàng, Hình thức chăm sóc | 0 dòng, 1 dòng |
| Khách hàng | Tab Mua nhiều + sinh nhật trong tháng | Màn Quà sinh nhật thay |
| Kênh bán | Hóa đơn nháp, Bán sỉ, Nợ quà tặng; tab Xác nhận thanh toán của danh sách hóa đơn | 0 dòng; Đơn hàng → Xác nhận thanh toán thay |
| Kênh bán | Lazada, Tiki, Facebook Shop | Chưa nối gian hàng nào, không nằm trong hai sàn làm trước |

**Còn khóa, không bỏ:** In mã vạch (chủ shop 31/12: giữ khóa); Thương hiệu (Nhanh có 3 thương hiệu đang gắn 1.142 sản phẩm); Tồn đầu kỳ (cần
trước ngày chạy thật); Lịch sử sửa xóa của kho (142 dòng, mới nhất 24/12/2026); Góp ý từ website (máy chủ đã nhận, chưa có chỗ xem);
Shopee, Tiktok (plan đã chốt 30/12); Tiền COD (đang làm theo `tien-cod.md`); Live (chủ shop khóa 01/01/2027).

## Các module

Tiến độ từng module xem ở `trang-thai.md`, mục "Đang ở đâu". Cột "Duyệt plan" dưới đây chỉ nói plan đã duyệt chưa.

| Thứ tự | Module | Plan | Duyệt plan | Luồng chính |
|---|---|---|---|---|
| 1 | Đơn hàng | `don-hang.md` | Đã duyệt 23/12 | Lên đơn, xác nhận, gửi SPX, in, hoàn, trả |
| 2 | Sản phẩm | `san-pham.md` | Đã duyệt 24/12 | Danh sách, thêm, sửa, xem tồn từng màu, size |
| 3 | Kho hàng | `kho-hang.md` | Đã duyệt 24/12 | Nhập kho, xuất kho, xem phiếu |
| 4 | Khách hàng | `khach-hang.md` | Đã duyệt 24/12 | Danh sách, xem, thêm, sửa, tạo đơn cho khách |
| 4b | Chăm sóc khách | `cham-soc-khach.md` | Duyệt 28/12; đợt 1 đã nối API, chờ deploy | Việc hôm nay, ghi kết quả, kịch bản, lịch sử, lý do |
| 5 | Tổng quan | `tong-quan.md` | Đã duyệt 24/12 | Doanh thu theo kênh, biểu đồ, đơn đang chờ |
| 6 | Báo cáo | `bao-cao.md` | Đã duyệt 24/12 | Doanh thu, đơn hàng, bán chạy, tồn kho |
| 8 | Cài đặt | `cai-dat.md` | Đã duyệt 24/12 | Nhân viên, SPX, mẫu in, nguồn đơn |
| Cùng Cài đặt | Phân quyền | `phan-quyen.md` | Chủ shop duyệt 24/12 ("nếu làm giống CRM Nhanh thì duyệt") | Đúng như Nhanh: nhóm quyền, bảng tích ô, quyền riêng, thiếu quyền thì ẩn. Thay phần vai trò của việc 2 và việc 9 trong `cai-dat.md` |
| 9 (chủ shop 24/12: làm luôn) | Hộp chat | `hop-chat.md` | Đã duyệt 24/12; plan đã theo Pancake, sửa chỗ còn theo luồng cũ 24/12 | Đọc, trả lời, lên đơn cạnh khung chat |
| Khóa (chủ shop 24/12: chưa làm, khóa menu) | Live | `live.md` | Khóa (chủ shop 23/12 đêm); việc 3, 4 phải viết lại trước khi dựng | Chốt đơn từ bình luận live |
| 7 (chủ shop 23/12: sau Báo cáo, trước Cài đặt) | Khuyến mãi | `khuyen-mai.md` | Đã duyệt 24/12 | Tạo coupon và áp được coupon vào đơn; phần phụ khóa hết |
| 10 (chủ shop 24/12: làm luôn) | CTV | `ctv.md` | Đã duyệt 24/12; luồng chính trước, chương trình vẫn Tắt | Duyệt CTV, hoa hồng, kỳ chi |
| Mở khóa 30/12 (chủ shop: "Mở khóa, làm việc 1") | Sổ kế toán | `ke-toan.md` | Việc 1, 2, 3 xong: máy chủ tính sổ, lưu sổ, màn đã nối API | Đã lên trang thật và nghiệm thu 30/12; còn thử tải Excel, lưu sổ 12 tháng |
| Mở khóa 30/12 (chủ shop: "Chốt, viết plan") | Đối soát COD | `tien-cod.md` | Bản 2, 30/12, chờ duyệt | Nhập tệp đối soát, khớp và chốt, lệch, chưa chuyển tiền, tiền phải hoàn. Chuyển vào menu Đơn hàng |
| Mới 30/12 (chủ shop: "cái này ok", "Chốt, viết plan") | Tích điểm, hạng thành viên | `tich-diem.md` | Bản 1, 30/12, chờ duyệt | Cài đặt tích điểm, 5 hạng, sổ điểm, tiêu điểm khi lên đơn |
| Mới 30/12 (chủ shop: "làm giống như nhanh đang làm", "Viết plan đi") | Hóa đơn điện tử | `hoa-don-dien-tu.md` | Bản 1, 30/12, chờ duyệt | Pháp nhân, ghép tên sản phẩm, nháp và phát hành hóa đơn cho đơn Thành công, điều chỉnh khi hoàn trả; hộ kinh doanh; chạy với hãng giả, chưa chọn hãng |
| 11 (chủ shop 27/12: mở khóa) | Website | `website.md` | Bản 2, đã duyệt 27/12 | Quản lý nhiều website; đợt này chỉ ELIMAZ: Banner, Bộ phối, Hãng giao, Nhận đơn, Cài đặt, Khóa kết nối |
| 12 (chủ shop 30/12: mở khóa) | Kênh bán: cửa hàng, sàn | `kenh-ban.md` | Bản 2, đã duyệt 30/12 | Bán tại quầy (bán lẻ, trả hàng, kết ca) làm trước; Shopee và TikTok Shop chờ shop có gian hàng |
| Gộp vào Đơn hàng | Giao hàng | `giao-hang.md` | Đã duyệt 24/12 | Đưa từng màn về đúng chỗ |

Thứ tự làm là số ở cột Thứ tự (bản chủ shop chốt 20/12, sửa 23/12 và 24/12). Mẫu in và SPX là thứ Đơn hàng cần khi chạy thật; nếu muốn bán thử sớm thì đưa việc 3 của Cài đặt lên trước.

**Chủ shop 23/12 (tối), thứ tự làm:** Đơn hàng, Sản phẩm, Khách hàng, Tổng quan, Báo cáo, Khuyến mãi, Cài đặt. Live chưa làm. Kho hàng xếp **ngay sau Sản phẩm, trước Khách hàng** (đã rà Nhanh tối 23/12: phiếu kho phải chọn sản phẩm đã có; tồn của sản phẩm mới đi vào từ ô Tồn đầu của form sản phẩm; chi tiết ở `docs/luong-nhanh/kho-hang.md`). Kiểm kho chuyển sang nhóm làm.

## Làm gì trước, khóa gì (chủ shop nhắc lại 23/12/2026)

"Chỉ làm những task quan trọng, luồng chính trước; các task phụ để khóa đã, phát triển sau."

**Đợt 1, luồng chính.** Làm lần lượt theo thứ tự. Chủ shop 24/12 (bản gọt): làn màn hình được dựng màn giả của module kế trong lúc module trước chờ chốt, tối đa một module đang chờ chốt; nối API vẫn chờ chốt (`trang-thai.md`):

| Module | Các việc làm | Các việc khóa |
|---|---|---|
| Đơn hàng | 10, 11, phần màn của 7 bổ sung (7a, 7d, 7e), rồi 9 | 12 đến 16 |
| Menu | `giao-hang.md` việc 1, `tien-cod.md` việc 1, `website.md` việc 1, `kenh-ban.md` việc 1: chỉ sắp menu và đặt ổ khóa, làm cùng việc 11 của Đơn hàng | Các việc còn lại của bốn tệp đó, kể cả `giao-hang.md` việc 5 (máy chủ ghi tiền một kiểu) |
| Sản phẩm | 1 đến 9 (Danh mục, Thuộc tính, Xóa sản phẩm mở khóa tối 23/12) | 7b, 10 đến 14 |
| Kho hàng | 1 đến 9, kể cả 4b (sửa, xóa phiếu lập tay) | 10 đến 15 |
| Khách hàng | 1 đến 7, và 11 (Xóa khách) | 8 đến 10, 12 đến 15 |
| Tổng quan | 1 đến 5 | Ads, thông báo, cột "Trả hàng hoàn tiền" của khối Đơn hàng. Khối Số dư ẩn hẳn (chủ shop 24/12) |
| Báo cáo | 1 đến 7 | 8 đến 10 |
| Khuyến mãi | 1 đến 5 | 6 đến 9 |
| Cài đặt | 1, 3 đến 8. Tab Nhân viên (việc 2) và phần quyền (việc 9) do phiên Phân quyền dựng theo `phan-quyen.md` việc 2 đến 5, không dựng ở phiên Cài đặt | 10, 11; Cài đặt → Cửa hàng |
| Hộp chat | 1 đến 9, 9b. Trước việc 1: viết ADR Pancake (chủ shop 24/12: Zalo OA qua Pancake đã test, API thông). 9b đợt này chỉ xóa màn cũ và đường nối thẳng trên giao diện (`hop-chat.md`) | 10, 11; Thêm trang từ màn; gửi ảnh, video tới khi chốt API |
| CTV | 1 đến 6, 8 đến 10 | 7 và các mục khóa ghi trong plan |

**Hộp chat và CTV: làm luôn** (chủ shop 24/12), nằm trong đợt 1, sau Cài đặt: Hộp chat trước, CTV sau. Khuyến mãi (phần Coupon) làm sau Báo cáo, trước Cài đặt (chủ shop 23/12).

**Khóa menu, chưa làm:** Live và Sổ kế toán (chủ shop 24/12). Tới lượt Live thì dùng `live.md`, sau khi Đơn hàng nối xong API thật.

**Khóa, chưa hẹn ngày:** không còn mục nào. Tiền COD mở khóa 30/12, đổi tên Đối soát COD (`tien-cod.md` bản 2). Kênh bán mở khóa 30/12 (`kenh-ban.md` bản 2).

Việc đang khóa thì không dựng màn, không viết API. Chỉ mở khóa khi chủ shop nói. Hai mốc bắt buộc phải mở sớm nằm ở mục "Phải mở khóa trước một mốc".

## Mỗi module đi qua

1. Chủ shop duyệt plan.
2. Xem lại Nhanh những màn plan ghi "chưa mở xem", chỉ xem.
3. Dựng màn thật bằng dữ liệu giả, tự kiểm. Chủ shop chốt giao diện.
4. Nối API; máy chủ thiếu thì bổ sung kèm test. Chạy thử, commit.

## Cần gì, dùng gì

Các mảnh đã dời khỏi màn Đơn hàng ngày 23/12 để mọi module dùng chung. Đều nằm ở `console/src/shared/khung`. Có rồi thì không viết lại. Thiếu thì thêm vào đó, không nhập từ thư mục màn khác (lint chặn).

| Cần | Dùng |
|---|---|
| Chân danh sách, đổi trang | `Pager`, `pageNav`, `SIZES` |
| Ẩn, hiện, ghim cột | `useColumns`, `ColumnMenu` |
| Lọc theo kỳ, giờ trên dòng | `RANGES`, `rangeQuery`, `listTime` |
| Ô tìm có gợi ý | `Suggest`, `useDebounced` |
| Popup nhỏ; khung to để thêm, sửa, xem | `Popup`; `FullDialog` |
| Hỏi lại khi còn chữ chưa lưu | `useLeaveGuard("Sản phẩm")` |
| Mục chưa làm, có ổ khóa | `LockedItem`, `LockedItems`, `LockedMenu` |
| Ô nhập tiền, đọc số tiền; ô chọn có nhãn | `MoneyInput`, `parseMoney`; `PickField` |
| Hiện tiền, SĐT, ngày giờ | `Money`, `formatMoney`, `displayPhone`, `formatDateTime` |
| Ảnh sản phẩm | `Thumb` với `thumbSrc` |
| Quyền của người xem | `usePerms` |
| Nhãn trạng thái đơn, chi tiết đơn mở tại chỗ | `orderSlots` (màn Đơn đăng ký ở `route.tsx`) |
| Báo lỗi; người khác vừa sửa | `failToast`, `isConflict` |
| Gửi lệnh ghi, không ghi hai lần | `useWriteAction` (`console/src/app/idempotency.ts`) |
| Đang tải, trống, lỗi | `LoadingLines`, `EmptyBlock`, `ErrorBlock` |

## Quy ước chung, các plan không nhắc lại

- **Thứ tự mục con của menu** (chủ shop 01/01/2027, thay thứ tự của Nhanh): theo độ quan trọng, việc hằng ngày trước, mục lịch sử cuối cùng. Khai ở `order` trong `route.tsx` và `LOCKED` ở `console/src/app/menu.ts`.
- **Khóa:** hiện đúng chỗ như Nhanh, chữ mờ, có hình ổ khóa, không bấm được. Cuối menu có dòng "Mục có khóa sẽ làm sau". Mục khóa trong menu không mở ra màn làm dở.
- **Bảng:** vừa màn hình, chỉ các dòng cuộn; đầu bảng, chân bảng đứng yên. Có nút Cột để ẩn, hiện, ghim. Phân trang Trước, Sau; 20, 50, 100 dòng. Không có ô thống kê trên đầu danh sách.
- **Thêm, sửa, xem:** mở popup trên danh sách, không chuyển trang. Đóng lại vẫn đúng chỗ đang xem. Nút bỏ ghi "Hủy". Điện thoại là ngăn kéo từ dưới lên.
- **Ô nhập, ô chọn:** đều có chữ gợi ý; lỗi hiện đỏ ngay dưới ô, nói cách sửa.
- **Xong việc:** toast có màu theo kết quả, đóng được, có link tới thứ vừa tạo.
- **Lỗi chung:**
  - Đang tải: khung xám, không vẽ như "0 dòng".
  - Mất mạng, máy chủ lỗi: một câu và nút Thử lại, giữ nguyên thứ đang gõ.
  - Không có quyền: ẩn hẳn, cả mục không được xem lẫn nút không được làm (chủ shop 23/12, `phan-quyen.md`). Ổ khóa chỉ dùng cho chức năng chưa làm.
  - Người khác vừa sửa: báo và cho tải lại, không đè.
  - Bấm Lưu hai lần: chỉ ghi một lần.
- **Component:** chỉ dùng shadcn, màu và chữ theo `DESIGN.md`. Không thao tác nào chỉ hiện khi rê chuột.
- **Kiểm:** 1512, 768, 375; tên dài, nhiều dòng, 0 dòng. Riêng Đơn hàng Phần A đã được chủ shop chốt ở 1512 và 375. Giao diện không viết test; máy chủ giữ đủ test, chỉ chạy ca bị ảnh hưởng.

## Máy chủ còn thiếu, làm ở bước nối API

| Module | Thiếu |
|---|---|
| Sản phẩm | Danh sách kèm từng màu, size với giá vốn và tồn; sắp xếp |
| Kho hàng | Phiếu do đơn hàng sinh ra; lọc theo ID, ngày; tên và ảnh sản phẩm trong phiếu |
| Khách hàng | Địa chỉ, ngày sinh ở danh sách; các tab lọc như Nhanh (số lần mua, chu kỳ mua, số ngày chưa mua) |
| Tổng quan | Lợi nhuận, kỳ trước, số từng ngày theo từng kênh |
| Báo cáo | Chiết khấu, giá vốn, lợi nhuận theo ngày và tháng; bảng trạng thái hai chiều |
| Cài đặt | Thông tin shop, phí ship báo khách, mẫu in |
| Khuyến mãi | Gộp mã lẻ và đợt mã vào một danh sách |

Phần thiếu của Đơn hàng, Hộp chat, Live, CTV, Sổ kế toán: xem trong tệp của từng module.

## Đang khóa nhưng máy chủ đã làm sẵn

Mở khóa chỉ tốn phần giao diện: Hàng lỗi, Nhà cung cấp; Nhãn khách, Gộp khách, Góp ý; Xuất Excel báo cáo, báo cáo hãng, xuất nhập tồn; Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn; Banner, Bộ phối, Nhận đơn. (Kiểm kho, Danh mục, Xóa và khôi phục sản phẩm, khách đã chuyển sang nhóm làm 23–24/12; quyền của nhóm làm theo `phan-quyen.md`.)

## Phải mở khóa trước một mốc

| Trước khi | Phải mở |
|---|---|
| Website mới nhận đơn thật | Yêu cầu về đơn hàng (`don-hang.md`, việc 15): khách xin hủy, đổi địa chỉ hiện chưa có màn để thấy; Hãng giao, Nhận đơn từ website (`website.md`, việc 4, 5) |
| Bắt đầu bán thật trên CRM | Có tồn ban đầu: gõ ở ô Tồn đầu khi thêm sản phẩm, hoặc đếm cả kho một lần ở Tồn đầu kỳ (`kho-hang.md`, việc 12) |
| Đối chiếu tiền SPX trong CRM | Đối soát (`tien-cod.md`); chưa mở thì đối chiếu tay |

## Câu chủ shop đã chốt (23–24/12)

Cả 11 câu đã chốt. Câu còn mở nằm ở mục "Chờ chủ shop quyết" bên dưới.

| # | Câu hỏi | Tạm làm | Ảnh hưởng |
|---|---|---|---|
| 1 | Menu: gộp "Giao hàng" vào Đơn hàng, "Tiền COD" vào Báo cáo như bản 20/12, hay để riêng như màn đang có? Nhanh để Đối soát trong Đơn hàng | **Chốt 23/12:** gỡ mục Giao hàng, gộp vào Đơn hàng, luồng như Nhanh. Tiền COD: khóa lại đã, chưa dời chỗ | Mọi module |
| 2 | Giá vốn: gõ tay một số, hay nhập hàng giá mới thì tự đổi? Máy chủ chưa tự đổi | **Chốt 23/12:** giống Nhanh; cái quan trọng thì làm, không thì hiện khóa. Chi tiết ở `san-pham.md`, mục Chưa rõ | Sản phẩm, Kho, lợi nhuận |
| 3 | Nhân viên bán hàng có được thấy giá vốn không? | **Chốt 23/12:** giống Nhanh. Bảng quyền của Nhanh: "Xem giá nhập sản phẩm" chỉ NV thu mua, Thủ kho, Giám đốc có; NV bán hàng không | Sản phẩm, quyền |
| 4 | Trạng thái sản phẩm: "Mới" nghĩa là chưa bán, "Hết hàng" máy tự hiện khi còn 0, được không? | **Chốt 23/12:** giống Nhanh, đủ bốn tên Mới, Đang bán, Ngừng bán, Hết hàng | Sản phẩm |
| 5 | Phiếu kho đã lưu: Nhanh cho sửa, xóa; CRM không cho, sai thì lập phiếu ngược. Chấp nhận không? | **Chốt 24/12:** làm giống Nhanh, cho sửa, xóa phiếu lập tay; máy chủ phải bổ sung | Kho |
| 6 | Có mở sớm Kiểm kho không? Shop đang dùng trên Nhanh, máy chủ có sẵn | **Chốt 23/12 (tối):** làm. Trên Nhanh shop có 131 phiếu kiểm kho; 90 ngày có 87 phiếu bù trừ | Kho |
| 7 | Khuyến mãi: luồng chính chỉ Coupon, đúng không? | **Chốt 23/12:** tạo coupon và áp được coupon đó; phần phụ khóa hết | Khuyến mãi |
| 8 | Cấp độ và Nhóm khách trên Nhanh: shop có đang dùng thật không? | **Chốt 23/12:** shop không dùng, khóa | Khách hàng |
| 9 | Tổng quan: bỏ việc cần làm, mục tiêu ngày, khách sinh nhật (yêu cầu 16/12), chỉ giữ các khối của Nhanh? | **Chốt 23/12:** không giữ; làm mới giống Nhanh, thể hiện được các con số, linh hoạt hơn Nhanh | Tổng quan |
| 10 | 5 tab đối soát dành cho đơn gửi qua Nhanh, các mục dựng web của Nhanh, và Kênh bán: bỏ hẳn, hay hiện khóa? | **Chốt 23/12:** 5 tab đối soát bỏ; các mục dựng web của Nhanh hiện khóa; Kênh bán hiện trên menu, có khóa (chủ shop đổi lại tối 23/12); mọi thứ liên quan Tiền COD khóa hết | Tiền COD, Website, Kênh bán |
| 11 | Dùng 6 vai trò của CRM thay 14 nhóm quyền của Nhanh? | **Chốt 23/12:** đúng như Nhanh, đủ 14 nhóm, theo `phan-quyen.md` | Cài đặt |

## Quyết định đang hiệu lực (gộp tới 24/12)

Bản gộp của nhật ký bên dưới. Chi tiết nằm trong plan từng module.

- **Luật gốc:** làm giống Nhanh; cái quan trọng thì làm, cái không thì hiện khóa. Chỉ tập trung luồng chính, không rà kỹ luồng shop không dùng. Dữ liệu Nhanh chỉ kéo về để thử, không chuyển toàn bộ sang CRM.
- **Đơn hàng:** có Xóa đơn và tab Lịch sử sửa xóa như Nhanh (việc 7e). Tạo phiếu trả hàng bấm được ở mọi trạng thái; chặn trả quá số đã mua. Lý do hủy chép của Nhanh. Không có trạng thái "Đang xác nhận", không có Nháp, không có Duyệt giảm giá. Tên trạng thái chỉ dùng của Nhanh. Cho bán âm. Form Thêm đơn bắt nhập địa chỉ. Mỗi khách nhiều địa chỉ; tab Lịch trình giữ; chỉ nối SPX. Copy đơn, lọc theo Mã vận đơn và Sản phẩm: làm. Khóa: đặt cọc, chuyển khoản trước, gắn nhãn đơn.
- **Sản phẩm:** Danh mục, Thuộc tính (thêm, sửa, xóa), Xóa sản phẩm: làm. Bốn trạng thái Mới, Đang bán, Ngừng bán, Hết hàng. Cột "Bán" là biểu tượng trạng thái bán. Phân trang theo sản phẩm cha. Giá vốn bình quân gia quyền, tính lại sau mỗi lần nhập; phiếu xuất không đổi giá vốn. Khóa: In mã vạch, Xuất Excel, tab Website, đổi trạng thái nhiều sản phẩm, xóa nhiều dòng, ô Danh mục của thuộc tính.
- **Kho hàng:** sửa, xóa phiếu lập tay như Nhanh, không giới hạn ngày (ô cài đặt khóa). Kiểm kho làm, nhiều phiếu mở.
- **Khách hàng:** Xóa khách làm. Tab "Mua nhiều" tính theo số lần mua (từ 4), số lần mua là số hóa đơn mua hàng. Cấp độ, Nhóm khách khóa.
- **Tổng quan:** chỉ các khối của Nhanh. Số dư ẩn hẳn. Khối Đơn hàng làm, cột "Trả hàng hoàn tiền" khóa. Doanh thu là mọi đơn giao hàng tạo trong kỳ, không trừ hủy, không trừ hoàn. Ô chọn kỳ có 9 lựa chọn.
- **Báo cáo:** luồng và giao diện giống Nhanh, không mang số cũ sang. Báo cáo đơn theo trạng thái: 17 cột chi tiết (Nhanh có 18, CRM bỏ "Đang xác nhận"); Doanh thu ở đây trừ Hết hàng và Xác nhận hoàn. Giá vốn lưu lúc xuất kho.
- **Khuyến mãi:** chỉ Coupon: tạo và áp được vào đơn. Phần phụ khóa.
- **Phân quyền:** đúng như Nhanh, 14 nhóm, bảng tích ô, quyền riêng từng người; thiếu quyền thì ẩn hẳn, ổ khóa chỉ cho chức năng chưa làm. Công tắc xem dữ liệu: 3 làm, 15 khóa (24/12 khóa thêm công tắc khách hàng phụ trách); bấm là lưu ngay. Đổi nhóm của một người thì quyền riêng bị xóa. Đăng nhập thẳng bằng tên đăng nhập và mật khẩu, không qua Cloudflare Access, có khóa khi gõ sai nhiều lần; 2 lớp để sau. Cần ADR mới thay ADR-35 trước khi code (`phan-quyen.md`).
- **Hộp chat:** dựng lại, chỉ Facebook và Zalo OA qua Pancake; ảnh, video gửi thẳng qua Pancake, không lưu ở máy chủ.
- **CTV:** luồng chính trước, chương trình vẫn Tắt. Hoa hồng 10%, duyệt theo trạng thái đơn và số ngày chờ của CRM, không cần tiền thu hộ đã về. Xóa CTV chỉ gắn cờ đã xóa, giữ hồ sơ nhận tiền.
- **Khóa menu:** Live, Sổ kế toán. **Khóa hết:** Tiền COD, Kênh bán (vẫn hiện trên menu). Website: mở khóa 27/12, làm ELIMAZ trước (`website.md`). Giao hàng gộp vào Đơn hàng.

## Chờ chủ shop quyết (rà 24/12, trước khi code)

Lượt rà 24/12 so plan với máy chủ thật và nêu ra gần 50 câu. Chủ shop 24/12: phiên rà tự xử lý câu kỹ thuật, câu Nhanh đã có đáp án và câu luật đã chốt trả lời được; chỉ hỏi chủ shop điều thật sự cần. Đáp án từng câu nằm ở mục "Rà 24/12: đã chốt và còn chờ" cuối mỗi plan. Ba câu cuối chủ shop chốt 24/12 ("OK theo đề xuất"): khóa công tắc "chỉ thấy khách gắn cho mình phụ trách"; đăng nhập thẳng bằng tên đăng nhập và mật khẩu, viết ADR mới thay ADR-35; xóa CTV giữ hồ sơ nhận tiền. **Không còn câu nào chờ chủ shop.**

Phiên rà tự chốt ở vùng tiền, tồn, quyền; chủ shop muốn khác thì nói:
- Phiếu trả ở đơn chưa Thành công làm đúng như Nhanh: máy chủ không đối chiếu đơn gốc đã thu tiền, đã xuất hàng chưa (`don-hang.md`).
- Giá vốn: tồn bằng 0 hoặc âm lúc nhập thì lấy giá của phiếu nhập; tính trên tổng tồn mọi kho; sửa, xóa phiếu nhập thì tính lại (`san-pham.md`).
- Sửa, xóa phiếu nhập làm tồn âm: chặn (`kho-hang.md`).
- Cài đặt đơn hàng, Cài đặt vận chuyển: hiện đủ mục, khóa hết vì máy chủ chưa có (`cai-dat.md`).
- Hộp chat việc 9b: xóa màn cũ và đường nối thẳng trên giao diện; code Facebook, Zalo ở máy chủ giữ tới khi quyết về Live (`hop-chat.md`).
- Quyền mặc định của Hộp chat và CTV theo nhóm (`phan-quyen.md`).

Bốn điểm phiên dựng module xem lại trên Nhanh (chỉ xem) ở bước 2: đường mở lịch sử nhập xuất từ danh sách sản phẩm; hai tab Chưa kích hoạt, Ngừng khuyến mại; Lợi nhuận ở Tổng quan; tập đơn của Sản phẩm bán chạy.

Việc phiên dựng mỗi module tự làm trước khi dựng: bảng "nút nào cần dòng quyền nào" (`phan-quyen-bang-khop.md`).

## Nhật ký quyết định

Chỉ để tra. Dòng sau đè dòng trước; câu gạch ngang đã hết hiệu lực.

Chủ shop đã trả lời 23/12: Sổ kế toán chỉ vẽ, chưa dùng (24/12 đổi lại: khóa menu, không vẽ); CTV làm giống các bên khác (hoa hồng 10%, đã chốt); Hộp chat gửi ảnh, video thẳng qua Pancake, không lưu trên máy chủ. Câu còn lại của từng module nằm ở cuối tệp của nó.

Chủ shop trả lời thêm 23/12 (tối): quy tắc cho mọi module là làm giống Nhanh, cái quan trọng thì làm, cái không thì hiện khóa. Báo cáo: không mang số cũ của Nhanh sang, nhưng luồng, nghiệp vụ và UI/UX báo cáo phải giống Nhanh, **quan trọng**. Các câu 1, 2, 3, 4, 6, 7, 8, 9, 10 ở bảng trên đã chốt; câu 5 (sửa, xóa phiếu kho) chốt 24/12: làm giống Nhanh. **Cho bán âm:** đơn nhân viên lên trong CRM được bán vượt tồn như Nhanh; việc máy chủ ở `don-hang.md`, việc 9.

**Chủ shop 28/12:** mở khóa Yêu cầu về đơn hàng, Đặt cọc và Chuyển khoản, Cần gọi lại, Chuyển chậm, tab Website của sản phẩm, Chiến dịch, Quà sinh nhật, Flash sale. Mục nào trong số này còn ghi khóa ở dưới thì theo dòng này.

**Chủ shop 23/12 (đêm):**
- Dữ liệu Nhanh chỉ kéo về để thử, **không chuyển toàn bộ dữ liệu sang CRM**.
- Khóa: Live; Website; Tiền COD; In mã vạch; Xuất Excel; tab Website của sản phẩm; đặt cọc, chuyển khoản trước ở đơn bán; đổi trạng thái nhiều sản phẩm; gắn nhãn đơn.
- Mở khóa ở Sản phẩm: Danh mục, Thuộc tính (thêm màu, size mới), Xóa sản phẩm. Mở khóa ở Đơn hàng: Copy đơn hàng, lọc theo Mã vận đơn và Sản phẩm.
- Hộp chat: **đập đi xây lại cả module**; chỉ nối đa kênh Facebook, Zalo OA qua Pancake; xóa hết luồng cũ (`hop-chat.md`).
- CTV: làm đúng đề bài, luồng chính trước, chạy và vận hành thật được, không cần phức tạp (`ctv.md`).

**Chủ shop 24/12: các chỗ còn khác Nhanh thì làm cho giống hết, trừ những gì đã chốt giữ.** Đổi theo Nhanh: sửa, xóa phiếu kho lập tay; kiểm kho nhiều phiếu mở; tên trạng thái đơn chỉ dùng của Nhanh; đơn trả có trạng thái như Nhanh; mở khóa Xóa khách. Giữ nguyên vì chủ shop đã chốt: ~~không có Xóa đơn;~~ (hết hiệu lực: lượt chốt tiếp 24/12 làm Xóa đơn, `don-hang.md` việc 7e) mỗi khách nhiều địa chỉ; tab Lịch trình; chỉ nối SPX. **Đăng nhập:** chủ shop 24/12 chốt làm giống Nhanh (tên đăng nhập và mật khẩu; đăng nhập 2 lớp chưa làm, để sau). Là việc máy chủ ở vùng quyền và bảo mật, cần yêu cầu riêng và ADR mới; chi tiết ở `phan-quyen.md`. ~~Lập phiếu trả ở đơn chưa giao xong: chủ shop 24/12 chốt hiện như Nhanh nhưng khóa, vì shop không dùng.~~ (hết hiệu lực: lượt chốt tiếp 24/12 bỏ khóa, phiếu trả mở ở mọi trạng thái.)

**Trạng thái 24/12:** phiên rà soát đã đối chiếu với Nhanh các plan Đơn hàng, Sản phẩm, Kho hàng, Khách hàng, Tổng quan, Báo cáo, Khuyến mãi, Cài đặt. Mọi câu hỏi nêu ra chủ shop đã trả lời, kể cả Đăng nhập (làm giống Nhanh). **Chủ shop duyệt các plan ngày 24/12/2026** (lời trong chat: "Duyệt"): Sản phẩm, Kho hàng, Khách hàng, Tổng quan, Báo cáo, Khuyến mãi, Cài đặt, Giao hàng, Tiền COD, Website, Kênh bán, CTV, Hộp chat. Dựng màn theo thứ tự ở trên; mỗi màn dựng xong vẫn cần chủ shop chốt giao diện.

**Rà lại lần cuối 24/12 (sáng), sau khi chủ shop duyệt.** Đọc lại toàn bộ plan và mở lại Nhanh (chỉ xem). Đã sửa: Tổng quan thiếu ba khối của Nhanh (Sản phẩm bán chạy, Tồn kho: làm; Số dư: sau đó chủ shop bảo ẩn), khối Đơn hàng theo gian hàng có số thật ở dòng "Ngoại sàn" nên chuyển sang làm, ô chọn kỳ có 9 lựa chọn chứ không phải 3, Doanh thu ở Tổng quan tính trên đơn tạo trong kỳ; Báo cáo đơn theo trạng thái: chép đủ lựa chọn của hai ô lọc và hai tab; Đơn hàng: ghi luật đơn chưa có địa chỉ, sửa chỗ còn ghi đơn trả "Thành công ngay"; Sản phẩm: xóa nhiều dòng vẫn khóa, ô Danh mục của thuộc tính khóa vì máy chủ chưa có; Kho, Cài đặt, Tiền COD, Website: sửa các câu còn theo bản cũ. Chi tiết trong từng tệp.

**Chủ shop trả lời 24/12 (sáng), sau lần rà cuối.** Đã kéo `main` về nhánh này trước khi sửa: `main` không có nội dung nào mới hơn (chỉ hơn 3 lần gộp pull request của chính nhánh này). Tổng quan: Số dư ẩn, khối Đơn hàng làm, Đơn mới không cố định 5 dòng, doanh thu tính như Nhanh (mọi đơn tạo trong kỳ thuộc 4 loại đơn giao hàng, không trừ hủy, không trừ hoàn; bản sáng ghi "trừ đơn hủy" là sai, đã sửa trưa 24/12), không thêm khối ngoài của Nhanh. Báo cáo đơn theo trạng thái: chép đủ cột chi tiết và công thức gộp của Nhanh (Nhanh có 18 cột; CRM hiện 17 vì bỏ "Đang xác nhận", xem `bao-cao.md` việc 3). Thuộc tính: Sửa, Xóa chuyển sang làm. Đơn thiếu địa chỉ: đã kiểm máy chủ, ghi phần còn thiếu. Hộp chat, CTV: làm luôn. Live: khóa menu. Cửa hàng (kho): ghi ở `cai-dat.md`. **Chủ shop trả lời tiếp 24/12 (trưa):** hoa hồng CTV duyệt theo trạng thái đơn và số ngày chờ của chính CRM, bỏ điều kiện tiền thu hộ đã về (`ctv.md`); Zalo OA đã nối Pancake; Sổ kế toán khóa menu, chưa làm; cột "Trả hàng hoàn tiền" của khối Đơn hàng ở Tổng quan khóa.

**Chốt dứt điểm Tổng quan, 24/12 (trưa).** Đối từng số với báo cáo và danh sách đơn của Nhanh: doanh thu bảng Kênh bán khớp cả số đơn lẫn tiền (mọi đơn 4 loại giao hàng tạo trong kỳ, không trừ hủy, hoàn); khối Đơn hàng: ô Đang đóng gói gồm cả Đã xác nhận, ô Đơn mới là đơn Mới, Chờ xác nhận không ô nào tính, "N ngày" là hôm nay cộng N ngày trước; cột Trả hàng hoàn tiền là của đơn sàn, khóa. Báo cáo đơn theo trạng thái: Doanh thu trừ cả Hết hàng và Xác nhận hoàn. Chi tiết ở `tong-quan.md` việc 1, 3 và `bao-cao.md` việc 3.

**Rà cuối để chốt, 24/12 (chiều).** Chủ shop: trạng thái "Đang xác nhận" không dùng, nên CRM không có trạng thái này ở đâu cả (Đơn hàng, Tổng quan, Báo cáo). Mở lại Nhanh (chỉ xem) các chỗ plan còn ghi "chưa mở": khung "Tất cả bộ lọc" của Sản phẩm; Tùy chỉnh hiển thị của báo cáo Kênh bán; các tab của Khách hàng. Hai chỗ plan ghi sai, đã sửa: cột "Bán" của Sản phẩm là biểu tượng trạng thái bán, không phải số đã bán; tab "Mua nhiều" của Khách hàng tính theo số lần mua (từ 4), không theo tiền, và máy chủ đang chia nhóm khác Nhanh nên phải sửa ở bước nối API. Sửa các dòng còn theo bản cũ: số thứ tự trong bảng trên, quyền một người và quyền xem dữ liệu ở `cai-dat.md` (làm, theo `phan-quyen.md`), Sổ kế toán (khóa menu, không vẽ).

### Bản chốt cuối, 24/12 (tối)

Chủ shop: "chốt bản final toàn bộ plan của từng module, còn vấn đề gì thì chốt dứt điểm". Mọi dòng "Chưa rõ" của các plan đã có một trong ba: đã xem Nhanh, chủ shop đã quyết, hoặc chốt theo luật chung kèm lý do. Không còn dòng nào làm theo đoán. (Câu cuối đúng với phần so Nhanh. Lượt rà trước khi code 24/12 so plan với máy chủ và thấy thêm 9 câu, đã lọc còn ba, ở mục "Chờ chủ shop quyết".)

Đã mở Nhanh (chỉ xem) và sửa plan theo:
- **Đơn hàng:** đọc menu thật của mọi trạng thái shop có đơn. Sửa: đơn hãng hủy không còn mã vận đơn thì gửi lại hãng được; đơn hủy còn mã vận đơn có Báo hãng vận chuyển hủy đơn; Khiếu nại chỉ có ở Đang hoàn và Thất bại.
- **Sản phẩm:** Nhanh phân trang theo mọi dòng; CRM theo sản phẩm cha (khác cách bày).
- **Khách hàng:** Số lần mua là số hóa đơn mua hàng.
- **Phân quyền:** mũi tên đỏ có ở tab Phân quyền (một người), bấm thì chép sẵn các ô của nhóm; dựng theo `phan-quyen.md` việc 4.

Năm điều không thể xem bằng cách chỉ đọc. Mỗi điều đã có cách làm, không điều nào chặn việc dựng màn:

| Điều không xem được | Vì sao | CRM làm | Ai gỡ được |
|---|---|---|---|
| Bấm "Tạo phiếu trả hàng" ở Nhanh ra gì | Bấm có thể tạo phiếu thật | **Đã bấm trên đơn test 24/12:** popup chọn Hình thức, rồi mở form đơn trả điền sẵn; chưa Lưu thì chưa tạo gì (`don-hang.md`) | Xong |
| Công thức giá vốn tự tính của Nhanh | Tài liệu của Nhanh không ghi | **Đã thử đủ bằng dữ liệu test 24/12:** bình quân gia quyền, tính lại sau mỗi lần nhập (`san-pham.md`). CRM làm giống | Xong |
| Bật công tắc xem dữ liệu thì màn nhân viên đổi ra sao | Bật là đổi quyền nhân viên thật | **Đã bật thử 24/12 bằng tài khoản [TEST]**, 5 công tắc; kết quả ở `docs/luong-nhanh/phan-quyen.md` mục 5. Công tắc "Báo cáo đơn hàng theo kênh bán" không thấy tác dụng: chủ shop chốt khóa | Xong |
| Số ngày được sửa, xóa phiếu kho shop đang đặt | Số nằm trong form Sửa | **Đã mở xem 24/12:** shop để trống, không giới hạn. CRM: không giới hạn ngày, ô cài đặt khóa | Xong |
| Nút "Khởi tạo phân quyền mặc định" làm gì | Bấm là ghi ngay | Đưa về bảng quyền mặc định đã chép, hỏi lại trước khi ghi | Không cần |

Việc máy chủ lòi thêm trong ngày 24/12, làm ở bước nối API của từng module: tab khách hàng lọc như Nhanh (`khach-hang.md` việc 7); bỏ điều kiện tiền thu hộ khi duyệt hoa hồng (`ctv.md` việc 9); sửa, xóa thuộc tính (`san-pham.md`); lưu giá vốn lúc xuất kho (`bao-cao.md` việc 7).

**Chủ shop trả lời 24/12 (tối), sau bản chốt cuối.** Giá vốn: làm giống Nhanh. CTV: xóa chỉ là chuyển cờ đã xóa, không xóa sạch. Hộp chat: đồng ý, giao diện dùng component dùng chung. Menu đơn với các mục CRM thêm: đồng ý. Không cần mở từng đơn trên Nhanh để so menu. Các module đang khóa không rà lại. **Từ nay chỉ tập trung luồng chính, không rà kỹ các luồng shop không dùng.** Chủ shop cho phép tạo dữ liệu test trên Nhanh để thử rồi xóa, không đụng dữ liệu có sẵn.

**Thử xong bằng dữ liệu test, 24/12 (đêm).** Giá vốn: bình quân gia quyền, tính lại sau mỗi lần nhập. Tạo phiếu trả hàng: popup chọn Hình thức rồi mở form đơn trả điền sẵn. Số ngày sửa, xóa phiếu kho: shop để trống. Điểm mới: form Thêm đơn của Nhanh bắt nhập địa chỉ khách, nên form Thêm đơn của CRM cũng bắt (`don-hang.md`, việc 2).

**Kiểm thêm 24/12 (đêm):** phiếu xuất không đổi giá vốn; Nhanh cho lưu phiếu trả hàng cả khi đơn gốc còn ở trạng thái Mới ~~(CRM vẫn khóa ở đơn chưa Thành công như chủ shop đã chốt)~~ (hết hiệu lực: đoạn "lượt chốt tiếp" ngay dưới).

**Dữ liệu test đã xóa hết khỏi Nhanh, 24/12 (đêm), chủ shop cho phép.** Đã xóa: đơn trả 910862999, đơn 910858697, sáu phiếu kho test (44731 đến 44735 và 44739), sản phẩm `TESTCRM-GV1`. Nhanh không giữ hồ sơ khách nào của đơn test. Kiểm lại: Lịch sử sửa xóa của đơn hàng chỉ ghi đúng hai đơn test; danh sách phiếu kho, sản phẩm, khách hàng không còn dòng test; các phiếu và đơn thật không đổi.

**Chủ shop trả lời 24/12, lượt chốt tiếp.** Xóa đơn: CRM phải có, làm như Nhanh (`don-hang.md`, việc 7e). Tạo phiếu trả hàng: làm giống Nhanh, bỏ khóa ở đơn chưa Thành công (dòng "CRM vẫn khóa" ở đoạn trên hết hiệu lực). Đang xác nhận: Nhanh có tên trạng thái nhưng shop không dùng, CRM không dùng. Duyệt giảm giá: Nhanh không có, CRM bỏ (đã ghi ở `don-hang.md`, việc 9). Hộp chat, CTV theo đề bài của chủ shop: đồng ý.

**Thử lần hai bằng dữ liệu test, 24/12, đã xóa hết.** Tạo một sản phẩm test, một đơn test, hai đơn trả test; kết quả ở `docs/luong-nhanh/don-hang.md`, mục cuối. Đưa vào plan: danh sách lý do hủy chép của Nhanh; luật Xóa đơn và tab Lịch sử sửa xóa; phiếu trả hàng mở ở mọi trạng thái; bán âm đúng như Nhanh. Một chỗ CRM cố ý chặt hơn Nhanh: Nhanh cho trả quá số đã mua, CRM chặn (chủ shop chốt 24/12: "Giữ chặn"). Đã xóa: đơn 910886990, hai đơn trả 910888466 và 910888697, sản phẩm `TESTCRM-GV2`, hồ sơ khách test. Kiểm lại: Lịch sử sửa xóa chỉ có các đơn test; danh sách đơn, sản phẩm, khách, phiếu kho không còn dòng test.

**Hai điều vẫn không thử được, đã rõ vì sao.** (Điều thứ nhất hết hiệu lực: công tắc xem dữ liệu đã bật thử bằng tài khoản [TEST], xem đoạn cuối nhật ký.) Công tắc "Phân quyền xem dữ liệu" áp cho cả shop, bật là đổi quyền của nhân viên thật, và muốn thấy kết quả phải đăng nhập bằng tài khoản nhân viên (phiên rà soát không được nhập mật khẩu). Nút "Khởi tạo phân quyền mặc định" ghi đè bảng quyền của cả shop. CRM làm theo câu mô tả Nhanh ghi trên màn (`phan-quyen.md`, việc 5). Chưa thử đưa đơn test tới Thành công, vì Nhanh không cho xóa đơn Thành công.

**Việc máy chủ của lượt này, đã ghi trong plan từng module:** Xóa đơn, lý do hủy, bỏ chặn phiếu trả (`don-hang.md` việc 9); giá vốn tự tính (`san-pham.md` việc 6, `kho-hang.md` việc 7); lọc sản phẩm theo trạng thái bán (`san-pham.md` việc 6).


**Bật thử công tắc xem dữ liệu, 24/12, đã trả về như cũ.** Chủ shop cho phép và tự đăng nhập tài khoản [TEST]. Kết quả ở `docs/luong-nhanh/phan-quyen.md`, mục 5. Sau khi thử: 18 công tắc đều tắt, tài khoản [TEST] về nhóm Thủ kho với một quyền riêng như trước, dữ liệu test đã xóa. Sáu điểm dưới đây đã sửa vào plan Phân quyền (`phan-quyen.md`) ngày 24/12, chủ shop đồng ý ("Sửa luôn, khóa"); CRM còn làm 4 công tắc, khóa 14:

1. Việc 5, "Bấm từng bước": Nhanh bấm công tắc là lưu ngay, không hỏi lại. Plan đã bỏ bước hỏi lại, theo Nhanh.
2. Việc 5, Cài đặt nâng cao: bật một nhóm rồi Lưu là đủ giới hạn nhóm đó, không cần bật công tắc chính.
3. Việc 5 và việc 7 mục 4, công tắc "nhân viên bán hàng chỉ thấy đơn gắn cho mình": chỉ áp cho tài khoản thuộc nhóm "Nhân viên bán hàng", lọc theo ô "Nhân viên bán hàng" của đơn. Cả hai công tắc đơn hàng đều chặn luôn trang chi tiết đơn của người khác và lọc cả số đếm trên tab.
4. Việc 5, công tắc khách hàng: quyền "Xem toàn bộ khách hàng" miễn giới hạn này; khi bật, ô gợi ý khách chỉ hiện khách khi gõ từ 8 số điện thoại.
5. Việc 5, công tắc "Báo cáo đơn hàng theo kênh bán": không thấy tác dụng trong cách đã thử. Chủ shop chốt 24/12: khóa.
6. Việc 2 và việc 4: đổi nhóm của một người thì quyền riêng của người đó bị xóa, về quyền nhóm. Mục "Chưa rõ" dòng "Bật công tắc xem dữ liệu…" đổi thành đã thử.

**Rà trước khi code, 24/12.** Đọc lại 16 plan và so với máy chủ thật (`openapi/openapi.yaml`, `migrations/`, `queries/`, `internal/`), không mở Nhanh. Tên API và component dùng chung trong plan đều có thật; số việc làm, khóa khớp bảng ở trên. Đã sửa các chỗ plan tự trái nhau hoặc lệch máy chủ mà cách đúng đã rõ; thêm mục "Quyết định đang hiệu lực" và tách nhật ký ở trang này; mỗi plan có mục "Rà 24/12: đã chốt và còn chờ" ở cuối tệp. Tab Nhân viên chỉ còn tả ở `phan-quyen.md`.

**Lọc các câu chờ quyết, 24/12.** Chủ shop: Zalo OA qua Pancake "trước test ok rồi, API thông rồi"; plan Phân quyền "nếu làm giống CRM Nhanh thì duyệt"; đồng ý để phiên rà tự xử lý câu kỹ thuật, câu Nhanh đã có đáp án và câu luật đã chốt trả lời được. Còn ba câu chờ chủ shop, ở mục "Chờ chủ shop quyết". Lượt này không mở Nhanh; bốn điểm cần xem Nhanh để lại cho bước 2 của từng module. **Chủ shop chốt nốt ba câu 24/12 ("OK theo đề xuất"):** không còn câu nào chờ.
