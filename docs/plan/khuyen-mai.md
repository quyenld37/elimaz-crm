# Plan module Khuyến mãi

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

**Để sau, đang khóa:**

- [ ] 6. Chiến dịch giảm giá trên website
- [ ] 7. Flash sale
- [ ] 8. Quà sinh nhật
- [ ] 9. Các màn máy chủ chưa có gì

## Từng mục: làm hay khóa

| Mục | Nguồn | CRM |
|---|---|---|
| Coupon | Nhanh. Xem lại tối 23/12: cả 4 chương trình đang có là mã thử hoặc do website tự tạo, chưa có chương trình nào nhân viên lập để bán hàng | Làm (chủ shop 23/12) |
| Chiết khấu, Bảng giá, Tích điểm, Đổi điểm, Quà tặng, Hoa hồng bán hàng | Nhanh, 0 dòng | Khóa |
| Chiến dịch giảm giá, Flash sale, Quà sinh nhật | Nhanh không có; máy chủ CRM làm sẵn cho website | Khóa |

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

## Việc 6 (khóa, để sau). Chiến dịch giảm giá trên website

**Mở từ đâu:** menu Khuyến mãi → Chiến dịch giảm giá.

**Hiện gì:** danh sách: tên, % giảm, phạm vi (mọi sản phẩm, chọn sản phẩm, danh mục), thời gian, trạng thái, doanh số. Form: tên, %, phạm vi, cho dùng kèm mã giảm giá, hàng xả, từ ngày, đến ngày.

**Bấm từng bước:** tạo → **Xem trước bắt buộc** (bao nhiêu sản phẩm đổi giá, giá mới) → Bật, ghi lý do → giá trên website đổi. Tạm dừng → giá về như cũ. Đang bật thì phải tạm dừng mới sửa được.

**Khóa gì:** không có. **Khi lỗi:** sản phẩm đổi sau khi xem trước → bắt xem trước lại.

**API và cách kiểm:** `listWebCampaigns`, `createWebCampaign`, `saveWebCampaign`, `previewWebCampaign`, `setWebCampaignState`, `listCampaignTargets`, `deleteWebCampaign`: đủ. Website đang chạy lấy chiến dịch từ trang admin cũ; mở khóa thì phải chọn một nơi, không chạy cả hai.

## Việc 7 (khóa, để sau). Flash sale

**Mở từ đâu:** menu Khuyến mãi → Flash sale.

**Hiện gì:** danh sách đợt: tên, giờ, trạng thái (nháp, đã lên lịch, đang mở, đã đóng), số món, đã bán, doanh thu. Trong đợt: từng màu, size, giá thường, giá flash, số suất, mỗi khách tối đa.

**Bấm từng bước:** tạo đợt → thêm món → Lên lịch, **hàng được giữ riêng cho đợt**, có thể bán ở kênh khác giảm → tới giờ tự mở → đóng, suất thừa về lại kho.

**Khóa gì:** không có. **Khi lỗi:** thiếu hàng → nói món nào thiếu mấy cái. Trùng giờ đợt khác → chặn.

**API và cách kiểm:** `listFlashSales`, `createFlashSale`, `addFlashItem`, `updateFlashItem`, `addFlashSlots`, `scheduleFlashSale`, `closeFlashSale`, `flashSaleLive`: đủ. Kiểm: hai khách mua suất cuối.

## Việc 8 (khóa, để sau). Quà sinh nhật

**Mở từ đâu:** menu Khuyến mãi → Quà sinh nhật.

**Hiện gì:** cài đặt: bật tắt, số tiền tặng, đơn tối thiểu, tặng trước mấy ngày, hạn dùng. Danh sách khách tới ngày, mã đã tặng, đã nhắn chưa.

**Bấm từng bước:** mỗi ngày máy tự tạo mã → nhân viên nhắn khách → bấm Đã nhắn. **Khóa gì:** gửi tự động.

**Khi lỗi:** khách chưa có SĐT hay kênh chat → ghi rõ, để nhắn tay.

**API và cách kiểm:** `getBirthdaySettings`, `saveBirthdaySettings`, `runBirthdayGifts`, `listBirthdayTodo`, `markBirthdayMessaged`, `listBirthdayCustomers`, `exportBirthdayCustomers`: đủ. Website đang chạy tự tặng mã qua Nhanh; mở khóa thì phải tắt một bên để không tặng hai lần.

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
