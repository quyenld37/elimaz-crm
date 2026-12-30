# Đối soát: màn của CRM Nhanh

Chụp từ Nhanh ngày 23/12/2026 (chỉ xem). Trên Nhanh, Đối soát nằm trong menu Đơn hàng.

- **Tab:** Đơn tự kết nối, Đơn gửi qua Nhanh, Sàn TMĐT, Đã thanh toán, Đơn hàng đã thanh toán, Nợ cước.
- **Đơn tự kết nối** (tài khoản hãng của shop, đúng cách CRM mới đang dùng): lọc ID, ID đơn hàng, Mã vận đơn, Hãng vận chuyển, Ngày tạo. Cột ID, Ngày thanh toán, Số đơn hàng, Phí vận chuyển, Hãng vận chuyển, Số tiền, Ghi chú, Người tạo. Thêm mới, Xuất dữ liệu.
  - Form Thêm mới: Ngày đối soát, File Excel, Hãng vận chuyển, Ghi chú, nút Import.
- **Đơn gửi qua Nhanh, Đã thanh toán:** ID, Ngày thanh toán, Tài khoản nhận tiền, Ngân hàng, Tổng đơn, Số tiền, Hoàn cước, Số tiền thanh toán, Xác nhận nhận tiền.
- **Đơn hàng đã thanh toán (0 dòng):** Đơn hàng, Kho hàng, Hãng vận chuyển, Ngày tạo, Ngày thanh toán, ID thanh toán, Trạng thái, Tổng thu, Phí VC, các loại phí của hãng, Tiền thanh toán.
- **Nợ cước (0 dòng):** ID, Ngày tạo, Số lượng đơn, Tổng tiền, Thanh toán nợ cước.

## Xem lại 30/12/2026 (chỉ xem, không lưu)

- **Menu:** Đơn hàng → Đối soát COD có hai mục con: Đơn gửi qua Nhanh, Đơn tự kết nối.
- **Màn Đơn tự kết nối** (tên trang "Đối soát tự vận chuyển") có ba tab: POS: Đơn tự kết nối, POS: Đơn gửi qua Nhanh,
  Sàn TMĐT. Bộ lọc, cột, nút đúng như đã chép 23/12. Bảng có dòng **Tổng** ở cuối.
- **0 dòng:** shop chưa từng nhập lần đối soát nào ở đây. Nghĩa là hiện shop không đối soát đơn tự kết nối trên Nhanh.
- **Form Thêm mới** (trang riêng "Thêm đối soát tự vận chuyển"):
  - Dòng đầu: "Tải file mẫu Nhanh.vn_Import_Order_Payment.xlsx". **Nhanh nhập theo tệp mẫu của Nhanh, không đọc tệp
    gốc của hãng.** Chưa tải tệp mẫu nên chưa biết các cột.
  - Ngày đối soát, File Excel (Chọn tệp), Hãng vận chuyển, Ghi chú, nút Import.
  - Ô Hãng vận chuyển thấy 6 dòng: Viettel Post, Giaohangnhanh, Giao hàng tiết kiệm, Tự Vận Chuyển, Ahamove, Việt Nam
    Post. Không thấy SPX.

## Nội dung module của CRM (bước 1)

Soạn 30/12/2026. Trạng thái: **chủ shop đã chốt 30/12/2026** ("Chốt, viết plan"). Chủ shop 30/12 hỏi "làm giống Nhanh được không": được. Plan đã
duyệt 24/12 ở `docs/plan/tien-cod.md`, đang khóa; bản này ghi lại có gì, làm ngay gì, khóa gì để mở khóa.

### Sửa một điều đã báo sai

Ngày 30/12 đã báo chủ shop "cần một tệp đối soát SPX thật". **Không cần.** Lý do:

- SPX không có API hay tệp đối soát (`docs/carriers/spx.md`). SPX đối soát thứ 2, thứ 4, thứ 6; shop xem ở mục "Báo cáo
  dòng tiền" trên trang SPX.
- Nhanh cũng không đọc tệp của hãng, mà bắt điền tệp mẫu của Nhanh.
- CRM đã có tệp mẫu riêng, tên `elimaz_v1`, dùng cho mọi hãng: cột `ma_van_don`, `tien_cod`, `phi_van_chuyen`,
  `thuc_nhan` bắt buộc; `phi_khac`, `ngay_chuyen` tùy chọn. Nhận `.xlsx` và `.csv`, tối đa 10 MiB.

Vậy cách làm giống hệt Nhanh: kế toán chép số từ trang SPX vào tệp mẫu rồi nhập.

### CRM đang có gì

- **Máy chủ đã có đủ, có test:** nhập tệp, tự khớp theo mã vận đơn, xem và chốt một lần đối soát, lệch đối soát và
  điều chỉnh, đơn giao xong mà hãng chưa trả tiền, tiền phải hoàn khách, máy tự đối chiếu mỗi đêm. API: `importCodStatement`,
  `listCodStatements`, `countCodStatements`, `getCodStatement`, `confirmCodStatement`, `listCodDiscrepancies`,
  `previewCodAdjustment`, `createCodAdjustment`, `listCodOverdue`, `listReconcileFindings`, `listRefundObligations`,
  `countRefundObligations`, `payRefundObligation`, `waiveRefundObligation`.
- **Quyền đã có:** `cash.cod.read` (xem: chủ shop, kế toán, giám đốc); `cash.statements.import` (nhập tệp),
  `cash.statements.confirm` (chốt), `cash.adjust` (điều chỉnh): hiện chỉ chủ shop.
- **Màn hình chưa có:** bốn đường dẫn cũ `/cod/...` đang dẫn về Danh sách đơn; menu hiện dòng có ổ khóa.
- **Máy chủ còn thiếu:** chỗ lưu Ngày đối soát và Ghi chú của một lần nhập; tải tệp mẫu từ màn; xuất dữ liệu danh sách.

### So từng mục với nguồn

| Mục | Nguồn | Đề xuất |
|---|---|---|
| Danh sách lần đối soát: lọc ID, ID đơn hàng, Mã vận đơn, Hãng vận chuyển, Ngày tạo | Nhanh | **Làm** |
| Cột ID, Ngày thanh toán, Số đơn hàng, Phí vận chuyển, Hãng vận chuyển, Số tiền, Ghi chú, Người tạo; dòng Tổng | Nhanh | **Làm** |
| Cột Trạng thái (Đang đọc, Chờ chốt, Đã chốt, Lỗi tệp) | CRM thêm, vì CRM có bước chốt | **Làm** |
| Thêm mới: Hãng vận chuyển, File Excel, Import | Nhanh | **Làm** |
| Thêm mới: Ngày đối soát, Ghi chú | Nhanh | **Làm**, máy chủ bổ sung chỗ lưu |
| Tải tệp mẫu ngay trên form | Nhanh | **Làm**, tệp mẫu `elimaz_v1` |
| Ô Hãng vận chuyển | Nhanh có 6 hãng | **Làm**, chỉ hiện hãng shop đang nối (hiện là SPX) |
| Xuất dữ liệu | Nhanh | **Khóa** |
| Xem một lần đối soát: nhóm Khớp, Lệch tiền, Ngoài hệ thống, Trùng, Chỉ có phí; nút Chốt | CRM, Nhanh không có | **Làm** (câu 2) |
| Lệch đối soát, ghi điều chỉnh | CRM, Nhanh không có | **Làm** (câu 2) |
| Chưa chuyển tiền: đơn giao xong quá hạn mà hãng chưa trả | CRM, Nhanh không có | **Làm** (câu 2) |
| Tiền phải hoàn khách | CRM, Nhanh không có | **Làm** (câu 2) |
| Đổi số ngày quá hạn ở Cài đặt | CRM | **Khóa**, dùng số mặc định |
| Nhắn hãng đòi tiền từ màn Chưa chuyển tiền | Đề xuất cũ trong plan | **Khóa** |
| Tab POS: Đơn gửi qua Nhanh, Sàn TMĐT, Đã thanh toán, Đơn hàng đã thanh toán, Nợ cước | Nhanh | **Bỏ** (chủ shop 23/12) |
| Đọc thẳng tệp hay API đối soát của SPX | SPX chưa cung cấp | **Khóa**, có tài liệu thì mở việc riêng |

### Luồng

1. SPX trả tiền (thứ 2, 4, 6) → kế toán mở "Báo cáo dòng tiền" trên trang SPX, chép vào tệp mẫu.
2. Đối soát → Thêm mới → chọn hãng, ngày, tệp → Import. Lúc này chưa ghi tiền gì.
3. Máy khớp từng dòng theo mã vận đơn, chia 5 nhóm. Kế toán xem các dòng lệch.
4. Bấm Chốt → hỏi lại kèm tổng tiền → tiền được ghi vào từng đơn. Chốt rồi không sửa; sai thì ghi điều chỉnh.
5. Dòng lệch nằm ở Lệch đối soát cho tới khi xử lý. Đơn giao xong quá hạn chưa có tiền nằm ở Chưa chuyển tiền.

### Câu đã chốt

**Chủ shop chốt 30/12: câu 1, 2, 3 theo đề xuất.** Câu 4 là câu hỏi, chưa có trả lời; plan dùng tệp mẫu.

1. **Đặt ở đâu trên menu.** Đề xuất: Đơn hàng → Đối soát COD, đúng chỗ của Nhanh; gỡ mục "Tiền COD" đang khóa.
   Cách khác: giữ mục riêng "Tiền COD".
2. **Làm luôn bốn màn Nhanh không có** (xem và chốt, Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn khách). Đề xuất:
   làm, vì máy chủ đã có sẵn và đây là phần cho biết tiền thiếu ở đâu.
   Được: thấy ngay đơn lệch, đơn chưa có tiền. Mất: menu nhiều hơn Nhanh bốn mục. Tốn: chủ yếu màn hình.
   Cách khác: chỉ làm danh sách và nhập tệp như Nhanh, bốn màn kia vẫn khóa; khi đó nhập tệp xong không chốt được.
3. **Ai được nhập tệp, chốt, điều chỉnh.** Đang có: chủ shop, kế toán, giám đốc được xem; chỉ chủ shop được nhập tệp,
   chốt và điều chỉnh. Đề xuất: cho kế toán nhập tệp và chốt; điều chỉnh vẫn chỉ chủ shop. Vai khác không thấy mục
   Đối soát.
4. **Trang "Báo cáo dòng tiền" của SPX có nút xuất Excel không.** Nếu có, chủ shop gửi một tệp (xóa tên và SĐT khách),
   CRM đọc thẳng tệp đó, kế toán khỏi chép tay. Không có thì giữ tệp mẫu.

### Phụ thuộc và thứ tự

- Làm được ngay. Plan bản 2: `docs/plan/tien-cod.md`.
- Máy chủ chỉ thêm ba việc nhỏ: lưu Ngày đối soát và Ghi chú, tải tệp mẫu, (khóa) xuất dữ liệu. Vùng tiền: có test, qua
  `reviewer`.
