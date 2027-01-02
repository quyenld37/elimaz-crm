# Plan module Khuyến mãi

**02/01/2027:** chủ shop bỏ một số dòng khóa trên menu; danh sách ở `tong.md`, mục "Bỏ khỏi menu". Chỗ nào dưới đây còn ghi khóa thì theo đó.

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/khuyen-mai.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`. **Chủ shop 23/12 (tối):** đưa lên nhóm ưu tiên cùng Đơn hàng, Sản phẩm, Khách hàng, Cài đặt (`tong.md`).

**Mục tiêu:** tạo mã giảm giá đúng ngay lần đầu, biết mã nào đang chạy và đã dùng bao nhiêu lượt.

**Phạm vi** (chủ shop chốt 23/12): tạo coupon và áp dụng được coupon đó, tức việc 1 đến 3 và ô mã giảm giá ở form đơn (`don-hang.md`, việc 3). Phần phụ khóa hết.

## Tiến độ

Làm (chủ shop đồng ý 23/12):

- [x] 1. Danh sách coupon
- [x] 2. Thêm, sửa coupon
- [x] 3. Xem một coupon: các mã, các đơn đã dùng
- [x] 4. Menu Khuyến mãi, tự kiểm (xong 25/12, bằng chứng: `bang-chung/khuyen-mai/`) → **chủ shop chốt giao diện 27/12**
- [x] 5. Nối API thật (25/12; nghiệm thu với máy chủ thật 27/12: đạt 27 bước, `bang-chung/khuyen-mai/`)

**Chủ shop duyệt 28/12/2026, xong 29/12.** Làm theo thứ tự 6 → 8 → 7: Flash sale khó nhất nên làm cuối.

- [x] 6. Chiến dịch giảm giá: **chủ shop chốt giao diện 29/12**, nghiệm thu trang thật đạt 29/12
- [x] 8. Quà sinh nhật: **chủ shop chốt giao diện 29/12**, nghiệm thu trang thật đạt 29/12
- [x] 7. Flash sale: **chủ shop chốt giao diện 29/12**, nghiệm thu trang thật đạt 29/12 (phần trong CRM; website chưa bán giá flash)

**Đang khóa:**

- [ ] 9. Các màn máy chủ chưa có gì

## Từng mục: làm hay khóa

| Mục | Nguồn | CRM |
|---|---|---|
| Coupon | Nhanh. Xem lại tối 23/12: cả 4 chương trình đang có là mã thử hoặc do website tự tạo, chưa có chương trình nào nhân viên lập để bán hàng | Làm (chủ shop 23/12) |
| Chiết khấu, Bảng giá, Tích điểm, Đổi điểm, Quà tặng, Hoa hồng bán hàng | Nhanh, 0 dòng | Khóa |
| Chiến dịch giảm giá, Flash sale, Quà sinh nhật | Nhanh không có; máy chủ CRM làm sẵn cho website | Mở khóa 28/12, việc 6, 7, 8 |

---

## Việc 1. Danh sách coupon

**Mở từ đâu:** menu trái "Khuyến mãi" → Coupon.

**Hiện gì:**
- Nút **Thêm mới ▾**: Thêm Coupon; Thêm Voucher (khóa).
- Tab: Tất cả, Đang khuyến mại, Sắp khuyến mại, Chưa kích hoạt, Ngừng khuyến mại. Khớp với `state` của máy chủ (`listCoupons`, `countCoupons`; rà 24/12):

  | Tab | `state` của máy chủ |
  |---|---|
  | Tất cả | không gửi `state` |
  | Đang khuyến mại | `running` (gồm cả `nearly_used_up`, là nhãn vàng "sắp hết lượt") |
  | Sắp khuyến mại | `upcoming` |
  | Chưa kích hoạt | chưa khớp: máy chủ có `disabled` (mã bị tắt) và `ended` (hết hạn hoặc hết lượt), chưa rõ cái nào |
  | Ngừng khuyến mại | chưa khớp, như dòng trên |

  Hai tab chưa khớp: xem mục Rà 24/12 ở cuối tệp.
- Bộ lọc như Nhanh: Kho hàng (khóa), ID, Ngày thực hiện, Tên, Sản phẩm (khóa). Bảng: Chương trình (tên, mã hoặc tiền tố), Sản phẩm/Mô tả máy tự viết ("Giảm 10%, tối đa 50.000đ, đơn từ 300.000đ"), Thời hạn, Số coupon, Số lần đã sử dụng, Đã tặng, Giá trị, Giá trị tối đa, Độ dài, Tiền tố, Trạng thái, menu. Khóa trong nút Cột: Ảnh, Hậu tố, Người tạo.
- Mã sắp hết lượt có nhãn vàng.

**Bấm từng bước:** bấm dòng → xem coupon (việc 3). Menu dòng: Sửa; Ngừng khuyến mại; Xóa (chỉ khi chưa ai dùng, chưa tặng ai).

**Khóa gì:** khối Cài đặt coupon (thứ tự áp với chương trình khác, tặng coupon khi in, gửi); Xuất dữ liệu, Xuất dữ liệu Coupon; Thêm sản phẩm.

**Khi lỗi:** như quy ước chung.

**API và cách kiểm:** `listCoupons`, `countCoupons`, `listCouponBatches`; Xóa mã lẻ: `deleteCoupon` (máy chủ từ chối khi mã đã dùng hoặc đã trao); Ngừng mã lẻ: `updateCoupon` đổi trạng thái. Sửa, Ngừng, Xóa một đợt mã: máy chủ chưa có (việc 5). Máy chủ để mã dùng chung và đợt mã hàng loạt ở hai danh sách; cần gộp lại để ra một bảng như Nhanh (việc 5). Kiểm: mã hết hạn hôm nay, mã không giới hạn lượt, đợt 1.000 mã.

## Việc 2. Thêm, sửa coupon

**Mở từ đâu:** Thêm Coupon; menu dòng → Sửa. Popup trên danh sách.

**Hiện gì,** theo Nhanh: Trạng thái, Tên*, Từ ngày*, Đến ngày*, Cửa hàng (khóa), Giá trị đơn từ, Giá trị đơn đến (khóa), Không áp cùng chương trình khuyến mại (khóa), Áp cho danh mục (khóa). Rồi 3 cách tạo mã:
- **Tạo mã ngẫu nhiên:** Tiền tố, Độ dài (khóa), Hậu tố (khóa), Số lượng*.
- **Tự nhập mã:** gõ một mã dùng chung, ví dụ mã 20/10.
- **Nhập excel:** khóa.
- Chung: Số lần sử dụng*, Kiểu giảm giá* (%, số tiền), Giá trị*, Giá trị tối đa, Mô tả (khóa).

**Giống Nhanh 100%** (chủ shop 23/12 tối; đã đối chiếu form Thêm Coupon của Nhanh): form **không có** ô "mỗi khách dùng tối đa mấy lần" và ô "đơn hủy thì trả lại lượt", vì Nhanh không có hai ô này. Giới hạn duy nhất là Số lần sử dụng của từng mã (mặc định 1), đúng lời giải thích của Nhanh. Máy chủ: tạo mã không đặt giới hạn theo khách. Đơn hủy: **trả lại lượt cho mã** (chủ shop 23/12 tối: "xử lý đúng logic thực tế"; đơn đã hủy thì khách chưa hưởng giảm giá). Đây là cách máy chủ CRM đang chạy; để cố định, không hiện thành ô chọn. Chưa đối chiếu được với Nhanh vì phải tạo mã và hủy đơn thật. Thêm cho đủ như Nhanh: công tắc "Áp dụng một lần nếu có sản phẩm thuộc nhiều danh mục đã chọn" (khóa, đi cùng Áp cho danh mục); tên hai kiểu giảm giá là "Tiền mặt" và "Chiết khấu %"; Số lượng mã tự sinh tối đa 20.000; lưu xong chọn Tiếp tục thêm, Hiện danh sách chương trình, Hiện danh sách coupon.

Bên phải là câu tóm tắt đổi theo ô đang gõ: "Đơn 500.000đ được giảm 50.000đ".

**Bấm từng bước:** nhập → đọc câu tóm tắt → Lưu → khách dùng được ngay nếu đã tới ngày.

**Khóa gì:** đã ghi ở từng ô.

**Khi lỗi:** trùng mã → đỏ dưới ô. Giảm quá 100%, ngày kết thúc trước ngày bắt đầu → chặn. **Mã đã có người dùng thì chỉ đổi được tên, hạn cuối, số lượt, trạng thái**; các ô khác khóa và ghi lý do.

**API và cách kiểm:** `createCoupon`, `updateCoupon`, `createCouponBatch`. Kiểm: giảm % có trần, giảm tiền lớn hơn đơn, sửa mã đã dùng, tạo 1.000 mã, bấm Lưu hai lần.

## Việc 3. Xem một coupon

**Mở từ đâu:** bấm một dòng. **Hiện gì:** điều kiện của mã; số lượt đã dùng, còn lại; doanh số mang về; bảng các mã trong đợt (mã, đã tặng chưa, đơn đã dùng); bảng các đơn đã dùng (ID, ngày, tiền giảm).

**Bấm từng bước:** sao chép mã; bấm đơn → mở chi tiết đơn. **Khóa gì:** Xuất dữ liệu.

**Khi lỗi:** như quy ước chung.

**API và cách kiểm:** `getCoupon`, `getCouponBatch`, `listCouponRedemptions`. Màn Danh sách coupon của Nhanh đã xem tối 23/12: lọc Ngày thực hiện, Mã, Trạng thái (Mới, Đã sử dụng, Đã bị hủy, Đã tặng); cột Chương trình, Mã, Giá trị, Giá trị tối đa, Số lần có thể dùng, Số lần đã sử dụng, Số lần đã tặng, Trạng thái; nút Thêm mới, Xuất dữ liệu (khóa), Đổi các coupon sang trạng thái đã tặng. Bảng các mã trong đợt làm theo đúng các cột và bốn trạng thái này. Nút "Đổi sang đã tặng" và trạng thái "Đã bị hủy": máy chủ chưa có cho nhân viên (việc 5), làm hay khóa thì chờ quyết (mục Rà 24/12 ở cuối tệp). Kiểm: đợt 1.000 mã, đơn đã hủy.

## Việc 4. Menu Khuyến mãi, tự kiểm

Menu: Coupon (bấm được); Chiết khấu, Bảng giá, Tích điểm, Đổi điểm, Quà tặng, Hoa hồng bán hàng, Chiến dịch giảm giá, Flash sale, Quà sinh nhật: có ổ khóa.
Tự kiểm ở 1512, 768, 375: tạo mã → lên đơn có mã đó → số lượt tăng → hủy đơn → lượt trả lại.

## Việc 5. Nối API thật

Vùng tiền: test trước, `reviewer` ĐẠT rồi mới commit. Việc máy chủ còn thiếu (rà 24/12, đối chiếu `openapi/openapi.yaml`):

- **Gộp mã lẻ và đợt mã thành một danh sách**, có đếm và phân trang chung, để ra một bảng như Nhanh (việc 1).
- **Số lần sử dụng của mã trong đợt:** mẫu của đợt (`CouponTemplate`) chưa có số lượt dùng mỗi mã (`maxUses`); form (việc 2) có ô Số lần sử dụng* dùng chung cho cả ba cách tạo mã.
- **Sửa, Ngừng, Xóa một đợt mã:** chưa có API (chỉ có `createCouponBatch`, `getCouponBatch`, `listCouponBatches`). Mã lẻ thì đã có `updateCoupon`, `deleteCoupon`.
- **Trạng thái của từng mã trong đợt** (việc 3: Mới, Đã sử dụng, Đã bị hủy, Đã tặng): máy chủ chỉ có `active`, `disabled`, kèm lúc trao (`givenAt`) và số lượt đã dùng. "Đã bị hủy" và nút "Đổi sang đã tặng" chưa có cho nhân viên (đánh dấu đã trao hiện chỉ website gọi được, chỉ cho lô của website): **chờ quyết**.
- **Tab Chưa kích hoạt, Ngừng khuyến mại:** khớp với `state` nào của máy chủ (việc 1): **chờ quyết**.
- Kiểm lại ba con số: đã dùng, còn lại, doanh số.

---

## Chọn loại khuyến mãi nào

| Muốn gì | Dùng | Khách thấy |
|---|---|---|
| Khách phải nhập mã mới được giảm | Coupon (việc 1 đến 3) | Giá thường, giảm lúc nhập mã |
| Giảm giá cả nhóm hàng vài ngày | Chiến dịch (việc 6) | Giá gạch, giá mới ở mọi trang |
| Giá sốc, ít suất, trong vài giờ | Flash sale (việc 7) | Đồng hồ đếm ngược, số suất còn |
| Tặng riêng từng khách dịp sinh nhật | Quà sinh nhật (việc 8) | Mã riêng của khách |

## Việc 6. Chiến dịch giảm giá

**Chủ shop duyệt 28/12/2026.**

**Ví dụ:** cuối tuần giảm 30% mọi áo sơ mi, từ 0h thứ Bảy tới hết Chủ nhật. Tạo một lần; đúng giờ giá web tự giảm, hết giờ tự về giá cũ. Nếu chọn áp cả đơn nhân viên thì khách mua qua Facebook cũng được đúng giá đó, nhân viên không phải tự tính.

**Mở từ đâu:** menu Khuyến mãi → Chiến dịch giảm giá.

**Hiện gì:**
- **Danh sách:** Tên · Giảm % · Áp cho (mọi sản phẩm, số sản phẩm, tên danh mục) · Nơi áp · Thời gian · Trạng thái (Nháp, Tạm dừng, Sắp chạy, Đang chạy, Đã kết thúc) · Doanh thu của đơn đã giao · menu. Tab theo trạng thái, ô tìm theo tên.
- **Form:**
  - Tên (tối đa 120 ký tự); Giảm %, không quá mức trần của shop (đang là 50%).
  - Áp cho: mọi sản phẩm, chọn sản phẩm, chọn danh mục (tối đa 30 mục). **Chọn danh mục cha thì tính cả danh mục con**; ghi rõ bao nhiêu sản phẩm.
  - **Nơi áp:** Chỉ website (mặc định), hoặc Website và đơn nhân viên lên.
  - Cho dùng thêm mã giảm giá: mặc định tắt.
  - Hiện là "Siêu ưu đãi" trên website.
  - Từ ngày giờ, đến ngày giờ.

**Bấm từng bước:**
1. Thêm mới → Lưu: ở trạng thái Nháp, giá chưa đổi.
2. **Xem trước:** số sản phẩm, số màu và size bị đổi giá, tối đa 12 ví dụ giá cũ → giá mới. Phải xem trước mới bật được.
3. **Bật** → ghi lý do → tới giờ thì giá đổi.
4. **Tạm dừng** → ghi lý do → giá về như cũ ngay. Đang bật thì phải tạm dừng mới sửa được.
5. Menu dòng: Sao chép link ưu đãi (để đăng Facebook), Xóa (không xóa được khi đang bật).

**Đơn nhân viên lên, khi chiến dịch áp cả hai nơi:**
- Chọn sản phẩm vào đơn → dòng đó tự có giảm giá, ghi tên chiến dịch.
- Nhân viên tự sửa giá hoặc giảm giá dòng đó → theo số nhân viên gõ, dòng không tính vào chiến dịch nữa.
- Đơn đã lưu giữ nguyên giá, chiến dịch hết giờ cũng không đổi. Sửa đơn thêm món mới thì món mới theo giá lúc sửa.
- Chiến dịch vừa hết giờ trong lúc đang gõ đơn → lúc Lưu báo giá đã đổi, hiện giá mới để nhân viên xem lại.
- Đơn chốt từ Hộp chat và Live theo cùng cách này.

**Hai chiến dịch trùng sản phẩm:** lấy giá thấp nhất, không cộng dồn. Xem trước báo có bao nhiêu sản phẩm đang ở chiến dịch khác.

**Khóa gì:** giảm theo số tiền, mua X tặng Y, giảm theo nhóm khách.

**Khi lỗi:** % vượt trần → đỏ dưới ô, ghi mức trần. Sản phẩm đổi sau khi xem trước → bắt xem trước lại. Người khác vừa sửa → tải lại. Chiến dịch không có sản phẩm nào → không cho bật.

**Quyền:** như Coupon (`promotion.read`, `promotion.manage`): Chủ, Kiểm soát viên, Trưởng nhóm CSKH.

**API và cách kiểm:** `listWebCampaigns`, `countWebCampaigns`, `getWebCampaign`, `createWebCampaign`, `saveWebCampaign`, `previewWebCampaign`, `setWebCampaignState`, `deleteWebCampaign`, `listCampaignTargets`, `getWebCampaignSettings`: đủ cho phần website. **Máy chủ phải thêm:**
- Trường Nơi áp cho chiến dịch.
- Tính giá chiến dịch khi nhân viên tạo, sửa đơn (nay chỉ có ở đơn website).
- Danh mục cha tính cả danh mục con (nay chỉ đúng danh mục được chọn).
- Xem trước báo số sản phẩm trùng chiến dịch khác.

Vùng tiền: viết test trước, `reviewer` ĐẠT. Báo cáo Chiết khấu đã tách riêng phần giảm của chiến dịch.
Kiểm: đủ ba phạm vi; danh mục có con; hai chiến dịch trùng nhau; mã giảm giá đi kèm khi bật và khi tắt; đơn nhân viên trước giờ, trong giờ, sau giờ; giá ở web, CRM, báo cáo khớp nhau.

## Việc 7. Flash sale

**Chủ shop duyệt 28/12/2026.** Làm sau việc 6 và 8.

**Ví dụ:** 20h đến 21h, 20 áo size M giá 99.000đ, mỗi khách một cái. Lên lịch xong, CRM giữ riêng 20 cái, nhân viên không bán nhầm qua Facebook. Tới 20h web tự mở; bán hết hoặc tới 21h thì đóng, cái còn thừa về lại kho.

**Mở từ đâu:** menu Khuyến mãi → Flash sale.

**Hiện gì:**
- **Danh sách:** Tên · Giờ mở, giờ đóng · Trạng thái (Nháp, Đã lên lịch, Đang mở, Đã đóng) · Số món.
- **Trong đợt, mỗi dòng một màu và size:** Giá thường · Giá flash · Số suất (1 đến 20.000) · Mỗi khách tối đa (1 đến 10, mặc định 1) · Giữ hàng mấy phút khi khách đang đặt (5 đến 30, mặc định 10).
- **Khi đang chạy:** từng món còn trống, đang giữ, đã bán, đã trả, số khách.

**Bấm từng bước:**
1. Thêm mới: tên, giờ mở, giờ đóng (dài nhất 7 ngày) → Lưu nháp.
2. Thêm món: chọn sản phẩm, tích màu và size, đặt một giá và số suất cho cả nhóm, sửa riêng dòng cần khác.
3. **Lên lịch** → hỏi lại, ghi rõ sẽ giữ bao nhiêu cái; "Có thể bán" ở kênh khác giảm đúng số đó.
4. Tới giờ tự mở, hết giờ tự đóng. Đang chạy chỉ **Thêm suất** hoặc **Đóng sớm**, không sửa giá.

**Khóa gì:** đơn nhân viên lên không bán theo giá flash; đợt lặp lại hằng tuần.

**Khi lỗi:** thiếu hàng → bảng từng món cần mấy, còn mấy; không giữ món nào. Trùng giờ đợt khác có cùng món → chặn. Giá flash không thấp hơn giá thường → đỏ ở dòng đó. Đợt chưa có món → không lên lịch được.

**Quyền:** hiện chỉ tài khoản chủ có `promotion.flash.read`, `promotion.flash.manage`. Đề xuất: như Coupon.

**API và cách kiểm:** `listFlashSales`, `countFlashSales`, `getFlashSale`, `createFlashSale`, `updateFlashSale`, `deleteFlashSale`, `addFlashItem`, `updateFlashItem`, `removeFlashItem`, `scheduleFlashSale`, `addFlashSlots`, `closeFlashSale`, `flashSaleLive`: đủ. **Phía website:** tính năng đang tắt (`FLASH_SALE_ENABLED`), phải bật và deploy web; làm ở phiên web, hỏi chủ shop trước khi deploy.
Kiểm: hai khách tranh suất cuối; khách giữ suất rồi bỏ; thêm suất khi đang chạy; đóng sớm; tồn kho trước và sau đợt khớp nhau.

## Việc 8. Quà sinh nhật

**Chủ shop duyệt 28/12/2026.**

**Ví dụ:** chị B sinh ngày 10/3. Ngày 3/3 máy tự tạo mã giảm 50.000đ của riêng chị. Nhân viên mở danh sách, bấm Nhắn khách, gửi lời chúc kèm mã, rồi bấm Đã nhắn. Chị B dùng mã trước hạn.

**Mở từ đâu:** menu Khuyến mãi → Quà sinh nhật, có số khách cần nhắn. Khi Chăm sóc khách có danh sách "Việc hôm nay" thì phần Cần nhắn hiện thêm ở đó, cùng một dữ liệu; cài đặt và danh sách khách vẫn ở đây.

**Hiện gì, 3 tab:**
- **Cần nhắn:** Khách · SĐT · Sinh nhật còn mấy ngày · Mã, số tiền · Hạn dùng · Đồng ý nhận qua (Zalo, email) · nút.
- **Tất cả khách:** lọc theo trạng thái, tháng sinh; ô tìm. Trạng thái: Cần nhắn, Sắp có mã, Chưa có đơn giao thành công, Đã nhắn, Chưa tới ngày, Đã dùng (kèm mã đơn), Hết hạn, Khách không nhận tin.
- **Cài đặt:** Bật; Số tiền tặng (10.000đ đến 1.000.000đ); Đơn tối thiểu; Tặng trước mấy ngày (0 đến 30); Dùng được mấy ngày (1 đến 60); Khách phải để lại ngày sinh trước mấy ngày (0 đến 120); lượt tạo mã gần nhất.

**Bấm từng bước:**
1. Cài đặt → bật → Lưu. Máy tạo mã mỗi giờ, chỉ trong 9h đến 21h. **Tạo mã ngay** để chạy liền.
2. Cần nhắn → **Nhắn khách**: khách đã có hội thoại thì mở Hộp chat, lời nhắn điền sẵn, **nhân viên tự bấm gửi**. Không có hội thoại thì có nút Sao chép lời nhắn và SĐT.
3. Bấm **Đã nhắn**, chọn được nhiều khách một lúc.

**Website không tự gửi (chủ shop chốt 29/12/2026):** nhân viên xem khách, thấy hợp thì mới gửi tặng mã. Web giữ `BIRTHDAY_SCHEDULER=off`. Phần tự gửi có sẵn ở web đã thử chạy được, nhưng không bật.

**Khóa gì:** CRM tự gửi tin qua Hộp chat. Facebook giới hạn việc nhắn khách lâu không trả lời; Hộp chat không cho gửi thì nhắn tay qua Zalo.

**Khi lỗi:** lượt khác đang chạy → báo chờ. Một số khách chưa tạo được mã → ghi số lượng, lượt sau tự làm lại. Cài đặt vừa bị người khác đổi → tải lại.

**Quyền:** xem theo Coupon. Cài đặt, Tạo mã ngay, Đã nhắn, Xuất danh sách hiện chỉ tài khoản chủ có (`promotion.birthday.manage`). Đề xuất: như Coupon.

**API và cách kiểm:** `getBirthdaySettings`, `saveBirthdaySettings`, `runBirthdayGifts`, `listBirthdayTodo`, `markBirthdayMessaged`, `listBirthdayCustomers`, `exportBirthdayCustomers`; tìm hội thoại bằng `listConversations`. Khách có đơn giao thành công ở kênh nào cũng được tặng, máy chủ đã tính vậy. **Máy chủ phải sửa một chỗ:** mã dùng được cả ở đơn nhân viên lên (nay chỉ dùng trên website), vì shop bán chính qua Facebook.
Kiểm: bật rồi tắt; khách sinh 29/2; sinh nhật đúng hôm nay; khách không nhận tin; bấm Tạo mã ngay hai lần không tặng đôi; dùng mã ở web và ở đơn nhân viên.

## Việc 9 (khóa, để sau). Các màn máy chủ chưa có gì

Chiết khấu nhiều điều kiện, Bảng giá, Tích điểm, Đổi điểm, Quà tặng, Hoa hồng bán hàng, Voucher: 0 dòng trên Nhanh, máy chủ chưa có. Cột và form đã chép ở `docs/luong-nhanh/khuyen-mai.md`.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Luồng chính của Khuyến mãi gồm những gì | **Chủ shop 23/12:** tạo coupon, áp dụng được coupon đó; phần phụ khóa hết |
| Tên: menu Nhanh ghi "Khuyến mại", danh sách menu chốt 20/12 ghi "Khuyến mãi" | Theo bản 20/12: Khuyến mãi; chữ bên trong màn theo Nhanh |
| Mã đang chạy trên Nhanh có cần mang sang CRM không | Không mang: chủ shop 23/12 không chuyển dữ liệu Nhanh sang, và 5 mã đang có trên Nhanh đều là mã thử hoặc do website tạo |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Nút "Đổi các coupon sang trạng thái đã tặng":** khóa (luật: phần phụ của Khuyến mãi khóa).
- **Trạng thái "Đã bị hủy" của một mã trong đợt:** ô lọc hiện đủ lựa chọn như Nhanh; nút hủy từng mã khóa (luật).

**Xem lại Nhanh ở bước 2 của module (chỉ xem), không cần chủ shop:**
- Tab "Chưa kích hoạt" và "Ngừng khuyến mại" gồm những chương trình nào. Tạm khi dựng dữ liệu giả: Chưa kích hoạt là mã đang tắt (`disabled`), Ngừng khuyến mại là mã hết hạn hoặc hết lượt (`ended`).

**Quyền Coupon (chủ shop 27/12):** giữ như Nhanh. Ngoài Chủ, chỉ Kiểm soát viên và Trưởng nhóm CSKH được tích sẵn; Giám đốc không có.

**Còn chờ chủ shop:** không.

## Rà 25/12: viết plan kỹ thuật

Plan kỹ thuật: `ky-thuat/khuyen-mai-man-hinh.md`, `ky-thuat/khuyen-mai-may-chu.md`. Xem lại Nhanh (chỉ xem):

- Hai tab đã khớp: Chưa kích hoạt là `disabled`, Ngừng khuyến mại là `ended`.
- Tự nhập mã: Nhanh cho nhập nhiều mã, mỗi dòng một mã. Làm theo Nhanh, thay câu "gõ một mã dùng chung" ở việc 2.
- Mục menu dòng "Ngừng khuyến mại" đổi tên thành "Tắt chương trình", vì tắt xong chương trình sang tab Chưa kích hoạt.
