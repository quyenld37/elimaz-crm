# Hóa đơn điện tử: các màn của CRM Nhanh

Xem ngày 30/12/2026, chỉ xem, không lưu gì. Shop **chưa bật** dịch vụ này trên Nhanh: chưa có pháp nhân, 0 hóa đơn, nên mọi danh sách đều trống. Phần luồng phát hành, điều chỉnh đọc từ trang hướng dẫn của Nhanh (`pos.manual.nhanh.vn`, mục Kênh bán → Hóa đơn điện tử), không phải từ dữ liệu thật.

Bước 1 của module: chốt nội dung. Chủ shop duyệt tệp này rồi mới viết `docs/plan/hoa-don-dien-tu.md`.

## Nhanh làm thế nào, nói gọn

- Nhanh **không tự phát hành** hóa đơn. Nhanh gửi dữ liệu đơn sang một hãng hóa đơn; hãng đó ký số và gửi cơ quan thuế. Ô "Chọn đối tác" đang có hai hãng: **Mắt Bão**, **Hilo**.
- Hóa đơn đi qua hai mức: **nháp** (nằm ở hãng, chưa gửi thuế, sửa và xóa được) rồi **phát hành** (đã ký, đã gửi thuế, không sửa được; muốn đổi phải lập hóa đơn điều chỉnh hoặc thay thế).
- Phát hành thẳng từ Nhanh chỉ được khi dùng **chữ ký số tập trung**. Dùng USB token thì Nhanh chỉ tạo nháp, người dùng sang trang của hãng bấm phát hành, rồi về Nhanh bấm "Cập nhật thông tin".
- Khách trả hàng, đơn hoàn: nếu hóa đơn gốc **đã phát hành** thì Nhanh tự lập **hóa đơn điều chỉnh giảm**. Gốc chưa có hóa đơn thì không lập gì.
- Mỗi hóa đơn có **mã tham chiếu**: ID doanh nghiệp + `O` + ID đơn hàng (đơn Admin, Facebook, Website, API); + `B` + ID hóa đơn (bán lẻ, bán sỉ); đơn sàn là `Tên sàn_ID đơn sàn`. Hãng dùng mã này để chặn phát hành hai lần.

Nằm ở: **Kênh bán → Hóa đơn điện tử**, ba mục: Cài đặt, Sản phẩm, Hóa đơn. Ngoài ra có tab **Xuất hóa đơn** trong form đơn và hai mục trong menu Thao tác của đơn.

## 1. Cài đặt (`/invoice/setting/index`)

Hai tab: **Cài đặt**, **Bảng giá**.

### Khối "Pháp nhân xuất hóa đơn"

- Nút Thêm mới, nút Lịch sử cài đặt. Cột: STT, Tên đối tác, Thông tin pháp nhân, Địa điểm kinh doanh, Ký hiệu hóa đơn, Trạng thái, Trạng thái duyệt.
- **Form Thêm pháp nhân** (popup):
  - Loại*: Công ty, Hộ kinh doanh, Cá nhân kinh doanh. Công tắc Hoạt động.
  - Tên pháp nhân*, Mã số thuế*, Địa chỉ* (theo đăng ký với cơ quan thuế).
  - Khối Tài khoản API: Chọn đối tác* (Mắt Bão, Hilo), Tên đăng nhập*, Mật khẩu*.
  - Khối Ký hiệu hóa đơn: Ký hiệu hóa đơn*, nút "Thêm ký hiệu hoá đơn" (thêm được nhiều ô, mỗi ô có nút xóa). Ký hiệu viết liền, ví dụ `2C25MAA`.
  - Đổi Loại không làm đổi ô nào trong form.
- Thêm xong phải **chờ Nhanh duyệt** pháp nhân mới dùng được. Pháp nhân đã duyệt muốn sửa phải gọi Nhanh.
- Phía hãng phải cấu hình thêm link callback (webhook) để hãng báo kết quả cơ quan thuế về.
- Theo hướng dẫn của Nhanh: chỉ nối được khi **mua hóa đơn qua đại lý Nhanh**, mua trực tiếp của hãng thì không nối vào Nhanh được.

### Khối "Kênh bán"

Bốn dòng, mỗi dòng một công tắc và ô "Ngày bắt đầu áp dụng": **Bán lẻ, Bán sỉ, Đơn hàng, Chuyển kho**. Mở dòng ra có bảng: ô tích, Kho hàng (shop có một kho: Elimaz), Áp dụng xuất hoá đơn, Pháp nhân xuất hóa đơn, Địa điểm kinh doanh, Ký hiệu hóa đơn; nút Lưu riêng từng dòng.

- **Ngày bắt đầu áp dụng** tính theo **ngày tạo đơn**, không phải ngày đơn thành công. Đơn tạo trước ngày này không xuất được hóa đơn.
- Tích ít nhất một kho mới hiện nút **Gắn / Gỡ** pháp nhân. Chưa mở xem popup Gắn (cần có pháp nhân).
- **Áp dụng xuất hoá đơn**, ba lựa chọn:
  - Tự động xuất hóa đơn nháp.
  - Tự động phát hành hóa đơn (chỉ khi dùng chữ ký số tập trung).
  - Tự chọn thủ công: người có quyền vào danh sách đơn, chọn đơn, bấm tạo nháp hoặc phát hành.
- Tắt công tắc rồi bật lại thì phải gắn pháp nhân và cài lại từ đầu.
- Đổi từ thủ công sang tự động: đơn cũ **không** tự xuất, chỉ tính từ lúc bật.
- Riêng dòng **Đơn hàng**:
  - Lời dặn: đơn ngoại sàn (Admin, Website, Vpage, API, Zalo, Mini app) xuất theo pháp nhân gắn với kho; đơn sàn xuất theo pháp nhân gắn với từng gian hàng. Ô "Phí ship báo khách" được hiểu là tiền thu chi hộ hãng vận chuyển, **không ghi vào giá trị hóa đơn**.
  - "Tạo hóa đơn điện tử với đơn hàng ở trạng thái": đang để **Thành công**. Chọn được nhiều: Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển, Thành công. Chọn nhiều thì chỉ tạo ở trạng thái đầu tiên đơn chạm tới.
  - "Tạo hoá đơn điều chỉnh khi đơn cập nhật trạng thái": đang để **Đã hoàn**. Chọn được: Đang hoàn, Đã hoàn, Xác nhận hoàn.
  - "Tạo hoá đơn điều chỉnh với đơn Trả hàng ở trạng thái": đang để **Thành công**. Chọn được: Đang chuyển, Thành công.
  - Tab con: Ngoại sàn, Shopee, Tiktok, Lazada.

### Khối "Cài đặt khi xuất hoá đơn"

- **Chặn tạo hóa đơn, đưa về tab Cần xử lý, khi** (7 ô tích):
  - Chứa sản phẩm chưa khai báo tên sản phẩm xuất hóa đơn.
  - Chứa sản phẩm chưa có đơn vị tính / nhiều đơn vị tính.
  - Chứa sản phẩm có giá bán nhỏ hơn giá nhập.
  - Chứa sản phẩm có tồn âm.
  - Chứa sản phẩm quà tặng.
  - Đơn gửi hàng mẫu.
  - Chứa sản phẩm tổng tiền 0đ.
- Hai ô tích về tên: Xuất tên sản phẩm con theo tên sản phẩm cha; Xuất mã sản phẩm con theo mã sản phẩm cha.
- **Không tạo hóa đơn, đánh dấu "không tạo hóa đơn điện tử", khi** (3 ô tích, mỗi ô kèm ô chọn):
  - Đơn hàng có chứa nhãn sau. Nhanh ghi: thường dùng khi đổi hàng cùng mã, không thu tiền nhưng vẫn cần giao đi.
  - Hóa đơn bán lẻ, bán sỉ có chứa nhãn sau.
  - Đơn hàng, hóa đơn có chứa sản phẩm sau. Nhanh ghi: thường dùng cho công cụ dụng cụ, chỉ nhập xuất để quản lý tồn.
- Làm tròn giá bán có số thập phân đến chữ số thứ: mặc định **2**.
- **Tự động xử lý đơn**, ba dòng giống nhau: Có chứa quà tặng · Đơn gửi hàng mẫu · Có sản phẩm tổng tiền 0đ. Mỗi dòng:
  - Ô chọn: Hiển thị sản phẩm giá 0đ (Hàng khuyến mại không thu tiền) · Không hiển thị sản phẩm · Xuất nguyên giá.
  - Ô "Xuất tên sản phẩm +" hậu tố, mặc định "Hàng khuyến mại không thu tiền".
- Tự động xử lý đơn có chứa Combo: Hiển thị tên và giá bán của combo + tên sản phẩm con · Hiển thị tên và giá bán của combo · Hiển thị tên và giá bán của sản phẩm con.
- **Tự động xử lý phí ship báo khách:** Không xuất hóa đơn (mặc định) · Tự động cộng vào giá sản phẩm · Tự động thêm dòng sản phẩm "Phí vận chuyển" khi xuất hóa đơn.
- **Cài đặt hiển thị hình thức thanh toán:** Tự động theo thông tin thanh toán trên hóa đơn · TM (Tiền mặt) · CK (Chuyển khoản) · TM / CK (mặc định).

### Khối "Cài đặt thông tin khách hàng khi xuất hóa đơn"

- Lời dặn: khách lấy hóa đơn thì điền đủ ở tab Xuất hóa đơn của đơn. Các ô dưới đây dùng cho đơn **không** điền tab đó.
- Ba nhóm, mỗi nhóm ba ô Tên khách hàng (mặc định "Bán cho người tiêu dùng"), Số điện thoại (mặc định để trống), Địa chỉ (mặc định để trống):
  - Bán lẻ, bán sỉ. Từ khóa: `BILL_ID`, `CUSTOMER_NAME`, `CUSTOMER_MOBILE`, `CUSTOMER_ADDRESS`.
  - Đơn ngoại sàn (Admin, Website, Facebook, Instagram, Zalo, Whatsapp, Mini app). Từ khóa: `ORDER_ID`, `CUSTOMER_NAME`, `CUSTOMER_MOBILE`, `CUSTOMER_ADDRESS`.
  - Đơn sàn (Shopee, Tiktok, Lazada). Thêm `CHANNEL_NAME`, `ECOM_ORDER_ID`.
- Nút Lưu ở cuối trang.

### Tab "Bảng giá" (giá Nhanh bán, xem 30/12/2026)

| Gói | Giá |
|---|---|
| 1.000 hóa đơn | 499.000đ |
| 5.000 hóa đơn | 999.000đ |
| 20.000 hóa đơn | 3.479.000đ |
| Chữ ký số USB token cho hộ kinh doanh | 899.000đ một năm · 1.299.000đ hai năm · 1.679.000đ ba năm |
| Chữ ký số tập trung cho doanh nghiệp | 1.272.000đ một năm · 2.544.000đ hai năm · 3.816.000đ ba năm |

## 2. Sản phẩm xuất hóa đơn (`/invoice/product/index`)

Để làm gì: tên hàng trong phần mềm thường khác tên trên hóa đơn mua vào. Shop lập một danh sách "tên xuất hóa đơn" rồi ghép từng sản phẩm đang bán vào một tên, để hóa đơn bán ra khớp hóa đơn đầu vào. Làm xong tab 1 mới ghép được ở tab 2, 3.

- **Tab Sản phẩm xuất hóa đơn:**
  - Lọc: Pháp nhân xuất hóa đơn, Trạng thái ghép nối, Id sản phẩm xuất hóa đơn, Tên sản phẩm xuất hóa đơn. Chưa chọn pháp nhân thì hiện "Bạn chưa chọn pháp nhân"; chỉ có một pháp nhân thì tự chọn.
  - Nút: Thêm mới (mũi tên bên cạnh: Nhập từ file), Xuất dữ liệu.
  - Cột: ô tích, ID, Tên sản phẩm xuất hóa đơn, Số sản phẩm đang ghép, Trạng thái.
  - Form Thêm mới (theo hướng dẫn, chưa mở): Tên, Trạng thái (Hoạt động, Không hoạt động), Pháp nhân (chọn được nhiều).
  - Bấm vào số ở cột "Số sản phẩm đang ghép" để lọc ra các sản phẩm đang ghép với tên đó.
  - Tắt trạng thái Hoạt động của một tên = gỡ hết các sản phẩm đang ghép với nó.
- **Tab Ghép sản phẩm xuất hóa đơn:**
  - Lọc: Pháp nhân, Danh mục, Cha con, Đặc điểm, Mức thuế, Thuế cho hộ kinh doanh, Tên hoặc mã sản phẩm, Tên sản phẩm xuất hóa đơn.
  - Nút Thao tác (có mục Huỷ ghép nối sản phẩm).
  - Cột: ô tích, Tên sản phẩm Nhanh, Giá bán, VAT, Danh mục ngành nghề, Thuế cho hộ kinh doanh, Giảm VAT, Tên sản phẩm xuất hóa đơn (ô tìm, chọn rồi Lưu).
  - VAT (với công ty) và Danh mục ngành nghề (với hộ kinh doanh) lấy từ sản phẩm; sửa ở đây thì sản phẩm cũng đổi theo.
- **Tab Sản phẩm chưa ghép:** bộ lọc và cột như tab Ghép, ô Đặc điểm đặt sẵn "Sản phẩm chưa…". Nút: Xuất dữ liệu, Ghép sản phẩm từ file excel.

## 3. Danh sách hóa đơn (`/invoice/bill/index`)

- **7 tab:** Tất cả · Cần xử lý (có số đếm đỏ) · Đơn sàn có yêu cầu hóa đơn · Hóa đơn nháp (có số đếm) · Đang phát hành · Đã phát hành · Không xuất hóa đơn.
- **Lọc:** Pháp nhân, Kho hàng, Mã tham chiếu, Lý do, Ngày bán, Ngày tạo (mặc định 30 ngày), Hành động, Số hóa đơn, Ký hiệu hóa đơn. Mũi tên cạnh nút Lọc mở ngăn "Tìm kiếm" có thêm Ngày xuất hóa đơn.
  - Lý do (tích được nhiều): Sản phẩm chưa khai báo VAT · Sản phẩm chưa có đơn vị tính / nhiều đơn vị tính · Sản phẩm có giá bán nhỏ hơn giá nhập · Sản phẩm có tồn âm · Sản phẩm chưa ghép nối · Hóa đơn gốc chưa có mã cơ quan thuế · Chưa có thông tin tên người mua.
  - Hành động: Nháp · Phát hành · Điều chỉnh · Thay thế.
- **Cột:** ô tích, Mã tham chiếu (kèm giờ tạo đơn gốc), Kênh bán, Khách hàng, Sản phẩm (tên xuất hóa đơn, số lượng, đơn giá đã trừ chiết khấu và cộng thuế), Tổng tiền, Hành động, Trạng thái, Lỗi; nút ẩn hiện cột.
  - Tab Đã phát hành có thêm: số hóa đơn, ngày phát hành, **Mã cơ quan thuế** (thuế cấp sau khi phát hành một lúc).
  - Trạng thái là trạng thái phía hãng: Nháp, Hóa đơn điều chỉnh, Hủy (chỉ hủy được nháp).
- **Nút Thao tác:** Xuất dữ liệu · Cập nhật thông tin · Phát hành hóa đơn điện tử · Tạo lại hóa đơn điện tử · Tạo lại hóa đơn không khớp VAT - 2027 · Xóa hóa đơn.
  - Phát hành: dùng ở tab Cần xử lý và Hóa đơn nháp.
  - Xóa: chỉ xóa được nháp và dòng cần xử lý. Nhanh dặn xóa bên hãng trước, rồi mới xóa trên Nhanh.
  - Cập nhật thông tin: kéo trạng thái mới nhất từ hãng về (dùng khi đã phát hành bên hãng mà Nhanh vẫn hiện nháp).
- **Menu từng dòng** (theo hướng dẫn): Xem trước, Tải hóa đơn, Xóa hóa đơn.
- **Tab Cần xử lý**, các lỗi Nhanh nêu và cách xử lý:
  - Chưa ghép nối sản phẩm → sang tab Sản phẩm chưa ghép để ghép.
  - Chưa điền VAT → sang tab Ghép sản phẩm để điền.
  - "Chỉ điều chỉnh cho hóa đơn đã phát hành": đơn trả hàng mà đơn gốc chưa có hóa đơn → bỏ, hoặc phát hành đơn gốc trước.
  - "Mã tham chiếu này đã sử dụng / đã phát hành hóa đơn rồi": đơn đã có hóa đơn → kiểm tra bên hãng hoặc tab Đã phát hành.
  - "Có lỗi xảy ra trong quá trình dẫn truyền hóa đơn", "Không tìm thấy thông tin hóa đơn" → tạo lại nháp hoặc phát hành lại.
  - "Không hỗ trợ điều chỉnh hóa đơn đối với hóa đơn sửa VAT" → làm tay bên hãng.
- Theo hướng dẫn còn một nhóm "chờ xử lý": các đơn Nhanh **chưa tự lập được** hóa đơn điều chỉnh, người dùng phải tự làm bên hãng: trả hàng không cần hóa đơn, trả hàng từ đơn hàng, đơn hoàn một phần.

## 4. Trong đơn hàng

- **Form thêm, sửa đơn, tab "Xuất hóa đơn"** (cạnh tab Khách hàng):
  - Công tắc "Khách lấy hóa đơn điện tử". Tắt: chỉ có hai ô Số hóa đơn, Ngày phát hành, kèm lời dặn "Bạn không cần điền 2 ô này nếu bạn đã cài đặt xuất hóa đơn điện tử, hệ thống sẽ tự động cập nhật".
  - Bật: chọn Công ty, Hộ kinh doanh, Cá nhân, Cá nhân kinh doanh.
  - Khối Thông tin xuất hóa đơn: Mã số thuế* (nút "Tìm thông tin"), Tên công ty*, Địa chỉ*, Số hóa đơn, Ngày phát hành.
  - Khối Thông tin người nhận: Người nhận, Số điện thoại, Email, Email 2.
  - Không nhập địa chỉ công ty thì Nhanh lấy Tỉnh + Quận của khách.
- **Menu Thao tác của đơn** (mọi trạng thái): Hóa đơn điện tử nháp · Phát hành hóa đơn điện tử. Chỉ người có quyền thấy; chỉ tạo được khi đơn đang ở trạng thái đã cài.
- **Quyền** (nhóm Hóa đơn điện tử trong bảng phân quyền của Nhanh): Cài đặt hóa đơn điện tử · Danh sách sản phẩm xuất hóa đơn điện tử · Tạo hóa đơn điện tử nháp · Danh sách hóa đơn điện tử · Phát hành hóa đơn điện tử · Xóa hóa đơn điện tử nháp.

## 5. VAT từ 01/01/2027 (thông báo của Nhanh 26/12/2026)

- Hết giảm VAT 8%, hàng đang được giảm về lại 10% từ 01/01/2027 (Công văn 20931/BTC-CST ngày 22/12/2026).
- Nhanh **lưu VAT vào đơn lúc tạo đơn**. Đổi VAT ở sản phẩm chỉ áp cho đơn tạo sau đó. Đơn tạo trước ngày đổi mà xuất hóa đơn sau thì lệch.
- Mức VAT đúng tính theo **ngày đơn Thành công**. Hóa đơn điều chỉnh phải theo mức VAT của hóa đơn gốc.
- Vì vậy Nhanh thêm thao tác "Tạo lại hóa đơn không khớp VAT - 2027" và lựa chọn "xuất VAT theo hóa đơn" hay "theo sản phẩm".
- Chỉ đụng tới shop xuất hóa đơn GTGT (công ty). Hộ kinh doanh nộp thuế theo % doanh thu thì không có dòng VAT.

## Chưa xem được

- Danh sách hóa đơn có dữ liệu, bản xem trước một hóa đơn, tệp tải về: shop chưa có hóa đơn nào.
- Popup Gắn pháp nhân cho kho, form Thêm sản phẩm xuất hóa đơn, mục trong nút Thao tác của tab Ghép: cần có pháp nhân mới mở được.
- Nút Lịch sử cài đặt.
- Màn cũ Cửa hàng → Hóa đơn điện tử (`/pos/invoice/index`): chỉ thấy cột ID, Cửa hàng, Khách hàng, Sản phẩm, Giá bán, SL, VAT, Tổng tiền, Hóa đơn điện tử, Mã cơ quan thuế, Người tạo; nút Xuất dữ liệu, Cập nhật trạng thái hóa đơn điện tử. Nhanh đang chuyển người dùng sang luồng mới ở Kênh bán.
- **API của hãng hóa đơn** (Mắt Bão, Hilo): chưa gọi lần nào. Luật của dự án: gọi API thật một lần trước khi thiết kế phần nối; cần tài khoản của chủ shop.

## Đề xuất cho CRM: làm ngay gì, khóa gì

CRM đứng độc lập với Nhanh nên phải **tự nối thẳng với hãng hóa đơn**, không đi qua Nhanh. Tên gọi, thứ tự khối, các lựa chọn giữ như Nhanh.

**Làm ngay** (đủ để một đơn CRM ra được hóa đơn):

| Việc | Giống Nhanh ở |
|---|---|
| Cài đặt: một pháp nhân (Loại, Tên, Mã số thuế, Địa chỉ, hãng, tài khoản API, ký hiệu hóa đơn) | Khối Pháp nhân |
| Bật cho **Đơn hàng**: ngày bắt đầu áp dụng, Áp dụng xuất (nháp tự động, phát hành tự động, thủ công), ba ô trạng thái | Khối Kênh bán, dòng Đơn hàng |
| Luật chặn, luật không tạo theo nhãn, xử lý quà tặng và hàng 0đ, phí ship báo khách, hình thức thanh toán | Khối Cài đặt khi xuất hoá đơn |
| Tên, SĐT, địa chỉ mặc định khi khách không lấy hóa đơn | Khối thông tin khách hàng, nhóm Đơn ngoại sàn |
| Sản phẩm xuất hóa đơn và ghép sản phẩm, làm tay từng dòng | Mục 2, ba tab |
| Danh sách hóa đơn: 6 tab, lọc, Phát hành, Tạo lại, Cập nhật thông tin, Xóa nháp, Xem trước, Tải hóa đơn | Mục 3 |
| Tab Xuất hóa đơn trong form đơn; hai mục Hóa đơn điện tử nháp, Phát hành trong menu đơn (đang có ổ khóa) | Mục 4 |
| Hóa đơn điều chỉnh giảm tự lập khi đơn hoàn, khách trả hàng, nếu gốc đã phát hành | Luồng điều chỉnh |
| Sáu quyền như Nhanh (đang là dòng khóa trong bảng phân quyền) | Mục 4 |
| Ô thuế trên sản phẩm cho hộ kinh doanh: Danh mục ngành nghề, Thuế cho hộ kinh doanh (đang khóa ở form sản phẩm) | Tab Ghép |

**Khóa, hiện đúng chỗ, có ổ khóa:**

- Dòng Bán lẻ, Bán sỉ, Chuyển kho; tab Shopee, Tiktok, Lazada; tab "Đơn sàn có yêu cầu hóa đơn"; nhóm thông tin khách của Bán lẻ và Đơn sàn. Lý do: bán tại quầy và sàn đang theo plan riêng (`docs/plan/kenh-ban.md`).
- Combo, Đơn gửi hàng mẫu: CRM chưa có hai thứ này.
- Nhập từ file, Ghép sản phẩm từ file excel, Xuất dữ liệu.
- Lịch sử cài đặt; nhiều pháp nhân; nhiều ký hiệu cho một kho; Email 2.
- Hóa đơn thay thế: Nhanh cũng để người dùng làm bên hãng.
- Mọi thứ về VAT: ô VAT, Giá đã gồm VAT, Giảm VAT trên sản phẩm; cột VAT, lọc Mức thuế ở tab Ghép; lý do "Sản phẩm chưa khai báo VAT"; thao tác "Tạo lại hóa đơn không khớp VAT - 2027". Lý do: shop là hộ kinh doanh, hóa đơn không có dòng VAT (chủ shop 30/12/2026).
- Loại pháp nhân Công ty, Cá nhân kinh doanh: hiện, khóa; chỉ chọn được Hộ kinh doanh.

**Bỏ hẳn, không hiện:** tab Bảng giá (giá Nhanh bán dịch vụ), bước "chờ Nhanh duyệt pháp nhân".

## Chủ shop đã chốt

- **30/12/2026: shop xuất hóa đơn theo hộ kinh doanh.** CRM làm kiểu hộ kinh doanh: sản phẩm có Danh mục ngành nghề và Thuế cho hộ kinh doanh, hóa đơn không có dòng VAT. Kiểu công ty (VAT) khóa. Mục 5 (VAT từ 01/01/2027) không đụng tới shop.

## Hãng hóa đơn có API mở (tìm 30/12/2026)

Chủ shop bảo tìm hãng có API mở. Mới **đọc tài liệu**, chưa gọi thử hãng nào, chưa hỏi giá.

| Hãng | Kiểu | Tài liệu API | Đọc được gì | Chưa rõ |
|---|---|---|---|---|
| **Viettel SInvoice** | Hãng phát hành, nối thẳng | Bản "Mô tả webservice hóa đơn điện tử" v2.0, khoảng 33 API | Lập nháp, xem trước nháp; phát hành, điều chỉnh, thay thế bằng chữ ký HSM (một lệnh) hoặc USB token, CloudCA (hai bước); hủy hóa đơn; trả mã cơ quan thuế; **có hóa đơn máy tính tiền**; chống trùng bằng `transactionUuid`, tra lại được theo mã này | Giá cho hộ kinh doanh; cách xin tài khoản thử; không thấy webhook (CRM phải tự hỏi lại trạng thái) |
| **Tingee** | Lớp trung gian, phía sau là XCyber, HiLo, Viettel SInvoice, MISA, BKAV, Mắt Bão | Công khai, có sandbox, tự đăng ký lấy khóa trên trang của Tingee | Tạo và phát hành một lệnh (ký HSM); tạo nháp trên cổng của hãng để ký USB token; điều chỉnh, thay thế; tải PDF; gửi email; chống trùng bằng `invoiceCode` | Không có lệnh tra trạng thái, không tải XML, không xóa nháp; không nhắc hộ kinh doanh hay máy tính tiền; giá |
| **SePay eInvoice** | Lớp trung gian, ví dụ trong tài liệu là Mắt Bão | Công khai, có sandbox | Ghi rõ dùng cho "hộ kinh doanh và doanh nghiệp"; mẫu **hóa đơn bán hàng** không có thuế; nháp, phát hành, điều chỉnh, thay thế, xóa nháp, tải PDF và XML; chống trùng bằng `reference_code` | Cách xin khóa; loại chữ ký số; không thấy webhook, máy tính tiền; giá |
| **MISA meInvoice** | Hãng phát hành | Có trang `doc.meinvoice.vn` | Không đọc được: trang trả lỗi 451 cả hai lần thử | Mọi thứ |
| **Mắt Bão** | Hãng phát hành, Nhanh đang nối | Không tìm thấy tài liệu công khai | Chỉ biết gián tiếp qua Nhanh, Tingee, SePay | Có bán API cho phần mềm ngoài không |

**Đề xuất: Viettel SInvoice, nối thẳng.**

- Được: tài liệu đầy đủ nhất trong các hãng đọc được, đủ cả luồng Nhanh đang làm (nháp, phát hành, điều chỉnh, thay thế) và thêm hủy, hóa đơn máy tính tiền; không qua trung gian nên ít chỗ hỏng hơn.
- Mất: chưa gọi thử nên chưa chắc API thật khớp tài liệu; không có webhook.
- Tốn: một gói hóa đơn và chữ ký số của Viettel (chưa hỏi giá).
- Cách khác: Tingee nếu muốn thử ngay hôm nay (tự lấy khóa sandbox) hoặc muốn đổi hãng về sau mà không sửa CRM; đổi lại thêm một bên đứng giữa và thiếu lệnh tra trạng thái.

**Cần kiểm thêm về luật:** các bài báo tìm được nói từ 01/07/2026 hộ kinh doanh doanh thu từ 1 tỷ đồng một năm phải dùng hóa đơn điện tử có mã cơ quan thuế hoặc hóa đơn khởi tạo từ máy tính tiền. Các bài dẫn số nghị định khác nhau và tôi chưa đọc văn bản gốc. Shop nên hỏi kế toán hoặc cơ quan thuế shop thuộc loại nào, vì loại hóa đơn quyết định cách CRM gửi sang hãng.

Nguồn: tài liệu SInvoice (`docs.google.com/document/d/1pnLbebmPQBmIuEo0iOhbXgrISllt_i2K`, bản đăng trên Google Docs, chưa xác nhận với Viettel) · `developers.tingee.vn/docs/hoa-don-dien-tu/` · `developer.sepay.vn/vi/einvoice-api/v1/tong-quan`.

## Chờ chủ shop quyết

| Câu hỏi | Vì sao phải hỏi | Đề xuất |
|---|---|---|
| Dùng hãng nào? | CRM phải nối thẳng với hãng; so sánh ở mục "Hãng hóa đơn có API mở" | Viettel SInvoice, sau khi chủ shop có tài khoản và tôi gọi thử một lần |
| Shop phải xuất loại nào: hóa đơn bán hàng có mã cơ quan thuế, hay hóa đơn khởi tạo từ máy tính tiền? | Hai loại gửi sang hãng theo cách khác nhau | Hỏi kế toán hoặc cơ quan thuế |
| **Chữ ký số** loại nào: USB token hay tập trung? | USB token: CRM chỉ tạo nháp, phát hành phải bấm bên trang của hãng. Tập trung: phát hành thẳng từ CRM, tự động được | Tập trung nếu shop đăng ký được; không thì làm luồng nháp trước |
| Mặc định **Áp dụng xuất**: nháp tự động, phát hành tự động hay thủ công? | Phát hành rồi không sửa được | Tự động xuất hóa đơn nháp, người có quyền xem rồi bấm phát hành |
| Tạo hóa đơn khi đơn ở trạng thái nào? | Nhanh đang để Thành công | Thành công, như Nhanh |

## Chủ shop chốt 31/12/2026

- Chạy bằng Hãng thử trước; hãng thật chưa chọn, cắm vào sau.
- Tìm tên xuất hóa đơn: không phân biệt dấu ("vay nu" ra "Váy nữ"). Trùng tên vẫn phân biệt dấu.
- Phí ship báo khách không ghi vào hóa đơn, kể cả đơn giao một phần (theo Nhanh).
- Tải tệp hóa đơn: có quyền Danh sách hóa đơn điện tử là tải được, không xét quyền xem SĐT khách (theo Nhanh).
- Đổi hãng, mã số thuế khi còn hóa đơn Đang phát hành: chặn.
- Đổi hàng: chưa dùng, chưa làm gì riêng cho hóa đơn.
- Khách trả hàng khi hóa đơn còn nháp: giữ cách của CRM, khác Nhanh. Kho nhận hàng trả thì nháp tự dựng lại theo số
  khách còn giữ; trả hết thì xóa nháp. Nhanh giữ nguyên nháp và bắt phát hành đủ rồi phát hành hóa đơn điều chỉnh.
