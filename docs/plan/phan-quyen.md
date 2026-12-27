# Plan module Phân quyền

Trạng thái: **bản 1 (23/12/2026), chủ shop duyệt 24/12 ("nếu làm giống CRM Nhanh thì duyệt"), chưa code.** Chủ shop dặn 23/12: gộp nhánh giao diện này vào main xong mới bắt đầu code; phiên làm sau tách từ main và hỏi chủ shop trước khi bắt đầu việc 1. Nội dung của Nhanh và bằng chứng thử thật:
`docs/luong-nhanh/phan-quyen.md`. Giao diện: `DESIGN.md`. Khi được duyệt, plan này thay phần vai trò của việc 2 và cả việc 9
trong `cai-dat.md`; `DESIGN.md` mục 5 và `tong.md` (câu "khóa nút, nói cần quyền gì") đã sửa thành "thiếu quyền thì ẩn hẳn" ngày 24/12.

**Chủ shop chốt 23/12/2026:** làm đúng như luồng phân quyền của CRM Nhanh; không có quyền thì ẩn, không hiện khóa.

**Mục tiêu:** chủ shop tự tích quyền cho từng nhóm và từng người ngay trên màn, giống hệt cách đang làm trên Nhanh; nhân viên chỉ
thấy đúng thứ mình được làm.

**Khóa nghĩa là** (luật chung, `.claude/rules/console.md` mục 8): chức năng CRM **chưa làm** thì dòng vẫn hiện đúng chỗ như Nhanh, chữ
mờ, có ổ khóa. Khác với **thiếu quyền**: thiếu quyền thì ẩn hẳn.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Thiếu quyền thì ẩn (mọi màn, bắt đầu từ Đơn hàng)
- [ ] 2. Tab Nhân viên: thêm, sửa, khóa, chọn nhóm quyền
- [ ] 3. Tab Phân quyền nhóm: bảng tích ô
- [ ] 4. Tab Phân quyền: quyền riêng từng người
- [ ] 5. Tab Phân quyền xem dữ liệu
- [ ] 6. Tự kiểm bằng 4 tài khoản → chủ shop chốt giao diện

Phần B:

- [ ] 7. Máy chủ: nhóm quyền, quyền tách mịn, quyền riêng, giới hạn xem, che SĐT
- [ ] 8. Chạy thử trọn luồng với máy chủ thật, commit

## Luật lấy từ Nhanh (đều đã thấy tận mắt, mục 5 của tệp nội dung)

| # | Nhanh làm | CRM làm |
|---|---|---|
| L1 | Mỗi nhân viên một nhóm quyền và các cửa hàng được làm | Y như vậy; "cửa hàng" là kho của CRM |
| L2 | Bảng chức năng × nhóm, tích là lưu ngay | Y như vậy |
| L3 | Quyền riêng một người **thay hẳn** quyền nhóm, không cộng dồn; có nút Lưu | Y như vậy |
| L4 | Công tắc giới hạn xem dữ liệu, 4 công tắc bật riêng từng nhóm kèm số ngày | Y như vậy cho công tắc CRM có dữ liệu; còn lại khóa |
| L5 | Thiếu quyền: ẩn mục menu, ẩn mục trong nút | Y như vậy |
| L6 | Thiếu quyền xem SĐT: che, còn 4 số cuối | Y như vậy, che ngay từ máy chủ |
| L7 | Gõ thẳng đường dẫn không có quyền: "Bạn không có quyền truy cập trang này", link Trở về trang chủ | Y như vậy |
| L8 | Tài khoản chủ thấy hết, không bị bảng giới hạn | Y như vậy (chủ shop 24/12: sửa theo Nhanh). Chỉ **tài khoản chủ** luôn đủ quyền. Nhóm Giám đốc là nhóm thường: có đúng các ô đã tích (Nhanh: 175 trên 438), tích và bỏ tích được |

## Chỗ buộc phải khác Nhanh (để chủ shop biết khi duyệt)

| Chỗ | Nhanh | CRM | Vì sao |
|---|---|---|---|
| Đăng nhập | Tên đăng nhập + mật khẩu đặt trong form | **Làm giống Nhanh** (chủ shop 24/12): form Tạo mới tài khoản có đủ Tên đăng nhập* và Mật khẩu* | Không còn là chỗ khác Nhanh. Việc máy chủ phải làm trước, xem đoạn ngay dưới bảng |
| Nút không còn mục nào bên trong | Nút vẫn nằm đó, bấm ra hộp rỗng (In đơn, mũi tên Thêm mới) | Ẩn cả nút | Hộp rỗng là lỗi hiển thị của Nhanh, không phải luật |
| Dòng chức năng của module CRM không có (bán tại quầy, sàn, bảo hành, IMEI, hóa đơn điện tử…) | Tích được | Vẫn hiện, khóa | CRM chưa có chức năng đó để mà chặn |
| Module chỉ CRM có (CTV, Hộp chat, Live) | Không có dòng | Thêm nhóm dòng ở cuối bảng | Không thêm thì không phân quyền được các module này |

**Chủ shop 24/12: đăng nhập làm giống Nhanh.** Tên đăng nhập và mật khẩu; người quản lý đặt mật khẩu lúc tạo tài khoản, nhân viên tự đổi sau trong mục Sửa thông tin tài khoản. **Đăng nhập 2 lớp (OTP) chưa làm:** chủ shop 24/12 nói làm tên đăng nhập và mật khẩu đơn giản trước; cột "Đăng nhập 2 yếu tố" vẫn hiện khóa. Đây là việc máy chủ ở vùng quyền và bảo mật: hiện CRM vào bằng email qua Cloudflare Access và không giữ mật khẩu (ADR-35, đã thay ADR-10). ADR-35 quy định đường mật khẩu riêng của CRM phải kèm bước hai, tắt sẵn, không tự viết phần mật mã; "mật khẩu trước, 2 lớp sau" trái ADR-35, nên cần **một ADR mới thay ADR-35**. Đổi sang tự giữ mật khẩu cần một yêu cầu riêng (băm mật khẩu, khóa khi gõ sai nhiều lần, đặt lại mật khẩu, quản lý phiên đăng nhập), test trước và reviewer ĐẠT. Máy chủ chưa có: cột tên đăng nhập (`identity.users` chỉ có `email`, bắt buộc và không trùng; định tuyến shop theo `staff_email`), các bảng `user_credentials`, `user_sessions`, `login_attempts`. Cloudflare Access còn đứng trước hay bỏ: chờ quyết (cuối tệp). Màn dựng form theo Nhanh ngay từ phần dữ liệu giả (việc 2); chỉ nối thật khi máy chủ xong phần này (việc 7, mục 7).

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Việc |
|---|---|---|
| Tab Nhân viên: danh sách, bộ lọc Kho, Thông tin nhân viên, Quyền, Khóa | Làm | 2 |
| Thêm nhân viên: Tạo mới tài khoản | Làm, đủ ô như Nhanh kể cả Tên đăng nhập và Mật khẩu (chủ shop 24/12) | 2 |
| Thêm nhân viên: Gắn tài khoản đã có sẵn, Nhập từ excel | Khóa | 2 |
| Thao tác: Khóa, Mở khóa | Làm | 2 |
| Thao tác: Xóa, Xuất dữ liệu, Gắn thêm kho, Gỡ toàn bộ cửa hàng; Log phân quyền | Khóa | 2 |
| Cột ID, Phòng ban, Đăng nhập 2 yếu tố; lọc ID, Đặc điểm, Phòng ban | Khóa | 2 |
| Tab Phân quyền nhóm, 14 nhóm | Làm | 3 |
| Nút "Khởi tạo phân quyền mặc định" | Làm: đưa bảng về bản gốc, có hỏi lại | 3, 4 |
| Tab Phân quyền (một người, có so sánh) | Làm | 4 |
| Tab Phân quyền xem dữ liệu, 18 công tắc | Làm 3, khóa 15 (bảng ở việc 5; chủ shop 24/12 khóa thêm công tắc khách hàng) | 5 |
| Tab Phòng ban, Log profile | Khóa | |

Không mục nào bị bỏ.

---

## Việc 1. Thiếu quyền thì ẩn

**Mở từ đâu:** mọi màn. Làm trước ở Đơn hàng (màn đã chốt), các module sau làm sẵn theo luật này.

**Hiện gì:**
- Mục menu trái, mục con của menu: thiếu quyền xem thì không hiện (đang đúng).
- Nút, mục trong menu thả: thiếu quyền làm thì **không hiện**. Nút thả không còn mục nào thì ẩn cả nút.
- SĐT khách: thiếu quyền "Hiển thị số điện thoại khách hàng" thì hiện `******1234`; mục "Gọi điện cho khách" không hiện.
- Không còn nút mờ kèm câu "Cần quyền…", không còn Tooltip báo quyền.

**Bấm từng bước:** không có bước mới. Người thiếu quyền không thấy gì để bấm.

**Khóa gì:** mục chức năng chưa làm vẫn hiện có ổ khóa như cũ (không liên quan quyền). Mục bị chặn vì trạng thái đơn ("Hàng đã vào kho") giữ như đang có.

**Khi lỗi:** gõ thẳng đường dẫn không có quyền → trang "Bạn không có quyền truy cập trang này", link "Trở về trang chủ". Đang mở màn mà bị gỡ quyền → lần bấm kế tiếp máy chủ từ chối, màn báo thiếu quyền và tải lại menu.

**API và cách kiểm:** `getMe` (đủ). Sửa khoảng 25 chỗ `can(...)` ở `console/src/screens/don/`, `DESIGN.md` mục 5, `tong.md`. Kiểm bằng 4 tài khoản giả: tài khoản chủ, Giám đốc, Thủ kho, người chỉ có quyền xem đơn; so từng nút với bảng mục 5 của tệp nội dung.

## Việc 2. Tab Nhân viên

**Mở từ đâu:** Cài đặt → Nhân viên. 6 tab như Nhanh: Nhân viên, Phòng ban (khóa), Phân quyền, Phân quyền nhóm, Phân quyền xem dữ liệu, Log profile (khóa).

**Hiện gì:**
- Bộ lọc: Kho hàng, Thông tin nhân viên, Quyền, Khóa.
- Bảng: ô tích, Nhân viên (tên), Tên đăng nhập, Nhóm quyền, Kho hàng, Trạng thái, menu dòng. Chân bảng "1 - 26 / 26".
- Nút Thêm mới (thả: Thêm nhân viên; Nhập từ excel khóa), nút Thao tác (Khóa, Mở khóa; mục khác khóa).
- Form "Tạo mới tài khoản": Phân quyền* (chọn một nhóm; 15 mục như Nhanh: 14 nhóm của bảng và Nhân viên vận chuyển), Cửa hàng (chọn nhiều kho), Phòng ban (khóa), Tên đăng nhập*, Mật khẩu*, Tên đầy đủ*, nút Lưu. Ghi chú trên form như Nhanh: nhân viên tự vào "Sửa thông tin tài khoản" để đổi mật khẩu, thêm email, SĐT. Câu khuyên bật đăng nhập 2 lớp của Nhanh chưa hiện, vì phần đó chưa làm.

**Bấm từng bước:**
1. Thêm mới → Thêm nhân viên → chọn nhóm, kho, nhập tên đăng nhập, mật khẩu, tên đầy đủ → Lưu → về danh sách, có dòng mới.
2. Menu dòng → Sửa → đổi nhóm, kho → Lưu. Đổi nhóm thì quyền riêng của người đó bị xóa, người đó về quyền của nhóm mới (như Nhanh, thử 24/12).
3. Menu dòng → Khóa → hỏi lại → cột Trạng thái ghi "Khóa", người đó không vào được nữa. Mở khóa thì vào lại.

**Khóa gì:** các mục khóa ở bảng trên.

**Khi lỗi:** tên đăng nhập đã có, thiếu ô bắt buộc → đỏ dưới ô. Không tự khóa, tự đổi nhóm của chính mình. Không khóa, không đổi nhóm được tài khoản chủ.

**API và cách kiểm:** `listStaff`, `replaceStaffGrants`, `lockStaff`, `unlockStaff`, `listRoles`, `listWarehouses`: đủ. `createStaff`, `checkStaffEmail` đang theo email: phải đổi sang tên đăng nhập và mật khẩu (việc 7, mục 7). Kiểm: thêm, sửa nhóm, khóa, mở khóa; tên đăng nhập trùng; người đang có hai vai trò từ trước (máy chủ cho phép) hiện ra sao: xem mục Chưa rõ.

## Việc 3. Tab Phân quyền nhóm

**Mở từ đâu:** Nhân viên → tab Phân quyền nhóm.

**Hiện gì:**
- Dải chú ý: "Hệ thống sẽ lưu phân quyền ngay khi bạn tích chọn các ô bên dưới". Nút "Khởi tạo phân quyền mặc định".
- Bảng: cột đầu "Chức năng", rồi 14 cột nhóm đúng tên và thứ tự của Nhanh: Nhập liệu, Kiểm soát viên, Đối soát viên, Kế toán, Cửa hàng trưởng, Nhân viên thu ngân, Trưởng nhóm CSKH, Chăm sóc khách hàng, Nhân viên thu mua, Nhân viên bán hàng, Thủ kho, Nhân viên kho, Giám đốc, Nhà cung cấp. Tiêu đề bảng đứng yên khi cuộn.
- Dòng: 3 cấp như Nhanh (module in đậm → nhóm chức năng in đậm thụt vào → chức năng). Tên và thứ tự dòng theo bảng 438 dòng ở mục 7 của tệp nội dung. Cuối bảng thêm 3 module chỉ CRM có (Cộng tác viên, Hộp chat, Live) và hai dòng tiền hoàn (xem cuối `phan-quyen-bang-khop.md`).
- Dòng CRM đã có chức năng: ô tích được. Dòng CRM chưa có: chữ mờ, ổ khóa, không có ô.

**Bấm từng bước:**
1. Tích hoặc bỏ tích một ô → lưu ngay, ô nháy xác nhận. Áp cho mọi người thuộc nhóm đó chưa có quyền riêng, từ lần tải màn kế tiếp của họ.
2. Khởi tạo phân quyền mặc định → hỏi lại "Đưa cả bảng về mặc định? Các ô đã chỉnh sẽ mất" → Đồng ý.

**Khóa gì:** dòng chức năng chưa có, theo `phan-quyen-bang-khop.md`. Cột Giám đốc tích được như mọi cột. Tài khoản chủ không có cột, vì không bị bảng này giới hạn.

**Khi lỗi:** lưu một ô lỗi → ô trả về như cũ, báo lỗi, không mất các ô khác. Hai người cùng sửa → ô người sau thấy bản mới nhất, báo "Bảng vừa được người khác sửa".

**API và cách kiểm:** `listRolesToManage`, `updateRole`, `listPermissions` có sẵn. Thiếu: 14 nhóm mẫu, quyền tách theo dòng của Nhanh (việc 7). Kiểm: tích một ô cho Thủ kho rồi mở tài khoản Thủ kho thấy nút hiện ra; bỏ tích thì mất.

## Việc 4. Tab Phân quyền (quyền riêng từng người)

**Mở từ đâu:** Nhân viên → tab Phân quyền.

**Hiện gì:**
- Hàng lọc: ô Nhân viên (gõ để tìm), "So sánh với" (Nhóm quyền hoặc Nhân viên), ô chọn nhóm, ô chọn nhân viên, nút Lọc. Chưa chọn ai: "Bạn chưa chọn nhân viên".
- Người chưa có quyền riêng: dòng chữ đỏ "Nhân viên này hiện chưa được phân quyền và đang sử dụng các quyền mặc định của nhóm nhân viên".
- Bảng 3 cột: Chức năng; cột tên nhóm của người đó (dấu ✓ xanh ở dòng nhóm có; mũi tên đỏ cạnh tên nhóm: bấm thì cột "Phân quyền" được tích sẵn đúng các ô của nhóm, chưa bấm Lưu thì chưa lưu); cột "Phân quyền" có ô tích từng dòng, ô tích ở dòng module và nhóm chức năng để tích cả cụm, ô tích ở tiêu đề để tích hết.
- Cuối bảng: nút Lưu. Người đã có quyền riêng: thêm nút "Khởi tạo phân quyền mặc định".

**Bấm từng bước:**
1. Chọn nhân viên → Lọc → thấy bảng.
2. Tích các ô → Lưu → "Lưu cài đặt thành công". Từ đó người này **chỉ còn đúng các ô đã tích**, quyền nhóm hết tác dụng.
3. Khởi tạo phân quyền mặc định → hỏi lại → người đó về lại quyền nhóm, dòng chữ đỏ hiện lại.

**Khóa gì:** không sửa quyền riêng của chính mình và của tài khoản chủ. Người nhóm Giám đốc thì sửa được.

**Khi lỗi:** Lưu mà chưa tích ô nào → hỏi lại "Người này sẽ không còn quyền nào", vì tích thiếu là mất hết quyền còn lại (đã thấy trên Nhanh).

**API và cách kiểm:** chưa có gì ở máy chủ (việc 7). Kiểm: lặp đúng phép thử đã làm trên Nhanh: Thủ kho, tích riêng một ô "In nhãn đơn hàng", Lưu → menu chỉ còn Tổng quan, mở Danh sách đơn báo không có quyền.

## Việc 5. Tab Phân quyền xem dữ liệu

**Mở từ đâu:** Nhân viên → tab Phân quyền xem dữ liệu.

**Hiện gì:** 18 dòng công tắc, tên và câu mô tả đúng như Nhanh (mục 4 của tệp nội dung).

| Công tắc | CRM |
|---|---|
| Danh sách đơn hàng: chỉ thấy đơn do mình tạo (có Cài đặt nâng cao) | Làm. **Chờ quyết:** đơn không có người tạo (đơn website, đơn từ Hộp chat; `created_by` trống) thì ai thấy |
| Danh sách đơn hàng: nhân viên bán hàng chỉ thấy đơn gắn cho mình | Làm. Chỉ áp cho người thuộc nhóm Nhân viên bán hàng, lọc theo ô "Nhân viên bán hàng" của đơn |
| Chi tiết đơn hàng: cho xem chi tiết đơn của người khác | Làm. Chỉ mở trang chi tiết; danh sách vẫn bị giới hạn |
| Danh sách khách hàng: chỉ thấy khách gắn cho mình phụ trách | **Khóa** (chủ shop 24/12; bản trước ghi Làm): bảng khách của CRM chưa có ô người phụ trách |
| Báo cáo đơn hàng theo kênh bán: cho xem doanh số mọi nhân viên | Khóa (chủ shop 24/12): bật thử trên Nhanh không thấy tác dụng |
| 13 công tắc còn lại (phiếu XNK, hóa đơn bán sỉ, bán lẻ, công nợ, sản phẩm trên sàn, tồn kho theo kho, báo cáo theo cửa hàng, giờ xem của thu ngân…) | Khóa |

**Luật đã bật thử trên Nhanh 24/12** (bằng chứng ở tệp nội dung, mục 5):

- Hai công tắc đơn hàng lọc cả danh sách lẫn số đếm trên các tab. Mở chi tiết đơn ngoài phạm vi bằng đường dẫn thì ra trang "Bạn không có quyền truy cập trang này", trừ khi bật công tắc "Chi tiết đơn hàng" (đã thử với giới hạn theo người tạo).
- "Đơn do mình tạo": theo người tạo đơn. "Nhân viên bán hàng chỉ thấy đơn gắn cho mình": đơn tự tạo mà ô "Nhân viên bán hàng" để trống thì cũng không thấy; người ở nhóm khác không bị ảnh hưởng.
- Công tắc khách hàng: người không phụ trách khách nào thì danh sách trống. Khi bật, ô gợi ý khách chỉ hiện khách khi đã gõ từ 8 số điện thoại.
- Báo cáo Theo kênh bán không bị giới hạn "đơn do mình tạo" theo nhóm: vẫn là số cả shop.

Chia làm hay khóa ở bảng trên là dự kiến theo module CRM đang có; soát với mã máy chủ trước khi dựng, công tắc nào máy chủ chưa có dữ liệu để lọc thì chuyển sang khóa.

Cài đặt nâng cao (của "Danh sách đơn hàng"): ô "Mặc định ngày xem (trừ giám đốc)", rồi 15 nhóm như Nhanh, mỗi nhóm một công tắc và một ô số ngày: Thủ kho, Nhân viên kho, Kiểm soát viên, Đối soát viên, Kế toán, Cửa hàng trưởng, Nhân viên thu ngân, Nhân viên thu mua, Nhân viên vận chuyển, Nhân viên bán hàng, Trưởng nhóm CSKH, Chăm sóc khách hàng, Nhà cung cấp, Thành viên bình thường, Nhập liệu website. Mặc định đều tắt, ô ngày trống. Danh sách này không có Giám đốc: Giám đốc không bị giới hạn ngày. Nút Lưu.

**Bấm từng bước:** bật hoặc tắt công tắc → lưu ngay, báo "Lưu cài đặt thành công", không hỏi lại (như Nhanh) → áp cho cả shop từ lần tải màn kế tiếp của nhân viên. Mở Cài đặt nâng cao → bật nhóm, nhập số ngày → Lưu; bật riêng một nhóm là đủ giới hạn nhóm đó, không cần bật công tắc chính.

**Khóa gì:** 15 công tắc ở bảng trên: 13 công tắc của module chưa có, công tắc báo cáo theo kênh bán và công tắc khách hàng phụ trách (chủ shop 24/12).

**Khi lỗi:** số ngày không phải số dương → đỏ dưới ô.

**API và cách kiểm:** chưa có gì ở máy chủ (việc 7). Kiểm, lặp đúng phép thử đã làm trên Nhanh 24/12: bật "chỉ thấy đơn do mình tạo" cho Thủ kho → tài khoản Thủ kho chỉ còn đơn của mình, số đếm trên tab cũng đổi theo, mở đơn người khác bằng đường dẫn báo không có quyền; bật thêm "Chi tiết đơn hàng" → mở được. Bật công tắc nhân viên bán hàng → người nhóm Thủ kho không đổi, người nhóm Nhân viên bán hàng chỉ thấy đơn có tên mình ở ô "Nhân viên bán hàng". Bật công tắc khách hàng → người không phụ trách khách nào thấy danh sách trống.

## Việc 6. Tự kiểm → chủ shop chốt

Bốn tài khoản giả: tài khoản chủ (thấy hết), Giám đốc (đúng 175 ô như Nhanh), Thủ kho (đúng 103 ô như Nhanh), một người có quyền riêng. Đi hết màn Đơn hàng và 4 tab ở 1512 và 375, so từng dòng với bảng mục 5 của tệp nội dung. Báo chủ shop kèm ảnh.

## Việc 7. Máy chủ

Quyền là vùng rủi ro: mỗi mục viết test thất bại trước, agent `reviewer` ĐẠT rồi mới commit.

1. **14 nhóm của Nhanh** thay hẳn 6 vai trò mẫu cũ của CRM (Chủ, Quản lý, Bán hàng, Kho, Kế toán, Quản lý CTV): đúng tên, đúng thứ tự, ô tích mặc định chép từ bảng Nhanh ngày 23/12, thêm các ô ở mục "Ô CRM tích sẵn thêm so với Nhanh" của `phan-quyen-bang-khop.md` (chủ shop 26/12: Kế toán có "Danh sách đơn đặt hàng"). Không thêm nhóm nào ngoài Nhanh. Riêng vai trò `owner` đang có trong mã được giữ lại làm **tài khoản chủ**: luôn đủ quyền, không hiện thành cột, không hiện trong ô chọn nhóm; nhóm Giám đốc là nhóm mới, bình thường như các nhóm khác. Tài khoản nào là tài khoản chủ: hỏi chủ shop trước khi đưa nhân viên vào. Nhân viên đưa vào CRM giữ đúng nhóm họ đang có trên Nhanh; không tự xếp nhóm thay chủ shop.
2. **Tách quyền theo dòng của Nhanh** cho module đã có. Đơn hàng là module đầu. Theo `docs/quyen.md`, các dòng của Nhanh mà CRM chưa có quyền riêng: Sửa ghi chú đơn (đang chung với Sửa đơn), Copy đơn (đang chung với Tạo đơn), Cho sửa giá khi tạo đơn, Cho tự sửa chiết khấu, Hiển thị số điện thoại khách hàng. Lưu đơn nháp và Xuất excel danh sách đơn: dòng khóa, vì CRM không có trạng thái Nháp và nút Xuất dữ liệu đang khóa (`don-hang.md`). Đủ 438 dòng ở `phan-quyen-bang-khop.md`. Quyền cũ giữ nguyên tên, chỉ thêm quyền mới (luật của `docs/quyen.md`).
3. **Quyền riêng từng người:** lưu danh sách quyền của riêng một người; có thì thay hẳn quyền nhóm; có lệnh đưa về quyền nhóm; đổi nhóm của một người thì xóa quyền riêng của người đó (như Nhanh, thử 24/12); ghi nhật ký ai đổi.
4. **Giới hạn xem dữ liệu:** 3 công tắc làm của việc 5 (công tắc khách hàng phụ trách đã khóa 24/12), lọc ngay trong câu truy vấn (danh sách, số đếm, xuất tệp đều theo). Chi tiết đơn ngoài phạm vi: từ chối, trừ khi bật công tắc "Chi tiết đơn hàng". "Đơn do mình tạo" lưu được theo từng nhóm kèm số ngày. Công tắc nhân viên bán hàng chỉ áp cho nhóm Nhân viên bán hàng, theo ô "Nhân viên bán hàng" của đơn. Công tắc khách hàng miễn cho người có quyền "Xem toàn bộ khách hàng"; khi bật, API gợi ý khách chỉ trả kết quả khi gõ từ 8 số điện thoại.
5. **Che SĐT ở máy chủ:** thiếu quyền thì API chỉ trả 4 số cuối; không che ở màn.
6. `getMe` trả đủ để màn ẩn đúng; mọi đường ghi vẫn tự kiểm quyền ở máy chủ.
7. **Đăng nhập bằng tên đăng nhập và mật khẩu:** làm theo yêu cầu riêng và ADR mới (thay ADR-35) đã nêu ở phần "Chỗ buộc phải khác Nhanh".
8. **Tách quyền "Xem giá nhập sản phẩm"** khỏi `catalog.read`: thiếu quyền thì máy chủ không trả giá nhập, giá vốn. `san-pham.md`, `tong-quan.md` (khối Tồn kho), `bao-cao.md` việc 5 đều cần.

### Phải thiết kế trước khi code việc 7 (rà 24/12)

Hai mục dưới chỉ nêu việc phải chốt, chưa có đáp án. Chưa chốt thì không code mục 1 đến 4.

**a. Phạm vi.** Máy chủ đang gán vai trò theo phạm vi `all | page | warehouse` và cho một người giữ nhiều vai trò (`identity.user_role_grants`). Quyền loại "toàn shop" (quản lý nhân viên, cài đặt đơn, khuyến mại, xuất báo cáo…, danh sách ở `docs/quyen.md`) chỉ có hiệu lực khi gán `all`. Luật L1 "một nhóm và các cửa hàng được làm" phải khớp vào mô hình này:

- Ô Cửa hàng để trống có phải là `all` không?
- Chọn một hay nhiều kho thì các quyền "toàn shop" đã tích cho nhóm có hiệu lực không?
- Page của Hộp chat (quyền `conversation.*` theo từng Page) gán cho người ở đâu? Form của Nhanh không có ô này.
- Giữ hay bỏ luật đang có "không cấp, không tích quyền mà chính mình không có ở toàn shop" (`docs/quyen.md`)? Giữ thì người nhóm Giám đốc không tích được ô mình không có.
- Người đang giữ nhiều vai trò từ trước: chuyển về một nhóm theo cách nào.

**b. Chuyển đổi từ mô hình cũ.** Mục 1 mới ghi "thay hẳn 6 vai trò mẫu"; còn phải nêu rõ từng thứ sau đổi ra sao:

- 6 vai trò mẫu (`owner`, `manager`, `sale`, `warehouse`, `accountant`, `affiliate_manager`) và người đang giữ chúng.
- Vai trò tự định nghĩa `custom_*` và 5 API của nó (`listRolesToManage`, `createRole`, `updateRole`, `archiveRole`, `listPermissions`): giữ, sửa hay bỏ; việc 3 đang dùng `updateRole` cho từng ô tích.
- `identity.DefaultRoles`, `SyncDefaultRoles` (chạy sau mỗi lần migrate, tự thêm quyền mới vào vai trò mẫu chưa sửa).
- Test `TestPermissionsDoc_MatchesCode` và bảng `docs/quyen.md` (cột "Vai trò mẫu nhận").
- `console/src/screens/staff/staffRules.ts` còn danh sách khóa vai trò cũ.
- **40 dòng "Tách quyền" của `phan-quyen-bang-khop.md` chưa có tên khóa mới.** Phải đặt tên khóa và ghi API nào kiểm khóa nào (mỗi API hiện kiểm một khóa) trước khi code; chưa có thì bỏ tích ô mới không chặn được gì.

## Việc 8. Chạy thử trọn luồng

Tạo 4 tài khoản thật trên bản thử, lặp các phép thử của việc 6 với máy chủ thật, thêm: gọi thẳng API của việc không có quyền → bị từ chối. Báo kết quả, commit.

## Đối chiếu, không bỏ mục nào

| Thấy trên Nhanh | Ở plan |
|---|---|
| 6 tab của Nhân viên | Việc 2 (2 tab khóa) |
| Form Tạo mới tài khoản, Gắn tài khoản có sẵn, Nhập từ excel | Việc 2 |
| Bảng 438 chức năng × 14 nhóm, lưu ngay khi tích | Việc 3, bảng khớp ở `phan-quyen-bang-khop.md` |
| Quyền riêng thay hẳn quyền nhóm, nút Lưu, nút Khởi tạo | Việc 4 |
| 18 công tắc, Cài đặt nâng cao theo nhóm và số ngày | Việc 5 |
| Ẩn menu, ẩn mục trong nút, che SĐT, trang không có quyền | Việc 1 |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Nút "Khởi tạo phân quyền mặc định" và mũi tên đỏ cạnh tên nhóm trên Nhanh làm gì chính xác (chưa bấm) | **Chốt 24/12:** nút là thao tác ghi ngay (trang ghi "Hệ thống sẽ lưu phân quyền ngay khi bạn tích chọn"), không bấm thử. CRM: nút đưa bảng quyền của các nhóm về bảng mặc định đã chép của Nhanh, hỏi lại trước khi ghi. Mũi tên đỏ: đã bấm thử 24/12 ở tab Phân quyền (một người), chép sẵn các ô của nhóm; **dựng** theo việc 4. Tab Phân quyền nhóm không có mũi tên này |
| Bật công tắc xem dữ liệu thì màn nhân viên Nhanh đổi ra sao | **Đã bật thử 24/12** bằng tài khoản [TEST]: kết quả ở tệp nội dung mục 5, luật ở việc 5. Chưa thử: công tắc chính "đơn do mình tạo" (áp mọi nhóm), ô số ngày, gắn khách cho một nhân viên rồi xem; ba điểm này làm theo câu mô tả của Nhanh |
| Máy chủ CRM đang cho một người giữ nhiều vai trò; Nhanh mỗi người một nhóm | **Chốt:** theo Nhanh, màn chỉ cho chọn một nhóm |
| Nhóm "Nhân viên vận chuyển" có trong ô chọn của form Nhanh nhưng không có cột trong bảng quyền | **Chốt:** y như Nhanh, có trong ô chọn, không có cột |
| Dòng nào của bảng 438 khớp quyền nào của CRM, cho các module ngoài Đơn hàng | **Đã lập 24/12:** `phan-quyen-bang-khop.md`, đủ 438 dòng. 18 dòng "Chưa rõ" đã xem và thử trên Nhanh cùng ngày, không còn dòng nào chưa rõ (kết quả ở tệp nội dung mục 5) |
| Nhóm "Thành viên bình thường" và "Nhập liệu website" chỉ thấy ở Cài đặt nâng cao; chưa rõ "Nhập liệu website" có phải nhóm Nhập liệu của bảng quyền không | Hiện đủ 15 tên như Nhanh; hỏi hoặc xem lại Nhanh trước khi nối API |
| Mới thử Nhanh bằng một nhóm (Thủ kho), một màn (Đơn hàng) | Thử thêm nhóm khác trên tài khoản [TEST] nếu chủ shop cần |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Chủ shop duyệt plan này 24/12:** "nếu làm giống CRM Nhanh thì duyệt". Chỗ nào khác Nhanh thì phải hỏi lại.

**Đã chốt:**
- **Công tắc "chỉ thấy đơn do mình tạo":** đơn không có người tạo (website, Hộp chat) thì người bị giới hạn không thấy (kỹ thuật: đúng nghĩa của công tắc).
- **Ba nhóm chưa có cột:** hiện đúng như Nhanh. "Nhân viên vận chuyển" có trong ô chọn nhóm, không có cột trong bảng nên không có ô tích nào. "Thành viên bình thường", "Nhập liệu website" chỉ là dòng trong Cài đặt nâng cao, đang khóa.
- **Phạm vi (việc 7, mục a)** (kỹ thuật, theo Nhanh): ô Cửa hàng để trống là toàn shop. Chọn kho thì chỉ lọc dữ liệu theo kho; các ô quyền của nhóm vẫn có hiệu lực đủ. Hộp chat: người có quyền thì thấy mọi Page; gán theo từng Page khóa. Giữ luật không cấp quá quyền của mình; tài khoản chủ đủ quyền nên không vướng.
- **Chuyển đổi (việc 7, mục b):** tên khóa mới của 40 dòng "Tách quyền" và bảng chuyển 6 vai trò cũ sang nhóm mới do phiên Phân quyền viết trong yêu cầu riêng (kỹ thuật).
- **Bảng nút → dòng bảng khớp:** phiên dựng mỗi module lập trước khi dựng màn của module đó (kỹ thuật).
- **Mục Nhân viên trước khi phiên này chạy:** giữ màn đang có.
- **Quyền của Hộp chat và CTV** (Nhanh không có; mặc định, sửa được ở bảng tích ô):

| Quyền | Nhóm có sẵn ô tích |
|---|---|
| `conversation.read`, `conversation.reply` | Giám đốc, Cửa hàng trưởng, Trưởng nhóm CSKH, Chăm sóc khách hàng, Nhân viên bán hàng |
| `conversation.assign`, `conversation.settings`, `channel.manage` | Giám đốc, Trưởng nhóm CSKH |
| `affiliate.*` trừ kỳ chi | Giám đốc, Cửa hàng trưởng |
| `affiliate.payout.prepare` (lập kỳ chi) | Kế toán, Giám đốc |
| `affiliate.payout.approve` (duyệt kỳ chi) | Giám đốc; máy chủ vẫn bắt người duyệt khác người lập |

**Chủ shop chốt 24/12 ("OK theo đề xuất"):**
- **Công tắc "chỉ thấy khách gắn cho mình phụ trách" (việc 5):** khóa, vì CRM chưa có ô người phụ trách của khách. Công tắc xem dữ liệu còn 3 làm, 15 khóa.
- **Đăng nhập:** nhân viên đăng nhập thẳng bằng tên đăng nhập và mật khẩu như Nhanh, không qua Cloudflare Access; có khóa tài khoản khi gõ sai nhiều lần, giới hạn tần suất, mật khẩu băm bằng thư viện chuẩn; 2 lớp làm sau. Trước khi code việc 7 mục 7 phải viết ADR mới thay ADR-35 và yêu cầu riêng (vùng quyền và bảo mật: test trước, reviewer ĐẠT). ADR chưa viết.

**Còn chờ chủ shop:** không.

## Rà 25/12: viết plan kỹ thuật

Plan kỹ thuật: `ky-thuat/phan-quyen-man-hinh.md`, `ky-thuat/phan-quyen-may-chu.md`. Tên khóa mới của các dòng "Tách quyền" và cách chuyển người cũ nằm trong plan máy chủ.

**Chủ shop chốt 25/12:**

| Điểm | Chốt |
|---|---|
| Ai thấy đủ SĐT khách | Theo đúng ô "Hiển thị số điện thoại khách hàng" ở bảng phân quyền. Mặc định như Nhanh: không nhóm nào được tích, chủ shop tự tích |
| In phiếu gửi hàng | Cũng theo ô đó, không có ngoại lệ: người in không có quyền thì SĐT trên phiếu bị che. Người in phiếu cho shipper cần được tích ô này |
| Mật khẩu nhân viên | Ít nhất 12 ký tự |
| Thời gian đăng nhập | 12 giờ không dùng thì phải đăng nhập lại, tối đa 7 ngày |
