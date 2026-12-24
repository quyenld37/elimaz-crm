# Phân quyền: cách CRM Nhanh làm

Đọc từ Nhanh ngày 23/12/2026 bằng tài khoản chủ shop (chỉ xem, không tích ô, không lưu). Không ghi tên, SĐT, email
nhân viên. Mọi dòng dưới đây là thứ đọc được trên màn; chỗ chưa xem ghi ở mục cuối, không suy đoán.

Nơi xem: Cài đặt → Nhân viên, 6 tab: Nhân viên, Phòng ban, Phân quyền, Phân quyền nhóm, Phân quyền xem dữ liệu, Log profile.

## 1. Bốn lớp quyền

| Lớp | Tab | Cách hoạt động trên màn |
|---|---|---|
| Nhóm quyền của nhân viên | Nhân viên | Mỗi nhân viên có cột "Nhóm quyền" và cột "Kho hàng". Form thêm cho chọn nhóm, cửa hàng, phòng ban |
| Chức năng của từng nhóm | Phân quyền nhóm | Bảng tích ô: dòng là chức năng, cột là nhóm. Ghi chú trên màn: "Hệ thống sẽ lưu phân quyền ngay khi bạn tích chọn các ô bên dưới". Có nút "Khởi tạo phân quyền mặc định" |
| Quyền riêng một người | Phân quyền | Chọn một nhân viên, có ô "So sánh với" nhóm quyền hoặc nhân viên khác. Bảng 3 cột: Chức năng, cột của nhóm (dấu ✓ là nhóm có), cột "Phân quyền" có ô tích từng dòng và nút Lưu. Người chưa chỉnh riêng hiện câu: "Nhân viên này hiện chưa được phân quyền và đang sử dụng các quyền mặc định của nhóm nhân viên" |
| Giới hạn xem dữ liệu | Phân quyền xem dữ liệu | 18 công tắc (mục 4), vài công tắc có "Cài đặt nâng cao" bật riêng cho từng nhóm |

## 2. Nhóm quyền

- Bảng Phân quyền nhóm có 14 cột: Nhập liệu, Kiểm soát viên, Đối soát viên, Kế toán, Cửa hàng trưởng, Nhân viên thu ngân,
  Trưởng nhóm CSKH, Chăm sóc khách hàng, Nhân viên thu mua, Nhân viên bán hàng, Thủ kho, Nhân viên kho, Giám đốc, Nhà cung cấp.
- Ô chọn nhóm ở form Thêm nhân viên có 15 mục: 14 nhóm trên và "Nhân viên vận chuyển" (nhóm này không có cột trong bảng).
- Shop có 26 tài khoản, 12 đang dùng, 14 đã khóa. Đang dùng: Trưởng nhóm CSKH 5, Giám đốc 5, Kiểm soát viên 2.
  Đã khóa: Trưởng nhóm CSKH 6, Thủ kho 3, Giám đốc 2, Kiểm soát viên 1, Cửa hàng trưởng 1, Kế toán 1.
- Số chức năng đang tích của từng nhóm (trên 438): Kiểm soát viên 260, Trưởng nhóm CSKH 189, Giám đốc 175, Thủ kho 103,
  Chăm sóc khách hàng 64, Cửa hàng trưởng 61, Đối soát viên 40, Kế toán 29, Nhân viên kho 29, Nhân viên thu mua 21,
  Nhân viên thu ngân 15, Nhân viên bán hàng 3, Nhập liệu 1, Nhà cung cấp 1.
- 103 chức năng không nhóm nào được tích (ví dụ: cả module Đồng bộ sàn trừ Facebook, Hóa đơn điện tử, "Phân quyền nhân viên",
  "Cho phép sửa giá sản phẩm khi tạo đơn hàng", "Hiển thị số điện thoại khách hàng"). Tài khoản chủ shop thuộc nhóm
  Giám đốc vẫn mở được trang Phân quyền nhóm dù dòng "Phân quyền nhân viên" không tích cho nhóm nào.

## 3. Form Thêm nhân viên

- **Tạo mới tài khoản:** Phân quyền*, Cửa hàng, Phòng ban, Tên đăng nhập*, Mật khẩu*, Tên đầy đủ*, nút Lưu. Ghi chú trên form:
  nhân viên tự vào "Sửa thông tin tài khoản" để đổi mật khẩu, thêm email, SĐT; khuyến cáo bật đăng nhập 2 lớp (OTP).
- **Gắn tài khoản nhân viên đã có sẵn trên hệ thống:** Tài khoản, Phân quyền, nút Lưu.
- Menu Thêm mới còn có "Nhập từ excel".

## 4. Phân quyền xem dữ liệu (18 công tắc, ngày đọc đều đang tắt)

- Danh sách khách hàng: chỉ thấy khách gắn cho mình phụ trách.
- Danh sách khách hàng: chỉ thấy khách có "cửa hàng mua cuối cùng" là cửa hàng mình quản lý.
- Danh sách phiếu XNK nháp: chỉ thấy yêu cầu xuất nhập kho do mình tạo.
- Danh sách phiếu XNK: chỉ thấy phiếu do mình tạo.
- Báo cáo doanh thu theo nhân viên: cho xem doanh thu của nhân viên khác.
- Báo cáo doanh thu theo cửa hàng: cho xem doanh số mọi cửa hàng.
- Báo cáo đơn hàng theo kênh bán: cho xem doanh số mọi nhân viên, không giới hạn theo đơn mình tạo.
- Hóa đơn bán sỉ: chỉ thấy hóa đơn do mình tạo.
- Hóa đơn bán sỉ: nhân viên bán hàng chỉ thấy hóa đơn gắn cho mình.
- Hóa đơn bán lẻ: chỉ thấy hóa đơn do mình tạo.
- Hóa đơn bán lẻ: nhân viên bán hàng chỉ thấy hóa đơn gắn cho mình.
- Danh sách đơn hàng: chỉ thấy đơn do mình tạo.
- Danh sách đơn hàng: nhân viên bán hàng chỉ thấy đơn gắn cho mình.
- Chi tiết đơn hàng: cho xem chi tiết đơn của người khác khi đang giới hạn danh sách theo người tạo.
- Công nợ khách hàng: chỉ thấy công nợ của khách gắn cho mình.
- Danh sách sản phẩm trên các sàn: nhân viên bán hàng chỉ thấy sản phẩm gắn cho mình.
- Cài đặt xem tồn kho: chỉ xem tồn của kho mình quản lý.
- Giới hạn giờ xem báo cáo của thu ngân: chỉ xem báo cáo bán lẻ trong khung giờ nhất định.

## 5. Tài khoản thiếu quyền thấy gì (thử thật 23/12/2026)

Tài khoản thử thuộc nhóm Thủ kho, cửa hàng Elimaz, tạo riêng để xem (tên có chữ [TEST]). So với tài khoản chủ shop trên
cùng màn, cùng lúc. Chỉ mở menu và mở trang, không bấm việc nào làm đổi dữ liệu.

**Kết luận đọc được trên màn: Nhanh ẩn, không làm mờ.** Không thấy nút hay mục menu nào ở trạng thái mờ/khóa ở cả hai tài khoản.

| Chỗ | Tài khoản chủ | Tài khoản Thủ kho |
|---|---|---|
| Thanh menu trên | 10 mục: Tổng quan, Sản phẩm, Kho hàng, Kênh bán, Đơn hàng, Khách hàng, Báo cáo, Website, Khuyến mại, Cài đặt | 8 mục: mất hẳn Khuyến mại và Cài đặt |
| Mục con trong menu | 198 đường dẫn | 52 đường dẫn; 146 mục con còn lại không hiện (ví dụ trong Đơn hàng mất Đóng gói, Đơn trùng, Khiếu nại, Chờ gửi vận chuyển, Đối soát, Lịch sử sửa xóa) |
| Tổng quan | Có số | Bảng doanh thu để trống ô số |
| Danh sách đơn: dải kênh sàn (Đơn ngoại sàn, Shopee, Tiktok, Lazada, Tiki) | Có | Không có |
| Danh sách đơn: SĐT khách | Hiện đủ | Che còn 4 số cuối (`******1234`) |
| Mũi tên cạnh nút Thêm mới | Nhập từ file; Nhập trạng thái từ file | Vẫn còn mũi tên, bấm ra **hộp rỗng** |
| Nút bút (sửa hàng loạt) | 5 mục | 4 mục: mất "Cập nhật nhân viên đóng gói" |
| Nút Thao tác | 11 mục: Đổi trạng thái, Đổi kho hàng, Gộp các đơn đã chọn, Tách đơn Mega Live, Xuất dữ liệu, Gửi đơn sang hãng vận chuyển, Thêm đơn vào biên bản bàn giao, Xóa, Thêm đối soát đơn tự vận chuyển, Tạo hóa đơn điện tử nháp, Phát hành hóa đơn điện tử | 2 mục: Tách đơn Mega Live, Thêm đơn vào biên bản bàn giao (đường kẻ ngăn nhóm vẫn còn) |
| Nút In đơn | 4 mục: In phiếu gửi A4/A5, In 4 phiếu 1 trang A4, In phiếu K80, In nhãn | Vẫn còn nút, bấm ra **hộp rỗng** |
| Menu trạng thái của đơn "Đã xác nhận" chưa gửi | Xác nhận đơn hàng, Gửi sang hãng vận chuyển, Tạo hóa đơn bán lẻ, Tạo hóa đơn bán sỉ, Sửa, Xóa, Tạo phiếu trả hàng, Copy đơn hàng, Tạo link thanh toán, 2 mục hóa đơn điện tử | Sửa, Tạo phiếu trả hàng, Tạo link thanh toán |
| Menu trạng thái của đơn "Đang chuyển" | Tạo phiếu trả hàng, Báo hãng vận chuyển hủy đơn, Copy đơn hàng, Tạo link thanh toán, 2 mục hóa đơn điện tử | Tạo phiếu trả hàng, Báo hãng vận chuyển hủy đơn, Tạo link thanh toán |
| Hộp chi tiết đơn | Mở được | Mở được; SĐT che; In đơn rỗng; Thao tác còn: Báo hãng vận chuyển hủy đơn, Gửi lại Email đơn hàng, Trả lại (Đơn hàng), Gửi trạng thái cho Open API |
| Gõ thẳng đường dẫn không có quyền (Nhân viên, Phân quyền nhóm, Phân quyền xem dữ liệu) | Mở được | Trang trắng ngoài phần quản trị: "Bạn không có quyền truy cập trang này" và link "Trở về trang chủ" |

Khớp với bảng mục 7: Thủ kho được tích Danh sách đơn, Thêm đơn, Sửa đơn nên còn nút Thêm mới và mục Sửa; không được tích Xác nhận,
Gửi hãng, Copy, Xóa, In nhãn, Xuất excel, Gộp, Đổi trạng thái, Import nên các mục đó mất.

Ba chỗ **không khớp** với bảng, ghi lại nguyên trạng, chưa rõ lý do:

- Hộp chi tiết đơn vẫn mở dù dòng "Thông tin chi tiết đơn hàng" không tích cho Thủ kho.
- "Báo hãng vận chuyển hủy đơn" vẫn hiện dù dòng "Hủy đơn hàng đã gửi HVC" không tích cho Thủ kho. Chưa bấm thử (bấm có thể hủy vận đơn thật), nên chưa biết máy chủ có chặn không.
- Tài khoản chủ (nhóm Giám đốc) thấy cả những mục mà cột Giám đốc không tích (Xác nhận đơn hàng, hóa đơn điện tử, cả menu Cài đặt): tài khoản chủ không bị bảng này giới hạn.

### Quyền riêng từng người thay hẳn quyền nhóm (thử 23/12/2026)

Ở tab Phân quyền, chọn tài khoản thử (nhóm Thủ kho, 103 chức năng), tích riêng đúng một dòng "In nhãn đơn hàng" (dòng nhóm
Thủ kho không có) rồi Lưu. Nhanh báo "Lưu cài đặt thành công", câu "đang sử dụng các quyền mặc định của nhóm" biến mất và
hiện nút "Khởi tạo phân quyền mặc định".

Đăng nhập lại bằng tài khoản thử:

- Thanh menu chỉ còn **Tổng quan** (trước đó 8 mục). Khối "Đơn mới" trên Tổng quan cũng mất.
- Mở Danh sách đơn hàng (trước đó vào được): "Bạn không có quyền truy cập trang này".

Vậy đã có quyền riêng thì **chỉ còn đúng các ô đã tích cho người đó**, quyền của nhóm không còn tác dụng. Không cộng dồn.
Tài khoản thử đang để ở trạng thái này (chỉ một quyền In nhãn đơn hàng).

### "Cài đặt nâng cao" của công tắc xem dữ liệu (mở xem, không đổi)

4 công tắc có nút này: Hóa đơn bán sỉ (do mình tạo), Hóa đơn bán lẻ (do mình tạo), Danh sách đơn hàng (do mình tạo), Cài đặt xem
tồn kho. Mở của "Danh sách đơn hàng" thấy:

- Ô "Mặc định ngày xem (trừ giám đốc)": nhập số ngày.
- 15 nhóm, mỗi nhóm một công tắc và một ô số ngày: Thủ kho, Nhân viên kho, Kiểm soát viên, Đối soát viên, Kế toán, Cửa hàng trưởng,
  Nhân viên thu ngân, Nhân viên thu mua, Nhân viên vận chuyển, Nhân viên bán hàng, Trưởng nhóm CSKH, Chăm sóc khách hàng,
  Nhà cung cấp, Thành viên bình thường, Nhập liệu website. Ngày đọc đều tắt, ô ngày trống.
- Ghi chú trên màn: chọn nhóm quyền cần giới hạn (và số ngày cho phép xem nếu có) rồi bấm Lưu.

### Bật thử công tắc xem dữ liệu bằng tài khoản [TEST] (24/12/2026, đã trả về như cũ)

Chủ shop cho phép. Tài khoản Giám đốc bật công tắc; tài khoản [TEST] đăng nhập ở một profile trình duyệt khác để đọc màn. Trong lúc
thử, tài khoản [TEST] được cấp tạm quyền riêng: bộ ô của nhóm Thủ kho, thêm "Thông tin chi tiết đơn hàng", "Danh sách khách hàng" và
báo cáo "Theo kênh bán". Dữ liệu test: một sản phẩm, một đơn do chính tài khoản [TEST] tạo.

**Cách công tắc lưu:**

- 18 công tắc chính: bấm là lưu ngay, hiện "Lưu cài đặt thành công". Nhanh không hỏi lại.
- Công tắc theo nhóm trong "Cài đặt nâng cao": bật nhóm rồi bấm Lưu mới lưu.
- Có hiệu lực ngay ở lần tải trang kế tiếp của nhân viên, không cần đăng nhập lại.

**"Danh sách đơn hàng: chỉ thấy đơn do nhân viên đó tạo"** (thử bằng Cài đặt nâng cao, chỉ bật nhóm Thủ kho, công tắc chính vẫn tắt):

- Bật riêng một nhóm trong Cài đặt nâng cao là đủ để giới hạn nhóm đó, không cần bật công tắc chính.
- Tài khoản [TEST] chưa tạo đơn nào: danh sách trống, các tab (Xác nhận, In & đóng gói, Đang chuyển, Cần xử lý) không còn số đếm.
- Sau khi tài khoản [TEST] tự tạo một đơn: danh sách còn đúng đơn đó, chân bảng "1 - 1 / 1", tab Xác nhận đếm 1. Số đếm trên tab lọc theo cùng luật.
- Mở chi tiết đơn của người khác bằng đường dẫn: "Bạn không có quyền truy cập trang này".
- Chưa thử: bật công tắc chính (áp cho mọi nhóm, sẽ đổi danh sách đơn của nhân viên thật) và ô số ngày.

**"Chi tiết đơn hàng: cho xem chi tiết đơn do nhân viên khác tạo"** (bật trong lúc nhóm Thủ kho đang bị giới hạn như trên):

- Tài khoản [TEST] mở được chi tiết đơn của người khác bằng đường dẫn, đủ các tab theo quyền của nó.
- Danh sách đơn vẫn chỉ có đơn của chính nó. Công tắc này chỉ mở trang chi tiết, không mở danh sách.

**"Danh sách đơn hàng: nhân viên bán hàng chỉ thấy đơn được gắn cho nhân viên đó":**

- Tài khoản [TEST] ở nhóm Thủ kho: bật công tắc không đổi gì, vẫn thấy toàn bộ đơn.
- Đổi tài khoản [TEST] sang nhóm "Nhân viên bán hàng" rồi bật: danh sách trống, kể cả đơn do chính nó tạo nhưng ô "Nhân viên bán hàng" của đơn để trống. Mở chi tiết đơn của người khác: "Bạn không có quyền truy cập trang này".
- Tài khoản Giám đốc điền tài khoản [TEST] vào ô "Nhân viên bán hàng" của đơn test: tài khoản [TEST] thấy đúng một đơn đó.
- Vậy công tắc này chỉ áp cho tài khoản thuộc nhóm "Nhân viên bán hàng", và lọc theo ô "Nhân viên bán hàng" (NVBH) của đơn, không theo người tạo.

**"Danh sách khách hàng: chỉ thấy khách gắn cho nhân viên đó phụ trách"** (công tắc cả shop, bật khoảng một phút):

- Tài khoản [TEST] (không phụ trách khách nào): danh sách khách trống. Tắt công tắc thì thấy lại toàn bộ.
- Chú thích cạnh công tắc trên Nhanh: muốn một nhóm hay một người vẫn xem hết thì phân thêm quyền "Xem toàn bộ khách hàng"; và khi bật, lúc nhân viên bán hàng gõ gợi ý thông tin khách, hệ thống chỉ hiện khách khi đã gõ từ 8 số điện thoại trở lên.
- Chưa thử: gắn một khách cho tài khoản [TEST] rồi xem khách đó có hiện không.

**"Báo cáo đơn hàng theo kênh bán: cho xem doanh số toàn bộ nhân viên":**

- Khi nhóm Thủ kho đang bị giới hạn "đơn do mình tạo" (qua Cài đặt nâng cao) và công tắc này tắt, báo cáo Theo kênh bán của tài khoản [TEST] vẫn là số của cả shop, y như lúc chưa giới hạn.
- Bật công tắc: không đổi gì (cùng tổng số đơn, cùng số dòng, cùng bộ lọc).
- Vậy trong cách thử này **không thấy công tắc có tác dụng**. Có thể nó chỉ có tác dụng khi bật công tắc chính "đơn do mình tạo"; chưa thử vì công tắc chính đổi danh sách đơn của nhân viên thật.

**Thấy thêm trong lúc thử:**

- Đổi nhóm quyền của một tài khoản thì quyền riêng của tài khoản đó bị xóa hết; tab Phân quyền hiện lại câu "đang sử dụng các quyền mặc định của nhóm nhân viên".
- Mũi tên đỏ cạnh tên nhóm ở tab Phân quyền: bấm thì cột "Phân quyền" được tích sẵn đúng các ô của nhóm. Chưa bấm Lưu thì chưa lưu gì.
- Dòng quyền để vào Danh sách đơn hàng tên là "Danh sách đơn đặt hàng".

**Trả về như cũ, đã kiểm:** tải lại trang Phân quyền xem dữ liệu, cả 18 công tắc chính và mọi công tắc nhóm đều tắt. Tài khoản [TEST] về
nhóm Thủ kho, quyền riêng chỉ còn "In nhãn đơn hàng" như trước lúc thử. Sản phẩm test, đơn test và khách test đã xóa; tìm lại không còn.

### 18 dòng chưa rõ của bảng khớp, đã rà (24/12/2026)

Cách rà: đọc đường dẫn gắn trên từng dòng ở tab Phân quyền nhóm, tìm chỗ dùng trong mã giao diện của Nhanh, mở trang tương ứng bằng tài
khoản chủ; hai dòng Tổng quan và dòng SĐT thử thật bằng tài khoản [TEST].

| Dòng | Đường dẫn | Thấy gì |
|---|---|---|
| Chia sản phẩm theo thuộc tính | `/product/item/createattrchild` | Nút "Chia thuộc tính" ở màn Sản phẩm |
| Hiển thị số điện thoại khách hàng trang danh sách phiếu XNK | `/inventory/bill/viewcustomer` | **Thử thật:** không tích thì cả 50 phiếu trên trang che SĐT, tích vào thì hiện đủ cả 50 |
| Sửa nhập/xuất kho | `/inventory/imex/editsupplier` | Sửa phiếu nhà cung cấp. "Sửa hóa đơn XNK" (`/inventory/bill/edit`) là phiếu loại khác |
| Hóa đơn trả hàng | `/pos/bill/returns` | Trang báo 404. Danh sách Trả hàng đang dùng là `/pos/return/index` |
| Nhập kho đơn hàng, Xuất kho đơn hàng | `/order/depot/import`, `/order/depot/export` | Gác nút "Tạo phiếu nhập kho", "Tạo phiếu xuất kho" của đơn. Hai nút chỉ hiện khi bật cài đặt "Tạo phiếu xuất kho thủ công cho đơn hàng"; shop đang tắt, nên không bật thử (cài đặt áp cả shop) |
| Suggest | `/customer/code/suggest` | Không thấy trong mã giao diện đã đọc |
| Addcode | `/customer/code/addcode` | Form thêm mã thẻ khách hàng |
| Đổi trạng thái, Xóa quy định khuyến mại | `/promotion/rule/changestatus`, `/promotion/rule/delete` | Quy định của chiết khấu. Ngừng, xóa coupon gọi đường dẫn của "Cài đặt Coupon" |
| Tổng quan (doanh thu), Tổng quan (đơn hàng) | `/report/revenue/dashboard`, `/report/order/dashboard` | Trang báo 404. **Thử thật:** tích cả hai, thêm cả "Báo cáo doanh thu", bảng doanh thu ở màn Tổng quan của [TEST] vẫn trống số |
| Tồn kho | `/report/inventory/index` | Báo cáo Xuất nhập tồn theo sản phẩm |
| Product, Sản phẩm | `/report/product/index` | Báo cáo Bán chạy nhất |
| /store/setting/updatedepotorder | như tên | Lưu thứ tự kho |
| Load | `/store/category/load` | Tải danh sách danh mục |
| Download, Upload (Media) | `/media/manage/download`, `/media/manage/upload` | Không thấy trong mã giao diện đã đọc |

Thấy thêm: "Chi tiết phiếu XNK" (`/inventory/bill/viewbill`) được gọi khi in phiếu kho; "Chi tiết hóa đơn xuất nhập kho" là trang chi tiết.
Chưa biết dòng nào làm bảng doanh thu ở Tổng quan có số. Đã trả tài khoản [TEST] về một quyền riêng "In nhãn đơn hàng", tải lại trang để
kiểm. Không tạo đơn, phiếu hay khách nào.

## 6. Chưa xem, chưa biết (không suy đoán)

- Mới thử một nhóm (Thủ kho) và chủ yếu ở màn Đơn hàng. Các nhóm khác, các module khác chưa thử.
- Bấm một việc không có quyền thì máy chủ trả gì: chưa thử, vì chỉ xem.
- Nút "Khởi tạo phân quyền mặc định" ở tab Phân quyền của một người: chưa bấm, chưa biết nó chỉ đặt lại người đó hay rộng hơn.
- "Cài đặt nâng cao" của 3 công tắc còn lại: chưa mở. 13 công tắc CRM khóa: chưa bật thử. 5 công tắc CRM làm: đã bật thử 24/12 (mục trên), trừ công tắc chính "đơn do mình tạo", ô số ngày, và việc gắn khách cho một nhân viên.
- Nút "Khởi tạo phân quyền mặc định" ở tab Phân quyền nhóm: không bấm vì có thể đổi quyền của nhân viên thật; chưa biết chính xác nó làm gì.
- Tab Phòng ban, Log profile: ngoài phạm vi lượt đọc này.

## 7. Bảng Phân quyền nhóm đầy đủ (438 chức năng, 23/12/2026)

Dòng in đậm là tên nhóm chức năng; tên có dấu `/` là Nhanh hiện nguyên đường dẫn. `x` là ô đang tích. Module Bình luận / Hỏi đáp /
Đánh giá, Kế toán, Bảo hành có tiêu đề nhưng không có dòng nào. Bảng chép bằng máy, tổng từng cột đã đối chiếu với trang.

Cột: NL Nhập liệu · KSV Kiểm soát viên · ĐSV Đối soát viên · KT Kế toán · CHT Cửa hàng trưởng · TN Nhân viên thu ngân ·
TNCS Trưởng nhóm CSKH · CS Chăm sóc khách hàng · TM Nhân viên thu mua · BH Nhân viên bán hàng · TK Thủ kho ·
NVK Nhân viên kho · GĐ Giám đốc · NCC Nhà cung cấp.

### Sản phẩm

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Quản lý sản phẩm** | | | | | | | | | | | | | | |
| Danh sách sản phẩm |  | x | x | x | x | x | x | x | x | x | x | x | x | x |
| Xuất dữ liệu danh sách sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Thêm sản phẩm |  | x |  | x |  |  |  |  |  |  | x | x | x |  |
| Sửa sản phẩm |  | x | x |  |  |  |  |  |  |  | x | x | x |  |
| Xóa sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Xóa ảnh sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Upload ảnh sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Đổi trạng thái sản phẩm |  | x |  | x | x |  |  |  |  |  | x |  | x |  |
| Sửa thông tin trên website |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Sản phẩm tồn kho |  | x | x |  | x | x | x |  |  |  | x | x | x |  |
| Thời gian lưu kho |  | x | x | x |  |  | x |  | x |  | x | x | x |  |
| Xem giá nhập sản phẩm |  |  |  |  |  |  |  |  | x |  | x |  | x |  |
| Xem giá sỉ |  |  | x | x | x |  | x |  |  |  |  | x | x |  |
| Chia sản phẩm theo thuộc tính |  | x |  | x |  |  |  |  |  |  | x |  | x |  |
| Chi tiết sản phẩm |  | x |  |  |  |  |  |  |  |  | x |  | x |  |
| Sản phẩm chi nhánh |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Log sửa xóa sản phẩm |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Gắn nhãn sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| **Quản lý imei** | | | | | | | | | | | | | | |
| **In mã vạch sản phẩm** | | | | | | | | | | | | | | |
| In mã vạch sản phẩm |  | x |  |  |  |  | x |  |  |  |  | x | x |  |
| **Tag** | | | | | | | | | | | | | | |
| **Thuộc tính sản phẩm** | | | | | | | | | | | | | | |
| Danh sách thuộc tính |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Giá trị thuộc tính |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Nhóm thuộc tính |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Lô sản phẩm** | | | | | | | | | | | | | | |
| Danh sách Lô sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Thêm Lô sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Sửa Lô sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Xóa Lô sản phẩm |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Thương hiệu sản phẩm** | | | | | | | | | | | | | | |
| Quản lý thương hiệu sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |

### Kho hàng

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Phiếu XNK** | | | | | | | | | | | | | | |
| Danh sách phiếu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xuất excel danh sách phiếu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Chi tiết hóa đơn xuất nhập kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Chi tiết phiếu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sửa hóa đơn XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sửa ghi chú hóa đơn / phiếu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu trả nhà cung cấp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Gắn nhãn cho hóa đơn XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu nhập nhà cung cấp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xóa phiếu XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| In các phiếu xnk đã chọn |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sửa VAT XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Hiển thị số điện thoại khách hàng trang danh sách phiếu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| **Sản phẩm XNK** | | | | | | | | | | | | | | |
| Sửa nhập/xuất kho |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách sản phẩm XNK |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Sửa sản phẩm XNK |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Xóa sản phẩm XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Xuất Excel danh sách sản phẩm XNK |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| **Sản phẩm tồn kho** | | | | | | | | | | | | | | |
| Danh sách hàng lỗi |  | x |  |  | x |  | x |  | x |  | x | x | x |  |
| Nhập tồn kho bị lỗi |  | x |  |  | x |  |  |  |  |  | x | x | x |  |
| Xóa tồn kho bị lỗi |  | x |  |  | x |  |  |  |  |  | x | x | x |  |
| Xem tồn kho dn bán khi bán giữa 2 doanh nghiệp |  | x |  |  | x |  |  |  |  |  | x |  |  |  |
| Danh sách yêu cầu xuất bán giữa 2 doanh nghiệp |  | x |  |  | x |  |  |  |  |  | x |  |  |  |
| Chi tiết yêu cầu xuất bán giữa 2 doanh nghiệp |  | x |  |  | x |  |  |  |  |  | x |  |  |  |
| **Yêu cầu XNK** | | | | | | | | | | | | | | |
| Phiếu yêu cầu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Chi tiết phiếu yêu cầu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sửa phiếu yêu cầu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sản phẩm yêu cầu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xóa sản phẩm yêu cầu XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Thêm yêu cầu XNK từ nhà cung cấp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm yêu cầu XNK bán sỉ |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu yêu cầu XNK bán lẻ |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu yêu cầu XNK khác |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt XNK bán sỉ nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt XNK bán lẻ nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt phiếu yêu cầu XNK khác |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu yêu cầu xuất bán giữa 2 doanh nghiệp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt phiếu yêu cầu xuất bán giữa 2 doanh nghiệp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xác nhận yêu cầu bán lẻ |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xác nhận yêu cầu bán sỉ |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt phiếu yêu cầu XNK |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Hủy phiếu XNK nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xóa phiếu XNK nháp |  |  |  |  |  |  |  |  |  |  | x |  |  |  |
| Cập nhật ghi chú phiếu XNK nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Gộp phiếu XNK nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| **Chuyển kho** | | | | | | | | | | | | | | |
| Phiếu xuất nhập chuyển kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xuất excel phiếu xuất nhập chuyển kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu chuyển kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Phiếu chuyển kho nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Thêm phiếu chuyển kho nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Chi tiết phiếu chuyển kho nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Sửa phiếu chuyển kho nháp |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Duyệt phiếu chuyển kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Xác nhận phiếu chuyển kho |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Phân phối theo tỷ lệ |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| **Quản lý kiểm kho** | | | | | | | | | | | | | | |
| Danh sách phiếu kiểm kho |  | x | x | x | x |  | x |  |  |  | x | x | x |  |
| Tạo phiếu bù trừ kiểm kho |  | x |  |  | x |  | x |  |  |  | x | x | x |  |
| Thêm phiếu kiểm kho |  | x | x |  | x |  | x |  |  |  | x | x | x |  |
| Báo cáo kiểm kho |  | x |  | x | x |  | x |  |  |  | x | x | x |  |
| Tìm sản phẩm thiếu |  | x | x |  | x |  | x |  |  |  | x | x | x |  |
| Xóa phiếu kiểm kho |  |  |  |  |  |  |  |  |  |  | x | x | x |  |
| Gộp phiếu kiểm kho |  |  |  |  |  |  |  |  |  |  | x | x | x |  |
| Danh sách sản phẩm kiểm kho |  | x | x | x | x |  | x |  | x |  | x | x | x |  |
| Tính toán lại tồn sản phẩm |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Thêm phiếu kiểm kho nhiều kho |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| **Hạn sử dụng sản phẩm** | | | | | | | | | | | | | | |
| **Hạn mức tồn kho** | | | | | | | | | | | | | | |
| Hạn mức tồn kho |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| **Dự báo nhập hàng** | | | | | | | | | | | | | | |
| Dự báo nhập hàng |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| **Vị trí sản phẩm trong kho** | | | | | | | | | | | | | | |
| Vị trí sản phẩm |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| Lịch sửa xếp / lấy sản phẩm |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| Danh mục vị trí |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| Phiếu xuất nhập vị trí |  | x |  |  |  |  |  |  |  |  | x | x |  |  |
| **Log sửa xóa XNK** | | | | | | | | | | | | | | |
| Lịch sử sửa xóa XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| lịch sử xóa sản phẩm |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### Bán hàng

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Hóa đơn bán hàng** | | | | | | | | | | | | | | |
| Thêm hóa đơn bán lẻ |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Thêm hóa đơn bán sỉ |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Danh sách hóa đơn bán lẻ |  |  |  |  | x | x | x |  |  |  | x |  | x |  |
| Gắn nhãn cho hóa đơn bán hàng |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Danh sách hóa đơn bán sỉ |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Cho tự sửa chiết khấu bán lẻ |  |  |  |  |  |  | x | x |  |  |  |  |  |  |
| Cho tự sửa chiết khấu bán sỉ |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Sửa hóa đơn bán lẻ |  |  |  | x | x |  | x |  |  |  | x |  | x |  |
| Sửa hóa đơn bán sỉ |  |  |  |  | x |  | x |  |  |  |  |  | x |  |
| Chi tiết hóa đơn |  |  |  |  | x |  | x |  |  |  |  |  | x |  |
| Hóa đơn trả hàng |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Xuất excel danh sách hóa đơn bán lẻ |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Xuất excel danh sách hóa đơn bán sỉ |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Bán hàng giữa 2 doanh nghiệp |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Trả hàng giữa 2 doanh nghiệp |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Xóa hóa đơn bán hàng |  |  |  |  | x |  |  |  |  |  |  |  | x |  |
| Tạo gói sản phẩm |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Bung gói sản phẩm |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Cho phép tặng quà khi lập hóa đơn bán hàng |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Cho phép bỏ chiết khấu tự động khi lập hóa đơn bán hàng |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| In hóa đơn bán hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Tạo đơn hàng chuyển hàng giữa hai kho |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép sửa số lượng quà tặng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép bỏ tích điểm tự động khi lập hóa đơn bán hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép sửa giá sản phẩm khi tạo hóa đơn bán lẻ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép sửa giá sản phẩm khi tạo hóa đơn bán sỉ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép sửa giá sản phẩm dịch vụ khi tạo hóa đơn bán lẻ, bán sỉ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sửa VAT hóa đơn bán lẻ, bán sỉ, đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Quản lý nợ quà tặng** | | | | | | | | | | | | | | |
| Danh sách quà đang được xử lý |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Xóa nợ quà |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Trả nợ quà tặng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Hoàn trả quà tặng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| **Hóa đơn nháp** | | | | | | | | | | | | | | |
| Danh sách hóa đơn nháp |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Thêm hóa đơn nháp |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Chi tiết hóa đơn nháp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Xóa hóa đơn nháp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **/pos/tool** | | | | | | | | | | | | | | |
| **Trả hàng** | | | | | | | | | | | | | | |
| Danh sách hóa đơn trả hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trả hàng từ hóa đơn bán lẻ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sửa hóa đơn trả hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sửa hóa đơn trả hàng không cần hóa đơn |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trả hàng từ đơn hàng online |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Thêm trả hàng không cần hóa đơn |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **/pos/permission** | | | | | | | | | | | | | | |
| Hiển thị số điện thoại khách hàng hóa đơn bán lẻ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Hiển thị số điện thoại khách hàng hóa đơn bán sỉ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### Đơn hàng

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Quản lý đơn hàng** | | | | | | | | | | | | | | |
| Danh sách đơn đặt hàng |  | x | x |  | x | x | x | x |  |  | x | x | x |  |
| Thêm đơn hàng |  | x | x |  | x | x | x | x |  |  | x | x | x |  |
| Lưu đơn nháp |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cho phép sửa giá sản phẩm khi tạo đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cho phép sửa giá sản phẩm dịch vụ khi tạo đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sửa đơn hàng | x | x | x |  | x | x | x | x |  |  | x | x | x |  |
| Sửa ghi chú đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Xác nhận đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Xác nhận nhặt hàng và Đóng gói |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Xóa đơn đặt hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Gửi đơn hàng sang hãng vận chuyển |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Copy đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Gộp đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Danh sách đơn hàng đã bị xóa |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Kiểm tra đơn trùng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Đổi trạng thái và ngày giao hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Đổi đơn Thành công sang trạng thái khác |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Đổi đơn sang trạng thái Thành công |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Chuyển đơn sang kho khác |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Hủy đơn hàng đã gửi HVC |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Danh sách đơn hàng đã thanh toán (Doanh nghiệp) |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Import đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Thông tin chi tiết đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Danh sách khiếu nại đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Thêm khiếu nại đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Import trạng thái đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| In nhãn đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Xuất excel danh sách đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Đối soát đơn tự vận chuyển |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Cho tự sửa chiết khấu đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Đóng gói đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Sửa thanh toán đơn sau khi đã gửi HVC kết nối riêng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Đơn chờ gửi lại sang hãng vận chuyển |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Cập nhật người đóng gói |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Gắn nhãn đơn hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Quản lý giao hàng 1 phần |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| **/order/payment** | | | | | | | | | | | | | | |
| Danh sách các lần đã thanh toán (Doanh nghiệp) |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Danh sách nợ cước |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Khiếu nại đơn hàng** | | | | | | | | | | | | | | |
| Import khiếu nại |  |  |  |  |  |  | x | x |  |  |  |  |  |  |
| **/order/depot** | | | | | | | | | | | | | | |
| Nhập kho đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Xuất kho đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **/order/permission** | | | | | | | | | | | | | | |
| Hiển thị số điện thoại khách hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### Vận chuyển

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Quản lý biên bản bàn giao** | | | | | | | | | | | | | | |
| Danh sách biên bản bàn giao |  | x |  |  |  |  |  |  |  |  | x |  | x |  |
| In biên bản bàn giao |  | x | x |  |  |  |  |  |  |  | x |  | x |  |
| Thêm biên bản bàn giao |  | x |  |  |  |  |  |  |  |  | x |  | x |  |
| Xóa biên bản bàn giao |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Gửi hãng vận chuyển |  | x | x |  |  |  |  |  |  |  | x |  | x |  |
| Sửa biên bản bàn giao vận đơn |  | x |  |  |  |  |  |  |  |  | x |  | x |  |
| Đổi trạng thái đơn trong biên bản |  | x |  |  |  |  |  |  |  |  | x |  | x |  |
| Sửa ghi chú biên bản bàn giao |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| Gộp biên bản bàn giao |  | x |  |  |  |  |  |  |  |  | x |  |  |  |
| **Quản lý Tour** | | | | | | | | | | | | | | |
| Xóa đơn hàng khỏi Tour |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### Khách hàng

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Thẻ khách hàng thân thiết** | | | | | | | | | | | | | | |
| Suggest |  | x | x |  | x | x | x |  |  |  | x |  | x |  |
| Xóa khách hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đổi mã thẻ khách hàng |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Addcode |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Sửa thông tin khách hàng |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Danh sách khách hàng |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Xuất excel danh sách khách hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Thêm khách hàng vào mã thẻ khách hàng |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Thêm khách hàng |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Danh sách mã thẻ khách hàng |  | x |  |  | x | x | x |  |  |  |  |  | x |  |
| Gắn nhãn cho khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Xem toàn bộ khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Xóa mã khách hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Xóa mã thẻ khách hàng trang chi tiết khách hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Chi tiết khách hàng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| **Quản lý đợt phát hành thẻ khách hàng** | | | | | | | | | | | | | | |
| Danh sách đợt phát hành thẻ khách hàng |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Xóa phát hành thẻ |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Chăm sóc khách hàng** | | | | | | | | | | | | | | |
| Danh sách phiếu CSKH |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Xóa phiếu |  | x |  |  | x |  |  |  |  |  |  |  | x |  |
| Thêm CS tặng/trừ điểm, tiền tích lũy |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Thêm CS: gọi điện, nhắn tin, gửi email, nhận cuộc gọi |  | x |  |  | x |  | x |  |  |  |  |  |  |  |
| Import chăm sóc khách hàng |  | x |  |  | x |  | x |  |  |  |  |  |  |  |
| Export chăm sóc khách hàng |  | x |  |  | x |  | x |  |  |  |  |  |  |  |
| **Quản lý khách hàng** | | | | | | | | | | | | | | |
| Thêm cấp độ |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Danh sách cấp độ |  | x |  |  | x |  | x | x |  |  | x | x | x |  |
| Sửa cấp độ |  |  |  |  |  |  | x |  |  |  |  |  | x |  |
| Xóa cấp độ khách hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý nhóm khách hàng** | | | | | | | | | | | | | | |
| Danh sách nhóm khách hàng |  | x |  |  | x |  | x | x |  |  | x | x | x |  |
| Xóa nhóm khách hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Lý do CSKH** | | | | | | | | | | | | | | |
| Danh sách lý do |  | x |  |  | x |  | x | x |  |  |  |  | x |  |
| Thêm lý do |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Sửa lý do |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| **Kiểu CSKH** | | | | | | | | | | | | | | |
| Danh sách kiểu CSKH |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Thêm kiểu CS |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Sửa kiểu CSKH |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Xóa kiểu CSKH |  | x |  |  | x |  |  |  |  |  |  |  | x |  |

### Website

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Nội dung website (Admin)** | | | | | | | | | | | | | | |
| Nội dung website [Phân được cho DN] |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Cấu hình tên miền |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Quản lý Tag |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **/website/menu** | | | | | | | | | | | | | | |
| Danh sách menu |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý tin tức** | | | | | | | | | | | | | | |
| Danh sách tin tức |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Danh mục tin tức |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Xóa tin tức |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Quản lý banner** | | | | | | | | | | | | | | |
| Quản lý banner |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý album ảnh** | | | | | | | | | | | | | | |
| Danh sách danh mục album |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Crop ảnh chi tiết album |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Quản lý album ảnh |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **/website/contact** | | | | | | | | | | | | | | |
| Danh sách liên hệ từ khách hàng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Xóa liên hệ |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý newsletter** | | | | | | | | | | | | | | |
| Quản lý Newsletter |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Quản lý Newsletter subscribers |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| /website/newsletter/send |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý subscriber** | | | | | | | | | | | | | | |
| Quản lý Newsletter Subscriber |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| /website/subscriber/sendtomailchimp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Javascript / CSS** | | | | | | | | | | | | | | |
| Mã nhúng Javascript / CSS |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **user** | | | | | | | | | | | | | | |
| Danh sách user đăng nhập |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Công cụ giữ link** | | | | | | | | | | | | | | |
| **/website/redirectlink** | | | | | | | | | | | | | | |

### Bình luận / Hỏi đáp / Đánh giá

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

### Khuyến mại

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Cài đặt khuyến mại** | | | | | | | | | | | | | | |
| Cài đặt chiết khấu |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cài đặt tích điểm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cài đặt Coupon (Mã giảm giá) |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cài đặt quà tặng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cài đặt hoa hồng bán hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Cài đặt khuyến mại theo bảng giá |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Quản lý quy định khuyến mại** | | | | | | | | | | | | | | |
| Đổi trạng thái quy định khuyến mại |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Import sản phẩm khuyến mại |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Xóa sản phẩm khuyến mại |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| Thêm sản phẩm khuyến mại |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Xóa quy định khuyến mại |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý marketing** | | | | | | | | | | | | | | |
| **/promotion/engine** | | | | | | | | | | | | | | |
| Đổi điểm lấy quà |  | x |  |  |  |  | x |  |  |  |  |  |  |  |

### Nhà cung cấp

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Quản lý nhà cung cấp** | | | | | | | | | | | | | | |
| Thay đổi trạng thái nhà cung cấp |  | x | x |  |  |  |  |  | x |  | x |  | x |  |
| Danh sách nhà cung cấp |  | x | x |  |  |  |  |  | x |  | x |  | x |  |
| **Sản phẩm từ nhà cung cấp** | | | | | | | | | | | | | | |
| Danh sách sản phẩm từ nhà cung cấp |  | x | x |  |  |  |  |  | x |  |  |  | x |  |

### Báo cáo

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Báo cáo doanh thu** | | | | | | | | | | | | | | |
| Theo nhân viên |  | x |  |  |  |  | x | x | x |  |  |  | x |  |
| Tổng quan |  | x |  |  |  |  | x | x | x |  |  |  |  |  |
| Doanh thu theo nhà cung cấp |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Theo thương hiệu |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Theo danh mục sản phẩm |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Theo sản phẩm |  | x | x | x |  |  | x | x | x |  |  |  | x |  |
| Báo cáo doanh thu |  | x | x | x |  |  | x | x | x |  |  |  | x |  |
| Tỉ suất doanh thu/tồn kho |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Theo danh mục nội bộ |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo doanh thu theo cửa hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo tăng trưởng doanh thu |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Theo khách hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Thêm chỉ tiêu cửa hàng |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| **Báo cáo đơn hàng** | | | | | | | | | | | | | | |
| Tổng quan |  | x | x | x |  |  | x | x |  |  |  |  |  |  |
| Trạng thái đơn hàng |  | x | x | x |  |  | x | x |  |  |  |  | x |  |
| Theo sản phẩm |  | x | x | x |  |  | x | x | x |  | x |  | x |  |
| Theo tỉnh thành, quận huyện |  | x | x | x |  |  | x | x |  |  | x |  | x |  |
| Đơn hàng |  | x | x | x |  |  | x | x | x |  | x |  | x |  |
| Lý do khách huỷ |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Theo nguồn |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo đơn hàng theo người tạo đơn |  | x |  |  |  |  | x | x |  |  |  |  | x |  |
| Báo cáo đơn đối soát chưa chuyển tiền |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Báo cáo tăng trưởng đơn hàng |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Theo kênh bán |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Đơn thành công theo thời gian |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo đơn gửi hãng vận chuyển |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo đơn hàng theo danh mục |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| Báo cáo đơn hàng theo giá trị đơn |  | x |  |  |  |  | x | x |  |  |  |  |  |  |
| **Bán sỉ** | | | | | | | | | | | | | | |
| Danh sách phiếu bán sỉ |  | x | x | x |  |  | x |  |  | x |  |  | x |  |
| Theo nhân viên bán hàng |  | x | x | x |  |  | x |  |  | x |  |  | x |  |
| **Bán lẻ** | | | | | | | | | | | | | | |
| Theo cửa hàng |  | x | x | x | x |  |  |  |  |  |  |  | x |  |
| Theo nhân viên thu ngân |  | x | x | x | x | x |  |  |  |  |  |  | x |  |
| Chi tiết sản phẩm |  | x | x | x | x | x |  |  | x |  | x |  | x |  |
| Bán lẻ |  | x | x | x | x |  |  |  | x |  | x |  | x |  |
| Theo nguồn khách hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Theo giá trị hóa đơn |  |  |  |  | x |  |  |  |  |  | x |  | x |  |
| Báo cáo chi tiết quẹt thẻ |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Báo cáo tỉ lệ hóa đơn / khách vào cửa hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Báo cáo kết ca |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Báo cáo tồn kho** | | | | | | | | | | | | | | |
| Tồn kho |  | x | x | x | x |  | x |  | x |  | x |  | x |  |
| Chi tiết XNK |  | x | x | x |  |  | x |  | x |  | x |  | x |  |
| Tổng XNK |  | x | x | x |  |  | x |  | x |  | x |  | x |  |
| Báo cáo hàng tồn theo thời gian |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Danh mục sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Số lượng hàng tồn kho |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Tổng XNK theo cửa hàng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Báo cáo chuyển kho chưa xác nhận |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Theo nhà cung cấp |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Theo trạng thái từng sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Theo trạng thái từng cửa hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Tồn kho theo lô sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo chuyển kho theo sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Product** | | | | | | | | | | | | | | |
| Lượng hàng bán chi tiết |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Theo ngày |  | x | x | x |  |  | x |  | x |  | x |  | x |  |
| Theo khoảng giá |  | x | x | x |  |  | x |  |  |  | x |  | x |  |
| Sản phẩm |  | x | x | x |  |  | x |  | x |  | x |  | x |  |
| Tốc độ bán hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Theo cửa hàng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Top sản phẩm theo cửa hàng |  | x |  |  | x |  | x |  |  |  |  |  | x |  |
| Báo cáo số lượng bán theo màu sắc và kích cỡ |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo bán hàng theo imei |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo doanh thu sản phẩm theo kênh bán |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Báo cáo khách hàng** | | | | | | | | | | | | | | |
| Cấp độ khách hàng |  | x | x |  | x |  | x |  |  |  |  |  | x |  |
| Tổng quan khách hàng |  | x | x |  | x |  | x | x |  |  |  |  | x |  |
| Theo sản phẩm |  | x | x |  | x |  | x | x |  |  |  |  | x |  |
| Tỷ lệ khách hàng |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Lượng khách tạo mới/tạo thẻ |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Nhóm khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo sinh nhật khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo chu kỳ mua hàng khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Khuyến mại** | | | | | | | | | | | | | | |
| Tỉ lệ chiết khấu / doanh thu |  | x |  |  |  |  | x |  |  |  |  |  | x |  |
| Quà tặng theo sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Khuyến mại theo sản phẩm |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Quà tặng theo cửa hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Báo cáo khuyến mại theo bảng giá |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **Báo cáo bảo hành** | | | | | | | | | | | | | | |
| **/report/affiliate** | | | | | | | | | | | | | | |
| **Báo cáo Zalo** | | | | | | | | | | | | | | |
| Tin gửi theo ngày |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Đánh giá của khách hàng |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| Tin gửi theo mẫu |  | x |  |  |  |  | x |  |  |  |  |  |  |  |
| **/report/household** | | | | | | | | | | | | | | |
| /report/household/book |  |  |  |  |  |  | x |  |  |  |  |  |  |  |

### Kế toán

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

### Doanh nghiệp

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **/store/setting** | | | | | | | | | | | | | | |
| Hạn sử dụng |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| /store/setting/updatedepotorder |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Nhân viên** | | | | | | | | | | | | | | |
| Phân quyền nhân viên |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách nhân viên |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách chi tiêu nhân viên |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **/store/template** | | | | | | | | | | | | | | |
| Danh sách mẫu in |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Cài đặt mẫu in |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Xóa mẫu in |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý chi nhánh** | | | | | | | | | | | | | | |
| Danh sách chi nhánh |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| **Quản lý đại lý** | | | | | | | | | | | | | | |
| Danh sách đại lý |  |  |  |  | x |  |  |  |  |  |  |  | x |  |
| **Nguồn đơn hàng** | | | | | | | | | | | | | | |
| Quản lý nguồn đơn hàng |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| **Danh mục sản phẩm** | | | | | | | | | | | | | | |
| Quản lý danh mục sản phẩm |  | x |  |  | x |  | x |  |  |  | x |  | x |  |
| Load |  | x |  |  | x |  |  |  |  |  | x |  | x |  |
| Quản lý danh mục nội bộ |  | x |  |  |  |  |  |  |  |  |  |  | x |  |
| **Nhập dữ liệu từ Excel** | | | | | | | | | | | | | | |
| Danh mục dữ liệu có thể nhập từ excel |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Lịch sử nhập dữ liệu |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Tải file import |  | x |  |  |  |  |  |  |  |  |  |  |  |  |

### Cài đặt

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **/setting/store** | | | | | | | | | | | | | | |
| Cài đặt chung |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cài đặt bán hàng và XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cài đặt nhãn khách hàng, hóa đơn, phiếu XNK |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Zalo** | | | | | | | | | | | | | | |
| Cài đặt Zalo |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Mẫu tin ZNS |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Danh sách khách đã theo dõi |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Lịch sử gửi tin |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| **Cài đặt gửi email** | | | | | | | | | | | | | | |
| Cài đặt gửi email |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Hành động gửi email |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| **Cài đặt gửi SMS** | | | | | | | | | | | | | | |
| Cài đặt gửi SMS |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Hành động gửi SMS |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Lịch sử gửi SMS |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| Gửi tin nhắn SMS |  |  |  |  |  |  | x |  |  |  |  |  |  |  |
| **Cài đặt đơn hàng và vận chuyển** | | | | | | | | | | | | | | |
| Cài đặt đơn hàng và vận chuyển |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| **Phân quyền xem dữ liệu** | | | | | | | | | | | | | | |
| Phân quyền xem dữ liệu |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Cài đặt thanh toán** | | | | | | | | | | | | | | |
| Cổng thanh toán và Bank QR Code |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### Đồng bộ các sàn TMĐT

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Đồng bộ Lazada.vn** | | | | | | | | | | | | | | |
| Cấu hình tài khoản đồng bộ Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Quản lý sản phẩm Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Suggest thương hiệu |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ tồn kho sang Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Quản lý đơn hàng Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Set trạng thái đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đối soát Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Đồng bộ Shopee.vn** | | | | | | | | | | | | | | |
| Cài đặt đồng bộ Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách sản phẩm Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ tồn sản phẩm sang Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách đơn hàng Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| /ecommerce/shopee/productloadattributescategory |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đối soát Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đánh giá sản phẩm |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Đồng bộ Sendo.vn** | | | | | | | | | | | | | | |
| Cài đặt đồng bộ Sendo |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ sản phẩm |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ đơn hàng |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đối soát Sendo |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Đồng bộ Tiki** | | | | | | | | | | | | | | |
| Cài đặt tài khoản Tiki |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sản phẩm Tiki |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ tồn Tiki |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn hàng Tiki |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đối soát Tiki |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Đồng bộ Tiktok** | | | | | | | | | | | | | | |
| Cài đặt đồng bộ Tiktok Shop |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Sản phẩm Tiktok Shop |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ tồn Tiktok Shop |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn hàng Tiktok Shop |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Chênh lệch đối soát COD** | | | | | | | | | | | | | | |
| Chênh lệch đối soát COD |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Cài đặt đồng bộ sàn TMĐT |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Xóa đơn hàng tải từ sàn |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Tài chính sàn TMĐT** | | | | | | | | | | | | | | |
| Trang tổng quan |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trang tổng quan Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Chi tiết chi phí đơn hàng Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trả hàng hoàn tiền Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Tiền quảng cáo Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn sàn Shopee |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trang tổng quan Tiktok |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Chi tiết chi phí đơn hàng Tiktok |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trả hàng hoàn tiền Tiktok |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Tiền quảng cáo Tiktok |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn sàn Tiktok |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trang tổng quan Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Chi tiết chi phí đơn hàng Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Trả hàng hoàn tiền Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn sàn Lazada |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Đồng bộ Facebook** | | | | | | | | | | | | | | |
| Cài đặt Meta Catalog |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Sản phẩm Meta Catalog |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Đơn hàng từ Messenger Cart |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| Đồng bộ tồn kho lên FB |  | x |  |  |  |  |  |  |  |  |  |  |  |  |
| **/ecommerce/crosssale** | | | | | | | | | | | | | | |
| **/ecommerce/website** | | | | | | | | | | | | | | |
| Kênh bán website |  | x |  |  |  |  |  |  |  |  |  |  |  |  |

### Bảo hành

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

### Media

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Manage** | | | | | | | | | | | | | | |
| Download |  |  |  |  |  |  |  |  |  |  |  |  | x |  |
| Upload |  |  |  |  |  |  |  |  |  |  |  |  | x |  |

### Hóa đơn điện tử

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Cài đặt hóa đơn điện tử** | | | | | | | | | | | | | | |
| Cài đặt hóa đơn điện tử |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Sản phẩm xuất hóa đơn điện tử** | | | | | | | | | | | | | | |
| Danh sách sản phẩm xuất hóa đơn điện tử |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| **Hóa đơn điện tử** | | | | | | | | | | | | | | |
| Tạo hóa đơn điện tử nháp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Danh sách hóa đơn điện tử |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Phát hành hóa đơn điện tử |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| Xóa hóa đơn điện tử nháp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

### /business

| Chức năng | NL | KSV | ĐSV | KT | CHT | TN | TNCS | CS | TM | BH | TK | NVK | GĐ | NCC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **/business/tool** | | | | | | | | | | | | | | |
| Tool doanh nghiệp |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
