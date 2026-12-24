# Plan phần Tiền COD (Đối soát)

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/doi-soat.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** hãng trả tiền thì biết trả đúng đơn nào, thiếu bao nhiêu, và đơn nào giao xong mà chưa trả.

**Phạm vi:** chủ shop chốt 20/12 là đối soát COD **để sau**. Vì vậy **mọi việc dưới đây đang khóa**, chỉ viết sẵn. Menu vẫn hiện, có ổ khóa.

**Cần nhớ khi khóa:** bán thật qua SPX mà chưa mở phần này thì phải đối chiếu tiền bằng tay với tệp của SPX.

## Tiến độ

- [ ] 1. Menu: hiện các mục, khóa hết

**Để sau, đang khóa:**

- [ ] 2. Đơn tự kết nối: danh sách đối soát, nhập tệp
- [ ] 3. Xem, khớp và chốt một lần đối soát
- [ ] 4. Lệch đối soát
- [ ] 5. Chưa chuyển tiền
- [ ] 6. Tiền phải hoàn khách
- 7. Các tab không áp dụng cho CRM: **bỏ** (chủ shop 23/12)

## Việc 1. Menu

**Mở từ đâu:** mục "Tiền COD" trên menu trái như đang có (chủ shop 23/12: khóa lại đã, chưa dời chỗ; bản 20/12 định gộp vào Báo cáo → Đối soát). **Hiện gì:** Đối soát, Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn khách: chữ mờ, có ổ khóa.
**Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm; đường dẫn cũ không mở ra màn làm dở. **API và cách kiểm:** không cần.

## Việc 2 (khóa, để sau). Danh sách đối soát, nhập tệp

**Mở từ đâu:** Đối soát → tab Đơn tự kết nối.

**Hiện gì:** lọc ID, ID đơn hàng, Mã vận đơn, Hãng vận chuyển, Ngày tạo. Cột ID, Ngày thanh toán, Số đơn hàng, Phí vận chuyển, Hãng vận chuyển, Số tiền, Ghi chú (khóa), Người tạo, Trạng thái (CRM thêm, để biết đã chốt chưa). Nút Thêm mới, Xuất dữ liệu (khóa).

**Bấm từng bước:** Thêm mới → chọn Hãng vận chuyển, File Excel → Import → máy đọc và tự khớp mã vận đơn → mở việc 3. Import chưa ghi tiền gì cả.

**Khóa gì:** Ngày đối soát, Ghi chú trong form (máy chủ chưa có chỗ lưu).

**Khi lỗi:** tệp đã nhập rồi → chỉ tới lần nhập trước. Tệp sai → nói dòng nào, cột nào.

**API và cách kiểm:** `importCodStatement`, `listCodStatements`, `countCodStatements`. **CRM chưa đọc được tệp đối soát gốc của SPX,** chỉ đọc được tệp theo mẫu riêng của CRM. Cần một tệp SPX thật để làm. Kiểm: tệp 500 dòng, tệp trùng, tệp sai cột.

## Việc 3 (khóa, để sau). Xem, khớp và chốt

**Mở từ đâu:** bấm một dòng ở việc 2.

**Hiện gì:** tổng theo nhóm: Khớp, Lệch tiền, Ngoài hệ thống, Trùng, Chỉ có phí. Bảng: Mã vận đơn, Đơn hàng, Tiền phải thu, Tiền hãng trả, Lệch, Phí, Thực nhận.

**Bấm từng bước:** xem các dòng lệch → **Chốt** → hỏi lại, ghi rõ tổng tiền → tiền được ghi vào từng đơn. Chốt rồi không sửa; sai thì lập điều chỉnh (việc 4).

**Khóa gì:** không có. **Khi lỗi:** có người vừa nhập thêm làm số đổi → bắt xem lại trước khi chốt.

**API và cách kiểm:** `getCodStatement`, `confirmCodStatement`. Kiểm: đủ 5 nhóm, chốt hai lần, đơn giao một phần.

## Việc 4 (khóa, để sau). Lệch đối soát

**Mở từ đâu:** Đối soát → Lệch đối soát. Nhanh không có màn riêng; máy chủ CRM có sẵn.

**Hiện gì:** ba loại: dòng lệch tiền, tiền còn thiếu chưa về, tiền đã về rồi đơn mới hoàn. Cột Đơn, Mã vận đơn, Hãng, Phải thu, Đã trả, Lệch. Kèm kết quả máy tự đối chiếu mỗi đêm.

**Bấm từng bước:** mở dòng → chọn cách điều chỉnh → xem trước số sẽ đổi → Ghi điều chỉnh. Dòng cũ còn nguyên.

**Khóa gì:** không có. **Khi lỗi:** số đổi sau khi xem trước → xem trước lại.

**API và cách kiểm:** `listCodDiscrepancies`, `previewCodAdjustment`, `createCodAdjustment`, `listReconcileFindings`. Kiểm: thiếu 1.000đ, thừa tiền, hoàn sau khi đã trả tiền.

## Việc 5 (khóa, để sau). Chưa chuyển tiền

**Mở từ đâu:** Đối soát → Chưa chuyển tiền. **Hiện gì:** đơn giao xong quá hạn mà hãng chưa trả; tổng tiền hãng đang giữ; Đơn, Mã vận đơn, Ngày giao, Tiền, Quá mấy ngày.

**Bấm từng bước:** chỉ xem, bấm đơn mở chi tiết. Số ngày quá hạn đặt ở Cài đặt. **Khóa gì:** nhắn hãng. **Khi lỗi:** như quy ước chung.

**API và cách kiểm:** `listCodOverdue`. Kiểm: đúng ngày hạn, quá 30 ngày.

## Việc 6 (khóa, để sau). Tiền phải hoàn khách

**Mở từ đâu:** Đối soát → Tiền phải hoàn khách. Hoàn tiền ở từng phiếu trả đã làm trong Đơn hàng, việc 7; đây là danh sách gom chung.

**Hiện gì:** Đơn, Lý do (hủy đơn đã cọc, khách trả hàng, giao một phần), Phải hoàn, Đã hoàn, Trạng thái.

**Bấm từng bước:** Ghi đã hoàn (tiền mặt, chuyển khoản) hoặc Bỏ, kèm lý do. CRM chỉ ghi sổ, **không tự chuyển tiền.**

**Khóa gì:** không có. **Khi lỗi:** hoàn quá số còn phải trả → chặn.

**API và cách kiểm:** `listRefundObligations`, `countRefundObligations`, `payRefundObligation`, `waiveRefundObligation`. Kiểm: hoàn hai lần, hoàn một phần.

## Việc 7 (bỏ, chủ shop 23/12). Các tab không áp dụng cho CRM

Đơn gửi qua Nhanh, Đã thanh toán, Đơn hàng đã thanh toán, Nợ cước: dành cho đơn gửi bằng tài khoản của Nhanh. Sàn TMĐT: shop chưa có gian hàng. CRM gửi thẳng SPX nên không bao giờ có số ở đây. **Chủ shop 23/12: bỏ, không hiện.**

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Đối soát đặt ở đâu: Nhanh để trong Đơn hàng, bản 20/12 gộp vào Báo cáo, menu hiện là mục riêng "Tiền COD" | **Chủ shop 23/12:** khóa lại đã, chưa quyết chỗ đặt; để mục có khóa như đang có. Nhắc lại tối 23/12: mọi thứ liên quan Tiền COD, ở module nào cũng khóa hết |
| Tệp đối soát của SPX có những cột nào | Cần một tệp thật, đã xóa tên và SĐT khách |
| Bỏ hẳn 5 tab ở việc 7 hay vẫn hiện khóa | **Chủ shop 23/12:** bỏ, không hiện |
