# Plan tổng: tất cả module

Ngày 23/12/2026. Trang này chỉ đường: mỗi module một tệp, thứ tự làm, quy ước chung. Chi tiết nằm trong từng tệp.

**Luật chung:** nội dung, tên gọi, thứ tự khối theo CRM Nhanh; giao diện đẹp và dễ dùng hơn theo `DESIGN.md`. Chỉ làm luồng chính. Cái chưa làm vẫn hiện, có ổ khóa, không bấm được. Không thêm, bớt, đổi tên khi chưa hỏi chủ shop.

## Các module

| Thứ tự | Module | Plan | Trạng thái | Luồng chính |
|---|---|---|---|---|
| 1 | Đơn hàng | `don-hang.md` | Đã chốt giao diện; còn việc 10, 11, 9 | Lên đơn, xác nhận, gửi SPX, in, hoàn, trả |
| 2 | Sản phẩm | `san-pham.md` | Chờ duyệt | Danh sách, thêm, sửa, xem tồn từng màu, size |
| 3 | Kho hàng | `kho-hang.md` | Chờ duyệt | Nhập kho, xuất kho, xem phiếu |
| 4 | Khách hàng | `khach-hang.md` | Chờ duyệt | Danh sách, xem, thêm, sửa, tạo đơn cho khách |
| 5 | Tổng quan | `tong-quan.md` | Chờ duyệt | Doanh thu theo kênh, biểu đồ, đơn đang chờ |
| 6 | Báo cáo | `bao-cao.md` | Chờ duyệt | Doanh thu, đơn hàng, bán chạy, tồn kho |
| 7 | Cài đặt | `cai-dat.md` | Chờ duyệt | Nhân viên, SPX, mẫu in, nguồn đơn |
| Cùng Cài đặt | Phân quyền | `phan-quyen.md` | Đã ghi plan, chưa code; code sau khi gộp nhánh vào main (chủ shop 23/12) | Đúng như Nhanh: nhóm quyền, bảng tích ô, quyền riêng, thiếu quyền thì ẩn. Thay phần vai trò của việc 2 và việc 9 trong `cai-dat.md` |
| Sau 7 module | Hộp chat | `hop-chat.md` | Chờ duyệt | Đọc, trả lời, lên đơn cạnh khung chat |
| Sau khi Đơn hàng nối API | Live | `live.md` | Đã duyệt plan | Chốt đơn từ bình luận live |
| Sau 7 module | Khuyến mãi | `khuyen-mai.md` | Chờ duyệt | Đề xuất: chỉ Coupon |
| Sau 7 module | CTV | `ctv.md` | Chờ duyệt | Duyệt CTV, hoa hồng, kỳ chi |
| Nhóm cuối | Sổ kế toán | `ke-toan.md` | Chỉ vẽ màn, chưa dùng (chủ shop 23/12) | Ba sổ doanh thu, dữ liệu giả |
| Khóa hết | Tiền COD | `tien-cod.md` | Chờ duyệt | Để sau |
| Khóa hết | Website | `website.md` | Chờ duyệt | Để sau |
| Khóa hết | Kênh bán: cửa hàng, sàn | `kenh-ban.md` | Chờ duyệt | Để sau |
| Gộp vào Đơn hàng | Giao hàng | `giao-hang.md` | Chờ duyệt | Đưa từng màn về đúng chỗ |

Thứ tự 1 đến 7 là bản chủ shop chốt 20/12. Cài đặt đứng cuối, nhưng mẫu in và SPX là thứ Đơn hàng cần khi chạy thật; nếu muốn bán thử sớm thì đưa việc 3 của Cài đặt lên trước.

## Làm gì trước, khóa gì (chủ shop nhắc lại 23/12/2026)

"Chỉ làm những task quan trọng, luồng chính trước; các task phụ để khóa đã, phát triển sau."

**Đợt 1, luồng chính.** Làm lần lượt, xong module này mới sang module kế:

| Module | Các việc làm | Các việc khóa |
|---|---|---|
| Đơn hàng | 10, 11, rồi 9 | 12 đến 16 |
| Menu | `giao-hang.md` việc 1, `tien-cod.md` việc 1, `website.md` việc 1: chỉ sắp menu và đặt ổ khóa, làm cùng việc 11 của Đơn hàng | Các việc còn lại của ba tệp đó |
| Sản phẩm | 1 đến 6 | 7 đến 14 |
| Kho hàng | 1 đến 7 | 8 đến 15 |
| Khách hàng | 1 đến 7 | 8 đến 15 |
| Tổng quan | 1 đến 5 | Ads, thông báo, gian hàng |
| Báo cáo | 1 đến 7 | 8 đến 10 |
| Cài đặt | 1 đến 8 | 9 đến 11 |

**Đợt 2, sau khi xong đợt 1.** Hộp chat, Live, Khuyến mãi, CTV. Plan đã viết sẵn. Tới lượt thì mới làm; trước đó mục trên menu có ổ khóa. Riêng Live chỉ cần chờ Đơn hàng nối xong API thật, theo `live.md`, nhưng vẫn xếp sau đợt 1.

**Chỉ vẽ, chưa dùng:** Sổ kế toán.

**Khóa, chưa hẹn ngày:** Tiền COD, Website, Kênh bán.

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
| Báo lỗi; người khác vừa sửa | `failToast`, `isConflict` |
| Gửi lệnh ghi, không ghi hai lần | `useWriteAction` (`console/src/app/idempotency.ts`) |
| Đang tải, trống, lỗi | `LoadingLines`, `EmptyBlock`, `ErrorBlock` |

## Quy ước chung, các plan không nhắc lại

- **Khóa:** hiện đúng chỗ như Nhanh, chữ mờ, có hình ổ khóa, không bấm được. Cuối menu có dòng "Mục có khóa sẽ làm sau". Mục khóa trong menu không mở ra màn làm dở.
- **Bảng:** vừa màn hình, chỉ các dòng cuộn; đầu bảng, chân bảng đứng yên. Có nút Cột để ẩn, hiện, ghim. Phân trang Trước, Sau; 20, 50, 100 dòng. Không có ô thống kê trên đầu danh sách.
- **Thêm, sửa, xem:** mở popup trên danh sách, không chuyển trang. Đóng lại vẫn đúng chỗ đang xem. Nút bỏ ghi "Hủy". Điện thoại là ngăn kéo từ dưới lên.
- **Ô nhập, ô chọn:** đều có chữ gợi ý; lỗi hiện đỏ ngay dưới ô, nói cách sửa.
- **Xong việc:** toast có màu theo kết quả, đóng được, có link tới thứ vừa tạo.
- **Lỗi chung:**
  - Đang tải: khung xám, không vẽ như "0 dòng".
  - Mất mạng, máy chủ lỗi: một câu và nút Thử lại, giữ nguyên thứ đang gõ.
  - Không có quyền: ẩn mục không được xem; nút không được làm thì khóa, nói cần quyền gì.
  - Người khác vừa sửa: báo và cho tải lại, không đè.
  - Bấm Lưu hai lần: chỉ ghi một lần.
- **Component:** chỉ dùng shadcn, màu và chữ theo `DESIGN.md`. Không thao tác nào chỉ hiện khi rê chuột.
- **Kiểm:** 1512, 768, 375; tên dài, nhiều dòng, 0 dòng. Giao diện không viết test; máy chủ giữ đủ test, chỉ chạy ca bị ảnh hưởng.

## Máy chủ còn thiếu, làm ở bước nối API

| Module | Thiếu |
|---|---|
| Sản phẩm | Danh sách kèm từng màu, size với giá vốn và tồn; sắp xếp |
| Kho hàng | Phiếu do đơn hàng sinh ra; lọc theo ID, ngày; tên và ảnh sản phẩm trong phiếu |
| Khách hàng | Địa chỉ, ngày sinh ở danh sách |
| Tổng quan | Lợi nhuận, kỳ trước, số từng ngày theo từng kênh |
| Báo cáo | Chiết khấu, giá vốn, lợi nhuận theo ngày và tháng; bảng trạng thái hai chiều |
| Cài đặt | Thông tin shop, phí ship báo khách, mẫu in |
| Khuyến mãi | Gộp mã lẻ và đợt mã vào một danh sách |

Phần thiếu của Đơn hàng, Hộp chat, Live, CTV, Sổ kế toán: xem trong tệp của từng module.

## Đang khóa nhưng máy chủ đã làm sẵn

Mở khóa chỉ tốn phần giao diện: Kiểm kho, Hàng lỗi, Danh mục, Nhà cung cấp, Xóa và khôi phục sản phẩm, khách; Nhãn khách, Gộp khách, Góp ý; Xuất Excel báo cáo, báo cáo hãng, xuất nhập tồn; Chiến dịch, Flash sale, Quà sinh nhật; Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn; Banner, Bộ phối, Nhận đơn; Sửa quyền vai trò.

## Phải mở khóa trước một mốc

| Trước khi | Phải mở |
|---|---|
| Website mới nhận đơn thật | Yêu cầu về đơn hàng (`don-hang.md`, việc 15): khách xin hủy, đổi địa chỉ hiện chưa có màn để thấy; Hãng giao, Nhận đơn từ website (`website.md`, việc 4, 5) |
| Chuyển hẳn từ Nhanh sang | Tồn đầu kỳ, Hàng hoàn của đơn cũ (`kho-hang.md`, việc 12, 13) |
| Đối chiếu tiền SPX trong CRM | Đối soát (`tien-cod.md`); chưa mở thì đối chiếu tay |

## Cần chủ shop xác nhận

Mỗi câu có sẵn cách tạm làm; chủ shop chưa trả lời thì làm theo cách tạm.

| # | Câu hỏi | Tạm làm | Ảnh hưởng |
|---|---|---|---|
| 1 | Menu: gộp "Giao hàng" vào Đơn hàng, "Tiền COD" vào Báo cáo như bản 20/12, hay để riêng như màn đang có? Nhanh để Đối soát trong Đơn hàng | Gộp như bản 20/12 | Mọi module |
| 2 | Giá vốn: gõ tay một số, hay nhập hàng giá mới thì tự đổi? Máy chủ chưa tự đổi | Gõ tay | Sản phẩm, Kho, lợi nhuận |
| 3 | Nhân viên bán hàng có được thấy giá vốn không? | Có | Sản phẩm, quyền |
| 4 | Trạng thái sản phẩm: "Mới" nghĩa là chưa bán, "Hết hàng" máy tự hiện khi còn 0, được không? | Được | Sản phẩm |
| 5 | Phiếu kho đã lưu: Nhanh cho sửa, xóa; CRM không cho, sai thì lập phiếu ngược. Chấp nhận không? | Không cho sửa | Kho |
| 6 | Có mở sớm Kiểm kho không? Shop đang dùng trên Nhanh, máy chủ có sẵn | Khóa | Kho |
| 7 | Khuyến mãi: luồng chính chỉ Coupon, đúng không? | Chỉ Coupon | Khuyến mãi |
| 8 | Cấp độ và Nhóm khách trên Nhanh: shop có đang dùng thật không? | Khóa | Khách hàng |
| 9 | Tổng quan: bỏ việc cần làm, mục tiêu ngày, khách sinh nhật (yêu cầu 16/12), chỉ giữ các khối của Nhanh? | Chỉ giữ khối của Nhanh | Tổng quan |
| 10 | 5 tab đối soát dành cho đơn gửi qua Nhanh, các mục dựng web của Nhanh, và Kênh bán: bỏ hẳn, hay hiện khóa? | Tab đối soát hiện khóa; hai mục kia chưa đưa vào menu | Tiền COD, Website, Kênh bán |
| 11 | Dùng 6 vai trò của CRM thay 14 nhóm quyền của Nhanh? | 6 vai trò | Cài đặt |

Chủ shop đã trả lời 23/12: Sổ kế toán chỉ vẽ, chưa dùng; CTV làm giống các bên khác (hoa hồng 10%, đã chốt); Hộp chat gửi ảnh, video thẳng qua Pancake, không lưu trên máy chủ. Câu còn lại của từng module nằm ở cuối tệp của nó.
