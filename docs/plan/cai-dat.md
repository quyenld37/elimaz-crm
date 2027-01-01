# Plan module Cài đặt

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1 đầy đủ, 23/12/2026). Riêng Mẫu in (22/12) và Nguồn đơn hàng (23/12) chủ shop đã chốt. **Giao diện: chủ shop chốt 25/12/2026.** Nội dung của Nhanh: `docs/luong-nhanh/cai-dat.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** Chủ shop tự thêm nhân viên, nối SPX, sửa mẫu in, sửa nguồn đơn mà không cần nhờ kỹ thuật.

**Phạm vi luồng chính** (chủ shop chốt 20/12, thêm nguồn đơn 23/12): Nhân viên và nhóm quyền (theo `phan-quyen.md`, phiên Phân quyền dựng), Cài đặt chung, Đơn hàng và vận chuyển, Mẫu in, Nguồn đơn hàng. Phần còn lại vẫn hiện, có ổ khóa.

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Trang Cài đặt và menu (PR 122)
- [ ] 2. Nhân viên và nhóm quyền: **phiên Cài đặt không dựng**; phiên Phân quyền dựng theo `phan-quyen.md` việc 2 đến 5
- [x] 3. Đơn hàng và vận chuyển (SPX) (PR 122; chưa thử SPX thật)
- [x] 4. Cài đặt chung (PR 122, 138)
- [x] 5. Mẫu in (PR 122; chưa thử in ra giấy)
- [x] 6. Nguồn đơn hàng (PR 122, 113)
- [x] 7. Tự kiểm → chủ shop chốt giao diện (25/12/2026, `bang-chung/cai-dat/`)

Phần B:

- [x] 8. Nối API thật (PR 136)

**Đã chuyển sang `phan-quyen.md`:** việc 9 (sửa quyền của nhóm) nay là `phan-quyen.md` việc 3, làm ở phiên Phân quyền.

**Để sau, đang khóa:**

- [ ] 10. Nhật ký thao tác (✅ lên trang thật 01/01/2027, pull request 469, 470, 472), Việc nền lỗi (khóa)
- [ ] 11. Các mục máy chủ chưa có gì

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Nhân viên: danh sách, thêm, nhóm quyền | Làm, ở phiên Phân quyền | `phan-quyen.md` việc 2 |
| Phân quyền nhóm | Theo `phan-quyen.md` | Chủ shop chốt 23/12: đúng như Nhanh, đủ 14 nhóm; không dùng 6 vai trò mẫu |
| Phân quyền một người, Phân quyền xem dữ liệu | Theo `phan-quyen.md`, việc 4, 5 | Làm (chủ shop 23/12); bản trước ghi khóa |
| Phòng ban, Log profile | Khóa | |
| Cài đặt chung | Làm một phần | Việc 4, chỉ thông tin shop và địa chỉ lấy hàng |
| Bán hàng và xuất nhập kho | Khóa | Nhanh của shop đang tắt "Chặn bán âm"; chủ shop 23/12 (tối): CRM cũng cho bán âm ở đơn nhân viên lên (`don-hang.md`, việc 9). Phiếu xuất tay không được vượt tồn, như Nhanh. Riêng hai ô "số ngày được sửa phiếu XNK", "số ngày được xóa phiếu XNK" của nhóm này mở cùng lúc với Sửa, Xóa phiếu kho (`kho-hang.md`, việc 7) |
| Đơn hàng và vận chuyển: Kết nối dịch vụ | Làm SPX, khóa các hãng khác | Việc 3 |
| Cài đặt đơn hàng, Cài đặt vận chuyển | Hiện đủ mục như Nhanh, mọi mục khóa | Việc 3: đã kiểm máy chủ 24/12, chưa có trường nào khớp |
| Cài đặt phí ship báo khách | Làm | Việc 3; máy chủ làm mới ở việc 8 |
| Khuyến mại vận chuyển, Tài khoản ngân hàng nhận COD, Hóa đơn phí vận chuyển | Khóa | |
| Nguồn đơn hàng | Làm | Việc 6 |
| Mẫu in | Làm 5 loại, khóa hơn 30 loại | Việc 5 |
| Cài đặt nhãn, Zalo, Email, SMS, Thanh toán, Chi nhánh, Đại lý, Hạn sử dụng, Nhập từ excel, Business Tools | Khóa | Việc 11 |

Không mục nào bị bỏ.

---

## Việc 1. Trang Cài đặt và menu

**Mở từ đâu:** menu trái "Cài đặt".

**Hiện gì:** một trang gồm các mục chia nhóm, mỗi mục có tên và một dòng nói để làm gì. Mục làm được đứng trước. Mục khóa chữ mờ, có ổ khóa.

**Bấm từng bước:** bấm mục → mở màn đó; nút Quay lại về trang Cài đặt.

**Khóa gì:** các mục khóa ở bảng trên. **Khi lỗi:** không có quyền thì mục đó ẩn.

**API và cách kiểm:** không cần API. Kiểm với ba nhóm quyền khác nhau (ví dụ Giám đốc, NV bán hàng, Thủ kho): mỗi nhóm thấy đúng mục của mình.

## Việc 2. Nhân viên và nhóm quyền (đã chuyển sang `phan-quyen.md`)

Màn Cài đặt → Nhân viên (6 tab: Nhân viên, Phân quyền, Phân quyền nhóm, Phân quyền xem dữ liệu; Phòng ban, Log profile khóa) tả ở `phan-quyen.md`, việc 2 đến 5. Chỉ `phan-quyen.md` là nguồn: thứ tự tab, ô của form, bước bấm, API đều theo đó.

**Phiên Cài đặt không dựng tab Nhân viên; phiên Phân quyền dựng.** Ở phiên Cài đặt, trang Cài đặt (việc 1) vẫn có mục Nhân viên đúng chỗ; mở màn nào cho mục này trước khi Phân quyền xong thì theo `phan-quyen.md`, mục Rà 24/12 ở cuối tệp.

Thêm nhân viên chỉ nối thật sau `phan-quyen.md` việc 7 mục 7 (đăng nhập bằng tên đăng nhập và mật khẩu): `createStaff`, `checkStaffEmail` hiện theo email.

## Việc 3. Đơn hàng và vận chuyển (SPX)

**Mở từ đâu:** Cài đặt → Đơn hàng và vận chuyển.

**Hiện gì,** ba khối làm, các khối còn lại khóa:
- **Kết nối dịch vụ vận chuyển:** SPX (tên tài khoản, trạng thái, lần kiểm tra gần nhất, tài khoản mặc định của kho). Các hãng còn lại của Nhanh: khóa.
  Thêm 28/12/2026 (chủ shop chọn tự lập tệp địa chỉ SPX): dòng **Địa giới SPX**, còn bao nhiêu tỉnh, phường xã chưa khớp và nút Đồng bộ địa giới (`syncCarrierLocations`, `listUnmappedLocations`); chỉ hiện khi có tài khoản SPX đang nối.
- **Cài đặt vận chuyển,** đúng các mục của Nhanh (đã xem từng ô tối 23/12, `docs/luong-nhanh/cai-dat.md`): Khai giá hàng hóa; Hàng dễ vỡ; Giao hàng một phần; Tự động thêm ghi chú khi gửi sang hãng; Cho khách xem hàng; Lấy SĐT của nhân viên tạo đơn; Chọn kho lấy hàng khác; Trạng thái đơn khi gửi hãng bị lỗi; Trạng thái đơn sau khi gửi hãng; Trạng thái đơn sau khi hãng báo Đã chuyển hoàn; Shop tự mang hàng ra bưu cục; Thu phí khi khách từ chối nhận hàng. **Đã kiểm máy chủ 24/12 (`getFulfillmentSettings`, `updateFulfillmentSettings` trong `openapi/openapi.yaml`): cả 12 mục đều khóa.** Máy chủ chỉ có `stuckHours`, `callbackDeadlineHours`, `pollMinutes`, `defaultWeightGramsPerItem`, `quoteValidMinutes`, `returnRisk`, `codOverdueDays`, `agedDays`; không trường nào là mục của Nhanh, nên không hiện ở màn này. Khai giá và Giao hàng một phần dùng được trên từng đơn (`don-hang.md`, việc 5), chưa có cài đặt mặc định của shop. **28/12/2026 (chủ shop: "xử lý cái thu phí khi khách từ chối nhận đi"): mục Thu phí khi khách từ chối nhận hàng đã mở** (`feeOnRefuse`), hai lựa chọn như Nhanh, mức 5.000 đến 100.000đ, mặc định 30.000đ áp cho mọi đơn kể cả tự gửi hãng; còn 11 mục khóa. **Bản trước của plan ghi "ai trả phí, cân nặng mặc định mỗi món, sau bao nhiêu giờ thì coi là chuyển chậm": ba mục này Nhanh không có**, không đưa vào màn này khi chủ shop chưa bảo.
- **Cài đặt đơn hàng,** đúng các mục của Nhanh: Số ngày tạm giữ; Số ngày đang chuyển; Số ngày cho phép nhân viên sửa đơn từ ngày tạo; Chặn đặt hàng theo số có thể bán (shop đang tắt); Cho cập nhật đơn thành công về trước ngày hiện tại; Hiện "Chờ nhập", "Đặt trước" khi xem tồn; Yêu cầu nhập thông tin khách hàng; Tắt tự nhận diện địa chỉ khi dán; Trạng thái đơn khi tạo đơn trả lại; ba mục tự gắn nhân viên bán hàng; Chỉ cho nhân viên xem báo cáo đơn của mình; Tạo phiếu xuất kho thủ công. **Đã kiểm máy chủ 24/12 (`getOrderSettings`, `updateOrderSettings`): cả 14 mục đều khóa.** Máy chủ chỉ có `draftTtlMinutes`, `duplicateWindowMinutes`, `discountApprovalThresholdBp`, `returnWarningDays`, `dailyRevenueTarget`; không trường nào là mục của Nhanh, nên không hiện ở màn này. Mục nào cần mở trước thì chờ chủ shop quyết (cuối tệp). **Bản trước của plan ghi "giữ đơn nháp bao lâu, giảm tay quá bao nhiêu % thì phải duyệt, đơn giống nhau trong bao nhiêu phút thì coi là trùng": ba mục này Nhanh không có.** Riêng duyệt giảm giá: **chủ shop 23/12 (tối): không bắt duyệt, không có trạng thái chờ duyệt**; màn Cài đặt không có ô này (`don-hang.md`, việc 9).
- **Cài đặt phí ship báo khách:** bảng Tên, Điều kiện, Phí, Độ ưu tiên, Trạng thái; menu Sửa, Xóa, Copy. Như Nhanh (`docs/luong-nhanh/cai-dat.md`): điều kiện theo giá trị đơn, số lượng sản phẩm, tỉnh thành; nhiều dòng cùng thỏa thì lấy theo độ ưu tiên 1 đến 30.

**Bấm từng bước, phí ship báo khách:** Thêm mới → nhập tên, điều kiện, phí, độ ưu tiên → Lưu → dòng mới áp cho đơn tạo sau đó. Sửa, Copy mở cùng form. Xóa thì hỏi lại. Form của Nhanh chưa chép từng ô: mở xem Nhanh (chỉ xem) trước khi dựng. **Khi lỗi:** thiếu tên, phí không phải số từ 0, độ ưu tiên ngoài 1 đến 30 → đỏ dưới ô.

**Bấm từng bước, nối SPX:**
1. Thêm tài khoản SPX → chọn kho → **chủ shop tự dán khóa kết nối** → Lưu.
2. Bấm Kiểm tra kết nối → "Đã kết nối", hoặc nói sai ở đâu.
3. Đặt làm mặc định cho kho → từ đó nút Gửi hãng dùng tài khoản này.
4. Tạm dừng → không gửi đơn mới; đơn đang đi vẫn cập nhật.

**Khóa gì:** các hãng khác; Khuyến mại vận chuyển, Tài khoản ngân hàng nhận COD, Hóa đơn phí vận chuyển; Tự gửi hãng (`giao-hang.md`, việc 4).

**Khi lỗi:** sai khóa → "SPX không nhận khóa này", không hiện lại khóa. Khóa đã lưu không bao giờ hiện ra màn hình. Số ngoài khoảng cho phép → đỏ dưới ô. Kho chưa có địa chỉ lấy hàng → nhắc, kèm link sang việc 4.

**API và cách kiểm:** `listCarrierAccounts`, `createCarrierAccount`, `updateCarrierAccount`, `putCarrierCredentials`, `checkCarrierAccount`, `setCarrierAccountStatus`, `syncCarrierLocations`, `getFulfillmentSettings`, `updateFulfillmentSettings`, `getOrderSettings`, `updateOrderSettings`.
Thiếu: bảng phí ship báo khách (việc 8). Kiểm: sai khóa, hai tài khoản một kho, tạm dừng khi còn đơn đang đi. Từng ô trong Cài đặt đơn hàng, Cài đặt vận chuyển của Nhanh đã xem tối 23/12 và chép ở `docs/luong-nhanh/cai-dat.md`. Shop đang nối ba hãng trên Nhanh (Viettel Post, SPX Express, Best Express); chủ shop 23/12 (tối): CRM hiện chỉ tích hợp SPX.

## Việc 4. Cài đặt chung

**Mở từ đâu:** Cài đặt → Cài đặt chung.

**Hiện gì:**
- **Thông tin shop:** tên shop, SĐT, địa chỉ; dùng để in lên phiếu. Như Nhanh (chủ shop chốt 28/12/2026): SĐT, địa chỉ để trống thì phiếu lấy theo Địa chỉ lấy hàng của kho xử lý đơn; chỉ điền khi muốn in khác.
- **Thông tin hộ kinh doanh:** tên hộ, địa chỉ, mã số thuế, địa điểm kinh doanh; dùng để in sổ kế toán (`ke-toan.md`). Khóa: Sổ kế toán đang khóa menu, chưa làm (chủ shop 24/12).
- **Địa chỉ lấy hàng của kho:** người giao, SĐT, địa chỉ, tỉnh, phường xã.
- Các nhóm của Nhanh, khóa: Sản phẩm, Kế toán, Bảo hành, Xác thực SĐT, Open API, Bảo mật, Doanh nghiệp.

**Bấm từng bước:** sửa → Lưu. Địa chỉ lấy hàng mới áp cho đơn gửi hãng sau đó, đơn đã gửi giữ địa chỉ cũ.

**Khóa gì:** đã ghi trên. **Khi lỗi:** thiếu phường xã → đỏ dưới ô, vì SPX cần. Người khác vừa sửa → tải lại, không đè.

**API và cách kiểm:** `getWarehousePickup`, `setWarehousePickup`, `listAdminUnits`: đủ. Thiếu: chỗ lưu thông tin shop (việc 8). Kiểm: đổi địa chỉ rồi gửi thử một đơn giả, in thử phiếu.

## Việc 5. Mẫu in, làm như Nhanh (chủ shop chốt 22/12/2026)

Module Đơn hàng in bằng mẫu cố định (`don-hang.md`, việc 6). Việc này cho shop tự sửa các mẫu đó.

**Mở từ đâu:** Cài đặt → Mẫu in.

**Hiện gì,** như Nhanh: chọn cửa hàng, loại phiếu, mẫu (khổ giấy), hãng vận chuyển (chỉ phiếu gửi A4/A5), số bản in từ 1 đến 5; bên trái là ô soạn mẫu, bên phải là bản xem trước; nút Từ khóa; tab Lịch sử mẫu in.

**Bấm từng bước:** chọn loại phiếu → sửa nội dung, chèn từ khóa → bản xem trước đổi theo → Lưu → lần in sau dùng mẫu mới. Có nút về mẫu gốc.

**Làm ngay:** Phiếu gửi A4/A5, Phiếu gửi K80, 4 phiếu 1 trang A4, In nhãn (105 x 60 mm), Phiếu trả hàng.

**Khóa gì:** hơn 30 loại phiếu còn lại của Nhanh (hóa đơn, báo giá, xuất nhập kho, chuyển kho, bảo hành, thu chi, nhặt hàng sàn).

**Khi lỗi:** gõ sai từ khóa → tô đỏ, không cho lưu. Mẫu dài hơn khổ giấy → cảnh báo ở bản xem trước.

**API và cách kiểm:** backend chưa có chỗ lưu mẫu, phải làm mới, kèm lịch sử. Nội dung mẫu do người dùng soạn nên phải lọc mã độc trước khi in. Kiểm: sửa mẫu rồi in thử cả 5 loại.

**Mẫu gốc:** chép theo mẫu đang có trên Nhanh. Phiếu gửi A4/A5 dùng mẫu của SPX (`don-hang.md`, việc 6). Các hãng khác làm khi CRM nối hãng đó.

**Lịch sử mẫu in,** như Nhanh: loại mẫu, người tạo, ngày tạo, nút xem so sánh mẫu cũ và mới; lọc theo kiểu mẫu, người tạo, ngày. Shop có sửa Phiếu gửi A4/A5, lần gần nhất 19/11/2026.

## Việc 6. Nguồn đơn hàng (chủ shop chốt 23/12/2026)

Shop tự thêm, sửa tên, ẩn nguồn đơn (Facebook, Zalo, Live…). Nút "Thêm nguồn" ở form đơn đang khóa, mở khi việc này xong.

**Mở từ đâu:** Cài đặt → Nguồn đơn hàng; nút Thêm nguồn ở form Thêm đơn.

**Hiện gì,** như Nhanh: lọc Tên, Trạng thái; Ngày tạo (khóa). Bảng: Tên, Trạng thái, menu; ID, Người tạo, Ngày tạo khóa trong nút Cột vì máy chủ chưa trả về. Popup thêm chỉ có một ô Tên*.

**Bấm từng bước:** Thêm mới → gõ tên → Lưu → chọn được ngay ở form đơn. Sửa tên → đơn cũ hiện tên mới. Ẩn → không chọn được cho đơn mới, đơn cũ giữ nguyên.

**Khóa gì:** Xóa (máy chủ chỉ cho ẩn), Nhập excel, Xuất dữ liệu. Đã xem lại màn này trên Nhanh tối 23/12: lọc "Tên hoặc mã", Ngày tạo, Trạng thái; cột ID, Tên, Người tạo, Ngày tạo, Trạng thái; 16 nguồn.

**Khi lỗi:** tên trống, trùng tên → đỏ dưới ô.

**API và cách kiểm:** `listTrafficSources`, `createTrafficSource`, `updateTrafficSource`: đủ. Kiểm: ẩn nguồn đang có đơn, thêm ngay lúc đang lên đơn mà không mất đơn.

## Việc 7. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375 (thêm nhân viên kiểm ở `phan-quyen.md` việc 6, không kiểm ở đây): nối SPX giả, kiểm tra kết nối → sửa địa chỉ lấy hàng → thêm nguồn đơn → sửa một mẫu in → lên một đơn dùng đủ các cài đặt đó.

## Việc 8. Nối API thật

- **Phải làm mới ở máy chủ:** thông tin shop (thiết kế sẵn chỗ cho thông tin hộ kinh doanh); bảng phí ship báo khách; chỗ lưu mẫu in và lịch sử.
- **Đăng nhập:** thêm nhân viên trong CRM chỉ mở quyền; việc người đó đăng nhập được vào địa chỉ web hay không còn tùy lớp khóa ở máy chủ. Kiểm lúc chạy thử thật. **Chủ shop 24/12: đổi sang đăng nhập bằng tên đăng nhập và mật khẩu như Nhanh;** chi tiết và việc máy chủ ở `phan-quyen.md`. **Thêm nhân viên chỉ nối thật sau `phan-quyen.md` việc 7 mục 7;** phiên Cài đặt không nối `createStaff`, `checkStaffEmail`.
- Quyền là vùng rủi ro: viết test trước, agent `reviewer` ĐẠT rồi mới commit.
- Nối SPX thật, tạo tài khoản thật: cần OK riêng của chủ shop, chủ shop tự nhập khóa.

---

## Việc 9. Sửa quyền của nhóm (đã chuyển sang `phan-quyen.md`)

**Đã thay bằng `phan-quyen.md`, việc 3** (bảng tích ô của 14 nhóm quyền, như Nhanh), làm ở phiên Phân quyền. Luồng cũ "thêm vai trò, đặt tên, tích quyền" đã bỏ khỏi plan này, không dựng.

## Việc 10. Nhật ký thao tác (làm 01/01/2027), Việc nền lỗi (khóa, để sau)

Chủ shop 01/01/2027: "làm nhanh thì làm đi". Nhật ký thao tác mở ở Cài đặt → Hệ thống, ai có quyền `audit.read` thì thấy. Lọc theo khoảng ngày, người làm, loại thao tác, loại mục; 50 dòng mỗi trang; đơn, khách, sản phẩm có link "Mở xem". Sức khỏe hệ thống, Sự kiện lỗi, Tệp bị mất chưa có màn nên chuyển thành mục khóa.

Nhanh có Log profile; hai màn này lấy theo máy chủ CRM. **Mở từ đâu:** Cài đặt → nhóm Hệ thống, chỉ tài khoản chủ thấy.

**Hiện gì:** Nhật ký: ai, làm gì, lúc nào, ở đâu; chỉ ghi tên ô bị đổi, chưa ghi giá trị cũ và mới. Việc nền lỗi: việc, lỗi gì, đã thử mấy lần, nút Chạy lại.

**Bấm từng bước:** lọc theo người, ngày; bấm Chạy lại thì hỏi lại trước. **Khóa gì:** không có. **Khi lỗi:** việc đã được người khác chạy lại → tải lại.

**API và cách kiểm:** `listAuditLogs`, `countAuditLogs`, `listAuditActors`, `listJobs`, `retryJob`. Kiểm: không có SĐT, địa chỉ khách trong nhật ký.

## Việc 11 (khóa, để sau). Các mục máy chủ chưa có gì

Phòng ban (Nhanh có 7), Cài đặt nhãn, Zalo gửi tin mẫu, Email, SMS, Thanh toán, Chi nhánh, Đại lý, Hạn sử dụng, nhập Excel gộp một chỗ, Business Tools, các công tắc Bán hàng và xuất nhập kho. Cột và form đã chép ở `docs/luong-nhanh/cai-dat.md`.

Cài đặt riêng của Hộp chat, Live, CTV nằm trong plan của từng module đó.

## Cửa hàng (kho) khai báo ở đâu (chủ shop hỏi 24/12)

- **Trên Nhanh** (xem 24/12): shop có đúng một cửa hàng tên "Elimaz". Ô lọc Cửa hàng ở Tổng quan, Đơn hàng, Sản phẩm, Báo cáo chỉ có một lựa chọn này. Trong menu Cài đặt không có màn danh sách cửa hàng; mục Chi nhánh đang trống, 0 dòng. Chỗ tạo cửa hàng trên Nhanh chưa tìm thấy trong trang quản trị (đã mở Cài đặt chung, Chi nhánh).
- **Trên CRM:** máy chủ tự tạo một kho "Kho chính" lúc cài đặt và có API xem danh sách kho (`listWarehouses`). **Chưa có API và chưa có màn để tạo, đổi tên, đóng kho.** Plan trước đây chưa ghi mục này.
- **Làm:** mọi ô lọc Cửa hàng, ô Kho hàng trên các màn hiện và chọn sẵn kho duy nhất; có kho thứ hai thì tự thành danh sách chọn.
- **Khóa:** Cài đặt → Cửa hàng (thêm, đổi tên, đóng kho). Lý do: shop chỉ có một cửa hàng, cả trên Nhanh. Mở khi shop cần kho thứ hai hoặc muốn đổi tên kho; lúc đó phải thêm API ở máy chủ.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Form Thêm nhân viên, từng ô của Cài đặt đơn hàng, Cài đặt vận chuyển, Business Tools trên Nhanh | Form Thêm nhân viên, Cài đặt đơn hàng, Cài đặt vận chuyển: đã xem tối 23/12 (`docs/luong-nhanh/cai-dat.md`). Business Tools: chưa mở, đang khóa |
| Bảng phí ship báo khách shop đang để giá nào | Trên Nhanh shop có đúng 1 dòng phí cố định (`docs/luong-nhanh/cai-dat.md`). Không chuyển dữ liệu Nhanh sang, nên CRM dựng bảng trống; chủ shop tự thêm dòng lúc chạy thử |
| 14 nhóm quyền của Nhanh có cần đủ trong CRM không | **Chủ shop chốt 23/12:** đúng như Nhanh, đủ 14 nhóm. Theo `phan-quyen.md`, không dùng 6 vai trò mẫu |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Cài đặt đơn hàng, Cài đặt vận chuyển (việc 3):** hiện đủ mục như Nhanh, khóa hết (luật: máy chủ chưa có thì khóa; đã kiểm `getOrderSettings`, `getFulfillmentSettings`). Mở mục nào thì chủ shop nói, mỗi mục là một việc máy chủ.
- **Mục Nhân viên trước khi phiên Phân quyền dựng:** giữ màn đang có, không sửa (kỹ thuật).
- **Hộp chat:** trang Cài đặt thêm một nhóm "Hộp chat" với hai mục Hộp chat và Kênh kết nối (`hop-chat.md` việc 6, 7; phần CRM thêm, plan Hộp chat đã duyệt).

**Còn chờ chủ shop:** không.

## Rà 25/12: viết plan kỹ thuật

Plan kỹ thuật: `ky-thuat/cai-dat-man-hinh.md`, `ky-thuat/cai-dat-may-chu.md`. Xem lại Nhanh (chỉ xem), form phí ship báo khách có nhiều ô hơn việc 3 ghi. **Làm:** ngày bắt đầu, ngày kết thúc, giá trị đơn, số lượng, khối lượng, tỉnh và xã, Phí cố định, Miễn phí. **Khóa:** Kênh bán Website và Vpage, địa chỉ 3 cấp, Lấy theo bảng giá hãng, Liên hệ sau, Chọn hãng. Lý do: website tự tính phí, CRM mới nối SPX và chưa có giá SPX thật.
