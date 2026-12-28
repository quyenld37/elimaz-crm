# Plan module Website

Trạng thái: **chủ shop đã duyệt bản 2 ngày 27/12/2026.** Thay bản 1 (viết cho một website, khóa hết). Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`. Plan kỹ thuật: `ky-thuat/website-man-hinh.md`, `ky-thuat/website-may-chu.md`.

**Mục tiêu:** một nơi quản lý mọi website của shop. Mỗi website có các khối riêng, bật khối nào thì có khối đó. Đợt này chỉ có một website: ELIMAZ.

## Chủ shop chốt 27/12

- Module này quản lý **nhiều website**, mỗi website có cấu hình riêng.
- **Chưa có website thứ hai: làm ELIMAZ trước.** Làm sẵn nền nhiều website; các khối chưa cần thì khóa.

## Cách tổ chức

- **Khối** là một chức năng làm sẵn: Banner, Bộ phối, Hãng giao, Nhận đơn, Cài đặt, Khóa kết nối. Mỗi website có danh sách khối của nó.
- CRM giữ dữ liệu, website lấy về hiển thị. **Không làm** kéo thả dựng trang, không cho tự tạo ô cấu hình.
- Sản phẩm, danh mục, tồn, đơn, khách, coupon **dùng chung** cả shop.
- Có website thứ hai mới làm: thêm website trên màn, bật tắt khối trên màn, chọn sản phẩm và danh mục riêng cho từng website, lọc đơn theo website, bật hãng giao riêng từng website.

**Cần nhớ:** website ELIMAZ đang chạy **chưa lấy dữ liệu từ CRM**. Tới khi website chuyển sang, sửa ở đây thì khách chưa thấy gì đổi. Màn nào cũng phải nói rõ điều này.

## Tiến độ

- [x] 1. Menu, danh sách website, khung một website
- [x] 2. Banner trang chủ
- [x] 3. Bộ phối
- [x] 4. Hãng giao trên website
- [x] 5. Nhận đơn từ website
- [x] 6. Cài đặt website
- [x] 7. Khóa kết nối
- [x] 8. Tự kiểm trọn luồng
- [ ] 9. Nối API thật
- 10. Website chuyển sang lấy dữ liệu từ CRM: **khóa**, chờ chủ shop hẹn ngày
- 11. Website thứ hai, các khối khác: **khóa**

## Việc 1. Menu, danh sách website, khung một website

**Mở từ đâu:** menu trái → Website.

**Hiện gì:**
- Danh sách website, mỗi website một thẻ: tên, tên miền, đang nhận đơn hay tạm dừng, **lần cuối website lấy dữ liệu từ CRM** ("Chưa kết nối" nếu chưa bao giờ).
- Bấm vào một website: tên và tên miền ở trên, cột mục bên trái: Banner, Bộ phối, Hãng giao, Nhận đơn, Cài đặt, Khóa kết nối. Dưới là các mục khóa như Nhanh: Nội dung, Menu, Tin tức, Tag, Album, Liên hệ, Newsletter, Javascript, Ngôn ngữ, User đăng nhập.
- Điện thoại: cột mục thành ô chọn ở đầu màn.
- Website chưa từng lấy dữ liệu từ CRM thì mọi mục (trừ Khóa kết nối) có dải vàng: "Website chưa lấy dữ liệu từ CRM. Sửa ở đây được lưu lại, khách chưa thấy."

**Bấm từng bước:** Website → thẻ ELIMAZ → vào mục Banner. Bấm mục khác thì đổi phần bên phải, còn thay đổi chưa lưu thì hỏi trước.

**Khóa gì:** nút Thêm website; đổi tên miền; các mục của Nhanh ở trên.

**Khi lỗi:** không tải được → câu lỗi và nút Thử lại. Không có quyền với mục nào thì mục đó ẩn; không có quyền với mục nào cả thì ẩn luôn menu Website.

**API và cách kiểm:** thiếu, thêm `listWebsites`, `getWebsite`. Kiểm: có một website, tên dài, thiếu từng quyền, 1512 và 375.

## Việc 2. Banner trang chủ

**Mở từ đâu:** Website → ELIMAZ → Banner.

**Hiện gì:** danh sách tối đa 8 banner theo đúng thứ tự trên trang chủ: ảnh, loại, tiêu đề, khung giờ, **đang hiện hay ẩn và vì sao**. Năm loại: Giảm giá (theo chiến dịch), Xu hướng, Hàng mới, Danh mục, Ảnh thiết kế. Bên phải là bản xem trước máy tính và điện thoại.

**Bấm từng bước:**
1. Thêm banner → chọn loại → điền chữ nhỏ (40 ký tự), tiêu đề (60), chữ trên nút (30), màu nền, giờ bắt đầu và kết thúc.
2. Ảnh thiết kế: tải ảnh máy tính, ảnh điện thoại, mô tả ảnh, chọn nơi bấm vào sẽ tới (chiến dịch, danh mục, sản phẩm, trang ưu đãi).
3. Loại khác: ghim tối đa 3 sản phẩm, không ghim thì website tự chọn.
4. Bấm mũi tên lên, xuống để đổi thứ tự. Bật, tắt từng banner. Xóa thì hỏi lại.
5. Lưu → lưu cả danh sách một lần.

**Khóa gì:** tạo chiến dịch ngay từ đây (Chiến dịch giảm giá đang khóa ở Khuyến mãi). Chưa có chiến dịch nào thì loại Giảm giá ghi "Chưa có chiến dịch".

**Khi lỗi:** ảnh hẹp hơn 600 px, nặng hơn 8 MB hoặc sai loại → nói rõ cỡ cần. Hết giờ, sản phẩm hết hàng, ảnh hỏng → banner tự ẩn, ghi lý do. Người khác vừa lưu → báo, tải bản mới, giữ phần đang sửa để so.

**API và cách kiểm:** `getBanners`, `saveBanners`, `previewBanners`, `createUpload` đã có; thêm cho biết banner của website nào. Kiểm: 0, 1, 8 banner; thiếu ảnh điện thoại; hai người cùng sửa; banner hẹn giờ.

## Việc 3. Bộ phối

**Mở từ đâu:** Website → ELIMAZ → Bộ phối.

**Hiện gì:** hai phần: **Đang ở trang chủ** (tối đa 6, đổi được thứ tự) và **Thư viện** (tối đa 500, có ô tìm, phân trang). Mỗi bộ: ảnh, tên, 1 đến 3 món, đang hiện hay ẩn và vì sao, nút sao chép link.

**Bấm từng bước:**
1. Thêm bộ phối → tìm và chọn 1 đến 3 sản phẩm → chọn ảnh trong ảnh của các sản phẩm đó.
2. Bấm lên ảnh để đặt chấm cho từng món, bấm chỗ khác để đặt lại. Chọn màu của món.
3. Điền tên (28 ký tự), tiêu đề, dòng dẫn, câu chuyện, chiều cao và size người mẫu, khung giờ, danh mục liên quan. Tiêu đề để trống thì máy tự đặt.
4. Bật "Hiện ở trang chủ" → Lưu.

**Khóa gì:** tải ảnh ngoài (ảnh phải là ảnh sản phẩm).

**Khi lỗi:** món hết hàng, ngừng bán → bộ tự ẩn, ghi rõ món nào. Đã đủ 6 bộ ở trang chủ → báo, bắt bỏ bớt một bộ. Hai người cùng sửa: như Banner.

**API và cách kiểm:** `getLooks`, `saveLooks`, `previewLooks` đã có. Kiểm: 0, 6, 500 bộ; 1 và 3 món; đặt chấm trên điện thoại; món vừa hết hàng.

## Việc 4. Hãng giao trên website

**Mở từ đâu:** Website → ELIMAZ → Hãng giao.

**Hiện gì:** các hãng khách được chọn khi đặt hàng, theo thứ tự; hãng ưu tiên; phí dự phòng khi hãng không báo giá được (0 đến 500.000đ); số vận đơn 30 ngày.

**Bấm từng bước:** bật, tắt, đổi thứ tự hãng; chọn hãng ưu tiên; sửa phí dự phòng → Lưu.

**Khóa gì:** hãng chưa kết nối, hiện chỉ có SPX. Mốc miễn phí giao hàng chỉ xem ở việc 6.

**Khi lỗi:** tắt hãng cuối cùng → máy chủ từ chối, nói rõ phải còn ít nhất một hãng. Phí dự phòng để trống → cảnh báo: hãng lỗi thì khách không đặt được.

**API và cách kiểm:** `getWebCarrierSettings`, `saveWebCarrierSettings`, `reorderWebCarriers`, `updateCarrierAccount` đã có. Kiểm: một hãng, hãng đang lỗi, người chỉ có quyền xem.

## Việc 5. Nhận đơn từ website

**Mở từ đâu:** Website → ELIMAZ → Nhận đơn.

**Hiện gì:** một công tắc lớn: Đang nhận đơn hay Tạm dừng; ai đổi, lúc nào, lý do.

**Bấm từng bước:** Tạm dừng → nhập lý do (bắt buộc) → hỏi lại → website báo khách tạm ngưng nhận đơn. Mở lại → hỏi lại → nhận ngay.

**Khóa gì:** hẹn giờ tạm dừng.

**Khi lỗi:** không lưu được → nói rõ website vẫn đang ở trạng thái nào. Đơn khách gửi trước lúc dừng mà còn nằm trong hàng đợi thì vẫn vào CRM: ghi sẵn câu này dưới công tắc.

**API và cách kiểm:** `getWebIntake`, `setWebIntake` đã có. Kiểm: hai người cùng bấm; lý do trống.

## Việc 6. Cài đặt website

**Mở từ đâu:** Website → ELIMAZ → Cài đặt.

**Hiện gì:** các thông tin website đang hiện ở chân trang và trang chính sách. Hiện nay chúng nằm trong cấu hình máy chủ, muốn đổi phải nhờ người kỹ thuật:

| Nhóm | Ô |
|---|---|
| Liên hệ | Hotline, Email, Giờ hỗ trợ, Link Zalo OA |
| Mạng xã hội | Facebook, Instagram, TikTok |
| Thông tin kinh doanh | Hộ kinh doanh hay công ty, Tên, Mã số thuế, Ngày cấp, Nơi cấp, Địa chỉ, Người đại diện, Link Bộ Công Thương |

**Bấm từng bước:** sửa → thanh "Có thay đổi chưa lưu" → Lưu hoặc Hủy.

**Khóa gì:** mốc miễn phí giao hàng (đụng tiền, phải khớp với mức tính ở trang thanh toán); trang chính sách; mã theo dõi quảng cáo; tiêu đề và ảnh chia sẻ.

**Khi lỗi:** link không bắt đầu bằng https, email sai → báo dưới ô. Để trống ô nào thì website ẩn ô đó.

**API và cách kiểm:** thiếu, thêm `getWebsiteSettings`, `saveWebsiteSettings`. Đây là thông tin của website, **khác** Thông tin shop in trên phiếu ở module Cài đặt; hai chỗ không tự chép sang nhau.

## Việc 7. Khóa kết nối

**Mở từ đâu:** Website → ELIMAZ → Khóa kết nối. Chỉ tài khoản chủ thấy.

**Hiện gì:** tên khóa, được làm gì, ngày tạo, lần dùng cuối, đã thu hồi chưa. Không bao giờ hiện lại khóa.

**Bấm từng bước:** Tạo khóa → đặt tên, tích quyền → **khóa hiện đúng một lần** → sao chép. Thu hồi → hỏi lại, ghi rõ website mất kết nối ngay.

**Khóa gì:** giới hạn theo địa chỉ máy (máy chủ có, màn để sau).

**Khi lỗi:** đóng hộp khi chưa bấm Sao chép → hỏi lại. Lỡ mất khóa → thu hồi, tạo khóa mới.

**API và cách kiểm:** `listServiceKeys`, `createServiceKey`, `revokeServiceKey` đã có. Kiểm: khóa không nằm trong đường link, bộ nhớ trình duyệt hay log.

## Việc 8. Tự kiểm trọn luồng

Dữ liệu giả, ở 1512, 768 và 375:
1. Thêm banner ảnh → xem trước → đổi thứ tự → lưu → banner hết giờ tự ẩn, có lý do.
2. Tạo bộ phối 3 món → đặt chấm → đưa lên trang chủ khi đã đủ 6 bộ.
3. Tạm dừng nhận đơn → thẻ website ở danh sách đổi theo → mở lại.
4. Đổi hotline khi người khác vừa sửa.

## Việc 9. Nối API thật

- Thay dữ liệu giả bằng API. Chạy thử trên bản dev.
- Banner, bộ phối đang có ở website cũ: chép sang bằng lệnh `crm import-website-data` đã có, chạy khô trước. Chạy thật trên máy chủ cần chủ shop OK riêng.
- Cài đặt website: chủ shop hoặc phiên code nhập tay một lần theo chân trang đang chạy.

## Việc 10 (khóa). Website chuyển sang lấy dữ liệu từ CRM

Làm ở mã website, theo luật của website, không nằm trong module này. Trước khi chuyển phải xong: việc 9; Yêu cầu về đơn hàng (`don-hang.md` việc 15); website đọc được cài đặt ở việc 6; CRM ngừng thì website vẫn hiện được bản đã nhớ. Deploy cần chủ shop OK riêng.

## Việc 11 (khóa). Website thứ hai, các khối khác

Nội dung, Danh mục riêng, Sản phẩm riêng, Liên hệ, Menu, Tin tức, Tag, Album, Newsletter, Javascript, Ngôn ngữ, User đăng nhập. Khi có website thật mới viết: phải biết web đó bán hàng hay chỉ giới thiệu, hàng và giá có khác ELIMAZ không, ai làm giao diện.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Khi nào website ELIMAZ chuyển sang lấy dữ liệu từ CRM | Làm màn và máy chủ trước, dải vàng nhắc chưa có tác dụng |
| Ai được sửa banner, bộ phối, cài đặt | Giám đốc, như bảng quyền của Nhanh; sửa được ở Phân quyền |
