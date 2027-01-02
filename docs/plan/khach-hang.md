# Plan module Khách hàng

**02/01/2027:** chủ shop bỏ một số dòng khóa trên menu; danh sách ở `tong.md`, mục "Bỏ khỏi menu". Chỗ nào dưới đây còn ghi khóa thì theo đó.

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/khach-hang.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** gõ SĐT hoặc tên là ra khách; mở ra thấy ngay đã mua gì, có hay hoàn hàng không, và lên đơn luôn được.

**Phạm vi luồng chính** (chủ shop chốt 20/12): danh sách, xem khách, thêm, sửa, tạo đơn cho khách. Phần còn lại vẫn hiện, có ổ khóa.

**Chủ shop 23/12 (tối):** mỗi khách **nhiều địa chỉ** là đúng, giữ (Nhanh chỉ có một địa chỉ cho mỗi khách). Sau này website có đăng nhập thì khách đăng ký từ website cũng phải quản lý được ở module này; lúc này chưa làm, nhưng không thiết kế gì chặn đường đó.

**Cách làm:** dựng màn mới ở `console/src/screens/khach/`, dùng lại bảng, popup, thanh nhận/hoàn của màn Đơn hàng.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Danh sách, tab, bộ lọc, phân trang
- [ ] 2. Xem một khách
- [ ] 3. Thêm khách, sửa khách
- [ ] 4. Tạo đơn cho khách này
- [ ] 11. Xóa khách, Đã xóa (chủ shop 24/12: giống Nhanh, mở khóa)
- [ ] 5. Menu Khách hàng, các mục phụ khóa
- [ ] 6. Tự kiểm trọn luồng → chủ shop chốt giao diện

Phần B:

- [ ] 7. Nối API thật

**Để sau, đang khóa:**

- [ ] 8. Nhãn khách
- [ ] 9. Ngưỡng của các tab
- [ ] 10. Gộp khách trùng
- [ ] 12. Nhập, xuất Excel
- [ ] 13. Chăm sóc khách hàng: plan riêng `cham-soc-khach.md`, chủ shop duyệt 28/12; đợt 1 đã nối API 29/12, chờ deploy; còn đợt 2, 3
- [ ] 14. Góp ý từ website
- [ ] 15. Các màn máy chủ chưa có gì

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Tab Tất cả, Mua nhiều, Mua thường xuyên, Lâu chưa mua | Làm | Việc 1 |
| Tab Mua nhiều + sinh nhật trong tháng | Khóa | Không nằm trong bốn tab chốt 20/12 |
| Lọc theo khách hàng (tên, SĐT, mã) | Làm | |
| Lọc Mã thẻ, Loại, Cấp độ, Nhóm | Khóa | Máy chủ chưa có |
| Thêm, Sửa, chi tiết: Thông tin, Lịch sử mua hàng, ghi chú | Làm | Việc 2, 3 |
| Chi tiết: Lịch sử chăm sóc, Bảo hành, Lịch sử sửa | Khóa | |
| Xóa | Làm | Việc 11. Nhanh có Xóa ở menu dòng và trong Thao tác; máy chủ CRM đã có API |
| Nhập excel, Xuất dữ liệu, Gắn nhãn, Gỡ nhãn | Khóa | Việc 8, 12 |
| Tính lại điểm, Gửi SMS, Gửi Email, Cập nhật nhóm, Tặng/trừ điểm, tiền tích lũy, Nhắn tin, Nhận cuộc gọi, Tạo tài khoản | Khóa | |
| Gọi điện | Làm | Mở trình gọi của máy, như ở màn Đơn hàng |
| Thẻ, Cấp độ, Nhóm, Hình thức và Lý do chăm sóc | Khóa | Việc 15 |

Không mục nào bị bỏ.

---

## Việc 1. Danh sách, tab, bộ lọc, phân trang

**Mở từ đâu:** menu trái "Khách hàng".

**Hiện gì:**
- Tiêu đề, nút **Thêm mới ▾**: Thêm khách hàng, Nhập excel (khóa).
- Tab có số đếm: Tất cả, Mua nhiều, Mua nhiều + sinh nhật trong tháng (khóa), Mua thường xuyên, Lâu chưa mua. Thêm tab Đã xóa (việc 11).
- **Mỗi tab là một bộ lọc dựng sẵn, đúng như Nhanh (xem 24/12).** Mua nhiều = Số lần mua từ 4. Mua nhiều + sinh nhật trong tháng = Số lần mua từ 4 và sinh nhật trong tháng này. Mua thường xuyên = Số lần mua từ 4 và Chu kỳ mua hàng đến 60 ngày. Lâu chưa mua = Số lần mua từ 4, Chu kỳ mua hàng đến 60 ngày và Số ngày chưa mua từ 60. Một khách có thể nằm ở nhiều tab. Chú thích của Nhanh: Chu kỳ mua hàng = (ngày mua cuối − ngày mua đầu) / (tổng số đơn đã mua không tính đơn trả − 1); Thời gian chưa mua là số ngày từ lần mua cuối tới hiện tại; một ngày mua 2 hóa đơn thì Số lần mua hàng là 2, Số ngày mua hàng là 1. Đứng ở tab nào thì hàng lọc hiện thêm đúng các ô số của tab đó (Số lần mua từ – đến; Chu kỳ mua hàng từ – đến; Số ngày chưa mua từ – đến), sửa số rồi bấm Lọc được, như Nhanh.
- Bộ lọc: ID, Mã thẻ (khóa), Khách hàng (tên, SĐT), Loại, Cấp độ, Nhóm (khóa); nút Thao tác ▾, nút Cột.
- Bảng mặc định: ID, Khách hàng, Địa chỉ, SĐT, Tổng tiền, Lần mua, Ngày mua gần nhất, Số ngày chưa mua, menu. Bật thêm được: Ngày sinh, Chu kỳ mua (máy chủ phải tính số này cho tab Mua thường xuyên, việc 7). Có ổ khóa trong nút Cột: Loại, Email, Mã, Cấp độ, Nhóm, Điểm, Số ngày mua hàng, SL, Mô tả.
- Nổi bật: tên khách và tổng tiền. Khách hay hoàn hàng có nhãn vàng cạnh tên, cùng cách tính với màn Đơn hàng.
- Chân bảng, phân trang, bảng vừa màn hình như màn Đơn hàng. Điện thoại: mỗi khách một thẻ.

**Bấm từng bước:** gõ đuôi SĐT hoặc tên không dấu → ra khách. Bấm dòng → xem khách (việc 2). Menu dòng: Sửa; Xóa (việc 11). Bấm SĐT → menu như màn Đơn hàng: Lọc đơn của khách, Tạo đơn cho khách, Gọi điện.

**Khóa gì:** theo bảng trên.

**Khi lỗi:** như quy ước chung. Chữ tìm có thể là SĐT nên không đưa vào đường link.

**API và cách kiểm:** `listCustomers`, `countCustomers`. Thiếu: địa chỉ, ngày sinh ở danh sách (việc 7). Kiểm: khách chưa mua lần nào, khách 200 đơn, 3 SĐT, tên và địa chỉ dài, tìm không ra, hơn 1 trang.

## Việc 2. Xem một khách

**Mở từ đâu:** bấm dòng ở danh sách; bấm tên khách trong đơn. Popup trên danh sách.

**Hiện gì:**
- Đầu popup: tên, SĐT, nút **Tạo đơn**, nút Sửa, Thao tác ▾.
- Tab **Thông tin:** Tổng tiền tích lũy, Tổng số hóa đơn, Ngày mua cuối, và tỷ lệ nhận, hoàn (chủ shop chốt 20/12, Nhanh không có); SĐT, Email (khóa, vì ô Email ở form đang khóa, việc 3), Ngày sinh; các địa chỉ, có đánh dấu mặc định; Ghi chú: danh sách và ô viết thêm.
- Khối **Tài khoản ngân hàng** trong tab Thông tin (chủ shop 01/01/2027): tài khoản nhận tiền hoàn của khách, hiện cả khi khách không có khoản hoàn nào: ngân hàng, 4 số cuối, chủ tài khoản, ngày lưu. Xem cần `customer.detail`, nút Thêm tài khoản / Sửa tài khoản cần `customer.write`. Số đầy đủ chỉ xem ở khoản hoàn đang mở (`docs/plan/don-hang.md`, việc 7d). Khách lẻ, hồ sơ đã xóa: không hiện khối. API `getCustomerBankAccount`, `putCustomerBankAccount`; test `TestGetCustomerBankAccount`, `console/src/screens/khach/CustomerBank.test.tsx`.
- Tab **Lịch sử mua hàng:** **làm theo Nhanh** (chủ shop 23/12 tối: nghiệp vụ giống Nhanh). Bản trước ghi "các đơn của khách kèm trạng thái"; trên Nhanh tab này là danh sách **hóa đơn** (lọc Thời gian, Loại, Kiểu; cột ID và ngày, Loại, Khách hàng, Sản phẩm, Giá, SL, Chiết khấu, Tiền TĐ, Tổng tiền, Ghi chú), tức chỉ có hàng đã giao xong và hàng trả; khách có một đơn đang chuyển thì tab trống và các số tổng cũng trống (mới xem một khách, `docs/luong-nhanh/khach-hang.md`). Vậy tab này và các số Tổng tiền, Tổng số hóa đơn chỉ tính đơn Thành công và hàng trả. Đơn đang xử lý của khách vẫn xem được qua menu SĐT → Lọc đơn của khách.
- Lịch sử chăm sóc, Bảo hành, Lịch sử sửa: khóa.

**Bấm từng bước:** bấm một đơn → mở chi tiết đơn. Viết ghi chú → Lưu → hiện ngay kèm tên người viết. Ghi chú không sửa, không xóa được.

**Khóa gì:** Loại, Tổng số ngày mua, Tổng sản phẩm đã mua, Điểm tích lũy, Ngày bắt đầu mua, Nhãn, Upload; các mục khóa trong Thao tác.

**Khi lỗi:** khách đã được gộp vào người khác → mở thẳng khách gốc. Phần đơn tải lỗi thì phần thông tin vẫn xem được, có nút Thử lại riêng.

**API và cách kiểm:** `getCustomer`, `getCustomerDeliveryStats`, `getCustomerTimeline`, `addCustomerNote`, `listOrders`. Tab Lịch sử mua hàng: các API này chỉ trả theo đơn, không theo dòng hàng và không gồm phiếu trả; thiếu API, xem việc 7. Kiểm: khách 0 đơn, 200 đơn, 5 địa chỉ, tỷ lệ hoàn cao, ghi chú dài.

## Việc 3. Thêm khách, sửa khách

**Mở từ đâu:** Thêm mới; menu dòng → Sửa; nút Sửa trong popup khách.

**Hiện gì,** khối theo Nhanh:
- **Khách hàng:** Họ tên*, SĐT*, Ngày sinh, Khu vực (tỉnh, phường xã), Địa chỉ. Có chỗ nhưng khóa: Loại, Nhóm, Mã, Email, Giới tính, Facebook, Khách giới thiệu, Nhân viên bán hàng.
- **Thông tin:** Ghi chú. Khóa: Tên công ty, Mã số thuế, Địa chỉ công ty, Căn cước. **Nhãn:** khóa.
- Các ô khóa gom vào phần "Hiện thêm thông tin", mặc định đóng, để form ngắn.

**Bấm từng bước:** nhập tên, SĐT → Lưu → toast "Đã thêm khách", mở popup khách đó. Lúc sửa: thêm, sửa, xóa địa chỉ; đặt địa chỉ mặc định; thêm SĐT thứ hai. Sửa địa chỉ khách **không đổi** địa chỉ của đơn đã tạo. Nhanh cũng chạy theo kiểu này (đã xem form lên đơn tối 23/12): chọn khách thì tên, địa chỉ, phường xã của khách được **chép vào đơn**, từ đó đơn giữ bản riêng và sửa ngay trong đơn. **Chủ shop chốt 23/12 (tối):** riêng đơn **chưa có địa chỉ** (đơn Mới lên từ chat, live) thì lúc mở hoặc bấm Xác nhận lấy địa chỉ mặc định của khách điền vào; đơn đã có địa chỉ thì giữ nguyên.

**Khóa gì:** đã ghi trên.

**Khi lỗi:** SĐT đã có → "SĐT này là của khách …", kèm nút Mở khách đó, không tạo trùng. SĐT sai dạng, ngày sinh ở tương lai → đỏ dưới ô. Người khác vừa sửa → tải lại, không đè.

**API và cách kiểm:** `createCustomer`, `updateCustomer`, `addCustomerAddress`, `updateCustomerAddress`, `deleteCustomerAddress`, `addCustomerIdentity`, `removeCustomerIdentity`, `listAdminUnits`: đủ. Kiểm: SĐT trùng, SĐT có +84, khách 2 SĐT, xóa địa chỉ mặc định.

## Việc 4. Tạo đơn cho khách này

**Mở từ đâu:** nút Tạo đơn trong popup khách; menu SĐT ở danh sách.

**Hiện gì:** đúng form Thêm đơn của module Đơn hàng, điền sẵn tên, SĐT, địa chỉ mặc định.

**Bấm từng bước:** chọn sản phẩm → Lưu → toast có link mở đơn. Đóng form thì về lại khách đang xem.

**Khóa gì, khi lỗi, API:** như form Thêm đơn (`don-hang.md`, việc 3). **Kiểm:** khách chưa có địa chỉ, khách có 3 địa chỉ.

## Việc 5. Menu Khách hàng, các mục phụ khóa

**Mở từ đâu:** menu trái, mở mục Khách hàng.

**Hiện gì:** Danh sách khách hàng (bấm được); Chăm sóc khách (bấm được, việc 13); rồi Thẻ khách hàng, Cấp độ khách hàng, Nhóm khách hàng, Hình thức chăm sóc, Góp ý từ website: chữ mờ, có ổ khóa.

**Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm. **API và cách kiểm:** không cần API; xem trên máy tính và điện thoại.

## Việc 6. Tự kiểm trọn luồng

Bằng dữ liệu giả, ở 1512, 768 và 375:
1. Thêm khách → tạo đơn từ khách đó → thấy đơn khi bấm Lọc đơn của khách; chuyển đơn sang Thành công (bằng công tắc giả lập) → đơn mới hiện ở Lịch sử mua hàng và các số tổng mới tăng.
2. Thêm khách trùng SĐT → bị chặn, mở được khách cũ.
3. Tìm bằng đuôi SĐT, bằng tên không dấu; sửa địa chỉ; viết ghi chú.

## Việc 7. Nối API thật

- `listCustomers`: thêm địa chỉ mặc định và ngày sinh cho danh sách.
- `listOrders` lọc theo một khách: đã có tham số `customerId`, dùng luôn.
- Số đếm của bốn tab lấy từ `countCustomers`. **Máy chủ đang chia nhóm khác Nhanh** (`queries/customer/segments.sql`: mỗi khách chỉ thuộc một nhóm; "Mua nhiều" theo tiền đã chi; "Lâu chưa mua" theo ngày của đơn cuối). Phải đổi cho giống Nhanh: lọc theo số lần mua, chu kỳ mua hàng, số ngày chưa mua, một khách vào được nhiều tab. Việc máy chủ, kèm test. Gồm (rà 24/12):
  - **Ngày mua đầu:** Chu kỳ mua hàng cần ngày mua đầu; bảng khách mới có ngày của đơn cuối (`last_order_at`). Thêm cột bằng migration mới; vùng database: test trước, reviewer ĐẠT.
  - **Tab đi cùng ô tìm:** `listCustomers` đang từ chối khi gửi `segment` cùng `q` (400). Phải cho gõ tìm và sửa các ô số ngay trong tab, như việc 1.
  - **Đổi hợp đồng `CustomerCounts`:** đang ghi "mỗi khách thuộc đúng một nhóm, cộng các nhóm bằng total". Đổi thành số đếm riêng từng tab, một khách được đếm ở nhiều tab.
  - **Số lần mua = số đơn Thành công** (`delivered_count`), không phải `order_count` (mọi đơn trừ nháp, đã hủy).
- **Lịch sử mua hàng và các số Tổng tiền, Tổng số hóa đơn** (việc 2): chỉ tính đơn Thành công và đơn trả, như Nhanh. Kiểm máy chủ đang tính trên đơn nào; lệch thì sửa cho khớp. **Thiếu API:** tab cần danh sách theo dòng hàng (ID và ngày, Loại, Sản phẩm, Giá, SL, Chiết khấu, Tổng tiền) của một khách, gồm cả phiếu trả, lọc Thời gian, Loại, Kiểu; `listOrders` và `getCustomerTimeline` chỉ trả theo đơn. Thêm API này, kèm test.
- Dữ liệu khách là dữ liệu riêng tư: không vào log, không vào đường link. Test chạy trên GitHub, hỏi chủ shop trước khi đẩy.

---

## Việc 8 (khóa, để sau). Nhãn khách

**Mở từ đâu:** khối Nhãn trong popup khách; tích nhiều khách → Thao tác → Gắn nhãn, Gỡ nhãn; lọc theo nhãn ở danh sách.

**Hiện gì:** nhãn có tên, màu. Nhãn có thể tự gắn theo điều kiện: số đơn, số đơn đã giao, số đơn hoàn, tổng chi, số ngày chưa mua, tỷ lệ hoàn. Chủ shop muốn tự đặt nhóm VIP, A, B (16/12) thì dùng nhãn này.

**Bấm từng bước:** tạo nhãn → chọn điều kiện (nếu có) → Lưu → máy tự gắn cho khách đủ điều kiện.

**Khóa gì:** không có. **Khi lỗi:** trùng tên → báo dưới ô. Xóa nhãn đang dùng → hỏi lại, nói bao nhiêu khách.

**API và cách kiểm:** `listCustomerTags`, `createCustomerTag`, `updateCustomerTag`, `deleteCustomerTag`, `addCustomerTag`, `removeCustomerTag`, `getCustomerTagRule`, `putCustomerTagRule`: đủ. Kiểm: đổi điều kiện từ 5 triệu xuống 4 triệu.

## Việc 9 (khóa, để sau). Ngưỡng của các tab

**Mở từ đâu:** nút Cài đặt cạnh hàng tab. Nhanh không có nút này (trên Nhanh sửa thẳng các ô số ở hàng lọc của tab, việc 1); máy chủ CRM có sẵn. Khi mở khóa thì ba số dưới đây đổi thành số mặc định của các tab theo Nhanh: 4 lần mua, chu kỳ 60 ngày, 60 ngày chưa mua.

**Hiện gì:** ba số: Mua thường xuyên từ bao nhiêu đơn đã nhận; Mua nhiều từ bao nhiêu tiền; Lâu chưa mua sau bao nhiêu ngày.

**Bấm từng bước:** đổi số → Lưu → các tab đếm lại. **Khóa gì:** không có. **Khi lỗi:** số ngoài khoảng cho phép → đỏ dưới ô.

**API và cách kiểm:** `getCustomerSegmentSettings`, `updateCustomerSegmentSettings`. Kiểm: đổi ngưỡng thì khách chuyển tab đúng.

## Việc 10 (khóa, để sau). Gộp khách trùng

**Mở từ đâu:** popup khách → Thao tác → Gộp khách. Nhanh không có mục này ở menu đã xem; máy chủ CRM có sẵn.

**Hiện gì:** các khách nghi trùng (cùng tên, SĐT gần giống), đặt cạnh nhau: SĐT, địa chỉ, số đơn.

**Bấm từng bước:** chọn khách giữ lại → hỏi lại → đơn, địa chỉ, ghi chú về một khách. Có nút Tách lại.

**Khóa gì:** không có. **Khi lỗi:** hai khách đã cùng nhóm → báo.

**API và cách kiểm:** `listCustomerMergeCandidates`, `mergeCustomer`, `undoCustomerMerge`. Kiểm: gộp rồi tách, gộp ba khách.

## Việc 11. Xóa khách, Đã xóa (làm, chủ shop 24/12)

**Mở từ đâu:** menu dòng → Xóa. **Hiện gì:** hộp hỏi lại; tab Đã xóa (trong hàng tab ở việc 1) có nút Khôi phục.

**Bấm từng bước:** Xóa → khách vào Đã xóa, đơn cũ còn nguyên, SĐT được dùng lại cho khách mới. Khôi phục trong 30 ngày.

**Khóa gì:** xóa nhiều khách một lượt. **Khi lỗi:** SĐT đã thuộc khách mới → báo khi khôi phục.

**API và cách kiểm:** `deleteCustomer`, `restoreCustomer`, `listDeletedCustomers`. Kiểm: xóa khách đang có đơn chưa giao.

## Việc 12 (khóa, để sau). Nhập, xuất Excel

**Mở từ đâu:** Thêm mới → Nhập excel; Thao tác → Xuất dữ liệu.

**Hiện gì:** nhập: tệp mẫu, chọn tệp, kết quả từng dòng. Xuất: chọn bộ lọc, chờ máy làm tệp, tải về.

**Bấm từng bước:** như trên. Tệp xuất có SĐT khách nên chỉ người có quyền xuất, mỗi lần xuất và tải đều ghi nhật ký; tệp tự hết hạn.

**Khóa gì:** không có. **Khi lỗi:** tệp sai → nói dòng nào, vì sao.

**API và cách kiểm:** `getCustomerImportTemplate`, `startCustomerImport`, `getCustomerImport`, `createCustomerExport`, `listCustomerExports`, `getCustomerExportFile`. Kiểm: tệp 5.000 dòng, trùng SĐT.

## Việc 13. Chăm sóc khách hàng

Plan riêng, chủ shop duyệt 28/12/2026: `docs/plan/cham-soc-khach.md`. Tới khi nối API, trên bản thật mục này trên menu và tab Lịch sử chăm sóc trong popup khách vẫn khóa.

## Việc 14 (khóa, để sau). Góp ý từ website

Nhanh không có. Nguồn: khách gửi góp ý trên website, máy chủ CRM đã nhận.

**Mở từ đâu:** menu Khách hàng → Góp ý từ website. **Hiện gì:** chủ đề, mức hài lòng, lời góp ý, tên, liên hệ, mã đơn, trang đang xem, trạng thái (mới, đã xem, đã trả lời), ghi chú nội bộ.

**Bấm từng bước:** mở góp ý → ghi chú → đổi trạng thái. Đổi trạng thái không gửi gì cho khách.

**Khóa gì:** trả lời khách ngay từ màn này. **Khi lỗi:** người khác vừa sửa → tải lại.

**API và cách kiểm:** `listFeedback`, `countFeedback`, `updateFeedback`. Kiểm: góp ý dài, không để lại liên hệ.

## Việc 15 (khóa, để sau). Các màn máy chủ chưa có gì

| Màn, ô | Vì sao khóa |
|---|---|
| Thẻ khách hàng, Điểm, Tiền tích lũy | 0 dòng trên Nhanh, máy chủ chưa có |
| Cấp độ khách hàng (5 cấp trên Nhanh), Nhóm khách hàng (4 nhóm) | Máy chủ chưa có; có thể thay bằng nhãn tự gắn (việc 8). Xem Chưa rõ |
| Loại khách, Giới tính, Khách giới thiệu, Nhân viên bán hàng, thông tin công ty | Máy chủ chưa có |
| Hình thức, Lý do chăm sóc; Bảo hành; Gửi SMS, Email | Máy chủ chưa có |

## Chủ shop chốt giao diện 25/12

| Điểm | Chốt |
|---|---|
| Nút "Thêm mới" trong tab Lịch sử mua (Nhanh có) | Bỏ, đã có nút Tạo đơn ở đầu popup |
| Bấm số ở cột Lần mua | Mở tab Lịch sử mua hàng, như Nhanh |
| Đóng đơn mở từ Lịch sử mua | Về lại khách, đúng tab |
| Lọc Thời gian ở Lịch sử mua | Chỉ mốc sẵn, như màn Đơn hàng |
| Tablet | Ẩn cột Địa chỉ, địa chỉ nằm dưới tên |
| Enter trong form Thêm khách | Không lưu |
| Nhãn "Hay hoàn" | Màu cam |
| Khách còn một SĐT | Không cho xóa số đó |
| Tổng tiền của khách | Gồm phí ship, như Nhanh (chủ shop xem Nhanh 25/12). Lịch sử mua cộng theo món nên không có phí ship, hai số lệch nhau là đúng |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Cấp độ và Nhóm trên Nhanh: shop có đang dùng để giảm giá hay chăm khách không | Khóa. **Chủ shop 23/12:** shop không dùng, khóa lại |
| Tab "Mua nhiều" của Nhanh tính theo tiền hay số lần | **Đã xem Nhanh 24/12:** theo số lần mua (từ 4), không theo tiền. Bản trước ghi "theo tổng tiền" là sai, đã sửa ở việc 1 và việc 7 |
| Bao nhiêu thì vào từng tab trên Nhanh | **Đã xem Nhanh 24/12:** 4 lần mua; chu kỳ mua đến 60 ngày; chưa mua từ 60 ngày. Ghi ở việc 1 |
| "Số lần mua" của Nhanh đếm đơn ở trạng thái nào | **Đã xem Nhanh 24/12:** là số hóa đơn mua hàng của khách, không tính đơn trả. Bấm số ở cột Lần mua thì mở tab Lịch sử mua hàng; một khách có Lần mua 5 thì có đúng 5 hóa đơn loại Mua hàng (mới đối một khách). CRM đếm đơn Thành công, cùng cách với Tổng số hóa đơn ở việc 2 |
