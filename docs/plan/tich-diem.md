# Plan module Tích điểm, hạng thành viên

Trạng thái: **bản 1, 30/12/2026, chờ chủ shop duyệt plan.** Nội dung đã chốt 30/12 ("Chốt, viết plan"):
`docs/luong-nhanh/tich-diem.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** khách mua thì được điểm, mua nhiều thì lên hạng, lần sau dùng điểm để giảm tiền. Nhân viên nhìn là biết
khách có bao nhiêu điểm, hạng gì, và điểm đó từ đâu ra.

**Phạm vi:** tích và tiêu điểm trong CRM, do nhân viên thao tác. Khách tự xem, tự tiêu trên website: khóa.

## Chủ shop đã chốt (30/12)

| # | Điều | Chốt |
|---|---|---|
| 1 | Tỷ lệ | 10.000đ = 1 điểm; 1 điểm = 100đ |
| 2 | Hạng tính theo | Tổng tiền đã mua trong 12 tháng gần nhất; giữ 5 tên Phổ thông, Bạc, Vàng, Kim cương, Private |
| 3 | Hệ số tích theo hạng | ×1 · ×1,5 · ×2 · ×2,5 · ×3 |
| 4 | Tiêu mỗi đơn | Tối đa 20% tiền hàng; có từ 100 điểm mới được tiêu |
| 5 | Đơn có mã giảm giá, chiết khấu, tiêu điểm | Vẫn tích, theo số khách thực trả |
| 6 | Hoa hồng CTV | Tính trên số tiền sau khi trừ điểm |
| 7 | Khách cũ | Bắt đầu từ 0 điểm; khách quen thì tặng điểm tay |
| 8 | Mức sàn | Bỏ; ai có đơn giao thành công đều là Phổ thông |
| 9 | Công tắc "tích điểm sản phẩm dịch vụ" | Bỏ, không hiện |

## Cách tính (dùng chung cho mọi việc)

- **Tiền tính điểm của một đơn** = tiền hàng khách thực trả: sau chiết khấu, sau mã giảm giá, sau điểm đã tiêu; không
  tính phí ship.
- **Điểm cộng** = tiền tính điểm ÷ 10.000 × hệ số của hạng lúc đơn giao thành công, **làm tròn xuống**. Hạng lúc đó
  tính gồm cả đơn này: đơn làm khách lên hạng thì tích theo hạng mới.
  Ví dụ: đơn 450.000đ, khách hạng Vàng (×2) → 90 điểm, đáng 9.000đ.
- **Cộng khi nào:** lúc đơn chuyển Thành công. Mỗi đơn chỉ cộng một lần.
- **Trừ lại:** trả hàng một phần → trừ theo phần tiền trả. Đơn hoàn, hủy sau khi đã cộng → trừ hết điểm đã cộng, trả
  lại điểm đã tiêu. Số dư không đủ để trừ → về 0, phần thiếu ghi vào sổ điểm.
- **Tiêu:** số nguyên điểm; ít nhất 100 điểm; không quá số đang có; số tiền giảm không quá 20% tiền hàng của đơn (sau
  chiết khấu và mã giảm giá). Điểm bị trừ ngay khi lưu đơn; hủy đơn thì trả lại.
- **Hạng:** theo tổng tiền tính điểm của các đơn giao thành công trong 12 tháng gần nhất, đã trừ phần trả hàng. Lên hạng
  ngay khi đơn giao thành công. Tụt hạng do máy tính lại mỗi đêm.
- **Hai hồ sơ cùng một khách** (cùng nhóm SĐT) dùng chung điểm và hạng.
- **Sổ điểm:** mỗi lần cộng, trừ là một dòng; không sửa, không xóa dòng cũ.

## Tiến độ

Làn màn hình (dữ liệu giả):

- [x] 1. Cài đặt tích điểm (30/12, dữ liệu giả)
- [x] 2. Cấp độ khách hàng (30/12, dữ liệu giả)
- [x] 3. Điểm và hạng ở Khách hàng, Sổ điểm (30/12, dữ liệu giả)
- [x] 4. Tặng, trừ điểm tay (30/12, dữ liệu giả)
- [x] 5. Tiêu điểm khi lên đơn, sửa đơn (30/12, dữ liệu giả)
- [x] 6. Cột Tiêu điểm ở Báo cáo doanh thu (30/12, dữ liệu giả)
- [ ] 7. Menu, quyền, tự kiểm ở 1512 và 375 → gửi chủ shop chốt giao diện. Đã tự kiểm, ảnh ở
  `bang-chung/tich-diem/`; chờ chủ shop chốt.

Làn máy chủ (vùng tiền, viết plan kỹ thuật trước khi làm):

- [x] 8. Sổ điểm, cài đặt, hạng; cộng trừ theo đơn; tiêu điểm trong đơn; hoa hồng CTV và báo cáo (30/12, pull request 356,
  367, 369, 377, 381, 389 đã gộp)
- [x] 9. Nối API, chạy thử trọn luồng trên máy chủ thật (30/12, bản `0e2691348` trên `crm.elimaz.com.vn`). Khách thử
  "TEST Tích điểm 3012" (KH000601): bật chương trình; tặng tay 1.000 điểm; đơn DH77120202 tiêu 798 điểm (tối đa 20% của
  399.000đ) giảm 79.800đ; giao thành công cộng 31 điểm; sửa đơn DH67727230 tiêu 200 điểm rồi hủy, điểm trả lại 200; trả
  hàng đơn DH77120202 hoàn 319.200đ và trừ lại 31 điểm; đơn DH93462376 tiêu 200 điểm giao thành công cộng 37 điểm, cột
  Tiêu điểm của Báo cáo doanh thu ngày 30/12 hiện 20.000đ. Chưa thử: hạng lên Bạc trở lên, đổi hàng, giao một phần, tiêu
  điểm cùng mã giảm giá, hoa hồng CTV trên đơn tiêu điểm, màn ở 375.

**Đang khóa:**

- [ ] 10. Các mục để sau

## Từng mục: làm, khóa hay bỏ

Bảng đầy đủ kèm nguồn ở `docs/luong-nhanh/tich-diem.md`, mục "So từng mục với nguồn". Tóm tắt:

- **Làm:** tỷ lệ tích và tiêu; tiêu tối thiểu, tối đa; hai công tắc không tích; 5 hạng và hệ số; cột Điểm, Cấp độ, lọc
  Cấp độ; Sổ điểm; Tặng/trừ điểm; tiêu điểm khi lên đơn; cột Tiêu điểm ở báo cáo; quyền.
- **Khóa:** Đổi điểm lấy quà; chương trình tích theo danh mục, theo sản phẩm, nhiều chương trình có ưu tiên; điểm nhân
  đôi theo đợt; giảm giá thẳng theo hạng; điểm hết hạn; Thẻ khách hàng; xác minh qua SMS; tự động tiêu khi đủ điểm;
  Tính lại điểm cả shop; khách tự xem và tiêu điểm trên website; tin báo cộng điểm, lên hạng.
- **Bỏ:** tích điểm sản phẩm dịch vụ (chủ shop 30/12); công tắc Làm tròn xuống (luôn làm tròn xuống, không cho đổi).

---

## Việc 1. Cài đặt tích điểm

**Mở từ đâu:** menu Khuyến mãi → Tích điểm (đang là dòng khóa, mở ra). Cần quyền `promotion.loyalty.manage`; không có
thì mục này ẩn.

**Hiện gì.** Một màn, một khối, không có danh sách chương trình như Nhanh (phần đó khóa):

```
Tích điểm                                        [ Đang tắt ◯ ]
Tỷ lệ tích điểm      [ 10.000 ] đ = 1 điểm
Tỷ lệ tiêu điểm      1 điểm = [ 100 ] đ
Tiêu tối thiểu       [ 100 ] điểm mỗi lần
Tiêu tối đa          [ 20 ] % tiền hàng của đơn
◯ Không tích điểm cho đơn có chiết khấu hoặc mã giảm giá
◯ Không tích điểm cho đơn có tiêu điểm
Ví dụ: đơn 450.000đ, khách hạng Vàng (×2) được 90 điểm, đáng 9.000đ.
                                                  [Hủy] [Lưu]
```

- Số có sẵn là số chủ shop đã chốt. Hai công tắc tắt sẵn (chốt câu 5: vẫn tích).
- Dòng ví dụ tự tính lại khi gõ.
- Dưới khối: link "Hệ số theo hạng đặt ở Khách hàng → Cấp độ".
- Dòng khóa ở cuối: Chương trình theo danh mục, theo sản phẩm; Điểm nhân đôi theo đợt; Điểm hết hạn; Tự động tiêu.

**Bấm từng bước:**
1. Sửa số → Lưu → toast "Đã lưu cài đặt tích điểm".
2. Gạt bật lần đầu → hỏi lại "Từ giờ đơn giao thành công sẽ được cộng điểm" → Bật.
3. Gạt tắt → hỏi lại "Ngừng cộng và ngừng tiêu điểm. Điểm khách đang có vẫn giữ" → Tắt.

**Khóa gì:** các dòng khóa ghi trên.

**Khi lỗi:** tỷ lệ bằng 0 hoặc để trống → đỏ dưới ô "Nhập số lớn hơn 0". Tiêu tối đa ngoài 1–100% → đỏ dưới ô. Người
khác vừa sửa → báo và cho tải lại, không đè. Đổi tỷ lệ không tính lại điểm đã cộng; có dòng nhắc điều này cạnh nút Lưu.

**API và cách kiểm:** mới, tên đề xuất `getLoyaltySettings`, `updateLoyaltySettings`. Kiểm: lưu, tải lại vẫn đúng số;
bật, tắt; hai người cùng sửa; tài khoản thiếu quyền không thấy mục.

## Việc 2. Cấp độ khách hàng

**Mở từ đâu:** menu Khách hàng → Cấp độ khách hàng (đang là dòng khóa). Xem cần `customer.read`; sửa cần
`promotion.loyalty.manage`.

**Hiện gì.** Bảng 5 dòng, cột theo Nhanh, thêm cột Hệ số tích và Số khách:

| Tên cấp độ | Cách tính | Nhỏ nhất | Lớn nhất | Hệ số tích | Số khách | Trạng thái |
|---|---|---|---|---|---|---|
| Private | Tổng tiền 12 tháng | 20.000.000 | | ×3 | … | Bật |
| Kim cương | Tổng tiền 12 tháng | 10.000.000 | 19.999.999 | ×2,5 | … | Bật |
| Vàng | Tổng tiền 12 tháng | 5.000.000 | 9.999.999 | ×2 | … | Bật |
| Bạc | Tổng tiền 12 tháng | 2.000.000 | 4.999.999 | ×1,5 | … | Bật |
| Phổ thông | Tổng tiền 12 tháng | 0 | 1.999.999 | ×1 | … | Bật |

- **Mức tiền trong bảng là số tạm,** chủ shop chưa cho số (xem Chưa rõ). Sửa được ngay trên màn.
- Nút "Cập nhật lại cấp độ khách hàng" như Nhanh.
- Cột Sắp xếp, Hạn mức điểm tối thiểu, Người tạo của Nhanh: Sắp xếp bỏ (bảng tự xếp theo mức tiền), hai cột kia khóa.

**Bấm từng bước:**
1. Bấm một dòng → popup sửa: Tên, Nhỏ nhất, Hệ số tích. Lớn nhất tự suy từ hạng trên, không gõ.
2. Lưu → nếu mức tiền đổi, dòng nhắc "Hạng của khách sẽ được tính lại trong đêm nay, hoặc bấm Cập nhật lại".
3. Cập nhật lại cấp độ → hỏi lại → chạy nền → toast kèm số khách đổi hạng.

**Khóa gì:** Thêm, xóa hạng; đổi Cách tính (Mức trung bình theo tháng, Tổng tiền mỗi tháng); Hạn mức điểm tối thiểu.

**Khi lỗi:** mức của hạng dưới cao hơn hạng trên → đỏ dưới ô "Phải thấp hơn hạng …". Hệ số ngoài 1–10 → đỏ. Đang chạy
cập nhật lại mà bấm lần nữa → nút mờ, ghi "Đang tính". Người khác vừa sửa → tải lại.

**API và cách kiểm:** mới, tên đề xuất `listCustomerTiers`, `updateCustomerTier`, `recalcCustomerTiers`. Kiểm: đổi mức
làm khách đổi hạng; hạng thấp nhất luôn bắt đầu từ 0; bấm cập nhật hai lần chỉ chạy một.

## Việc 3. Điểm và hạng ở Khách hàng, Sổ điểm

**Mở từ đâu:** menu Khách hàng → Danh sách khách hàng; bấm một khách.

**Hiện gì:**
- Danh sách: mở khóa cột **Cấp độ** và **Điểm** (bật thêm được, mặc định tắt như các cột phụ khác); mở khóa ô lọc
  **Cấp độ**. Điện thoại: thẻ khách thêm dòng "Vàng · 320 điểm".
- Chi tiết khách, tab Thông tin: dòng Cấp độ, và trong khối Lịch sử giao dịch mở khóa dòng **Điểm tích lũy**. Thêm một
  dòng nhỏ: "Còn 1.250.000đ nữa lên Kim cương" (hạng cao nhất thì không hiện).
- Tab mới **Sổ điểm**: cột Thời gian, Lý do, Đơn hàng, Cộng/Trừ, Số dư, Người làm. Mới nhất ở trên. Lý do gồm: Đơn giao
  thành công, Tiêu điểm, Trả lại điểm đã tiêu (sửa đơn cho tiêu ít điểm hơn), Trả hàng, Đơn hoàn, Hủy đơn trả điểm, Đơn
  hoàn trả điểm, Tặng tay, Trừ tay, Còn thiếu điểm.

**Bấm từng bước:** bấm mã đơn ở Sổ điểm → mở chi tiết đơn tại chỗ. Lọc Cấp độ → danh sách lọc lại, giữ các lọc khác.

**Khóa gì:** Mã thẻ; Tổng tiền tích lũy; Tính lại điểm. Giữ nguyên như `khach-hang.md`.

**Khi lỗi:** chương trình đang tắt → cột và khối vẫn hiện số đang có, thêm chữ nhỏ "Tích điểm đang tắt". Khách chưa có
dòng nào → "Chưa có điểm", không vẽ bảng rỗng. Đang tải → khung xám.

**API và cách kiểm:** `listCustomers`, `getCustomer` thêm trường `points`, `tier`, `spentToNextTier`; lọc theo `tier`.
Mới: `listCustomerPointEntries`. Kiểm: khách hai hồ sơ cùng SĐT thấy cùng điểm; 0 dòng; hơn một trang; tên dài.

## Việc 4. Tặng, trừ điểm tay

**Mở từ đâu:** chi tiết khách → Thao tác → Tặng/trừ điểm (đang khóa, mở ra). Cần quyền `customer.points.adjust`; không có
thì mục ẩn.

**Hiện gì:** popup nhỏ: điểm đang có; chọn Tặng hoặc Trừ; ô Số điểm; ô Lý do (bắt buộc); dòng "Sau khi lưu: … điểm".

**Bấm từng bước:** chọn, gõ số, gõ lý do → Lưu → toast "Đã tặng 200 điểm cho …" → Sổ điểm có dòng mới, ghi tên người làm.

**Khóa gì:** tặng, trừ cho nhiều khách một lượt (mục trong Thao tác của danh sách vẫn khóa).

**Khi lỗi:** trừ quá số đang có → đỏ "Khách chỉ có … điểm". Thiếu lý do → đỏ dưới ô. Một lần quá 100.000 điểm → chặn,
ghi "Số quá lớn, kiểm tra lại". Bấm Lưu hai lần → chỉ ghi một.

**API và cách kiểm:** mới, tên đề xuất `adjustCustomerPoints`. Ghi vào nhật ký thao tác. Kiểm: trừ về đúng 0; trừ quá;
hai người cùng trừ; thiếu quyền.

## Việc 5. Tiêu điểm khi lên đơn, sửa đơn

**Mở từ đâu:** form lên đơn và sửa đơn (`don-hang.md`, việc 3), khối Thanh toán, ngay dưới ô mã giảm giá. Cả ở khung lên
đơn cạnh Hộp chat.

**Hiện gì:**
- Đã chọn khách và khách có từ 100 điểm: dòng "Khách có 320 điểm (32.000đ) · Vàng" và ô **Tiêu điểm**, kèm nút "Dùng tối
  đa". Dưới ô: "Giảm 32.000đ".
- Khách dưới 100 điểm: chỉ dòng chữ mờ "Khách có 40 điểm, cần 100 điểm mới tiêu được". Chưa chọn khách hoặc chương trình
  tắt: không hiện gì.
- Bảng tiền của đơn thêm dòng "Tiêu điểm −32.000đ", nằm sau Mã giảm giá.
- Dưới tổng tiền: "Đơn này được cộng khoảng 83 điểm khi giao thành công".
- Chi tiết đơn: dòng Tiêu điểm ở phần tiền; dòng "Đã cộng 83 điểm" sau khi giao thành công.

**Bấm từng bước:**
1. Gõ số điểm hoặc bấm Dùng tối đa → tiền giảm và tổng đơn đổi ngay.
2. Đổi món, đổi mã giảm giá làm vượt 20% → ô tự hạ về mức tối đa, có dòng nhắc "Đã giảm còn … điểm".
3. Lưu đơn → điểm bị trừ, Sổ điểm của khách có dòng "Tiêu điểm".
4. Sửa đơn giảm số điểm tiêu → trả lại phần chênh. Hủy đơn → trả lại hết.

**Khóa gì:** tự động tiêu; xác minh bằng mã gửi về điện thoại khách.

**Khi lỗi:** gõ quá số đang có → đỏ "Khách chỉ có … điểm". Gõ dưới 100 → đỏ "Tiêu ít nhất 100 điểm". Lúc lưu điểm của
khách đã bị đơn khác dùng → báo "Điểm của khách vừa đổi, còn … điểm", giữ nguyên đơn đang gõ. Đơn đã gửi hãng: không
sửa được số điểm tiêu, vì tiền thu hộ đã chốt với hãng.

**API và cách kiểm:** `createOrder`, `updateOrder` thêm trường `pointsRedeemed`; phần tính tiền trả thêm `pointsDiscount`,
`pointsToEarn`, `pointsMax`. Kiểm: tiêu tối đa đúng 20%; đơn có cả chiết khấu, mã và điểm; hai đơn cùng lúc của một
khách; hủy đơn; sửa đơn; đơn CTV có tiêu điểm thì hoa hồng tính trên số sau khi trừ.

## Việc 6. Cột Tiêu điểm ở Báo cáo doanh thu

**Mở từ đâu:** Báo cáo → Doanh thu → Theo thời gian (`bao-cao.md`, việc 2). **Hiện gì:** mở khóa cột **Tiêu điểm**, đúng
vị trí của Nhanh, sau Chiết khấu. Doanh thu = Doanh số − Chiết khấu − Tiêu điểm.

**Bấm từng bước:** không có thao tác mới. **Khóa gì:** báo cáo riêng về điểm (điểm đã phát, đang treo).

**Khi lỗi:** như quy ước chung. **API và cách kiểm:** báo cáo doanh thu thêm trường `points`. Kiểm: tổng Tiêu
điểm trong kỳ bằng tổng các dòng "Tiêu điểm" của Sổ điểm trừ phần đã trả lại.

## Việc 7. Menu, quyền, tự kiểm

**Mở từ đâu:** menu trái. **Hiện gì:** Khuyến mãi → Tích điểm và Khách hàng → Cấp độ khách hàng bấm được; Đổi điểm, Thẻ
khách hàng vẫn có ổ khóa. **Bấm từng bước:** không có. **Khóa gì:** như trên.

**Khi lỗi:** thiếu quyền thì ẩn, không hiện ổ khóa.

**API và cách kiểm:** hai quyền mới, thêm vào `phan-quyen-bang-khop.md`: `promotion.loyalty.manage` thay dòng "Cài đặt
tích điểm" của Nhanh; `customer.points.adjust` cho Tặng/trừ điểm. Tự xem cả 6 việc ở 1512 và 375 với: khách 0 điểm,
khách 99 điểm, khách hạng cao nhất, tên dài, chương trình tắt. Gói ảnh vào `bang-chung/tich-diem/`, gửi chủ shop chốt.

## Việc 8. Máy chủ (vùng tiền)

Không có màn. Plan kỹ thuật: `ky-thuat/tich-diem-may-chu.md` (6 pull request, TD-1 đến TD-6); mỗi phần một pull request, có test, qua `reviewer`.

- Bảng cài đặt, bảng hạng, sổ điểm chỉ thêm dòng; số dư mỗi khách không bao giờ âm.
- Cộng điểm khi đơn Thành công, mỗi đơn một lần dù trạng thái nhảy lại; trừ khi trả hàng, hoàn, hủy.
- Tiêu điểm trong cùng một lần ghi với đơn; hai đơn cùng lúc không tiêu trùng.
- Hạng: lên ngay khi cộng điểm; việc nền mỗi đêm tính lại cửa sổ 12 tháng.
- Hoa hồng CTV và báo cáo doanh thu trừ phần tiêu điểm.
- Gộp khách (đang khóa): khi mở thì cộng dồn điểm; ghi sẵn vào plan kỹ thuật.

**Kiểm:** các ca ở mục "Cách tính"; thêm ca đơn giao một phần, đơn đổi hàng, khách tiêu hết điểm rồi trả hàng.

## Việc 9. Nối API, chạy thử trọn luồng

Trên máy chủ thật, bằng dữ liệu thử:
1. Bật chương trình → lên đơn 450.000đ cho khách mới → giao thành công → khách có 45 điểm, hạng Phổ thông.
2. Tặng tay 200 điểm → lên đơn thứ hai, tiêu 245 điểm → tiền giảm 24.500đ → Sổ điểm đủ ba dòng.
3. Trả một món của đơn đầu → điểm bị trừ theo phần tiền trả.
4. Hủy đơn thứ hai → 245 điểm quay lại.
5. Hạ mức hạng Bạc xuống dưới tổng mua của khách → Cập nhật lại → khách lên Bạc → đơn kế tích ×1,5.
6. Tắt chương trình → form lên đơn không còn ô Tiêu điểm, điểm của khách vẫn còn.

## Việc 10 (khóa, để sau)

| Mục | Vì sao khóa | Mở khi |
|---|---|---|
| Khách tự xem, tự tiêu điểm trên website | Web chưa có tài khoản khách | Phiên web làm tài khoản khách |
| Tin báo cộng điểm, lên hạng | Chưa có module Tin tự động | Làm module đó |
| Đổi điểm lấy quà | Nhanh làm cho webapp | Sau khi web có tài khoản khách |
| Chương trình theo danh mục, sản phẩm; điểm nhân đôi theo đợt | Chưa cần ở đợt đầu | Chủ shop cần |
| Điểm hết hạn; giảm giá thẳng theo hạng | Chưa cần ở đợt đầu | Chủ shop cần |
| Thẻ khách hàng, xác minh SMS, tự động tiêu | Dành cho bán tại quầy | Mở bán tại quầy |

## Chủ shop chốt 31/12/2026

| Điều | Chốt |
|---|---|
| Giao diện 6 màn | Chốt |
| Món đang có giá chiến dịch có được tiêu điểm thêm | Được, giữ như đang chạy |
| Ai xem được Sổ điểm | Ai xem được hồ sơ khách thì xem được, không tách quyền riêng |
| Tên dòng sổ khi sửa đơn cho tiêu ít điểm hơn | "Trả lại điểm đã tiêu"; hủy đơn ghi "Hủy đơn trả điểm", hãng hoàn ghi "Đơn hoàn trả điểm" |
| Công tắc "không tích điểm cho đơn có chiết khấu" | Chủ shop giao tự chọn. Giữ cách máy đang tính: bật thì đơn có chiết khấu tay, mã giảm giá hoặc giá chiến dịch web đều không tích; đơn chỉ tiêu điểm vẫn tích (có công tắc riêng). Mặc định tắt. Chữ trên màn ghi rõ cả ba loại |
| Nút "Bỏ điểm" trên đơn | Không làm: sửa đơn, xóa ô Tiêu điểm là bỏ được |

Thử thật 31/12 trên `crm.elimaz.com.vn`, đơn DH74079394 của khách thử KH000601 (đơn chưa gửi hãng): tiêu 600 → sửa còn
200 (sổ +400) → sửa lên 1.000 (sổ −800) → giảm số lượng còn 1 món, máy tự hạ về trần 798 và báo "Đã giảm còn 798 điểm"
(sổ +202) → xóa ô điểm (sổ +798). Số dư sau mỗi bước đúng. Lỗi thấy: ba dòng trả điểm ghi "Hủy đơn trả điểm" dù đơn
không hủy; đã sửa tên dòng ở màn.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Mức tiền của 5 hạng theo 12 tháng | Tạm: 0 · 2 triệu · 5 triệu · 10 triệu · 20 triệu. Sửa được trên màn, chủ shop cho số khi chốt giao diện |
| Ai được sửa cài đặt, ai được tặng/trừ điểm | Tạm: cài đặt và hạng theo mặc định của Nhanh ở dòng "Cài đặt tích điểm" (Kiểm soát viên, Trưởng nhóm CSKH); tặng/trừ điểm chỉ chủ shop, cấp thêm cho ai thì cấp ở màn Phân quyền |
| Khách trả hàng có được trả lại điểm đã tiêu không | Tạm: không, giống coupon. Chỉ trả lại khi hủy đơn hoặc hãng hoàn hàng về |
| Đơn đã gửi hãng có cho đổi số điểm tiêu không | Tạm: không, vì tiền thu hộ đã chốt với hãng |
