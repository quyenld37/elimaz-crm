# Plan module Đơn hàng

Trạng thái: **chủ shop đã chốt giao diện Phần A (23/12/2026) và phần còn lại (27/12/2026: việc 7 bổ sung, 10, 11, mở lại đơn, đơn trả, Trả hàng)**; đã nối API. Còn SPX thật. Bản 3 (22/12/2026: mở lại đơn hủy, 4 kiểu in, phiếu gửi theo mẫu SPX của Nhanh, phiếu trả hàng). Nội dung của Nhanh: `docs/luong-nhanh/don-hang.md`. Giao diện: `DESIGN.md`.
Làm lần lượt từ việc 1. Xong việc nào đánh dấu `[x]` ở mục "Tiến độ". Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:** một đơn đi hết: Thêm đơn → Đã xác nhận → Gửi SPX → In → Chờ thu gom → Đang chuyển → Thành công, hoặc Thất bại →
Đang hoàn → Đã hoàn. Mọi thứ của đơn mở ngay trên danh sách, không chuyển trang.

**Cách làm:** chỉnh màn đang có ở `console/src/screens/don/`, không viết lại từ đầu. Dữ liệu giả nằm ở máy chủ giả
(`console/qa/fakeDon.ts`), màn gọi đúng API như thật, nên lúc nối API không phải làm lại màn.

**Khóa nghĩa là:** vẫn hiện đúng chỗ như Nhanh, chữ mờ, có hình ổ khóa, không bấm được. Cuối menu có một dòng "Mục có khóa sẽ làm sau".

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Danh sách, tab, bộ lọc, phân trang
- [x] 2. Menu trạng thái, menu SĐT, chọn nhiều đơn
- [x] 3. Thêm đơn, sửa đơn
- [x] 4. Chi tiết: Thông tin, Lịch trình
- [x] 5. Gửi hãng SPX
- [x] 6. In đơn: 4 kiểu như Nhanh
- [x] 7. Hủy đơn, mở lại đơn hủy, hàng hoàn, phiếu trả hàng
- [x] 7 bổ sung (chủ shop 24/12): Xóa đơn và Lịch sử sửa xóa (7e); mở Tạo phiếu trả hàng ở mọi trạng thái (7d); lý do hủy theo danh sách của Nhanh (7a)
- [x] 8. Tự kiểm trọn luồng ở 1512 và 375 → chủ shop chốt giao diện 23/12/2026
- [x] 10. Lịch trình dạng đường kẻ, link "Xem hành trình đơn" (dữ liệu giả, làm trước việc 9)
- [x] 11. Hiện các mục phụ của menu Đơn hàng, **tất cả đều khóa** (chỉ làm menu, không dựng màn)

**Để sau, chưa làm** (chủ shop 23/12/2026: "ghi vào các task nhưng để khóa hết, chỉ làm luồng chính đã"). Nội dung đã ghi sẵn để khi mở khóa thì làm:

- Bỏ 12. Đơn trùng
- Bỏ 13. Đóng gói bằng quét mã
- Bỏ 14. Đơn chờ gửi vận chuyển
- [x] 15. Yêu cầu về đơn hàng (từ website): đạt trên trang thật, chủ shop chốt giao diện 29/12
- [x] 17. Đặt cọc, Chuyển khoản ở form đơn: đạt trên trang thật, chủ shop chốt giao diện 29/12
- Bỏ 16. Biên bản bàn giao, Khiếu nại (Xác nhận thanh toán đã làm, `thanh-toan-truc-tuyen.md`)

**Bỏ khỏi màn (chủ shop 02/01/2027: "tab nào, menu nào không dùng hoặc không cần thiết thì bỏ đi").** Xem trên Nhanh 02/01/2027,
khoảng ngày 03/11/2026 đến 02/01/2027, trừ chỗ ghi khác. Chỗ nào dưới đây trong tệp này còn ghi "khóa" thì theo bảng này.

| Mục | Trên Nhanh | CRM thay bằng |
|---|---|---|
| Tab Thanh toán | Hãng đã chuyển tiền COD chưa: Chưa chuyển 6.286, Chậm chuyển 4.852, Đã chuyển 0 (shop không đánh dấu) | Tiền COD, tab Chưa chuyển tiền (`tien-cod.md` việc 5) |
| Tab và menu Khiếu nại, mục Khiếu nại ở menu trạng thái | 22 dòng từ trước tới nay, mới nhất 08/04/2026, hãng Best | Sự cố giao hàng |
| Tab GH1P | 0 đơn ở cả 4 tab con | Xem lại khi mở Giao một phần |
| Tab con Vượt cân, Đơn đặt trước | 0 đơn | Hết hàng |
| Menu Chờ duyệt gửi | Nhanh không có; tự gửi hãng đang tắt | Hiện lại khi làm Tự gửi hãng (`giao-hang.md` việc 4) |
| Menu Chờ gửi vận chuyển | 0 đơn | Gửi lại trong từng đơn |
| Menu Đóng gói | Đóng gói 0, Đơn đã đóng gói 0 | Tab In & đóng gói |
| Menu Biên bản bàn giao | 166 biên bản, mới nhất 31/03/2026, hãng Best | Không |
| Menu Đơn trùng | 8 khách có từ 2 đơn trong 3 ngày | Nhãn Nghi trùng và bộ lọc Đơn nghi trùng |

Phần B:

- [x] 9. ✅ (28/12, chạy thử trên máy chủ thật, gửi và hủy đơn với SPX bản thử) Nối API thật: các mục ở "Việc 9", chạy thử với máy chủ thật, commit

Việc chưa xong, gom đủ một chỗ: mục "Còn lại" ở cuối tệp.

## Bảng trạng thái

Tên theo Nhanh. Cột "Của CRM" là khóa backend trả về.

| Tên hiện trên màn | Của CRM | Tab | Tab con |
|---|---|---|---|
| Mới. Mở đơn ra xem không đổi trạng thái: CRM **không có trạng thái "Đang xác nhận"** (chủ shop 24/12: không dùng). Nhân viên bán hàng chọn ở form, đổi được trong chi tiết đơn (việc 3, 4) | `new` | Xác nhận | |
| Chờ xác nhận (tên đúng của Nhanh; bản trước ghi "Chờ khách xác nhận") | `awaiting_customer` | Xác nhận | |
| Đã xác nhận | `confirmed` | In & đóng gói | In vận đơn |
| Đang đóng gói | `packing` | In & đóng gói | Đóng gói |
| Đã đóng gói | `packed` | In & đóng gói | Đơn đã đóng gói |
| Chờ thu gom | `awaiting_pickup` | Đang chuyển | |
| Đang chuyển | `shipping` | Đang chuyển | |
| Thất bại | `delivery_failed` | Cần xử lý | Cần xử lý |
| HVC hủy | `cancelled`, loại `carrier` | Cần xử lý | HVC hủy đơn |
| Đang hoàn | `returning` | Cần xử lý | Xác nhận hoàn |
| Xác nhận hoàn: hãng đã trả hàng về, kho chưa nhận | `returning`, vận đơn `returned` | Cần xử lý | Xác nhận hoàn |
| Hết hàng | `out_of_stock`; `cancelled` loại `out_of_stock` | Cần xử lý | Hết hàng |
| Thành công, Đã hoàn, Khách hủy, Hệ thống hủy | `delivered`, `returned`, `cancelled` | Tất cả | |

**Chủ shop 24/12: tên trạng thái chỉ dùng tên của Nhanh.** Ba tình huống dưới đây máy chủ CRM có trạng thái riêng, nhưng trên màn **không hiện thành tên trạng thái mới**: đơn giữ tên trạng thái trước đó (Nhanh của shop cũng cài "gửi hãng bị lỗi thì giữ nguyên trạng thái trước khi gửi"), kèm một dòng chữ nhỏ dưới nhãn để nhân viên biết. Đơn vẫn nằm ở tab ghi trong bảng để không bị sót.

| Tình huống của máy chủ | Khi nào | Hiện trên màn | Tab |
|---|---|---|---|
| Trạng thái `draft` của máy chủ (đơn lưu dở) | CRM **không có trạng thái Nháp** (chủ shop 23/12, 24/12). Không màn nào tạo ra; đơn nhân viên tạo luôn là Mới. Nếu máy chủ còn sót đơn loại này thì hiện là Mới | Mới | Xác nhận |
| Đang gửi hãng | Vài giây chờ SPX trả lời, chưa rõ kết quả, hoặc chưa gửi được | Trạng thái trước khi gửi (Đã xác nhận…), dòng nhỏ "Đang gửi hãng", "Chưa rõ hãng đã nhận" hoặc "Chưa gửi được hãng" (chờ bấm Gửi lại hãng) | Đang chuyển |
| Đang yêu cầu hủy | Đã báo hãng hủy, chờ hãng trả lời | Trạng thái đang có (Chờ thu gom, Đang chuyển), dòng nhỏ "Đã báo hãng hủy" | Cần xử lý, tab con Cần xử lý |

Bản trước còn hai tên "Nháp" và "Chờ duyệt giảm giá": **đã bỏ cả hai** (chủ shop 23/12 tối: đơn nhân viên tạo là Mới; không bắt duyệt giảm giá). Máy chủ đang mặc định bắt duyệt khi giảm quá 10%: sửa ở việc 9.

---

## Việc 1. Danh sách, tab, bộ lọc, phân trang

**Mở từ đâu:** menu trái "Đơn hàng".

**Hiện gì,** từ trên xuống:
- Tiêu đề, nút **Thêm mới** góc phải. Bỏ toàn bộ ô con số tổng quan.
- Tab có số đếm: Tất cả, Xác nhận thanh toán, Xác nhận, In & đóng gói, Đang chuyển, Cần xử lý. Tab
  In & đóng gói và Cần xử lý có thêm hàng tab con.
- Một hàng bộ lọc: Ngày tạo, ô tìm (ID, SĐT, tên khách), Trạng thái, Hãng vận chuyển, Nguồn đơn hàng, Nhân viên bán hàng, nút Lọc thêm.
- Bảng: ô tích; ID + giờ + nguồn; Khách (SĐT, tên, địa chỉ); **mỗi sản phẩm một dòng: ảnh, tên - màu - size, giá, số giảm màu cam,
  SL**; Vận chuyển (hãng, mã vận đơn); Tiền thu (tổng giảm, số phải thu); Ghi chú; nút Trạng thái.
- Nút **Cột** (máy tính, chủ shop duyệt 23/12): tích để hiện hay ẩn cột, ghim trái hoặc phải, "Về mặc định". ID và Sản phẩm luôn
  hiện. Bật thêm được: Ngày tạo, Nguồn đơn hàng, Địa chỉ giao, Đã nhận, Ghi chú, Tổng đơn, Giảm giá, Đã trả, Nhân viên bán hàng. Lưu trên
  trình duyệt; lưu theo tài khoản cần thêm API (việc 9, chưa duyệt).
- Chân bảng: "1 - 50 / tổng số", chọn 20/50/100 dòng, Trước, Sau.
- Bảng vừa màn hình: tiêu đề, tab, bộ lọc, chân bảng đứng yên, chỉ các dòng đơn cuộn.
- Điện thoại: mỗi đơn một thẻ, vẫn đủ từng sản phẩm có giá.

**Bấm từng bước:**
1. Bấm tab → bảng đổi đơn, về trang đầu, bỏ tích.
2. Chọn bộ lọc → bảng và số đếm trên tab đổi ngay. Bộ lọc đang bật hiện thành chip, bấm x để bỏ, có "Xóa lọc".
3. Bấm ID hoặc dòng đơn → mở chi tiết (việc 4). Đóng lại vẫn đúng chỗ đang xem.

**Khóa gì:** lọc theo Cửa hàng; lưu bộ lọc; nút kênh sàn (Shopee, Tiktok, Lazada, Tiki); nhập từ file.

**Lọc theo Sản phẩm và Mã vận đơn: làm** (mở khóa tối 23/12). Hai ô này nằm ngay hàng lọc mặc định của Nhanh, và tìm đơn theo mã vận đơn là cách nhận ra đơn khi hàng hoàn về hay khi hãng gọi. Máy chủ chưa có: việc 9.

**Khi lỗi:** đang tải hiện khung xám, không hiện "0 đơn". Không có đơn: một câu và nút Xóa lọc. Lỗi mạng: một câu và nút Thử lại.

**API và cách kiểm:** `listOrders`, `countOrders`. Thiếu: dòng sản phẩm, giá, tổng giảm, địa chỉ, ghi chú (việc 9). Kiểm: đơn 1 món, 4 món, tên
dài, giảm giá, chưa có địa chỉ, 0 đơn, hơn 1 trang.

## Việc 2. Menu trạng thái, menu SĐT, chọn nhiều đơn

**Mở từ đâu:** nút Trạng thái ở cuối dòng; mũi tên cạnh SĐT; ô tích đầu dòng.

**Hiện gì:** menu trạng thái như bảng dưới.

| Trạng thái | Làm ngay | Khóa |
|---|---|---|
| Mới, Chờ xác nhận, Hết hàng (đơn chưa hủy) | Xác nhận đơn hàng, Gửi sang hãng vận chuyển (tự xác nhận trước), Chờ xác nhận, Sửa, Hủy đơn, Xóa, Tạo phiếu trả hàng | — |
| Đã xác nhận, Đang đóng gói, Đã đóng gói | Gửi sang hãng vận chuyển, Sửa, Hủy đơn, Xóa, Tạo phiếu trả hàng | — |
| Chờ thu gom, Đang chuyển | Báo hãng vận chuyển hủy đơn, Tạo phiếu trả hàng | — |
| Thất bại | Xem vận đơn, Báo hãng hoàn hàng, Tạo phiếu trả hàng | — |
| Đang hoàn, Xác nhận hoàn | Nhận hàng hoàn, Tạo phiếu trả hàng | — |
| Thành công | Tạo phiếu trả hàng | Đã đối soát đơn hàng |
| Đơn có dòng nhỏ "Đang gửi hãng", "Chưa rõ hãng đã nhận", "Đã báo hãng hủy" | Kiểm tra với hãng, Xem chi tiết | Sửa, Hủy đơn, Xóa |
| Khách hủy, Hết hàng (đơn đã hủy), **chưa có hoặc không còn mã vận đơn** | Xác nhận đơn hàng, Gửi sang hãng vận chuyển, Sửa, Xóa, Tạo phiếu trả hàng | — |
| Hệ thống hủy; HVC hủy **không còn mã vận đơn** | Gửi sang hãng vận chuyển, Sửa, Xóa, Tạo phiếu trả hàng | — |
| Khách hủy, HVC hủy **còn mã vận đơn** | Báo hãng vận chuyển hủy đơn, Xem chi tiết, Tạo phiếu trả hàng | — |
| Đã hoàn | Xem chi tiết, Tạo phiếu trả hàng | — |

**Bảng trên đã đối với menu thật của Nhanh ngày 24/12** (`docs/luong-nhanh/don-hang.md`). Sửa theo Nhanh: đơn hãng hủy mà không còn mã vận đơn thì gửi lại hãng được; đơn hủy còn mã vận đơn thì có Báo hãng vận chuyển hủy đơn. Các mục Chờ xác nhận, Hủy đơn, Nhận hàng hoàn, Xem vận đơn, Báo hãng hoàn hàng, Kiểm tra với hãng, Xem chi tiết không nằm trong menu dòng của Nhanh; CRM đưa ra menu cho nhanh tay, nghiệp vụ không đổi, đã có trên màn chủ shop chốt 23/12. Hết hàng, Đang đóng gói, Đã đóng gói: shop có 0 đơn từ 01/06 đến 24/12 nên dùng menu của nhóm cùng dòng.

**Xóa và Tạo phiếu trả hàng: làm, giống Nhanh** (chủ shop 24/12, sau khi thử lại trên Nhanh bằng đơn test). **Xóa** có ở đúng các trạng thái menu của Nhanh có: đơn chưa gửi hãng và đơn hủy không còn mã vận đơn; chỉ người có quyền "Xóa đơn đặt hàng" mới thấy (bảng quyền của Nhanh: chỉ Giám đốc). **Tạo phiếu trả hàng** bấm được ở mọi trạng thái, không còn khóa ở đơn chưa Thành công. Chi tiết ở việc 7d và 7e.

**Đơn chưa có địa chỉ** (chủ shop 23/12 tối, cùng luật ở `khach-hang.md`, việc 3): lúc mở đơn hoặc bấm Xác nhận, đơn chưa có địa chỉ thì lấy địa chỉ mặc định của khách điền vào; khách cũng chưa có địa chỉ thì Xác nhận và Gửi sang hãng báo "Đơn thiếu địa chỉ" và mở form sửa ngay ô địa chỉ. Đơn đã có địa chỉ thì giữ nguyên, sửa địa chỉ khách không đổi đơn. Đơn đến từ website, hộp chat thì lưu đơn Mới không bắt địa chỉ; **riêng form Thêm đơn của nhân viên thì bắt nhập địa chỉ, như Nhanh** (thử trên Nhanh 24/12: thiếu địa chỉ thì form báo "Bạn chưa nhập địa chỉ khách hàng" và không lưu, kể cả đơn Mới tự vận chuyển); khách gửi địa chỉ sau thì nhân viên thêm vào hồ sơ khách (module Khách hàng), mở lại đơn là đơn có địa chỉ. **Đã kiểm máy chủ 24/12:** cho tạo đơn Mới chưa có địa chỉ (chỉ bắt địa chỉ khi tạo thẳng đơn Đã xác nhận); bấm Xác nhận đơn thiếu địa chỉ thì từ chối với lỗi địa chỉ chưa đủ (`ErrAddressIncomplete`, `internal/modules/order/confirm.go`). Còn thiếu: tự lấy địa chỉ mặc định của khách (việc 9).

**Lưu địa chỉ vào hồ sơ khách** (chủ shop 28/12): lên đơn có đủ tỉnh, xã mà hồ sơ khách (cả nhóm đã gộp) chưa có địa chỉ nào thì địa chỉ giao của đơn thành địa chỉ mặc định của khách, lần sau chọn khách là có sẵn. Hồ sơ đã có địa chỉ thì không đổi. Đơn website không lưu, vì khách tự khai SĐT. Sửa địa chỉ của đơn đã lên không đổi hồ sơ khách.

**Địa chỉ điền sẵn khi lên đơn mới** (chủ shop 01/01/2027): chọn khách đã có đơn thì form điền địa chỉ, SĐT người nhận của đơn gần nhất (trong 6 đơn mới nhất, bỏ đơn hủy, đơn khách trả, đơn bán tại quầy); chưa có đơn nào như vậy thì điền địa chỉ mặc định. Hồ sơ khách không đổi. Áp dụng cho Hộp chat và màn Đơn hàng.

**Tìm sản phẩm theo mã, màu, size** (chủ shop 01/01/2027): gõ "EA26.103 vang m" ra đúng biến thể; mã mẫu phải gõ đủ, màu không cần dấu.

**Copy đơn hàng: làm, ở mọi trạng thái** (mở khóa tối 23/12). Shop dùng nhiều: trong 50 phiếu xuất kho mới nhất ngày 23/12 có hơn 10 phiếu ghi "Copy từ đơn hàng …", và tháng 12 có 72 đơn thuộc hai nguồn "lên_lại_đơn". Bấm thì mở form Thêm đơn điền sẵn khách, sản phẩm, giá, chiết khấu của đơn gốc; ghi chú CSKH tự có dòng "Copy từ đơn hàng <ID>" như Nhanh; lưu thành đơn mới, đơn gốc không đổi.

Khóa ở mọi trạng thái: Tạo link thanh toán, Hóa đơn bán lẻ, bán sỉ, Hóa đơn điện tử nháp, Phát hành hóa đơn điện tử.

Menu SĐT: Lọc đơn của khách, Tạo đơn cho khách, Gọi điện, Sao chép số.

**Bấm từng bước:**
1. Tích đơn → hiện thanh "Đã chọn n đơn" với: Xác nhận, Gửi sang hãng, In đơn, Bỏ chọn.
2. Bấm Xác nhận → làm lần lượt → báo "Đã xác nhận n đơn", đơn không làm được thì liệt kê kèm lý do.

**Khóa gì** (thanh chọn nhiều): đổi hãng, gắn nhãn, đổi nhân viên, đổi kho, gộp, tách, xuất dữ liệu, biên bản bàn giao, xóa.

**Khi lỗi:** đơn vừa bị người khác sửa → "Đơn vừa đổi ở chỗ khác", tải lại đơn đó. Thiếu quyền → mục đó ẩn hẳn, không hiện mờ (chủ shop 23/12, `phan-quyen.md`).

**API và cách kiểm:** `confirmOrder`, `setOrderPending`, `listCustomers`. Kiểm mỗi trạng thái đúng menu; chọn lẫn đơn làm được và
không làm được.

## Việc 3. Thêm đơn, sửa đơn

**Mở từ đâu:** nút Thêm mới; "Tạo đơn cho khách" ở menu SĐT; Sửa ở menu trạng thái; tab Xác nhận trong chi tiết. Cả bốn dùng **một form**, mở
trong hộp thoại trên danh sách. Điện thoại: ngăn kéo toàn màn.

**Hiện gì,** đúng thứ tự khối của Nhanh:
1. **Khách hàng:** SĐT, tên, địa chỉ, tỉnh và xã/phường, ghi chú khách hàng (để in), ghi chú CSKH (nội bộ); thanh số đơn thành công và hoàn.
2. **Sản phẩm:** ô tìm; bảng: ảnh, tên - màu - size, giá bán, SL, tồn, tiền hàng, chiết khấu (% hoặc đ), đơn giá sau chiết khấu, thành tiền; dòng tổng.
3. **Vận chuyển:** phí ship báo khách, mã khuyến mại, giao một phần, dễ vỡ, gộp kiện, khai giá, phí thu khi khách từ chối nhận, khối lượng, kích thước, **bảng giá để chọn hãng và dịch vụ** (đơn chưa gửi hãng, kể cả đơn mới chưa lưu).
4. **Đơn hàng:** nguồn đơn hàng, nhân viên bán hàng (tự điền người đang tạo đơn, đổi được; chủ shop 01/01/2027). **Thanh toán:** chiết khấu cả đơn, mã giảm giá. **Đơn hàng gần đây** của khách.
5. **Thanh dưới, luôn thấy:** Trạng thái đơn, Thu khách, Lưu, Lưu và in.

**Bấm từng bước:**
1. Gõ SĐT → tìm khách cũ → bấm chọn → tự điền tên, địa chỉ, hiện đơn gần đây. Không có thì gõ tiếp thành khách mới.
2. Gõ mã hoặc tên sản phẩm → chọn màu, size → thêm một dòng. Chọn lại món đã có thì tăng SL.
3. Đổi SL, chiết khấu → tiền tính lại ngay.
4. Chọn trạng thái, đủ như form V2 của Nhanh (xem tối 23/12): Mới, Đã xác nhận (mặc định, như nhân viên đang làm), Chờ xác nhận, Hết hàng (Nhanh còn có "Đang xác nhận": CRM không có, chủ shop 24/12); Hệ thống hủy, Thất bại có trong danh sách nhưng khóa. Đây cũng là đường đưa đơn vào "Hết hàng" khi chưa hủy.
5. Bấm Lưu → hộp đóng → đơn mới ở đầu danh sách, sáng nền một lát.
6. Bấm Lưu và in → lưu xong mở bản in (việc 6).

**Khóa gì:** tab Xuất hóa đơn, tab Quà tặng, cấp độ khách, giá sỉ, VAT, combo, quét mã, chọn kho, thêm nhanh sản phẩm, ghi chú từng món, tự
vận chuyển, ngày giao, mã khuyến mại vận chuyển, lấy theo phí hãng, dễ vỡ, gộp kiện (giao một phần và khai giá dùng được, xem việc 5), các hãng ngoài SPX, nhãn, loại đơn, đặt
cọc, chuyển khoản, quẹt thẻ.

**Khi lỗi:** thiếu ô bắt buộc → viền đỏ, câu nói cách sửa ngay dưới ô, tự cuộn tới. Hết tồn → **vẫn cho lưu** (chủ shop 23/12 tối: cho bán âm như Nhanh); làm như Nhanh (đã xem form lên đơn của Nhanh tối 23/12, không lưu): món hết hàng vẫn thêm vào đơn được, cột T (tồn) cạnh ô SL hiện số màu đỏ, không có câu báo nào và không chặn Lưu. Chiết khấu quá tiền hàng → không cho
lưu. Đơn có thể trùng → cảnh báo kèm link đơn kia, vẫn cho lưu. Đóng khi đang gõ dở → hỏi lại. Mất mạng lúc lưu → giữ nguyên những gì đã gõ.

**Khác Nhanh, do backend:**
- **Giá bán sửa được từng dòng như Nhanh** (chủ shop 23/12), cao hay thấp hơn giá niêm yết đều được. Màn gửi `unitPrice` chỉ ở dòng
  có giá mới. Việc 9: API tạo và sửa đơn nhận `unitPrice`, ghi ai sửa giá, test trước, reviewer ĐẠT.
- **Khai giá là ô tiền như Nhanh;** để trống thì khai theo tiền hàng sau giảm. Số nhập lưu theo đơn ở máy chủ khi bấm Lưu đơn.
- **Bảng giá SPX có ngay trong form** khi thêm và sửa đơn (28/12). Giá ở đơn chưa lưu để xem và chọn dịch vụ; lưu xong tự mở tab Gửi vận chuyển, giá hỏi lại trên đơn đã lưu.
- **Đơn đã gửi hãng không sửa được** nội dung; form chỉ xem và ghi rõ lý do.

**API và cách kiểm:** `createOrder`, `updateOrder`, `searchVariants`, `listCustomers`, `checkCoupon`, `checkOrderDuplicates`, `addOrderNote`, `/admin-units`. Tính tiền
dùng `len-don/pricing.ts` đã có, khớp backend. Kiểm: khách cũ, khách mới, 1 và 5 món, giảm % và đ, giảm cả đơn, sửa rồi lưu.

## Việc 4. Chi tiết: Thông tin, Lịch trình

**Mở từ đâu:** bấm ID hoặc dòng đơn. Popup trên danh sách; điện thoại là ngăn kéo.

**Hiện gì:** đầu popup có ID, nhãn trạng thái, nút lùi và tới đơn kế, In đơn, Thao tác, đóng. Các tab:

| Tab | Khi nào có | Nội dung |
|---|---|---|
| Thông tin | Luôn có | Dưới đây |
| Xác nhận | Chưa gửi hãng | Form ở việc 3 |
| In & đóng gói | Luôn có | Việc 6 |
| Gửi vận chuyển | Chưa gửi hãng | Việc 5 |
| Lịch trình | Luôn có | Người làm + giờ, hành động, trạng thái trước → sau. Chủ shop 23/12 (tối): giữ tab này (hai đơn mở trên Nhanh tối 23/12 không thấy tab riêng, chỉ có khối trong tab Thông tin) |
| Thanh toán, API | Khóa | |

Tab Thông tin, bên trái: Khách hàng (thanh số đơn, nguồn, tên, SĐT, địa chỉ, ghi chú); Sản phẩm (ảnh, tên, SL, giá bán, số giảm, tổng); Vận chuyển (tài
khoản, mã vận đơn, dịch vụ, cân nặng, phí). Bên phải: Thanh toán (phí ship báo khách, chiết khấu, **thu người nhận**); Thông tin (cửa hàng, kênh, người phụ
trách, người tạo, giờ); Lịch trình rút gọn, ô thêm ghi chú nội bộ.

**Bấm từng bước:** mở đơn → xem → đổi nhân viên bán hàng hoặc nguồn tại chỗ → thêm ghi chú → đóng, danh sách cập nhật theo. Menu Thao tác giống menu trạng thái ở việc 2.

**Khóa gì:** nhãn, tệp đính kèm, nhà mạng của SĐT, tạo link thanh toán, sửa COD, đổi kho, gửi lại email.

**Khi lỗi:** link đơn không còn → "Không tìm thấy đơn" và nút về danh sách. Người khác vừa sửa → tự tải bản mới; đang gõ dở thì hỏi trước.

**API và cách kiểm:** `getOrder`, `getOrderTimeline`, `updateOrder`, `addOrderNote`, `getShipment`. Kiểm mỗi trạng thái mở đúng tab; dán link mở thẳng một đơn.

## Việc 5. Gửi hãng SPX

**Mở từ đâu:** "Gửi sang hãng vận chuyển" ở menu trạng thái; tab Gửi vận chuyển; thanh chọn nhiều đơn.

**Hiện gì:** trái: tiền hàng, khối lượng, tổng cước, phí ship báo khách, thu người nhận, thanh toán cho người gửi. Phải, như Nhanh: mã khuyến mại, giao một phần, dễ vỡ, gộp kiện, phí thu khi từ chối, khối lượng, kích thước,
bảng giá SPX (dịch vụ, số ngày, phí), nút **Gửi hãng vận chuyển**. Gửi nhiều đơn: bảng tóm tắt từng đơn và phí.

**Bấm từng bước:**
1. Mở ra, phí tự tải. Đổi khối lượng hoặc kích thước → bấm Tính lại phí.
2. Chọn dịch vụ → bấm Gửi hãng vận chuyển → hỏi lại một lần, ghi rõ phí và số tiền thu hộ.
3. Xong → hiện mã vận đơn, đơn sang Chờ thu gom, có nút **In đơn** để in ngay.

**Khóa gì:** hãng ngoài SPX, mã khuyến mại, dễ vỡ, gộp kiện, giao một phần (chủ shop khóa 01/01/2027, tới khi có màn ghi khách nhận món nào). Phí thu khi từ chối: dùng được, trừ Hỏa tốc của SPX (Hỏa tốc cũng không thu hộ).
Chọn dịch vụ ở tab Xác nhận thì tab Gửi vận chuyển và gửi nhiều đơn dùng đúng dịch vụ đó. Lựa chọn lưu theo đơn ở máy chủ khi bấm Lưu đơn (28/12); đơn chưa lưu cũng hiện bảng giá SPX.

**Khi lỗi:** SPX từ chối → hiện lý do, giữ nguyên ô đã nhập để sửa. Phí hết hạn → tự báo giá lại. **Chưa rõ SPX đã nhận chưa** → "Chưa rõ hãng đã nhận", nút Kiểm tra với
hãng, không tự gửi lại để tránh trùng vận đơn. Chưa cài tài khoản SPX → nói rõ và dẫn sang Cài đặt.

**API và cách kiểm:** `requestShippingQuotes`, `listShippingQuotes`, `createShipment`, `resolveShipmentCreate`; dùng lại `useShipSend.ts`. Kiểm: gửi được, bị từ chối, chưa rõ, phí hết hạn, gửi 5 đơn
trong đó 1 đơn lỗi.

## Việc 6. In đơn: 4 kiểu như Nhanh

**Mở từ đâu:** nút In đơn trong chi tiết; tab In & đóng gói; thanh chọn nhiều đơn; Lưu và in; sau khi gửi hãng.

**Hiện gì:** đủ các kiểu in của Nhanh, đều do CRM dựng từ mẫu, không gọi SPX.

- **Tab In & đóng gói của một đơn** có đúng 4 khối như Nhanh: Ghi chú nội bộ; In phiếu gửi (câu "Đơn sẽ chuyển trạng thái thành Đang đóng gói", nút Khổ A4, Khổ A5, Khổ 80mm, In 4 phiếu gửi 1 trang A4, In nhãn, ô Lý do không nhặt được hàng đang khóa); Thống kê trạng thái đơn hàng của khách kèm bảng sản phẩm có dòng Tổng; Đổi kho hàng đang khóa. Cột ĐVT, IMEI, VAT, Mô tả hiện nhưng khóa. **In phiếu gửi là khối chính, ở đầu tab**; Ghi chú nội bộ nằm bên phải khối đó (không có ghi chú thì khối in trải hết ngang); dưới là Thống kê và Đổi kho hàng. Điện thoại xếp dọc theo đúng thứ tự này.
- **Màn in nhiều đơn:** bên trái chọn kiểu và nút In, bên phải bản xem trước.

| Kiểu | Khổ | Nội dung theo mẫu của Nhanh |
|---|---|---|
| Phiếu gửi | A4, A5 | **Mẫu riêng cho SPX của Nhanh:** logo SPX, ID đơn, mã vận đơn; mã vạch; mã chia và mã khu vực in to; Từ, Đến (tên, SĐT, địa chỉ); dòng "ĐƠN NGOÀI SÀN"; nội dung hàng (mã - tên, SL); mã QR vận đơn, mã chia trả hàng; chỉ dẫn giao hàng (cho xem hàng, ghi chú); ngày đặt; khối lượng; tiền thu ghi **"XEM TRÊN ỨNG DỤNG TÀI XẾ"**, không in số |
| 4 phiếu gửi 1 trang | A4 | Mẫu riêng (02/01/2027): logo, mã vạch, ID đơn; Từ, Đến; mã QR và mã chia; hàng hóa (tổng SL); tiền thu in số; cho xem hàng; khối lượng; ô chữ ký |
| Phiếu gửi | K80 | Tên shop, mã vạch, tổng thu, ghi chú, người gửi, người nhận, số lượng, khối lượng, sản phẩm, cho xem hàng |
| In nhãn | 105 x 60 mm | Logo hãng, mã vạch, mã đơn; Từ, Đến; mã chia; hàng hóa (tổng SL, từng món); tiền thu; cho xem hàng, ghi chú; "Chuyển hoàn sau 3 lần phát", "Lưu kho tối đa 5 ngày"; khối lượng; ô chữ ký người nhận; SĐT hai bên che còn 4 số cuối |

Bốn mẫu chép lại theo phiếu Nhanh in ngày 02/01/2027 (chủ shop gửi ảnh). Chưa gửi hãng: A4, A5 và nhãn để trống chỗ mã; khổ 80mm và 4 phiếu in mã vạch của mã đơn. Có mã vận đơn thì mã vạch đổi sang mã vận đơn. Khối lượng khi chưa gửi hãng cộng từ các món, thiếu cân một món thì để trống.

**Mẫu in:** nội dung mẫu để ở **một chỗ riêng**, dùng từ khóa như Nhanh (tên khách, mã vận đơn, tiền thu…), không viết cứng trong màn Đơn hàng. Lúc này mẫu cố định. Màn
cho shop tự sửa mẫu làm ở module Cài đặt (`docs/plan/cai-dat.md`), khi đó không phải làm lại phần in.

**Bấm từng bước:** một đơn: bấm kiểu in → hộp in của trình duyệt. Nhiều đơn: chọn kiểu → xem trước → In. Đơn Mới (tự xác nhận) hoặc Đã xác nhận, chưa gửi hãng: hộp in đóng lại là chuyển sang Đang đóng gói như Nhanh, không hỏi, kể cả khi bấm Hủy ở hộp in vì trình duyệt không cho biết (chủ shop chốt lại 02/01/2027, bỏ popup "Đã in xong phiếu chưa?" của 01/01). Không bắt in trước: gửi hãng thẳng được. Đơn đã gửi hãng: in không đổi trạng thái. Lịch trình ghi "In đơn hàng" với người in và giờ in cho mỗi lần in, cả in lại và đơn đã gửi hãng (`logOrderPrint`, chủ shop duyệt 02/01/2027); bấm Hủy ở hộp in cũng bị tính là một lần in vì trình duyệt không cho biết. Máy chủ chỉ cho đơn Đã xác nhận sang Đang đóng gói (`setPackingStatus` trả `not_allowed` với đơn khác), nên đơn Mới thì màn gọi `confirmOrder` trước, xong mới gọi `setPackingStatus`.

**Khóa gì:** lý do không nhặt được hàng, đổi kho, sửa mẫu in.

**Khi lỗi:** đơn chưa có mã vận đơn vẫn in được như Nhanh, chỗ mã vận đơn để trống, màn không cảnh báo. In nhiều đơn, đơn lỗi được liệt kê, các đơn khác vẫn in. Đơn Mới mà Xác nhận bị từ chối (ví dụ đơn thiếu địa chỉ) → vẫn in, đơn giữ trạng thái Mới, báo "Đơn chưa xác nhận được" kèm lý do; thiếu địa chỉ thì có nút mở form sửa ngay ô địa chỉ (việc 2).

**API và cách kiểm:** `getOrder`, `getShipment`, `confirmOrder` (đơn Mới, gọi trước), `setPackingStatus`. Kiểm thêm: in đơn Mới đủ địa chỉ (sang Đang đóng gói), in đơn Mới thiếu địa chỉ (giữ Mới, có câu báo). Kiểm bản in cả 4 khổ, đơn 1 món và 6 món, tên và địa chỉ dài, quét thử mã vạch bằng điện thoại.

## Việc 7. Hủy đơn, mở lại đơn hủy, hàng hoàn, phiếu trả hàng

**Mở từ đâu:** menu trạng thái hoặc Thao tác trong chi tiết. Phiếu trả có thêm màn danh sách riêng: menu trái "Trả hàng".

### 7a. Hủy đơn
- **Lý do là bắt buộc, như Nhanh** (thiếu thì Nhanh báo "Bạn chưa chọn lý do thay đổi trạng thái"). Chưa chọn lý do thì nút Hủy đơn chưa bấm được. Không có ô gõ thêm khi chọn "Lý do khác", như Nhanh.
- **Danh sách lý do chép đúng của Nhanh** (đọc 24/12 trong hộp Đổi trạng thái của một đơn test), mỗi trạng thái hủy một danh sách:
  - Khách hủy: Đặt nhầm sản phẩm; Phí vận chuyển cao; Không muốn chuyển khoản; Đơn trùng; Không gọi được khách; Khách không mua nữa; Thời gian giao hàng lâu; Đã mua tại quầy; Lý do khác.
  - Hết hàng: Hết hàng; Lý do khác.
  - Hệ thống hủy: Đơn trùng; Không gọi được khách; Hết hàng; Lý do khác; Không liên hệ được với gian hàng; Gian hàng không bán hàng online/bán lẻ/ngoại tỉnh; Gian hàng không bàn giao hàng cho HVC; HVC đến lấy hàng muộn; Sai địa chỉ kho lấy hàng; Tự vận chuyển.
  - HVC hủy: Nhanh không hỏi lý do.
- **Chưa gửi hãng:** Hủy đơn → chọn kiểu hủy (Khách hủy hoặc Hết hàng) → chọn lý do trong danh sách của kiểu đó → đơn sang trạng thái đã chọn, hàng về kho bán ngay. Bản trước ghi 5 lý do do CRM tự đặt (khách đổi ý, hết hàng, không liên lạc được, sai thông tin, khác): bỏ, dùng danh sách của Nhanh.
- **Đã gửi hãng:** Báo hãng vận chuyển hủy đơn → chọn lý do → đơn giữ trạng thái đang có, kèm dòng nhỏ "Đã báo hãng hủy" → hãng đồng ý thì hủy; hãng từ chối thì đơn quay về trạng thái cũ và báo lý do.

### 7b. Mở lại đơn đã hủy, như Nhanh
- **Xác nhận đơn hàng:** hỏi lại một lần → đơn về Đã xác nhận.
- **Gửi sang hãng vận chuyển:** mở lại đơn rồi mở luôn tab Gửi vận chuyển.
- **Sửa:** mở form, sửa, chọn trạng thái, Lưu → đơn mở lại với nội dung mới.
- Mở lại thì **giữ hàng lại từ kho và dùng lại mã giảm giá**. Hết hàng → vẫn cho mở lại (cho bán âm, chủ shop 23/12 tối), ghi món nào đang thiếu bao nhiêu. Mã hết hạn hoặc hết lượt → báo, cho bỏ mã rồi mở lại.
- Lịch trình ghi ai mở lại, lúc nào. Lần hủy cũ vẫn còn trong lịch trình.

### 7c. Hàng hoàn: khách không nhận, hãng chở về
Đơn Đang hoàn → Nhận hàng hoàn → mỗi món nhập số còn bán được, hỏng, thiếu → Lưu → Đã hoàn, chỉ hàng còn bán được vào kho. Khách đã chuyển khoản trước thì máy ghi khoản phải hoàn, xem 7h.

### 7d. Phiếu trả hàng: khách đã nhận, trả tiền rồi mới trả
**Danh sách Trả hàng,** cột như Nhanh: người tạo + giờ, ID, khách (tên, SĐT), sản phẩm, giá bán, SL, chiết khấu, phí trả hàng, tổng tiền, ghi chú kèm link đơn gốc. Mỗi sản phẩm một
dòng. Bộ lọc: ID, sản phẩm, thời gian, khách hàng. Menu dòng: In, Sửa, Xóa (chỉ khi chưa nhập kho).

**Tạo phiếu:**
1. Mở từ mục Tạo phiếu trả hàng của một đơn, **ở trạng thái nào cũng mở được như Nhanh**, hoặc bấm **Tìm hóa đơn** ở danh sách Trả hàng rồi tìm theo ID hóa đơn hoặc SĐT khách, như Nhanh (đã xem tối 23/12). Nút **Thêm mới** ở danh sách Trả hàng của Nhanh là màn "Trả hàng không cần hóa đơn": hiện, khóa. Khi bấm Tạo phiếu trả hàng, Nhanh cho chọn hình thức **Đơn giao hàng** hoặc **Mua tại quầy** (chủ shop cho biết tối 23/12; phiên rà soát không bấm thử). CRM làm **Đơn giao hàng**, tức sinh đơn trả như mục "Đơn trả, làm giống Nhanh" bên dưới; **Mua tại quầy** hiện, khóa: shop không bán tại quầy, 90 ngày qua kho không có phiếu kiểu Bán lẻ nào, cả nhập lẫn xuất.
2. Món của đơn tự hiện → tích món trả, nhập số lượng. Tổng tiền trả tự tính theo giá khách đã mua.
3. Nhập phí trả hàng nếu có, ghi chú.
4. Khối **Cần trả khách**: số tiền, chọn Tiền mặt hoặc Chuyển khoản.
5. Chọn **trạng thái của đơn trả** như Nhanh: "Thành công" khi hàng đã về (shop đang để mặc định này: các đơn trả đã xem đều Thành công ngay lúc tạo) thì nhập tình trạng → Lưu → hàng vào kho, ghi tiền hoàn; "Đang chuyển" khi hàng chưa về → nhận sau, lúc đổi sang Thành công mới nhập kho. Trạng thái mặc định đặt ở Cài đặt đơn hàng, mục "Trạng thái đơn hàng khi tạo đơn hàng trả lại" (Nhanh mặc định là Đang chuyển).

**Khóa gì:** sản phẩm mua mới trên phiếu trả (đổi hàng: tạm tạo đơn mới cho khách); quẹt thẻ; trả hàng không có đơn; khiếu nại; xuất dữ liệu; hóa đơn điện tử.

**Khác Nhanh:**
- **Tạo phiếu trả hàng ở đơn chưa giao xong: làm giống Nhanh, không khóa** (chủ shop 24/12: "làm giống CRM nhanh"; bản trước khóa ở đơn chưa Thành công, nay bỏ). Đã thử trên Nhanh bằng đơn test, hai lần: đơn gốc đang Mới và đơn gốc đang Đang chuyển đều lưu được phiếu trả; sinh một đơn trả trạng thái Đang chuyển, tiền thu là số âm bằng tiền hàng (không gồm phí ship), ghi chú tự thêm "Trả từ đơn: <ID đơn gốc>"; đơn gốc giữ nguyên trạng thái và có thêm dòng "Đơn khách trả lại hàng: Có n Đơn hàng". Trong chi tiết đơn, menu Thao tác của Nhanh có hai mục "Trả lại (Đơn hàng)" và "Trả lại (Tại quầy)" từ lúc đơn Đang chuyển; CRM làm "Trả lại (Đơn hàng)", mục kia hiện khóa. Khi đơn gốc chưa Thành công, form trả hàng của CRM hiện một dòng nhắc và vẫn lập được phiếu.
- **Kho chỉ nhận phiếu khách trả khi đơn gốc đã Thành công, chặt hơn Nhanh (chủ shop chốt 29/12: "Đồng ý, chặn đi").** Hàng còn ở hãng mà nhận thì tồn cộng khống, hãng hoàn về là cộng hai lần. Đơn gốc chưa Thành công: form lập phiếu khóa lựa chọn "Thành công", hộp Nhận hàng khóa nút Lưu, cả hai nói rõ lý do; máy chủ cũng từ chối. Khách không lấy hàng nữa thì báo hãng hủy hoặc hoàn, không dùng phiếu khách trả. Đơn chỉ giao được một phần mà phiếu lập từ trước gồm cả món chưa giao: kho không nhận được, xóa phiếu rồi lập lại đúng số khách đã nhận. Đơn gốc đã xóa: phiếu chỉ hủy được.
- **Đơn hãng đang hoàn hoặc đã hoàn: CRM chặn lập phiếu khách trả, chặt hơn Nhanh (chủ shop chốt 29/12: "Chặn đi").** Phiếu Hãng hoàn đã có đủ mọi món; kho nhận thêm phiếu khách trả thì món đó vào tồn hai lần. Phiếu khách trả lập từ lúc hàng còn đang chuyển mà sau đó hãng hoàn thì chỉ hủy được. Form hiện lý do.
- **Trả quá số đã mua: CRM chặn, chặt hơn Nhanh (chủ shop chốt 24/12: "Giữ chặn").** Thử 24/12: Nhanh cho lưu hai phiếu trả cho cùng một đơn chỉ có 1 món, form lần hai vẫn điền sẵn số lượng 1, không cảnh báo. CRM giữ luật ở mục "Khi lỗi" (trả quá số đã mua thì không cho lưu) vì trả quá là hoàn tiền quá số khách đã trả.
- **Đơn trả, làm giống Nhanh** (chủ shop 23/12 tối; chi tiết đã xem ở `docs/luong-nhanh/don-hang.md`, mục "Đơn trả hàng"). Mỗi phiếu trả sinh một **đơn trả**: có ID riêng và nằm trong danh sách đơn; Loại đơn "Khách trả lại hàng"; trạng thái chọn lúc tạo (Nhanh mặc định "Đang chuyển" khi chưa nhận hàng, đổi sang Thành công khi đã nhận; shop đang ra Thành công ngay), và **kho chỉ nhập hàng khi đơn trả Thành công**; doanh thu đơn gốc không đổi (theo tài liệu của Nhanh); hãng "Tự vận chuyển"; nguồn đơn giống đơn gốc; chỉ chứa món khách trả với giá và chiết khấu lúc mua; **Thu người nhận là số âm** bằng tiền trả khách; có dòng "Từ đơn hàng <đơn gốc>". Đơn gốc giữ nguyên trạng thái, có thêm dòng "Đơn khách trả lại hàng <đơn trả>". Chi tiết đơn trả chỉ có tab Thông tin. Ở danh sách Trả hàng, ghi chú của phiếu có "Trả từ đơn: <đơn gốc>" và link "ID đơn hàng" tới đơn trả. Kho ghi phiếu "Nhập giao hàng". Báo cáo tính đơn trả là số âm theo nguồn đơn, như Nhanh.

**Khi lỗi:** hãng đã lấy hàng, không hủy được → nói rõ, gợi ý Báo hãng hoàn hàng. Trả quá số đã mua, hoặc tổng bán được + hỏng + thiếu khác số trả → không cho lưu. Lưu phiếu xong mà ghi tiền hoàn lỗi →
phiếu vẫn còn, hiện "Chưa ghi hoàn tiền" và nút ghi lại, không tạo phiếu thứ hai.

**API và cách kiểm:** `cancelOrder`, `requestShipmentReturn`, `createReturn`, `receiveReturn`, `listReturns`, `cancelReturn`, `listRefundObligations`, `payRefundObligation`; dùng lại `returnRules.ts`, `receiveRules.ts`. Thiếu: mở lại đơn đã hủy, phí trả hàng
(việc 9). Kiểm: hủy trước và sau khi gửi hãng; mở lại khi còn hàng, hết hàng, mã hết lượt; hoàn đủ, hoàn thiếu 1 món; trả 1 trong 2 món; trả hai lần; có phí trả hàng.

### 7h. Cần hoàn khách (chủ shop duyệt 28/12/2026)
**Luật:** phải hoàn = tiền khách đã trả − tiền đơn còn phải thu − tiền đã hoàn. Máy tính lại khi đơn hủy, sửa giá, hãng giao hỏng và hàng đã về kho, kho nhận món cũ của đơn đổi.
- Hãng giao hỏng: **hoàn đủ**, không tự trừ phí ship. Muốn giữ lại một phần: ghi Đã trả khách với số thực trả, phần còn lại người có quyền bấm Không hoàn, ghi lý do.
- Đơn đổi: tiền món cũ chỉ tính khi kho đã nhận món cũ.
- Đơn đắt lên lại khi chưa trả thì khoản hoàn tự giảm hoặc tự đóng. Đã trả rồi thì tiền thu hộ của đơn tăng đúng phần đã trả.
- Máy chỉ ghi, không tự chuyển tiền.
- Khách đổi ý trả hàng: **chỉ hoàn tiền hàng, không hoàn phí giao**, giữ như CRM đang tính (chủ shop 01/01/2027: "Giữ, không hoàn"). Ví dụ tiền hàng 329.000đ, phí giao 30.000đ → hoàn 329.000đ. Ca hàng lỗi do shop: chưa chốt.

**Mở từ đâu:** thẻ Cần hoàn khách trong chi tiết đơn (chỉ hiện khi còn khoản mở); menu Đơn hàng → Cần hoàn khách.

**Hiện gì:** danh sách có ID đơn, ngày ghi, lý do, đã hoàn, số tiền, trạng thái; đầu trang là số khoản và tổng còn phải hoàn; lọc Cần hoàn, Đã hoàn, Không hoàn.

**Bấm từng bước:** chuyển tiền cho khách ở ngoài → Đã trả khách → số tiền (điền sẵn số còn phải hoàn, sửa được) → chọn Tiền mặt hoặc Chuyển khoản → Ghi đã trả. Hoặc Không hoàn → gõ lý do → Không hoàn.

**Khóa gì:** quẹt thẻ. **Khi lỗi:** báo câu lỗi trong hộp, danh sách đọc lại số mới.

**API và cách kiểm:** `listRefundObligations`, `countRefundObligations`, `payRefundObligation` (quyền `cash.refunds.record`), `waiveRefundObligation` (`cash.refunds.waive`); xem cần `cash.cod.read`. Test: `internal/modules/cash/exchange_loss_test.go`, `internal/modules/cash/internal/refunds/exchange_test.go`, `console/src/screens/don/refundRules.test.ts`.

**Giao một phần:** khách đã trả (trả trước cộng COD hãng thu) nhiều hơn tiền món nhận và phí ship thì có khoản "Giao một phần" đúng số chênh. Test: `internal/modules/cash/partial_refund_test.go`.

**Giới hạn:** đơn dính lỗi trước bản này chỉ được tính lại khi đơn có thay đổi mới.

**Tài khoản nhận hoàn của khách và ghi nhiều khoản (chủ shop duyệt 01/01/2027).** Máy vẫn chỉ ghi, không chuyển tiền.
- **Lưu ở đâu:** hồ sơ khách, mỗi khách một tài khoản đang dùng (ngân hàng, số tài khoản, chủ tài khoản, ngày lưu, người lưu). Sửa là thay bản mới, bản cũ giữ lại để phiếu chi cũ còn đối chiếu được. Số tài khoản mã hóa như hồ sơ nhận tiền của CTV; danh sách chỉ hiện ngân hàng, 4 số cuối, chủ tài khoản. Hồ sơ đã gộp: lưu và đọc ở hồ sơ gốc. Khách lẻ tại quầy và hồ sơ đã xóa: không lưu được, dòng không có chỗ thêm.
- **Hiện gì:** mỗi khoản đang mở (danh sách và thẻ trong chi tiết đơn) có tài khoản đang lưu hoặc "Chưa có tài khoản nhận hoàn", kèm Thêm tài khoản / Sửa và Xem số tài khoản. Tên chủ tài khoản không buộc trùng tên khách.
- **Quyền:** thêm, sửa: `customer.write` (đường theo hồ sơ khách) hoặc `cash.refunds.record` (đường theo khoản hoàn); xem số đầy đủ: chỉ `cash.refunds.record`, mỗi lần xem ghi nhật ký (không ghi số), số hiện 60 giây, có nút sao chép; thấy ngân hàng + 4 số cuối + chủ tài khoản: `cash.cod.read`. Người ghi hoàn tiền chỉ lưu và xem số qua một **khoản hoàn đang mở mà mình thấy**; máy chủ tự lấy khách của đơn, không nhận mã khách, khoản đã đóng thì từ chối.
- **Phiếu chi giữ tài khoản:** Ghi đã trả bằng Chuyển khoản thì phiếu chi chép ngân hàng, chủ tài khoản, 4 số cuối và mã bản tài khoản lúc đó; khách đổi tài khoản sau này phiếu cũ không đổi. Màn gửi kèm mã bản tài khoản đang hiện; lúc ghi mà khách vừa được thêm hay đổi tài khoản thì máy chủ từ chối (409), danh sách đọc lại, người ghi xem tài khoản mới rồi ghi lại. Tiền mặt, hoặc khách chưa có tài khoản: ghi như cũ. Trả tiền ngay tại quầy (phiếu trả hàng): không chép.
- **Ghi nhiều khoản:** người có `cash.refunds.record` tích các khoản đang mở → thanh nổi "Ghi đã trả (n)" → một hộp: số khoản, tổng tiền, một cách trả cho cả lượt → máy ghi lần lượt từng khoản, trả đủ phần còn phải hoàn. Khoản lỗi còn tích kèm lý do, khoản xong bỏ tích; đang ghi thì khóa mọi nút.
- **API:** `putCustomerBankAccount`, `putRefundBankAccount`, `revealRefundBankAccount`; `payRefundObligation` thêm `method` (`transfer`, `cash`) và `bankAccountId`; `listRefundObligations` trả thêm `customerId`, `bankAccount` (có `id`). Không có API ghi nhiều khoản. Bảng `customer.customer_bank_accounts`, cột `refund_*` của `cash.payments` (migration 0916).
- **Test:** `internal/modules/customer/bank_account_test.go`, `internal/modules/cash/refund_account_test.go`, `internal/httpapi/handlers_customer_bank_test.go`, `console/src/screens/don/refundAccountRules.test.ts`, `console/src/shared/customerBank.test.ts`, `console/src/screens/don/RefundList.test.tsx`.
- **Trong hồ sơ khách:** có khối riêng, xem `docs/plan/khach-hang.md` việc 2.
- **Chưa làm:** lịch sử phiếu chi chưa hiện tài khoản đã chép.

### 7e. Xóa đơn, như Nhanh (chủ shop 24/12: "CRM mới phải có chứ")
**Mở từ đâu:** mục Xóa (chữ đỏ) trong menu trạng thái ở danh sách và trong menu Thao tác của chi tiết đơn. Tab **Lịch sử sửa xóa** cạnh danh sách đơn (là mục trong menu phụ Đơn hàng hay một tab trên hàng tab của danh sách: xem mục Rà 24/12 ở cuối tệp).

**Hiện gì:** hộp hỏi lại "Bạn có chắc chắn muốn xóa?" với một nút Xóa màu đỏ; Nhanh không hỏi lý do. Tab Lịch sử sửa xóa, cột như Nhanh: ID đơn hàng, Người thao tác kèm giờ, Hành động ("Xóa đơn hàng"), Khách hàng (tên, SĐT, địa chỉ), Trạng thái của đơn lúc bị xóa.

**Bấm từng bước:** Xóa → hỏi lại → Xóa → báo "Xóa thành công", đơn biến khỏi danh sách, số đếm trên tab và báo cáo; có một dòng mới ở Lịch sử sửa xóa.

**Luật của Nhanh, đã thử bằng đơn test 24/12:**
- Xóa được đơn Mới, Khách hủy, Hệ thống hủy. Đơn Đang chuyển thì Nhanh từ chối: "Bạn không thể xóa đơn hàng đang chuyển, thành công hoặc đã chuyển hoàn". Muốn xóa đơn đang chuyển phải đổi sang trạng thái hủy trước.
- Xóa đơn thì hàng đơn đang giữ hoặc đã xuất về lại kho: sản phẩm test đang Tồn trong kho −1, Có thể bán −1; sau khi hủy và xóa các đơn thì về 0.
- Đơn gốc đã có đơn trả vẫn xóa được; các đơn trả còn nguyên và vẫn ghi "Từ đơn hàng <ID đã xóa>".
- Quyền: dòng "Xóa đơn đặt hàng" trong bảng quyền của Nhanh, mặc định chỉ Giám đốc (`docs/luong-nhanh/phan-quyen.md`).

**CRM:** mục Xóa chỉ hiện ở trạng thái xóa được (bảng ở việc 2), nên không cần câu từ chối như Nhanh; nếu trạng thái vừa đổi vì người khác thao tác thì báo đúng câu của Nhanh. Đơn đang có dòng nhỏ "Đang gửi hãng", "Chưa rõ hãng đã nhận", "Đã báo hãng hủy" thì mục Xóa khóa.

**Khóa gì:** xóa nhiều đơn một lượt; khôi phục đơn đã xóa (Nhanh không có). **Khi lỗi:** mất mạng → bấm lại, không xóa hai lần; người không có quyền không thấy mục Xóa.

**API và cách kiểm:** máy chủ chưa có, thêm ở việc 9. Kiểm: xóa đơn Mới đang giữ hàng (hàng về kho), xóa đơn đã hủy, bấm Xóa ở đơn vừa bị người khác chuyển Đang chuyển (bị từ chối), người không phải Giám đốc (không thấy mục Xóa), đơn có đơn trả.

## Việc 8. Tự kiểm trọn luồng

Đi hết ba đường bằng dữ liệu giả, ở 1512 và 375:
1. Thêm đơn 2 món → gửi SPX → in nhãn → Chờ thu gom → Đang chuyển → Thành công → khách trả 1 món.
2. Thêm đơn → sửa địa chỉ → hủy → mở lại → gửi SPX.
3. Đơn Thất bại → Đang hoàn → nhận hàng hoàn → Đã hoàn.

Bước do hãng đổi (Đang chuyển, Thành công, Thất bại) có công tắc giả lập chỉ hiện ở bản dữ liệu giả. Xong thì gửi chủ shop đường link để bấm thử và chốt.

## Việc 10. Lịch trình và hành trình đơn, như Nhanh

Chủ shop yêu cầu 23/12/2026, làm sau. Làm bằng dữ liệu giả trước, xong mới tới việc 9.

**Mở từ đâu:** khối Lịch trình ở tab Thông tin, và tab Lịch trình.

**Hiện gì:**
- **Lịch trình của đơn:** mỗi lần thao tác là một mốc, các mốc nối nhau bằng đường kẻ dọc, mới nhất ở trên. Mỗi mốc: người làm + giờ, hành động, trạng thái trước → sau. Nội dung giữ như đang có,
  chỉ đổi cách vẽ.
- **Link "Xem hành trình đơn"** ở đầu khối, chỉ có khi đơn đã gửi hãng. Mở popup, từ trên xuống như trang hành trình của Nhanh: địa chỉ nhận hàng (SĐT che giữa), sản phẩm (ảnh, tên, giá, SL, số giảm), tổng tiền
  hàng, chiết khấu, phí vận chuyển, tổng thanh toán, rồi **Vận chuyển**: tên hãng, mã vận đơn, các chặng hãng báo nối bằng đường kẻ dọc, mỗi chặng có giờ và nội dung.

**Bấm từng bước:** mở đơn → "Xem hành trình đơn" → đọc các chặng → đóng, vẫn ở đơn đang xem.

**Khóa gì:** "Sao chép liên kết" để gửi khách. Cần một trang công khai có khóa riêng cho từng đơn; CRM chưa có.

**Khi lỗi:** hãng chưa báo chặng nào → vẫn có "Tạo đơn hàng", "Người bán đang chuẩn bị hàng" như Nhanh (01/01/2027). Đọc lỗi → một câu và nút Thử lại.

**API và cách kiểm:** `getOrderTimeline`, `listShipmentEvents` (đã có, có phân trang). Từ 01/01/2027 (chủ shop chốt) mỗi chặng của SPX có thêm
tên kho: "Đơn hàng đã đến kho HN2 SOC", "Đơn hàng đang được trung chuyển tới …". Máy chủ chỉ tách tên kho, **không lưu câu của SPX** vì câu có thể lẫn tên, SĐT; chặng SPX không nói kho, và chặng
lưu trước ngày này, hiện câu chung. Kiểm: đơn chưa gửi, đang chuyển nhiều chặng, đã hoàn, gửi lại hãng lần hai.

## Đối chiếu menu Đơn hàng của Nhanh (23/12/2026)

| Màn của Nhanh | CRM | Ở đâu |
|---|---|---|
| Danh sách, chi tiết, thêm, sửa, gửi hãng, in | Làm | Việc 1 đến 8 |
| Trả hàng | Làm | Việc 7 |
| Đơn trùng, Đóng gói, Chờ gửi vận chuyển, Biên bản bàn giao, Khiếu nại | **Bỏ** (02/01/2027) | Bảng "Bỏ khỏi màn" ở đầu tệp |
| Xác nhận thanh toán | Làm | `thanh-toan-truc-tuyen.md` |
| Đối soát | Chuyển sang module Tiền COD | Plan Tiền COD |
| Nguồn đơn hàng | Chuyển sang module Cài đặt | `docs/plan/cai-dat.md` |
| Lịch sử sửa xóa | Làm (chủ shop 24/12; bản 23/12 ghi "Để sau") | Việc 7e |
| Nhanh không có: Yêu cầu về đơn hàng | **Khóa** | Việc 15 |

## Việc 11. Các mục phụ của menu Đơn hàng, khóa hết

**Mở từ đâu:** menu trái, mở mục Đơn hàng.

**Hiện gì:** Danh sách đơn, Trả hàng (bấm được); rồi Đơn trùng, Đóng gói, Biên bản bàn giao, Chờ gửi vận chuyển, Chờ duyệt gửi (dời từ mục Giao hàng, `giao-hang.md` việc 1, 4), Khiếu nại, Xác nhận thanh toán, Yêu cầu về đơn hàng: chữ mờ, có ổ khóa, không bấm được. Gõ thẳng đường dẫn cũ của các màn này cũng không mở ra
màn làm dở. Làm cùng lúc phần menu của bốn tệp kia (`tong.md`): gỡ mục Giao hàng (`giao-hang.md` việc 1); Tiền COD, Website, Kênh bán hiện, khóa hết (việc 1 của `tien-cod.md`, `website.md`, `kenh-ban.md`).

**Bấm từng bước:** mở mục Đơn hàng trên menu → bấm Danh sách đơn hoặc Trả hàng thì mở màn; bấm mục có khóa thì không có gì xảy ra.

**Khóa gì:** mọi mục phụ trừ Danh sách đơn và Trả hàng; các mục của Tiền COD, Website, Kênh bán.

**Khi lỗi:** đường dẫn cũ của màn đã dời hoặc đã khóa (Giao hàng, Tiền COD) dẫn về đúng chỗ mới hoặc về Danh sách đơn, không ra trang trắng, không mở màn làm dở.

**API và cách kiểm:** không cần API. Kiểm: gõ từng đường dẫn cũ của nhóm Giao hàng (`delivery`) và Tiền COD (`cod`) trong `console/src/app/menu.ts`; menu không còn mục Giao hàng; dòng "Mục có khóa sẽ làm sau" ở cuối menu; xem ở 1512 và 375; người thiếu quyền xem đơn không thấy cả mục Đơn hàng.

**Chỗ cần để ý khi khóa:**
- Đơn gửi hãng bị lỗi vẫn xem và gửi lại được ở từng đơn (việc 5), chỉ thiếu danh sách gom chung.
- Khách gửi yêu cầu hủy, đổi, trả từ website thì **CRM chưa có chỗ xem**. Phải mở khóa việc 15 trước khi website mới nhận đơn thật.

## Việc 12 (bỏ 02/01/2027). Đơn trùng

**Mở từ đâu:** menu Đơn hàng → Đơn trùng. Nhãn "Nghi trùng" trên danh sách đơn giữ như đang có.

**Hiện gì:** bộ lọc Ngày (mặc định 3 ngày gần nhất), Khách hàng, Kho hàng, Trạng thái, Kênh bán. Bảng mỗi khách một dòng: Tên khách, Điện thoại, Địa chỉ, Tổng đơn. Phân trang như danh sách đơn.

**Bấm từng bước:** bấm số điện thoại hoặc Tổng đơn → danh sách đơn, lọc sẵn khách đó và khoảng ngày đó → xem từng đơn, đơn nào trùng thì Hủy đơn như việc 7. Màn này chỉ để xem, không đổi đơn, tiền hay tồn.

**Khóa gì:** Xuất dữ liệu.

**Khi lỗi:** không khách nào có từ 2 đơn → một câu. Lỗi mạng → một câu và nút Thử lại.

**API và cách kiểm:** thiếu API gom theo khách, thêm ở việc 9. API đang có, `listOrderDuplicates`, tính khác Nhanh: ghép từng cặp đơn cùng khách hoặc cùng SĐT **và có chung sản phẩm**; tiếp tục dùng cho nhãn "Nghi trùng". Kiểm: khách 2 đơn, 5 đơn,
không có đơn trùng, tên và địa chỉ dài, hơn 1 trang.

## Việc 12b. Popup "Nghi trùng"

Chủ shop 02/01/2027: muốn biết đơn trùng với đơn nào và xử lý tại chỗ. Nhanh không có phần này. Màn Đơn trùng (việc 12) vẫn khóa.

**Mở từ đâu:** bấm nhãn "Nghi trùng" ở danh sách đơn hoặc ở đầu chi tiết đơn. Popup mở tại chỗ, không rời màn.

**Hiện gì:**
- Khách, SĐT. Đơn đang xem đứng đầu, rồi các đơn nghi trùng với nó, mới nhất trước.
- Mỗi đơn: mã, trạng thái, tiền hàng, giờ tạo, sản phẩm. Đơn chỉ chung một phần thì sản phẩm trùng có chữ "trùng".
- Đơn khách đã trả tiền có chữ xanh "đã trả …đ" cạnh tiền hàng, để không hủy nhầm đơn phải hoàn tiền (chủ shop 02/01/2027).
- Mức giống: **Giống hệt** (cùng sản phẩm, cùng số lượng) hoặc **Chung N sản phẩm**.
- Đơn ngoài phần nhân viên được xem chỉ báo số lượng, không hiện mã.

**Bấm từng bước:**
- Mã đơn → mở đơn đó ở tab mới, popup vẫn còn để so.
- **Hủy đơn** ở một dòng (có ở cả đơn đang xem) → hộp hủy đơn như việc 7a, chọn sẵn lý do "Đơn trùng", có dòng nhắc hỏi khách → bấm Hủy đơn lần nữa mới hủy. Hủy xong về lại popup, đơn đó rời danh sách.
- Hãng chắc chưa nhận đơn ("Chưa gửi được hãng", chủ shop duyệt 02/01/2027): khối Vận chuyển hiện lý do hãng báo; Thao tác
  trong chi tiết đơn mở lại **Sửa** (gỡ vận đơn hỏng, lần gửi sau là mã mới) và **Hủy đơn** (hủy ngay, không hỏi hãng). Ở danh
  sách vẫn khóa, mở đơn ra để làm.
- Đơn đã gửi hãng: nút là **Báo hãng hủy**, đơn ở lại danh sách với dòng "Đang chờ hãng trả lời".
- **Không trùng** ở chân popup → bỏ nghi trùng giữa đơn đang xem và mọi đơn trong danh sách, nhãn của đơn đang xem mất. Hai đơn kia nếu trùng nhau thì vẫn còn nhãn. Sau này có đơn mới giống nữa thì nhãn hiện lại.

**Khóa gì:** không. Đơn đã giao, đang hoàn, thất bại: không có nút hủy, ghi lý do.

**Khi lỗi:** chưa tải được → một câu và nút Thử lại. Đơn vừa đổi ở chỗ khác → báo, tải lại. Hết đơn trùng → "Không còn đơn nào nghi trùng".

**Quyền:** hủy đơn theo quyền Hủy đơn đang có (đã gửi hãng thì thêm quyền hủy vận đơn). "Không trùng": ai hủy được đơn thì bấm được (`order.duplicates.resolve` đi kèm `order.cancel`). Đơn chỉ được xem thì không có nút.

**API và cách kiểm:** `listOrderDuplicates` thêm `orderId` và `hiddenCount`; `cancelOrder` lý do `duplicate`; `resolveOrderDuplicate` hành động `not_duplicate` cho từng cặp. Mức giống do màn tính từ `lines`. Kiểm: trùng 1 đơn, trùng nhiều đơn, giống hệt, chung một phần, đơn đã gửi hãng, đơn đã giao, thiếu quyền, lỗi mạng.

- [x] Dựng màn bằng dữ liệu giả (02/01/2027)
- [x] Chủ shop chốt màn (02/01/2027)
- [x] Nối API: bộ lọc `orderId`, `hiddenCount`, quyền, kèm test

## Việc 13 (bỏ 02/01/2027). Đóng gói bằng quét mã

**Mở từ đâu:** menu Đơn hàng → Đóng gói.

**Hiện gì,** như Nhanh: khối **Quét mã vạch** (Kho hàng, ô ID đơn hàng / Mã vận đơn, ô Sản phẩm, bảng Sản phẩm, Số lượng đặt, Đã nhặt hàng, dòng Tổng số cần lấy, nút Xác nhận đã đóng gói); khối **Đơn đã đóng gói** (Đơn hàng, Hãng vận chuyển, Khách hàng, Sản phẩm, nút In đơn
4 kiểu); khối **Cho vào biên bản bàn giao** (khóa); phần Các bước thao tác.

**Bấm từng bước:**
1. Quét mã trên phiếu (hoặc gõ ID) → hiện các món của đơn, con trỏ sang ô Sản phẩm.
2. Quét mã từng món → Đã nhặt tăng 1.
3. Đủ mọi món → đơn tự sang **Đã đóng gói**, xuống khối dưới, con trỏ về ô mã đơn. Hoặc bấm Xác nhận đã đóng gói.

Không đổi tiền, không đổi tồn. **Đã đóng gói thì không lùi lại được** (máy chủ chỉ cho đi tới).

**Khóa gì:** ID đơn sàn / Mã vận đơn sàn; Cho vào biên bản bàn giao. Phím tắt F3, F4 của Nhanh: không làm, theo quy ước CRM không dùng phím tắt.

**Khi lỗi:** có tiếng báo và một câu: không thấy đơn; món không có trong đơn; quét quá số lượng; đơn đã đóng gói; đơn đã hủy hoặc chưa xác nhận.

**API và cách kiểm:** `setPackingStatus`, `searchVariants` (tìm theo mã vạch), `getOrder` đã có. Thiếu: tìm đơn theo mã vận đơn, vì `listOrders` chỉ tìm theo mã đơn, SĐT, tên (việc 9). Kiểm: đơn 1 món, đơn 1 món SL 3, đơn 6 món, quét nhầm món, quét dư, quét hai lần
cùng một đơn; thử bằng máy quét hoặc điện thoại thật.

## Việc 14 (bỏ 02/01/2027). Đơn chờ gửi vận chuyển

**Mở từ đâu:** menu Đơn hàng → Chờ gửi vận chuyển.

**Hiện gì:** tab Cần gửi lại, Chờ xác thực kho (khóa), Đã huỷ. Bộ lọc Kho hàng, Hãng vận chuyển, ID đơn hàng. Cột: ID đơn hàng, Khách hàng, Hãng vận chuyển, Tags (khóa), Trạng thái, **Lỗi** (câu dễ hiểu và cách sửa).

**Bấm từng bước:** đọc cột Lỗi → bấm ID mở đơn, sửa chỗ sai → Gửi lại → đơn có mã vận đơn, rời khỏi danh sách. Gửi lại là tạo vận đơn ở hãng, muốn bỏ thì phải báo hãng hủy. Tích nhiều đơn → Gửi lại, In (4 kiểu như việc 6).

**Khóa gì:** Gắn tag, Đổi trạng thái hàng loạt, Xóa.

**Khi lỗi:** **chưa rõ hãng đã nhận hay chưa thì không cho Gửi lại**, chỉ có "Kiểm tra với hãng", để không sinh hai vận đơn cho một đơn.

**API và cách kiểm:** `resendShipment`, `createShipment`, `resolveShipmentCreate` đã có. Thiếu: danh sách đơn gửi lỗi kèm lý do (việc 9). Kiểm: sai địa chỉ, hãng không trả lời, chưa rõ kết quả, gửi lại xong, hai người cùng bấm Gửi lại.

## Việc 15. Yêu cầu về đơn hàng (từ website)

**Chủ shop duyệt 28/12/2026.** Nhanh không có màn này. Khách mua trên website bấm "Hủy đơn", "Đổi hàng", "Trả hàng" hoặc "Hỏi về đơn" ở trang đơn của họ; yêu cầu rơi vào đây cho nhân viên xử lý.

**Ví dụ:** chị A đặt áo size M trên web, nhận hàng thấy chật, gửi yêu cầu đổi sang size L kèm 2 ảnh. Nhân viên mở yêu cầu, thấy size L còn hàng, bấm Đồng ý đổi, gõ địa chỉ gửi về và hạn gửi. Hàng về, nhân viên bấm Đã nhận hàng, lập phiếu trả và đơn mới (việc 7d), rồi bấm Hoàn tất.

**Mở từ đâu:** menu Đơn hàng → Yêu cầu về đơn hàng, kèm số yêu cầu đang mở. Yêu cầu mới tới thì số tự tăng, không phải tải lại trang.

**Hiện gì:**
- **Tab:** Đang mở (mặc định), Đã xong, Tất cả.
- **Bộ lọc:** Trạng thái; Loại (Hủy đơn, Đổi hàng, Trả hàng, Hỏi về đơn); ô tìm: mã yêu cầu, mã đơn, từ 4 số cuối SĐT, tên khách.
- **Bảng:** Mã yêu cầu, ngày gửi · Đơn (bấm mở chi tiết đơn) · Khách · Loại, lý do · số ảnh · Hạn gửi hàng về · Trạng thái.
- **Bấm một dòng → popup, 4 khối:**
  1. Khách muốn gì: sản phẩm, số lượng, lý do từng món, lời khách, ảnh. Đổi hàng thì có thêm món muốn đổi sang và **còn bán được mấy cái**.
  2. Tin qua lại với khách; ghi chú nội bộ nền khác màu, có chữ "Khách không thấy".
  3. Việc cần làm: các nút hợp với trạng thái hiện tại.
  4. Lịch sử: ai đổi gì, lúc nào.

**Trạng thái và nút:**

| Đang ở | Nút hiện | Phải nhập |
|---|---|---|
| Đã tiếp nhận | Nhận xử lý · Cần bổ sung · Đồng ý đổi (chỉ Đổi hàng) · Hoàn tất · Từ chối | theo từng nút bên dưới |
| Đang kiểm tra | Cần bổ sung · Đồng ý đổi (chỉ Đổi hàng) · Hoàn tất · Từ chối | |
| Cần bổ sung | Tiếp tục kiểm tra · Từ chối | |
| Đã xác nhận đổi | Đã nhận hàng gửi về · Từ chối | |
| Đã nhận hàng gửi về | Hoàn tất · Từ chối | |
| Hoàn tất, Từ chối, Khách đã hủy | không có nút | chỉ thêm được ghi chú nội bộ |

**Bấm từng bước:**
1. Mở yêu cầu → **Nhận xử lý**.
2. Thiếu thông tin: **Cần bổ sung** → gõ câu hỏi (5 đến 1.000 ký tự), khách đọc được trên website.
3. Đổi hàng: **Đồng ý đổi** → địa chỉ gửi về (10 đến 300 ký tự), mã ghi ngoài gói (3 đến 40 ký tự), hạn gửi (từ hôm nay trở đi).
4. **Hoàn tất** → mã vận đơn gửi trả khách (không bắt buộc). **Từ chối** → lý do bắt buộc, khách đọc được.
5. Trả lời khách hoặc ghi chú nội bộ lúc nào cũng được khi yêu cầu còn mở.

**Đổi trạng thái yêu cầu không tự đụng vào đơn, tiền, kho.** Popup có nút mở thẳng việc phải làm ở đơn: Hủy đơn → 7a; Đổi, Trả hàng → 7d; có tiền phải trả khách → 7h. Bấm Hoàn tất một yêu cầu Hủy mà đơn chưa hủy → hỏi lại "Đơn DH… vẫn chưa hủy. Vẫn hoàn tất?".

**Khóa gì:** không có.

**Khi lỗi:** người khác vừa đổi yêu cầu → báo, tải lại, giữ chữ đang gõ. Yêu cầu đã đóng → ô trả lời khách tắt. Món khách muốn đổi đã hết hàng → ghi "Hết hàng", vẫn cho nhân viên quyết. Ảnh không tải được → ô xám ghi "Không mở được ảnh".

**Quyền:** hiện chỉ tài khoản chủ có `order.requests.read`, `order.requests.manage`. Đề xuất: ai xem được Danh sách đơn thì xem được; ai sửa được đơn thì xử lý được.

**API và cách kiểm:** `listOrderRequests`, `countOrderRequests`, `getOrderRequest`, `replyOrderRequest`, `setOrderRequestStatus`: đủ. Kiểm: đủ 4 loại; có và không có ảnh; lời khách dài; hai người cùng xử lý; gửi yêu cầu thật từ website rồi xem khách đọc được trả lời; màn 1512 và 375.

## Việc 16 (bỏ 02/01/2027, trừ Xác nhận thanh toán). Biên bản bàn giao, Khiếu nại, Xác nhận thanh toán

Cột, bộ lọc, nút của từng màn đã chép ở `docs/luong-nhanh/don-hang.md`, khi cần thì làm theo đó.

| Màn | Vì sao khóa |
|---|---|
| Biên bản bàn giao | Biên bản mới nhất trên Nhanh là 31/03, hãng Best. CRM chưa có API |
| Khiếu nại | Mới nhất 08/04, hãng Best; trên Nhanh người trả lời là Nhanh. CRM nối thẳng SPX, chưa rõ SPX nhận khiếu nại qua API không |
| Xác nhận thanh toán | Trên Nhanh đang 0 dòng; cần nối ngân hàng, CRM chưa có |

## Việc 17. Đặt cọc, Chuyển khoản ở form đơn

**Chủ shop duyệt 28/12/2026.** Trên Nhanh hai ô này nằm ở form Thêm đơn, khối Thanh toán, ngay dưới Chiết khấu (xem lại Nhanh 28/12).

**Ví dụ:** đơn 500.000đ, khách chuyển trước 200.000đ. Nhân viên gõ 200.000 vào ô Tiền chuyển khoản. Thu khách tự còn 300.000đ; gửi SPX thì tiền thu hộ là 300.000đ.

**Mở từ đâu:** Thêm đơn, Sửa đơn → khối Thanh toán, dưới ô Chiết khấu.

**Hiện gì:** hai ô **Tiền đặt cọc**, **Tiền chuyển khoản**, để trống là 0đ. Dưới cùng là Thu khách = tổng đơn trừ hai ô này. Chi tiết đơn ghi từng khoản, ai ghi, lúc nào. Phiếu in và tiền thu hộ lấy theo Thu khách.

**Bấm từng bước:**
1. Gõ số tiền → Thu khách đổi ngay → Lưu. Đơn và tiền được lưu **cùng một lần**: không có chuyện đơn lưu rồi mà tiền thì không.
2. Gõ nhầm → Sửa đơn, gõ số đúng, Lưu. Lịch trình đơn ghi "Tiền chuyển khoản: 200.000đ → 150.000đ", kèm người sửa.
3. Đơn có tiền trả trước mà bị hủy → vào Cần hoàn khách (7h).

**Khóa gì:** Tiền quẹt thẻ, Tạo link thanh toán. CRM chỉ ghi số nhân viên gõ, **không tự kiểm ngân hàng đã nhận tiền chưa**; nhân viên tự xem app ngân hàng.

**Khi lỗi:**
- Hai ô cộng lại lớn hơn tổng đơn → đỏ dưới ô, không cho lưu.
- Sửa đơn bớt hàng làm tổng nhỏ hơn tiền đã trả → chặn, ghi rõ khách đã trả bao nhiêu.
- Đơn đã gửi hãng, đã giao, đã hủy → hai ô tắt, ghi "Đơn đã gửi hãng, không đổi được tiền trả trước". Máy chủ chặn vì tiền thu hộ đã báo hãng.

**Quyền:** ai được thêm, sửa đơn thì ghi được, như Nhanh. Hiện `cash.payments.record` chỉ tài khoản chủ có.

**API và cách kiểm:** đang có `recordPayment`, `listOrderPayments`, nhưng `recordPayment` chỉ ghi thêm khi đơn đã có và không sửa lại được. **Máy chủ phải thêm:** tạo đơn và sửa đơn nhận hai số tiền này, ghi trong cùng một giao dịch; đổi số thì giữ lịch sử, không xóa dòng cũ. Vùng tiền: viết test trước, `reviewer` ĐẠT.
Kiểm: chỉ cọc; chỉ chuyển khoản; cả hai; trả đủ 100% (thu hộ 0đ); vượt tổng; sửa số; bớt hàng; bấm Lưu hai lần không ghi đôi; hủy đơn đã cọc.

## Việc 9. Nối API thật

**Thêm 24/12, sau lượt thử hai trên Nhanh** (vùng đơn và kho: test trước, reviewer ĐẠT)
- **Xóa đơn** (việc 7e): API xóa đơn và API danh sách Lịch sử sửa xóa. Máy chủ chỉ đánh dấu đơn đã xóa, không xóa dòng dữ liệu, để còn lịch sử; đơn đã xóa không hiện ở danh sách, số đếm, báo cáo. Kho và mã giảm giá xử lý như lúc Hủy đơn (7a). Chỉ cho xóa đúng các trạng thái có mục Xóa ở bảng việc 2: đơn chưa gửi hãng (Mới, Chờ xác nhận, Hết hàng, Đã xác nhận, Đang đóng gói, Đã đóng gói), hoặc đơn đã hủy và không còn mã vận đơn. Mọi trạng thái khác từ chối (Chờ thu gom, Đang chuyển, Thất bại, Đang hoàn, Đã hoàn, Thành công, đơn hủy còn mã vận đơn, đơn đang gửi hãng hoặc đang báo hãng hủy), báo câu của Nhanh ở 7e. Quyền riêng "Xóa đơn đặt hàng".
- **Lý do hủy** (việc 7a): lưu lý do theo danh sách của Nhanh, mỗi trạng thái hủy một danh sách. `cancelOrder` nhận cả kiểu hủy và lý do: hiện loại hủy được suy từ lý do, mà "Hết hàng", "Đơn trùng", "Lý do khác" có ở nhiều kiểu hủy. Đổi enum `reason` là đổi hợp đồng OpenAPI (hiện 5 giá trị do CRM đặt): mở rộng trước, màn chuyển xong mới thu hẹp; sửa `openapi/openapi.yaml` rồi `make gen`.
- **Phiếu trả hàng ở đơn chưa Thành công** (việc 7d): máy chủ đang chặn, `createReturn` chỉ nhận đơn `delivered` (`internal/modules/order/returns.go`, `lockForNewReturn`). Bỏ chặn. Vẫn giữ chặn trả quá số đã mua. **Rà 24/12 ở cuối tệp cách tính tiền hoàn và tồn** khi đơn gốc chưa thu tiền, hàng chưa xuất: xem mục Rà 24/12 ở cuối tệp; chưa quyết thì chưa bỏ chặn.

**Danh sách và đếm**
- `listOrders`: mỗi đơn thêm dòng sản phẩm (ảnh, tên, màu, size, đơn giá, số giảm, SL), tổng giảm, địa chỉ, ghi chú. Đo lại tốc độ danh sách vì mỗi trang đọc nhiều dữ liệu hơn.
- **Lọc đơn theo Mã vận đơn và theo Sản phẩm** (mở khóa tối 23/12).
- Lọc đơn hủy theo loại hủy: máy chủ đã có (`cancelKind` của `listOrders`, `cancelKinds` của `countOrders`), không phải thêm. Đếm đơn theo hãng; nhớ cột đã chọn theo tài khoản (nay chỉ nhớ trên máy).

**Thêm và sửa đơn** (vùng tiền)
- **Sửa giá bán từng dòng:** máy chủ nhận giá mới, ghi lại ai đổi và đổi từ bao nhiêu. API hiện chưa có trường này, nên giá sửa trên màn mới chạy với dữ liệu giả.
- Ô tìm sản phẩm: thêm ảnh và số còn bán được.
- Ghi vào lịch trình lúc nhận đơn (mở tab Xác nhận); cho bỏ người phụ trách.
- **Đơn chưa có địa chỉ:** lúc mở đơn hoặc Xác nhận thì lấy địa chỉ mặc định của khách; khách chưa có thì từ chối Xác nhận với lý do thiếu địa chỉ (việc 2). Đã kiểm 24/12: phần từ chối máy chủ có sẵn; **phần phải thêm** là điền địa chỉ mặc định của khách vào đơn chưa có địa chỉ lúc mở đơn và lúc Xác nhận, cùng một chỗ cho cả Gửi sang hãng.
- **Bỏ duyệt giảm giá** (chủ shop 23/12 tối): đơn giảm bao nhiêu cũng không vào "Chờ duyệt giảm giá". Máy chủ đang có ngưỡng mặc định 10% (`discount_approval_threshold_bp`); đặt để không bao giờ chặn và không trả lý do chờ `discount_approval` nữa. Vùng đơn: test trước, reviewer ĐẠT.
- **Cho bán âm** (chủ shop 23/12 tối: "Cho bán âm", giống cài đặt Nhanh của shop đang tắt "Chặn bán âm"). Thử lại 24/12 bằng đơn test: sản phẩm tồn 0 vẫn lưu được đơn Mới và chuyển được sang Đang chuyển; khi đó Đang giao hàng 1, Tồn trong kho −1, Có thể bán −1. Máy chủ đang chặn ở ba bước của một đơn: lúc giữ hàng (`inventory.Reserve` chỉ giữ khi có thể bán ≥ số đặt, thiếu thì trả `out_of_stock`); lúc hãng lấy hàng (`StartTransit` giữ luật hàng đang giao không vượt tồn); lúc giao xong (`Consume` chỉ trừ khi tồn ≥ số giao, và bảng số dư có ràng buộc `on_hand >= 0`, migration 0115). Trên Nhanh cả hai đều cho: có mẫu đang Tồn trong kho −2, Có thể bán −3. Phạm vi là đơn nhân viên lên trong CRM (form đơn, hộp chat, khách hàng). Đơn từ website, chốt live, flash sale và phiếu xuất kho tay **vẫn chặn như cũ** cho tới khi chủ shop nói khác. Vùng tồn kho: yêu cầu có ca, test trước (hai người cùng bán món cuối, kiểm kho khi đang âm, hàng về làm số dương lại), reviewer ĐẠT.
- **Mở lại đơn đã hủy:** backend hiện không cho. Thêm đường từ đã hủy về Đã xác nhận: giữ hàng lại, kiểm mã giảm giá lại, ghi lịch sử. Chặn đơn còn vận đơn đang sống (còn mã vận đơn); đơn hãng đã hủy vận đơn, không còn mã vận đơn, thì cho mở lại và gửi lại hãng, đúng bảng việc 2. Test gồm hai người bấm cùng lúc và đơn vừa hết hàng.

**Gửi SPX**
- Bảng giá cho đơn chưa lưu; gửi kèm kích thước khi hỏi giá.
- Lưu dịch vụ, khối lượng, kích thước, khai giá đã nhập ở đơn, để lần mở sau không phải nhập lại.
- Mã chia, mã chia trả hàng, mã khu vực để in trên phiếu: mã chia mới thấy trong tin SPX gửi về, chưa thấy CRM lưu; mã khu vực chưa rõ lấy từ đâu. Thiếu mã thì để trống, không tự đặt.

**In**
- Khối lượng từng sản phẩm trong đơn cho tab In & đóng gói: màn đang dùng số giả.

**Trả hàng**
- Phí trả hàng, trừ vào tiền hoàn. Danh sách phiếu trả: thêm tên khách, tên sản phẩm, giá; tìm theo chữ, theo ngày, theo đơn.
- **Đơn trả như Nhanh** (việc 7d): máy chủ hiện chỉ có phiếu trả gắn với đơn gốc. Thêm đơn loại "Khách trả lại hàng" sinh cùng lúc với phiếu trả (trạng thái chọn lúc tạo như việc 7d: Thành công thì nhập kho ngay, Đang chuyển thì nhập kho khi đổi sang Thành công; thu người nhận âm, liên kết hai chiều với đơn gốc), hiện trong `listOrders`, và báo cáo theo nguồn đơn trừ số này. Vùng đơn và tiền: yêu cầu có ca, test trước, reviewer ĐẠT.
- **Đơn trả "Đang chuyển" không có vận đơn:** việc thiết kế máy chủ, phải chốt trước khi viết. Trạng thái đơn của máy chủ chỉ có `draft, new, confirmed, cancel_requested, cancelled, delivered, returned`; nhãn `shipping` suy ra từ vận đơn, mà đơn trả đi "Tự vận chuyển", không có vận đơn. Ghi rõ lưu trạng thái này bằng gì và đổi sang Thành công ra sao.

**Màn phụ (chỉ làm khi mở khóa màn đó)**
- Đơn trùng: gom đơn theo khách trong khoảng ngày. Đóng gói: tìm đơn theo mã vận đơn. Chờ gửi vận chuyển: danh sách đơn gửi lỗi kèm lý do.

**Cách làm**
- Tiền, tồn, đơn là vùng rủi ro: test trước, agent `reviewer` ĐẠT rồi mới commit. Phần còn lại dùng API đã có.
- Test backend chạy trên GitHub, cần đẩy một nhánh tạm lên repo công khai: **hỏi chủ shop riêng trước khi đẩy.**
- Xong thì xóa `console/src/screens/don/pendingApi.ts`, chạy lại ba đường ở việc 8 với máy chủ thật. Gửi SPX thật chỉ làm khi chủ shop cho phép riêng.

## Còn lại (cập nhật 23/12/2026)

| Nhóm | Việc | Chờ gì |
|---|---|---|
| Giao diện | Việc 10: Lịch trình, hành trình đơn | Chủ shop bảo làm |
| Giao diện | Việc 11: hiện các mục phụ, khóa hết | Làm cùng việc 10 |
| Giao diện | Việc 7 bổ sung (thêm 24/12): Xóa đơn, Lịch sử sửa xóa (7e); Tạo phiếu trả hàng ở mọi trạng thái (7d); lý do hủy của Nhanh (7a). Dựng màn bằng dữ liệu giả | Sau việc 11; nối API ở việc 9. Tạm xếp, chủ shop chưa xếp thứ tự |
| Để sau | Việc 12 đến 16: dựng các màn phụ | Chủ shop bảo mở khóa |
| Máy chủ | Việc 9: các mục trên | Xong việc 10; OK riêng để chạy test trên GitHub |
| Thử thật | In 4 kiểu ra giấy, quét mã vạch bằng điện thoại, in phiếu trả hàng | Máy in của shop |
| Thử thật | Gửi 1 đơn SPX thật, so phiếu in với phiếu của Nhanh | OK riêng của chủ shop |
| Lưu code | Commit: toàn bộ giao diện mới đang nằm trên máy, chưa commit lần nào | Chủ shop bảo commit |
| Module Cài đặt | Mẫu in; thêm nguồn đơn hàng (`docs/plan/cai-dat.md`) | Tới lượt module Cài đặt |

**Đang khóa trên màn, chưa hẹn ngày:** tab Thanh toán trong chi tiết đơn (tab API đã bỏ khỏi chi tiết đơn, chủ shop 02/01/2027); nhập từ file; nhãn, tệp đính kèm; đặt cọc, chuyển khoản, quẹt thẻ; tạo link thanh toán, sửa COD; đổi kho; lý do không nhặt được hàng; ĐVT, IMEI, VAT, mô tả; hãng khác, tự vận chuyển, ngày giao hàng, mã khuyến mại của hãng. Chủ shop 23/12 (tối) xác nhận vẫn khóa: đặt cọc và chuyển khoản trước ở đơn bán; gắn nhãn đơn (shop không dùng); xuất dữ liệu ra Excel.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Mã khu vực trên phiếu SPX lấy từ đâu | Để trống ô này; hỏi SPX hoặc so với đơn thật lúc nối API |
| Bấm "Tạo phiếu trả hàng" từ một đơn trên Nhanh hiện gì | **Đã bấm trên đơn test 24/12:** hiện popup "Tạo phiếu trả hàng" có ô Hình thức (mặc định Đơn giao hàng) và nút Tạo phiếu. Bấm Tạo phiếu thì mở form Thêm đơn hàng điền sẵn khách, địa chỉ, ghi chú, sản phẩm và giá của đơn gốc; Loại đơn "Khách trả lại hàng" kèm ID đơn gốc; trạng thái chọn được Mới, Đã xác nhận, Đang chuyển (mặc định), Thành công; chân form ghi "Trả khách" và "Thu shop"; đầu form có khối hướng dẫn hai bước (làm đơn trả, rồi trả tiền hoặc làm đơn đổi hàng). Chưa bấm Lưu thì chưa có gì được tạo. Việc 7d của CRM khớp các bước này |
| Menu của Mới, Hết hàng, HVC hủy, Đang/Đã đóng gói trên Nhanh | **Đã xem Nhanh 24/12:** đọc được menu của mọi trạng thái shop có đơn, bảng việc 2 đã sửa theo. Hết hàng, Đang đóng gói, Đã đóng gói: 0 đơn từ 01/06, dùng menu của nhóm cùng dòng |
| Form Thêm biên bản bàn giao, form tạo khiếu nại trên Nhanh | **Chốt:** khóa. Xem Nhanh khi mở khóa |
| Kho có dùng màn Đóng gói quét mã không. Ngày 22/12 hai tab con Đóng gói và Đơn đã đóng gói đều 0 đơn | **Chốt 24/12:** khóa (việc 13). Từ 01/06 đến 24/12 shop có 0 đơn ở Đang đóng gói và Đã đóng gói |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Phiếu trả hàng ở đơn chưa Thành công:** làm đúng như Nhanh (luật: chủ shop 24/12 "làm giống Nhanh"; luồng shop không dùng thì không rà kỹ). Đơn trả là một đơn riêng; "Cần trả khách" điền sẵn tiền hàng trả, nhân viên sửa được; kho chỉ nhập khi đơn trả sang Thành công; máy chủ không đối chiếu đơn gốc đã thu tiền hay đã xuất hàng chưa; vẫn chặn trả quá số đã mua. Việc 9: bỏ chặn theo trạng thái ở `lockForNewReturn`.
- **Lịch sử sửa xóa:** là một mục trong menu phụ Đơn hàng (việc 11), như Nhanh (Nhanh: `docs/luong-nhanh/don-hang.md`, danh sách màn của menu Đơn hàng).
- **Thứ tự việc 7 bổ sung:** dựng màn sau việc 11, nối API ở việc 9 (kỹ thuật).

**Còn chờ chủ shop:** không.
