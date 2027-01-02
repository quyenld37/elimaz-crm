# Plan module Kho hàng

**02/01/2027:** chủ shop bỏ một số dòng khóa trên menu; danh sách ở `tong.md`, mục "Bỏ khỏi menu". Chỗ nào dưới đây còn ghi khóa thì theo đó.

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/kho-hang.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** hàng về thì nhập, hàng hỏng, mất hay dùng nội bộ thì xuất; lúc nào cũng tra được phiếu nào làm tồn tăng hay giảm.

**Phạm vi luồng chính** (chủ shop chốt 20/12): danh sách phiếu xuất nhập kho, Nhập kho, Xuất kho, xem một phiếu. Phần còn lại vẫn hiện, có ổ khóa.

**Chủ shop 23/12 (tối):** rà cách Kho chạy trên Nhanh, làm giống; chức năng chính thì làm, chức năng phụ, ít dùng thì khóa. Kết quả rà ở `docs/luong-nhanh/kho-hang.md`, mục "Cách Kho chạy trên Nhanh". Theo số shop dùng thật trong 90 ngày, luồng chính có thêm **Kiểm kho** (việc 8) và **Tồn đầu trong form sản phẩm** (`san-pham.md`, việc 2). Chủ shop nhắc thêm: **toàn bộ nghiệp vụ của các chức năng làm phải giống Nhanh**, CRM chỉ khác ở UI/UX (đẹp, gọn, mượt, trực quan). Các chỗ plan này còn khác nghiệp vụ Nhanh gom ở mục "Chưa rõ" cuối tệp.

**Thứ tự:** làm ngay sau Sản phẩm, trước Khách hàng. Phiếu kho phải chọn sản phẩm đã có; chưa có Kho thì chưa thử được một đơn từ đầu tới cuối.

**Cách làm:** dựng màn mới ở `console/src/screens/inventory/`, dùng lại bảng, popup của màn Đơn hàng và luật đã có (`documentRules.ts`, `stockRules.ts`).

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Danh sách phiếu xuất nhập kho
- [x] 2. Nhập kho
- [x] 3. Xuất kho
- [x] 4. Xem một phiếu
- [x] 4b. Sửa phiếu, Xóa phiếu lập tay (chủ shop 24/12: làm giống Nhanh)
- [x] 8. Kiểm kho theo sản phẩm, Bù trừ (chủ shop 23/12: chức năng chính)
- [x] 9. Tab Sản phẩm xuất nhập kho (chủ shop 23/12 đêm: mở khóa, nhân viên kho có dùng)
- [x] 5. Menu Kho hàng, các mục phụ khóa
- [x] 6. Tự kiểm trọn luồng → chủ shop chốt giao diện

Phần B:

- [x] 7. Nối API thật

**Để sau, đang khóa:**

- [ ] 10. In phiếu, Nhập từ Excel
- [ ] 11. Hàng lỗi
- [ ] 12. Tồn đầu kỳ (**mở trước ngày bắt đầu dùng CRM thật**; không chuyển dữ liệu Nhanh sang nên tồn phải đếm và nhập lại)
- 13. Hàng hoàn của đơn cũ: **bỏ** (chủ shop 28/12: CRM chạy độc lập, không liên quan dữ liệu Nhanh)
- [ ] 14. Hàng giữ quá lâu
- [ ] 15. Các màn máy chủ chưa có gì

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Tab Phiếu xuất nhập kho, bộ lọc, chi tiết phiếu | Làm | Việc 1, 4 |
| Nhập kho, Xuất kho | Làm | Việc 2, 3 |
| Tab Sản phẩm xuất nhập kho | Làm | Việc 9 (chủ shop 23/12 đêm: nhân viên kho có dùng để tra) |
| Sửa phiếu, Xóa phiếu | Làm | Chủ shop 24/12: làm giống Nhanh. Chỉ phiếu nhập, xuất lập tay; phiếu do đơn sinh ra thì Nhanh cũng không có Sửa phiếu. Việc 4b. Máy chủ chưa có: việc 7 |
| In phiếu, In mã vạch, In IMEI, Excel Bartender, Nhập excel, Xuất dữ liệu, Gắn nhãn, Gỡ nhãn, Upload ảnh | Khóa | |
| Kiểm kho | Làm | Việc 8. Trên Nhanh shop có 131 phiếu, đều kiểm theo sản phẩm; 90 ngày có 87 phiếu bù trừ |
| Hàng lỗi | Khóa | Việc 11 |
| Chuyển kho, Phiếu nháp, Hạn mức tồn kho, Vị trí sản phẩm, Dự báo nhập hàng, Tồn tổng công ty, Lịch sử sửa xóa | Khóa | Việc 15 |

Không mục nào bị bỏ.

---

## Việc 1. Danh sách phiếu xuất nhập kho

**Mở từ đâu:** menu trái "Kho hàng" → Xuất nhập kho.

**Hiện gì:**
- Tiêu đề, nút **Thêm mới ▾**: Nhập kho, Xuất kho, Nhập excel (khóa).
- Tab: Phiếu xuất nhập kho; Sản phẩm xuất nhập kho (việc 9).
- Bộ lọc: Kho hàng, ID, Loại (Nhập, Xuất), Kiểu, Ngày; nút Cột, Thao tác ▾.
- Bảng: ID và ngày giờ, Kho hàng, Loại và kiểu, SP, SL, Tiền hàng (Nhanh gọi "Tổng tiền thanh toán"; đổi tên 31/12 theo chủ shop, vì số này chưa trừ phí trả hàng), Chiết khấu, Người tạo, Khách hàng, Đính kèm (khóa), Ghi chú, menu.
- **Nhập và Xuất phân biệt bằng chữ, biểu tượng mũi tên và dấu:** nhập +48, xuất −2.
- Kiểu dùng chữ của Nhanh, chỉ hiện kiểu CRM có: Giao hàng (đơn gửi đi), Nhà cung cấp, Bù trừ kiểm kho, Khác. Các kiểu còn lại nằm trong ô lọc, có ổ khóa.
- Phiếu do đơn hàng sinh ra: chỉ xem, có link mở đơn.
- Chân bảng, phân trang, bảng vừa màn hình như màn Đơn hàng. Điện thoại: mỗi phiếu một thẻ.

**Bấm từng bước:** chọn lọc → bảng đổi ngay. Bấm một dòng → xem phiếu (việc 4).

**Khóa gì:** theo bảng trên.

**Khi lỗi:** như quy ước chung. Nhân viên chỉ thấy phiếu của kho mình có quyền.

**API và cách kiểm:** `listStockDocuments`, `listWarehouses`. Thiếu: xem việc 7. Kiểm: phiếu 1 món, 60 món, ghi chú dài, phiếu của đơn hàng, 0 phiếu, hơn 1 trang.

## Việc 2. Nhập kho

**Mở từ đâu:** Thêm mới → Nhập kho; link ở form sản phẩm. Popup lớn trên danh sách.

**Hiện gì,** theo thứ tự của Nhanh:
- **Đầu form:** Kho hàng* (chọn sẵn nếu chỉ có một kho), Loại nhập hàng* (Nhà cung cấp, Khác; cả hai chọn được, Khác chọn sẵn), Nhà cung cấp (khóa), Nhãn (khóa). Đã xem form của Nhanh đêm 23/12: loại "Nhà cung cấp" không bắt chọn nhà cung cấp (shop tắt cài đặt bắt buộc), và phiếu Tồn đầu từ form sản phẩm cũng mang loại này; bản trước khóa loại này là chưa đúng.
- **Sản phẩm:** ô Tìm sản phẩm nhận tên, mã, và máy quét mã vạch. Bảng: ảnh, Sản phẩm (tên, màu, size, mã), Số tồn, Giá, SL, Thành tiền, nút xóa dòng. Chọn một sản phẩm nhiều size thì mở lưới màu × size để gõ số lượng một lượt. **Sản phẩm Ngừng bán không tìm được ở ô này, như Nhanh** (thử 24/12 đêm: đổi sản phẩm sang Mới thì tìm được); gõ đúng mã của sản phẩm Ngừng bán thì báo một câu "Sản phẩm đang Ngừng bán, đổi trạng thái ở Sản phẩm để nhập kho".
- **Bên phải:** Tổng số lượng, Tổng tiền hàng, Ghi chú. Khóa: Chiết khấu, Số hóa đơn VAT, Ngày xuất hóa đơn, VAT, Tiền mặt, Chuyển khoản.
- **Chân:** Hủy, Lưu; Lưu và in (khóa).

**Bấm từng bước:**
1. Tìm hoặc quét sản phẩm → thêm dòng; quét lại cùng mã thì SL tăng 1.
2. Gõ SL và giá nhập. Giá điền sẵn: Giá nhập hay Giá vốn của sản phẩm thì chưa chốt (bản chép Nhanh không ghi), xem mục Rà 24/12 ở cuối tệp.
3. Lưu → **tồn tăng ngay**, như Nhanh → popup báo xong: Xem chi tiết phiếu, Tiếp tục thêm.

**Lưu rồi vẫn sửa, xóa được như Nhanh** (chủ shop 24/12), với phiếu lập tay: xem việc 4b.

**Khóa gì:** đã ghi ở từng khối; thêm: từ file Excel; công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này" (khóa cho tới khi việc giá vốn tự tính của máy chủ xong, rồi mở; việc 7); chiết khấu dòng, cột Thanh toán; Lô, Đơn giá sau chiết khấu, Đơn vị tính, VAT, Khối lượng, Ghi chú từng dòng.

**Khi lỗi:** SL trống, bằng 0 hay số lẻ → đỏ ở dòng đó. Quét mã không có → tiếng báo và một câu. Mất mạng lúc Lưu → bấm Lưu lại, không sinh hai phiếu. Đóng khi chưa lưu → hỏi "Bỏ thay đổi?".

**API và cách kiểm:** máy chủ chia ba bước: tạo phiếu (`createStockDocument`), ghi các dòng (`replaceStockDocumentLines`), vào tồn (`postStockDocument`). Màn gộp thành một nút Lưu. Dừng giữa chừng thì phiếu còn dở, chưa đụng tồn; bấm Lưu lại thì đi tiếp đúng phiếu đó, bỏ thì gọi
`cancelStockDocument`. Kiểm: 1 món, 60 món, quét liên tục 20 lần, dừng ở từng bước trong ba bước.

## Việc 3. Xuất kho

**Mở từ đâu:** Thêm mới → Xuất kho.

**Hiện gì:** như Nhập kho, khác:
- Loại trả hàng*: Nhà cung cấp, Khác; cả hai chọn được, Khác chọn sẵn. Ô Nhà cung cấp: khóa.
- **Lý do xuất:** Nhanh không có ô này, phiếu xuất chỉ có Ghi chú. Theo lời chủ shop tối 23/12 (nghiệp vụ giống Nhanh): không bắt buộc, không thêm dữ liệu mới. Ba lý do chốt 20/12 (Hỏng, Mất, Dùng nội bộ) giữ làm nút bấm nhanh điền sẵn vào ô Ghi chú.
- Cột **Có thể bán** cạnh SL để biết xuất được bao nhiêu. SL lỗi, Tìm IMEI: khóa.

**Bấm từng bước:** chọn lý do → thêm sản phẩm, SL → Lưu → **tồn giảm ngay**.

**Khóa gì:** như việc 2.

**Khi lỗi:** xuất quá số có thể bán → chỉ rõ dòng nào, còn bao nhiêu; **cả phiếu không vào tồn**, sửa rồi Lưu lại. Hàng đang giữ cho đơn khách thì không xuất được.

**API và cách kiểm:** như việc 2, loại `export`. Kiểm: xuất đúng số còn, xuất quá 1 cái, vừa có đơn giữ hàng lúc đang lập phiếu, hai người cùng xuất món cuối.

## Việc 4. Xem một phiếu

**Mở từ đâu:** bấm một dòng ở danh sách.

**Hiện gì:** đầu popup: ID, loại, kho, người tạo, ngày giờ. Bảng: #, Ảnh, Sản phẩm, Mã, SL, Giá, Tổng. Dưới: tổng SL, tổng tiền, ghi chú. Phiếu xuất theo đơn và phiếu hãng đảo Thành công thêm (chủ shop 02/01/2027, theo phiếu giao hàng của Nhanh): cột Chiết khấu, Giá là giá trước khi giảm, chân phiếu có Tiền theo giá gốc, Chiết khấu, Lợi nhuận kèm %. Lợi nhuận = tổng tiền trừ Giá vốn lúc giao, chỉ người xem được giá vốn thấy, trống khi có mã chưa có Giá vốn lúc giao. Người tạo của phiếu xuất theo đơn là người phụ trách đơn, không có thì người lên đơn, đơn web để trống. Ghi chú thêm ghi chú nội bộ của đơn, chỉ người xem được đơn thấy. Phiếu xuất không ghi giá thì cột Giá để "—".

**Bấm từng bước:** bấm sản phẩm → mở chi tiết sản phẩm. Phiếu của đơn hàng → chỉ xem, có link mở đơn. Phiếu lập tay → có Sửa phiếu, Xóa phiếu (việc 4b).

**Khóa gì:** In phiếu, Xuất dữ liệu; Nhãn; Ảnh, Upload; cột VAT, Đơn vị tính, Ghi chú dòng.

**Khi lỗi:** như quy ước chung.

**API và cách kiểm:** `getStockDocument`; thêm tên, ảnh sản phẩm vào dòng (việc 7). Kiểm: 60 dòng, thiếu giá, phiếu dở dang.

## Việc 4b. Sửa phiếu, Xóa phiếu lập tay (làm, chủ shop 24/12)

Làm giống Nhanh. Chỉ phiếu nhập, xuất nhân viên lập tay; phiếu do đơn hàng sinh ra thì Nhanh cũng không có Sửa phiếu. Nhanh có hai cài đặt "số ngày được sửa phiếu XNK", "số ngày được xóa phiếu XNK" (đã mở xem 24/12, không lưu): shop để trống cả hai, tức không giới hạn ngày. CRM: không giới hạn ngày; hai ô cài đặt hiện khóa.

**Mở từ đâu:** menu dòng ở danh sách phiếu (việc 1); nút Sửa phiếu, Xóa phiếu trong chi tiết phiếu (việc 4).

**Hiện gì:** Sửa phiếu mở đúng form Nhập kho hoặc Xuất kho (việc 2, 3), điền sẵn kho, loại, các dòng, ghi chú của phiếu. Xóa phiếu mở hộp hỏi lại: ID phiếu, loại, kho, tổng SL.

**Bấm từng bước:**
1. Sửa phiếu → đổi SL, giá, thêm bớt dòng, ghi chú → Lưu → tồn tính lại theo phiếu mới, có ghi log ai sửa, sửa gì.
2. Xóa phiếu → hỏi lại → Xóa → tồn trả về như chưa có phiếu, có ghi log. Xóa phiếu nhập thì Giá vốn tính lại (việc 7).

**Khóa gì:** Sửa, Xóa ở phiếu do đơn hàng sinh ra: không hiện. Hai ô cài đặt số ngày: khóa. Chừng nào máy chủ chưa làm xong (việc 7) thì hai nút hiện khóa. Phiếu Tồn đầu sinh từ form sản phẩm và phiếu Bù trừ kiểm kho có sửa, xóa được không: chờ quyết (mục Rà 24/12 ở cuối tệp).

**Khi lỗi:** người khác vừa sửa phiếu → báo và cho tải lại, không đè. Mất mạng lúc Lưu → bấm Lưu lại, không ghi hai lần. Phiếu xuất sau khi sửa vượt số có thể bán → chỉ rõ dòng nào, còn bao nhiêu, cả phiếu không ghi (như việc 3). Sửa hay xóa phiếu nhập mà làm tồn âm vì hàng đã bán: chờ quyết (mục Rà 24/12 ở cuối tệp).

**API và cách kiểm:** máy chủ chưa có. Hiện chỉ có `cancelStockDocument` cho phiếu nháp và `replaceStockDocumentLines` cho phiếu nháp; phiếu đã ghi sổ không sửa, không xóa được. Việc máy chủ ở việc 7 (vùng kho và tiền: test trước, reviewer ĐẠT). Kiểm: sửa SL lên, sửa SL xuống, xóa phiếu nhập, xóa phiếu xuất, hai người cùng sửa một phiếu, phiếu của đơn hàng không có hai nút.

## Việc 5. Menu Kho hàng, các mục phụ khóa

**Mở từ đâu:** menu trái, mở mục Kho hàng.

**Hiện gì:** Xuất nhập kho, Kiểm kho (bấm được); rồi Chuyển kho, Phiếu nháp, Hạn mức tồn kho, Vị trí sản phẩm, Dự báo nhập hàng, Tồn tổng công ty, Hàng lỗi, Lịch sử sửa xóa, Tồn đầu kỳ, Hàng hoàn của đơn cũ, Hàng giữ quá lâu: chữ mờ, có ổ khóa. Gõ thẳng đường dẫn cũ không mở ra màn làm dở.

**Bấm từng bước, khóa gì, khi lỗi:** không có gì thêm. **API và cách kiểm:** không cần API; xem trên máy tính và điện thoại.

## Việc 6. Tự kiểm trọn luồng

Bằng dữ liệu giả, ở 1512, 768 và 375:
1. Nhập 3 màu × 4 size → tồn ở Sản phẩm tăng đúng → lên đơn bán 1 cái → có thể bán giảm.
2. Xuất 2 cái hỏng → tồn giảm; xuất quá số còn → bị chặn, tồn giữ nguyên.
3. Tìm lại hai phiếu theo ngày, theo loại, mở xem.

## Việc 7. Nối API thật

**Thêm 24/12:** phiếu nhập kho ghi sổ xong thì máy chủ tính lại Giá vốn của từng sản phẩm trong phiếu theo công thức bình quân của Nhanh (`san-pham.md`, việc 6); phiếu xuất không đổi Giá vốn; xóa phiếu nhập thì tính lại. Ô tìm sản phẩm của phiếu nhập không trả sản phẩm Ngừng bán. Vùng kho và tiền: test trước, reviewer ĐẠT. Máy chủ chưa có gì cho việc này (rà 24/12); cần migration tách Giá nhập và Giá vốn. **Chờ quyết** bốn ca của công thức (tồn bằng 0 hoặc âm lúc nhập; theo kho hay cả shop; sửa phiếu nhập; dòng nhập không giá): xem mục Rà 24/12 ở cuối tệp của `san-pham.md`; chưa quyết thì không code phần tính.

- **Công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này":** khóa cho tới khi việc giá vốn tự tính ở trên xong, rồi mở. Tắt thì Giá nhập của sản phẩm giữ nguyên; bật thì Giá nhập của sản phẩm đổi theo giá của phiếu. Giá vốn vẫn do máy chủ tính, không phụ thuộc công tắc.
- **Loại nhập hàng, Loại trả hàng, Kiểu của phiếu** (việc 1, 2, 3): máy chủ chưa có chỗ lưu (phiếu chỉ có loại nhập, xuất và nhà cung cấp, không có "Nhà cung cấp" hay "Khác"). Thêm trường hay khóa ô: **chờ quyết** (mục Rà 24/12 ở cuối tệp).

- **Phiếu do đơn hàng sinh ra:** `listStockDocuments` chỉ có phiếu nhân viên lập. Hàng gửi theo đơn nằm ở sổ kho khác. Cần một API gộp cả hai, có kiểu và link đơn. Phiếu bù trừ kiểm kho cũng vậy.
- **Lọc theo ID, theo khoảng ngày:** chưa có. Kèm số loại sản phẩm (SP) và tổng số phiếu để hiện "1 - 50 / tổng số".
- **Dòng phiếu:** thêm tên, màu, size, ảnh (hiện chỉ có mã nội bộ, SL, giá).
- **Danh sách từng lần nhập, xuất của từng sản phẩm** (việc 9): chưa có API; `getInventoryMovements` chỉ có số cộng theo kỳ. Cần trả từng dòng kèm loại, kiểu, số lượng, giá, ghi chú, người tạo, và phiếu hoặc đơn gốc; lọc theo kho, sản phẩm, ngày, loại, kiểu.
- **Sửa phiếu, Xóa phiếu đã ghi sổ** (phiếu lập tay, việc 4b): tồn tính lại theo phiếu mới, ghi log ai sửa, sửa gì; không giới hạn số ngày (shop để trống hai ô cài đặt trên Nhanh; hai ô này ở CRM khóa). Ba ca **chờ quyết** (mục Rà 24/12 ở cuối tệp): sửa, xóa phiếu nhập làm tồn âm; phiếu Tồn đầu sinh từ form sản phẩm; phiếu Bù trừ kiểm kho.
- **Kiểm kho: cho nhiều phiếu mở cùng một kho** như Nhanh; hiện chỉ một.
- Tồn là vùng rủi ro: viết test trước, agent `reviewer` ĐẠT rồi mới commit. Test chạy trên GitHub, hỏi chủ shop trước khi đẩy.

---

## Việc 8. Kiểm kho (làm, chủ shop 23/12)

**Mở từ đâu:** menu Kho hàng → Kiểm kho.

**Hiện gì:** tab Kiểm kho, Sản phẩm kiểm kho (khóa). Danh sách: ID và ngày, Kho, Người tạo, SP đã đếm, Lệch, Trạng thái. Màn đếm: ô quét; tab Tất cả, Khớp, Thừa, Thiếu, Thừa thiếu; cột Sản phẩm, Tồn kho, Đang giao, Trong kho, Tạm giữ, Thực tế, Lệch; tổng thực tế, thừa, thiếu; khối Kiểm gần đây.

**Bấm từng bước:**
1. Thêm mới → chọn kho → mở phiếu. **Một kho có nhiều phiếu kiểm đang mở cùng lúc được, như Nhanh** (chủ shop 24/12; trên Nhanh có phiếu để đó chưa bù trừ mà vẫn lập được phiếu mới). Máy chủ CRM đang chỉ cho một phiếu mở mỗi kho: sửa ở việc 7; chừng nào chưa sửa thì màn dẫn tới phiếu đang mở.
2. Quét từng món (mỗi lần quét cộng 1) hoặc gõ số.
3. **Bù trừ kiểm kho** → hỏi lại, ghi rõ thừa bao nhiêu, thiếu bao nhiêu → tồn đổi theo số đếm, **chỉ với các sản phẩm đã thêm vào phiếu** (đúng kiểu "Theo sản phẩm" mà shop dùng cho cả 131 phiếu trên Nhanh; lời giải thích của Nhanh: "chỉ giới hạn bù trừ các sản phẩm được thêm vào phiếu kiểm kho"). Sản phẩm không có trong phiếu giữ nguyên tồn; đã đọc mã máy chủ 24/12: `ApplyStocktake` chỉ cộng phần chênh của các dòng có trong phiên, không đụng sản phẩm khác, đúng như vậy. Không quay lại được.
4. Hoặc Hủy phiếu → tồn không đổi.

**Khóa gì:** Loại theo danh mục, lọc Phiếu bù trừ và Ngày bù trừ, Tìm sản phẩm thiếu, Giá trị lệch, Gộp phiếu, In, Xuất Excel, Báo cáo, Xóa.

**Khi lỗi:** kho đang có phiếu mở → chừng nào máy chủ còn giới hạn một phiếu mỗi kho thì mở phiếu đó; sửa xong (việc 7) thì lập phiếu mới bình thường như Nhanh. Đếm thiếu so với hàng đang giữ cho khách → sau khi bù trừ hiện danh sách đơn bị thiếu hàng để xử lý.

**API và cách kiểm:** `startStocktake`, `incrementStocktakeLine`, `recordStocktakeCount`, `applyStocktake`, `cancelStocktake`, `listStocktakes`, `getStocktake`, `createStocktakeCountImport`: đủ. Kiểm: hai người cùng quét, có đơn mới trong lúc đếm, đếm 200 mã, mất mạng giữa chừng.

## Việc 9. Tab Sản phẩm xuất nhập kho (làm, chủ shop 23/12 đêm)

Chủ shop 23/12 (tối) hỏi tính năng này có dùng nhiều không. Đã mở màn trên Nhanh: lọc Kho hàng, ID, Ngày, Loại, Kiểu, Sản phẩm; cột ID và ngày, Kho hàng kèm chữ Xuất [G] hoặc Nhập [N], Sản phẩm, SL (xuất chữ đỏ, nhập chữ xanh), Giá, chiết khấu, Tổng tiền, ghi chú; mỗi sản phẩm của mỗi phiếu một dòng; 10 ngày có 1.873 dòng. Có ba đường vào: tab thứ hai của Xuất nhập kho, biểu tượng ở từng dòng của danh sách sản phẩm, tab XNK trong chi tiết sản phẩm. **Chủ shop xác nhận đêm 23/12: nhân viên kho có mở màn này để tra, mở khóa.** Làm đủ ba đường vào như Nhanh: tab thứ hai của Xuất nhập kho; biểu tượng ở từng dòng của danh sách sản phẩm, mở ra đã lọc sẵn sản phẩm đó; tab XNK trong chi tiết sản phẩm (`san-pham.md`, việc 3). Mỗi dòng có link mở phiếu hoặc đơn sinh ra nó.

**Mở từ đâu:** tab thứ hai ở việc 1; từ một dòng của danh sách Sản phẩm, mở ra đã lọc sẵn sản phẩm đó (bấm Mã sản phẩm hay biểu tượng trên dòng: hai bản ghi về Nhanh đang lệch nhau, xem mục Rà 24/12 ở cuối tệp của `san-pham.md`); tab XNK trong chi tiết sản phẩm.

**Hiện gì:** mỗi dòng một lần nhập hay xuất của một sản phẩm: ID và ngày, Kho, Mã, Sản phẩm, SL, Giá (trước khi giảm), Chiết khấu, Tổng tiền, Ghi chú, Người tạo, Khách. Các cột Lô, Đơn vị tính, Giá vốn, Số hóa đơn VAT: khóa.

**Bấm từng bước:** lọc sản phẩm, ngày → bấm ID mở phiếu hoặc đơn. Chỉ xem.

**Khóa gì:** đã ghi trên. **Khi lỗi:** như quy ước chung.

**API và cách kiểm:** chưa có API từng lần xuất nhập; `getInventoryMovements` chỉ có số cộng theo kỳ. Kiểm: một sản phẩm có 200 lần xuất nhập.

## Việc 10 (khóa, để sau). In phiếu, Nhập từ Excel

**Mở từ đâu:** menu dòng, chi tiết phiếu, Lưu và in; Thêm mới → Nhập excel.

**Hiện gì:** bản in phiếu nhập, phiếu xuất theo mẫu của Nhanh (thuộc nhóm Mẫu in, plan Cài đặt). Nhập Excel: chọn tệp → xem trước → tạo phiếu.

**Bấm từng bước:** In → xem trước → In. **Khóa gì:** In IMEI, Bartender. **Khi lỗi:** tệp sai cột → nói thiếu cột nào.

**API và cách kiểm:** chưa có API nhập phiếu từ Excel. Chưa xem mẫu phiếu kho trên Nhanh. Kiểm: in thử giấy A4.

## Việc 11 (khóa, để sau). Hàng lỗi

**Mở từ đâu:** menu Kho hàng → Hàng lỗi.

**Hiện gì:** Kho, Mã, Tên, Số tồn, Số lỗi, Giá nhập, Giá bán, Ghi chú; ID và NCC khóa.

**Bấm từng bước:** Chuyển hàng sang lỗi → không bán được nữa. Lập phiếu xuất → hàng lỗi rời kho.

**Khóa gì:** Lập phiếu nháp. **Khi lỗi:** chuyển quá số có thể bán → chặn, nói còn bao nhiêu.

**API và cách kiểm:** `createStockDocument` loại `damage`, `damage_export`; `listBalances` có số lỗi. Kiểm: chuyển lỗi rồi xuất, hàng hoàn bị hỏng.

## Việc 12 (khóa, để sau). Tồn đầu kỳ

Nhanh không có màn này; máy chủ CRM làm sẵn cho ngày bắt đầu dùng CRM thật. Chủ shop 23/12: không chuyển toàn bộ dữ liệu Nhanh sang, nên tồn lúc bắt đầu phải đếm và nhập ở đây.

**Mở từ đâu:** menu Kho hàng → Tồn đầu kỳ.

**Hiện gì:** kho, số dòng phải đếm, đã đếm, còn bao nhiêu; danh sách màu, size với ô số lượng; ô quét mã.

**Bấm từng bước:**
1. Chọn kho → mở phiên. Chỉ mở được khi kho chưa có phiếu nào và tồn bằng 0.
2. Đếm, quét hoặc gõ hết mọi màu, size; không có hàng thì gõ 0.
3. Chốt → tồn bằng số đếm. **Chỉ làm được một lần cho mỗi kho.**
4. Kiểm lại → máy so số đếm với tồn.

**Khóa gì:** không có.

**Khi lỗi:** còn dòng chưa đếm → "Còn N dòng chưa đếm", không cho chốt. Kho đã có phiếu hoặc đã có phiên khác → nói rõ, không mở.

**API và cách kiểm:** `createOpeningStocktake`, `getOpeningStocktake`, `recordStocktakeCount`, `incrementStocktakeLine`, `postOpeningStocktake`, `checkOpeningStocktake`: đủ. Kiểm: còn 1 dòng chưa đếm, chốt hai lần.

## Việc 13 (bỏ). Hàng hoàn của đơn cũ

**Chủ shop 28/12: không làm,** vì CRM chạy độc lập với Nhanh. Mục khóa trên menu gỡ khi sửa màn Kho lần tới. Phần dưới giữ để tra cứu.

Nhanh không có màn này. Dùng khi hàng của đơn tạo bên Nhanh hoàn về sau ngày chuyển.

**Mở từ đâu:** menu Kho hàng → Hàng hoàn của đơn cũ.

**Hiện gì:** danh sách theo ngày: mã đơn cũ, kho, số món, người nhận, lúc nào. Form: Kho, Mã đơn cũ hoặc mã vận đơn*, sản phẩm, SL, đánh dấu món hỏng, Ghi chú.

**Bấm từng bước:** Thêm mới → nhập mã → thêm sản phẩm → Lưu → món tốt vào tồn bán được, món hỏng vào hàng lỗi.

**Khóa gì:** không có.

**Khi lỗi:** mã này đã nhập rồi → mở phiếu đã có, không cộng tồn hai lần.

**API và cách kiểm:** `createLegacyReturn`, `listLegacyReturns`, `getLegacyReturn`: đủ. Kiểm: trùng mã khác chữ hoa thường, vừa tốt vừa hỏng.

## Việc 14 (khóa, để sau). Hàng giữ quá lâu

Nhanh không có màn này; máy chủ CRM có sẵn.

**Mở từ đâu:** menu Kho hàng → Hàng giữ quá lâu. **Hiện gì:** đơn đang giữ hàng hoặc hàng đang đi đường quá số ngày đặt ở Cài đặt: sản phẩm, SL, đơn, đã giữ mấy ngày.

**Bấm từng bước:** chỉ xem; bấm đơn → mở đơn để xử lý. Máy không tự nhả hàng. **Khóa gì:** không có. **Khi lỗi:** như quy ước chung.

**API và cách kiểm:** `listAgedReservations`. Kiểm: đơn nháp cũ, hàng đang hoàn chưa về.

## Việc 15 (khóa, để sau). Các màn máy chủ chưa có gì

Cột, bộ lọc, nút đã chép ở `docs/luong-nhanh/kho-hang.md`.

| Màn | Vì sao khóa |
|---|---|
| Chuyển kho, Phiếu nháp, Hạn mức tồn kho, Vị trí sản phẩm, Tồn tổng công ty | 0 dòng trên Nhanh, máy chủ chưa có |
| Dự báo nhập hàng | Máy chủ chưa có |
| Lịch sử sửa xóa | Khóa cho tới khi làm xong Sửa phiếu, Xóa phiếu (việc 4b, 7); khi đó có log để hiện |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Nhanh cho Sửa, Xóa phiếu đã lưu; máy chủ CRM không cho, để giữ dấu vết tồn | **Chủ shop 24/12: làm giống Nhanh.** Cho sửa, xóa phiếu lập tay, có log; màn ở việc 4b, việc máy chủ ở việc 7 |
| Nhập hàng với giá mới: Nhanh có công tắc cập nhật giá nhập; máy chủ CRM chưa tự đổi giá vốn sau khi nhập | **Chủ shop 24/12: làm giống Nhanh.** Máy chủ tự tính Giá vốn sau mỗi phiếu nhập (công thức ở `san-pham.md`, việc 6; việc máy chủ ở việc 7 của tệp này). Công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này" khóa cho tới khi việc đó xong, rồi mở: tắt thì Giá nhập của sản phẩm giữ nguyên, bật thì Giá nhập đổi theo giá của phiếu (hành vi ghi ở việc 7) |
| Cài đặt Nhanh của shop có đang cho xuất, bán âm kho không | Đã xem 23/12: Nhanh của shop **tắt** "Chặn bán âm" khi lập đơn (có mẫu đang Có thể bán −3); phiếu xuất tay thì không được vượt tồn. CRM đang chặn cả hai. **Chủ shop 23/12 (tối): cho bán âm.** Việc máy chủ ghi ở `don-hang.md`, việc 9. Phiếu xuất kho tay vẫn không được vượt tồn, như Nhanh |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Sửa, xóa phiếu nhập làm tồn âm:** chặn, chỉ rõ dòng nào, thiếu bao nhiêu (kỹ thuật: cùng cách với phiếu xuất vượt số có thể bán ở việc 3).
- **Phiếu Tồn đầu sinh từ form sản phẩm:** sửa, xóa được như phiếu nhập lập tay (kỹ thuật: cùng là phiếu nhập).
- **Phiếu Bù trừ kiểm kho:** không sửa, không xóa (plan việc 8: bù trừ không quay lại được).
- **Loại nhập hàng, Loại trả hàng, Kiểu của phiếu:** thêm trường vào phiếu bằng migration mới, làm ở việc 7 (kỹ thuật: cột và ô lọc Kiểu của Nhanh cần nó).
- **Giá điền sẵn ở phiếu nhập:** Giá nhập của sản phẩm (Nhanh: `docs/luong-nhanh/san-pham.md`, lượt thử giá vốn).
- **Giá vốn bình quân, bốn ca; đường mở lịch sử nhập xuất:** xem mục cùng tên ở `san-pham.md`.

**Còn chờ chủ shop:** không.
