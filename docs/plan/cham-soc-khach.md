# Plan module Chăm sóc khách

Trạng thái: **chủ shop duyệt 28/12/2026**. Đợt 1: chủ shop chốt giao diện 28/12, đã nối API thật, lên trang thật 29/12 (bản `a3a93adcd`). Đợt 2: chủ shop chốt giao diện và cho nối API 29/12, đã nối API thật, lên trang thật 29/12 (bản `844eb00c0`). Thuộc menu Khách hàng (`khach-hang.md`, việc 13).
Nội dung của Nhanh: `docs/luong-nhanh/khach-hang.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** mỗi sáng mở một màn là biết hôm nay cần gọi, nhắn ai, vì sao; làm xong bấm một chạm là ghi xong.

**Ví dụ:** chị A nhận áo ngày 1. Ngày 4, tên chị nằm trong Việc hôm nay: "Hỏi thăm sau nhận, đơn DH…, áo size M". Nhân viên gọi, chị nói áo chật. Bấm Gặp được → Chật, rộng → Lưu. CRM hỏi "Tạo yêu cầu đổi hàng?". Việc mời chị mua thêm tạm dừng tới khi đổi xong.

## Chủ shop đã chốt (16/12, giữ nguyên)

- Nhóm khách tự cấu hình, tự phân loại: là nhãn có điều kiện (`khach-hang.md`, việc 8).
- Tặng mã theo nhóm: mỗi khách một mã riêng; mỗi nhóm có mức giảm mặc định.
- Không có bước nhận việc: ai thấy thì làm, xong ghi tên người làm.
- Số tin chăm sóc tối đa mỗi khách mỗi tuần cài được, mặc định 2.
- Gửi tự động qua trang Facebook, Zalo OA, không dùng nick cá nhân. Đường gửi: Facebook qua Pancake, Zalo nối thẳng theo SĐT (chủ shop chốt lại 29/12, việc 10).
- Không làm: điểm thưởng, app khách hàng, video.

## Học được gì từ bên khác

| Bên | Cách làm hay | CRM lấy gì |
|---|---|---|
| Nhanh | Ghi lịch sử chăm sóc theo Hình thức, Lý do. Không tự sinh việc | Lịch sử (việc 4), Lý do (việc 5) |
| Getfly | Lịch chăm sóc tự sinh khi có đơn; gọi không được thì tự hẹn lại, có số lần và số ngày; báo cáo theo lịch | Việc 1, 2, 3, 9 |
| MISA, Pancake CRM | Việc có hạn, quá hạn nổi lên đầu | Việc 1 |
| HubSpot | Kết quả gọi bấm một chạm: gặp, bận, không nghe, sai số | Việc 2 |
| Gorgias | Thấy người khác đang mở cùng một khách | Việc 2, thay cho bước nhận việc |
| Klaviyo | Khách mua lại thì tự rời kịch bản; báo khi hàng về đúng size | Việc 3, 8 |
| KiotViet | Nhóm khách tự cập nhật | Việc 6 |

Omnisend công bố tỷ lệ mua từ email tự động: báo hàng về 6,72%, nhắc giỏ bỏ quên 1,72%, hỏi ý kiến 0,98%, kéo khách cũ 0,54%. Đây là email quốc tế, chỉ dùng để xếp thứ tự, không phải số dự báo cho shop.

**Thấy có nhưng không làm:** chấm điểm khách nhiều nhóm, kéo thả kịch bản, tổng đài và AI gọi, chia việc tự động, hạng thẻ, chấm điểm nhân viên. Shop 1–2 người dùng, thêm vào chỉ tốn công cài.

## Tiến độ

Đợt 1, đủ để dùng hằng ngày, không gửi tin tự động:

- [x] 1. Việc hôm nay ✅ `listCareTasks`, `countCareTasks`, `createCareTask`; test `TestCareAPI`
- [x] 2. Làm một việc, ghi kết quả ✅ `recordCareResult`, `editCareResult`; test `TestCareRecord`, `TestCareEdit`
- [x] 3. Kịch bản: máy tự sinh việc ✅ lịch `conversation.care` mỗi 10 phút; test `TestCareRun_Orders`, `TestCareRun_Sales`, `TestCareRules`
- [x] 4. Lịch sử chăm sóc ✅ `listCareHistory`; test `TestCareHistoryAndDetail`
- [x] 5. Lý do chăm sóc ✅ `listCareReasons`, `createCareReason`, `updateCareReason`, `orderCareReasons`; test `TestCareAPI`

**Màn đợt 1 khác plan ở đâu** (chủ shop chốt cùng giao diện 28/12):
- Quà sinh nhật chưa có màn nên dòng này còn khóa.
- Thứ tự phản hồi đổi bằng nút lên, xuống, không kéo: bấm được cả trên điện thoại.
- Thêm ô "Liên hệ bằng" ở phần ghi kết quả, vì Lịch sử cần Hình thức.
- Ô lọc là "Người làm gần nhất": việc chưa giao cho ai nên không có người phụ trách.
- Việc Xử lý không hài lòng mà khách vẫn chưa hài lòng: việc còn mở, hạn hôm sau, không thêm việc mới.

Đợt 2:

- [x] 6. Nhóm khách ✅ `listCareGroups`, `previewCareGroup`, `createCareGroup`, `updateCareGroup`, `deleteCareGroup`; test `TestCareGroups`, `TestCareGroupPreview_IdleDays`, `TestCareGroupsAPI`; kịch bản VIP: `TestCareRun_VIP`
- [x] 7. Tặng mã theo nhóm ✅ `previewCareGift`, `giveCareGift`; test `TestGiveCareCodes`, `TestSplitGift`, `TestCareGroupsAPI`
- [x] 8. Khách chờ hàng về ✅ `listCareWaits`, `createCareWait`, `cancelCareWait`; test `TestCareWaits_Restock`, `TestCareWaits_CreateCancelList`
- [x] 9. Báo cáo chăm sóc ✅ `getCareReport`, `listCareReportRows`; test `TestCareReport`

Cách máy làm ở đợt 2:
- Năm nhóm gợi ý có sẵn và tắt sẵn; chủ shop xem số rồi bật. Nhóm VIP không xóa được khi kịch bản VIP đang bật.
- Tồn được xem 10 phút một lần. Về mấy cái thì báo bấy nhiêu khách, ai hỏi trước báo trước.
- Khách vừa thuộc VIP vừa lâu chưa mua chỉ nhận một việc, của kịch bản VIP.
- Tặng mã tính lại số khách lúc bấm; nhóm đông hơn số đã xem thì không tạo mã, đếm lại cho xem.

Chỗ chọn khi dựng màn (chủ shop chốt 29/12):
- Tặng mã gộp xem trước và xác nhận vào một popup; giảm theo % bắt buộc có mức giảm tối đa để tính được tổng tiền.
- Nhóm đang tắt thì chưa tặng mã được; popup vẫn báo bật thì có bao nhiêu khách.
- Báo cáo: dưới 20 việc hay 20 khách thì chỉ hiện số lượng, không hiện %. Danh sách bên dưới tối đa 50 việc.
- Lọc theo nhóm ở Danh sách khách hàng thay mục khóa "Nhóm".

Đợt 3, đã chốt kênh gửi 29/12; còn khóa tới khi chốt 14 luật và shop có gói Zalo OA:

- [ ] 10. Gửi tự động

**Khác thứ tự đã chốt 16/12** (nhóm khách → tặng mã → kịch bản → gửi tự động), chủ shop OK 28/12:
- **Được:** hỏi thăm và xử lý khách không hài lòng chạy ngay từ đơn đầu tiên trong CRM.
- **Mất:** tặng mã theo nhóm có chậm hơn một đợt.
- **Tốn:** không thêm việc, chỉ đổi thứ tự.
- **Cách khác:** giữ đúng thứ tự cũ. CRM đang bắt đầu bằng dữ liệu sạch nên lúc đầu các nhóm gần như trống.

## Việc 1. Việc hôm nay

**Mở từ đâu:** menu Khách hàng → Chăm sóc khách hàng, có số việc quá hạn cộng hôm nay. Vào là tab Việc hôm nay.

**Hiện gì:**
- **Ba nhóm:** Quá hạn, Hôm nay, 7 ngày tới. Trong mỗi nhóm: khách không hài lòng trước, rồi đơn hoàn, rồi hạn gần nhất.
- **Mỗi dòng:** Khách, SĐT · Việc gì (ví dụ "Hỏi thăm sau nhận") · Vì sao (mã đơn, món, size, ngày giao) · Hạn · Liên hệ bằng gì · nút Làm.
- **Liên hệ bằng gì:** "Nhắn được tới 14:05" khi khung chat còn mở; hết khung thì "Gọi điện". Tính từ hội thoại thật, không để nhân viên tự đoán.
- **Lọc:** loại việc, người làm, SĐT hoặc tên.
- **Gom vào đây, bấm mở đúng màn cũ:** Quà sinh nhật cần nhắn (`khuyen-mai.md`, việc 8). Cùng một dữ liệu, không chép.
- **Không gom:** đơn giao thất bại, nằm ở Cần gọi lại (`giao-hang.md`, việc 2). Một khách không hiện ở hai nơi vì cùng một lần giao.

**Bấm từng bước:** mở màn → bấm Làm ở dòng đầu → việc 2 → lưu xong dòng đó rời danh sách, sang dòng kế. Nút **Thêm việc:** chọn khách → việc gì → hạn → ghi chú → Lưu.

**Khóa gì:** giao việc cho người khác, làm hàng loạt, xuất Excel.

**Khi lỗi:** không có việc → "Hôm nay không còn việc nào". Mất mạng → giữ danh sách cũ, nút Tải lại.

**API và cách kiểm:** thiếu, làm mới `listCareTasks`, `countCareTasks`, `createCareTask`. Dùng lại `listBirthdayTodo`. Kiểm: 0, 1, 60 việc; tên dài; khách không có SĐT; khách không có hội thoại; khung chat hết đúng lúc đang mở; 1512 và 375.

## Việc 2. Làm một việc, ghi kết quả

**Mở từ đâu:** nút Làm ở việc 1; nút Ghi chăm sóc trong popup khách.

**Hiện gì:** popup hai phần.
- **Trái:** khách, thanh nhận/hoàn, đơn liên quan, 3 lần chăm sóc gần nhất, gợi ý nên nói gì.
- **Phải:** nút Gọi, nút Mở hội thoại, rồi phần ghi kết quả.
- Người khác đang mở cùng việc thì hiện tên người đó. Không chặn.

**Bấm từng bước:**
1. Gọi hoặc nhắn khách.
2. Bấm một kết quả liên hệ:

| Kết quả | Hỏi thêm | Sau khi lưu |
|---|---|---|
| Gặp được | Phản hồi của khách (dưới) | Xong |
| Không nghe máy | không | Tự hẹn lại hôm sau, tối đa 2 lần, rồi tự đóng |
| Hẹn lại | ngày giờ | Tới giờ nổi lên lại |
| Sai số | không | Xong, hồ sơ khách hiện "SĐT sai" |
| Không muốn liên hệ | hỏi lại một lần | Xong, bật Không liên hệ, đóng mọi việc khác của khách |

3. Gặp được thì chọn phản hồi: Hài lòng · Chật, rộng · Chất không ưng · Hàng lỗi · Muốn đổi, trả · Khác. Ghi chú không bắt buộc.
4. Không hài lòng → việc chưa đóng hẳn: tạo việc **Xử lý không hài lòng**, hạn trong ngày. Muốn đổi, trả → hỏi "Tạo yêu cầu đổi trả?" và mở màn có sẵn.
5. Lưu → ghi tên người làm, giờ làm. Bấm nhầm → Sửa kết quả trong ngày, của chính mình.

**Khóa gì:** gửi tin ngay trong popup (bấm Mở hội thoại để nhắn). Ghi âm cuộc gọi.

**Khi lỗi:** người khác vừa làm xong → "… đã làm lúc 10:20", hiện kết quả của họ, không ghi đè. Hẹn lại mà chưa chọn giờ → đỏ dưới ô.

**API và cách kiểm:** đã có `createCallLog`, `listCustomerCalls` (kết quả gọi, hẹn gọi lại), `setCustomerDoNotContact`. Thiếu `recordCareResult`, cột phản hồi, tự hẹn lại. Một cuộc gọi chỉ ghi một chỗ: kết quả việc dùng lại dòng cuộc gọi, không tạo hai lịch sử, không tạo thêm nhắc việc ở Hộp chat. Kiểm: hai người lưu cùng lúc, không nghe 3 lần, bấm Lưu hai lần, không muốn liên hệ khi còn 2 việc khác.

## Việc 3. Kịch bản: máy tự sinh việc

**Mở từ đâu:** tab Kịch bản trong màn Chăm sóc khách hàng.

**Hiện gì:** mỗi kịch bản một dòng: công tắc, tên, "khi nào", "sau bao nhiêu ngày", gợi ý nên nói, số việc đang mở. Trên cùng: số lần liên hệ tối đa mỗi khách mỗi tuần (mặc định 2).

| Kịch bản | Khi nào sinh việc | Mặc định | Tự đóng khi |
|---|---|---|---|
| Hỏi thăm sau nhận (gộp lời cảm ơn) | 3 ngày sau khi giao | Bật | Khách đã gửi yêu cầu đổi trả |
| Sau đơn hoàn, từ chối nhận | Ngay khi đơn hoàn, hạn 24 giờ | Bật | |
| Xử lý không hài lòng | Từ kết quả ở việc 2, hạn trong ngày | Bật, không tắt được | |
| Mời mua lần 2 | 30 ngày chưa mua lại, khách có 1 đơn, đã hài lòng hoặc chưa phản hồi | Tắt | Khách mua |
| Kéo khách quay lại | Quá 2 lần nhịp mua của chính khách, tối thiểu 45 ngày | Tắt | Khách mua hoặc nhắn |
| VIP lâu chưa mua | Như trên, chỉ nhóm VIP | Tắt, 45 ngày; nhóm VIP phải bật | Khách mua |

**Luật chống làm phiền,** máy tự giữ:
- Mỗi khách chỉ một việc đang mở cho mỗi kịch bản; hai đơn giao cùng tuần thì gộp một việc.
- Đang có việc không hài lòng thì dừng mọi việc mời mua.
- Khách bật Không liên hệ thì không sinh việc nào.
- Thêm cờ riêng **Không nhận quảng cáo:** chỉ chặn việc mời mua, vẫn hỏi thăm và xử lý lỗi.
- Đủ số lần trong tuần thì việc mời mua lùi sang tuần sau. Việc không hài lòng và đơn hoàn không bị lùi.

**Bấm từng bước:** bật công tắc hoặc đổi số ngày → xem trước "khoảng … việc mỗi tuần, theo 30 ngày qua" → Lưu.

**Khóa gì:** tự tạo kịch bản mới, nhiều bước, gửi tin (việc 10).

**Khi lỗi:** số ngày ngoài 1 đến 365 → đỏ dưới ô. Tắt kịch bản còn việc mở → hỏi giữ hay đóng các việc đó.

**API và cách kiểm:** thiếu, làm mới `listCareRules`, `updateCareRule`, việc chạy nền mỗi giờ. Chỉ tính đơn trong CRM, **chỉ đơn giao sau lúc bật**, nên bật không làm đổ hàng trăm việc cũ. Kiểm: chạy hai lần không sinh trùng, hoàn sau khi đã sinh việc hỏi thăm, khách vừa gộp hồ sơ, đổi 3 ngày thành 5 ngày khi đang có việc.

## Việc 4. Lịch sử chăm sóc

**Mở từ đâu:** tab Lịch sử trong màn Chăm sóc khách hàng; tab Lịch sử chăm sóc trong popup khách.

**Hiện gì,** như Nhanh: lọc ID, Ngày, Hành động, Hình thức, Lý do, SĐT; cột Khách, Hành động, Chi tiết, Mô tả, Người tạo. Hình thức là Gọi điện, Nhắn tin, Gặp tại shop. Hành động là kết quả liên hệ ở việc 2.

**Bấm từng bước:** bấm dòng → mở popup kết quả, chỉ xem. Bấm khách → popup khách.

**Khóa gì:** nhập, xuất Excel.

**Khi lỗi:** lọc không ra → "Không có lần chăm sóc nào khớp", nút Xóa lọc.

**API và cách kiểm:** một phần có ở `listCustomerCalls` (theo từng khách); thiếu danh sách cả shop `listCareHistory`. Kiểm: 0, 1, 200 dòng, khách đã gộp, khách đã xóa.

## Việc 5. Lý do chăm sóc

**Mở từ đâu:** nút Cài đặt trong màn Chăm sóc khách hàng.

**Hiện gì:** danh sách phản hồi ở việc 2: Tên, Hài lòng hay không, Đang dùng. Sáu mục có sẵn. Nhanh có thêm danh sách Hình thức riêng; shop mới có 1 dòng nên CRM để ba hình thức cố định.

**Bấm từng bước:** Thêm → tên → hài lòng hay không → Lưu. Kéo để đổi thứ tự nút.

**Khóa gì:** xóa mục đã dùng (chỉ tắt được, để lịch sử không mất chữ).

**Khi lỗi:** trùng tên → báo dưới ô.

**API và cách kiểm:** thiếu, làm mới `listCareReasons`, `saveCareReason`. Kiểm: tên dài, tắt mục đang dùng, 12 mục ở 375.

## Việc 6. Nhóm khách

**Mở từ đâu:** tab Nhóm khách trong màn Chăm sóc khách hàng.

**Hiện gì:** mỗi nhóm một dòng: tên, điều kiện viết thành câu, số khách, % doanh số, Đang bật. Có sẵn 5 nhóm gợi ý, chủ shop sửa số rồi mới bật:

| Nhóm | Điều kiện gợi ý |
|---|---|
| Mới | 1 đơn đã nhận, trong 30 ngày |
| Quen | Từ 2 đơn, mua trong 90 ngày |
| VIP | Tổng chi từ mức chủ shop đặt |
| Sắp mất | Từ 2 đơn, quá 90 ngày chưa mua |
| Hay hoàn | Từ 2 đơn hoàn |

**Bấm từng bước:** bấm nhóm → sửa điều kiện (tối đa 10) → xem trước số khách → Lưu → máy tự gắn, tự gỡ. Bấm số khách → danh sách khách đã lọc.

**Khóa gì:** điều kiện theo size, màu, món đã mua. Máy chủ mới có 6 trường: số đơn, số đơn đã giao, số đơn hoàn, tổng chi, số ngày chưa mua, tỷ lệ hoàn.

**Khi lỗi:** trùng tên → báo dưới ô. Xóa nhóm đang dùng cho kịch bản → báo tên kịch bản.

**API và cách kiểm:** nhãn và điều kiện có đủ (`listCustomerTags`, `getCustomerTagRule`, `putCustomerTagRule`…). Thiếu xem trước số khách và % doanh số. Làm chung với `khach-hang.md` việc 8. Kiểm: đổi VIP từ 5 triệu xuống 4 triệu.

## Việc 7. Tặng mã theo nhóm

**Mở từ đâu:** nút Tặng mã ở dòng nhóm (việc 6).

**Hiện gì:** popup: nhóm, số khách, mức giảm mặc định của nhóm (sửa được), đơn tối thiểu, hạn dùng, tổng tiền giảm tối đa nếu mọi người đều dùng.

**Bấm từng bước:** bấm Tặng mã → xem số khách được tặng và số khách bị bỏ qua, kèm lý do → Xác nhận → mỗi khách một mã riêng, gắn SĐT → sinh việc "Báo mã cho khách" ở Việc hôm nay.

**Khóa gì:** gửi mã tự động (việc 10). Nhóm Hay hoàn không có nút này.

**Khi lỗi:** khách còn mã của đợt trước → bỏ qua, báo số lượng. Khách không nhận quảng cáo → không tặng. Không có quyền `promotion.manage` → ẩn nút.

**API và cách kiểm:** có `createCouponBatch`; thiếu gắn mã theo từng khách của nhóm. Vùng tiền: phải qua `reviewer`. Kiểm: 48 khách có 3 người còn mã → 45 mã; bấm xác nhận hai lần; khách rời nhóm giữa chừng.

## Việc 8. Khách chờ hàng về

**Mở từ đâu:** nút **Báo khi có hàng** ở Hộp chat và popup khách; tab Chờ hàng trong màn Chăm sóc khách hàng.

**Hiện gì:** Khách · món, màu, size · hỏi ngày nào · tồn hiện tại · trạng thái (Đang chờ, Đã về, Đã báo, Đã mua).

**Bấm từng bước:** khách hỏi size hết → bấm Báo khi có hàng → chọn món, size → Lưu. Kho nhập về thì sinh việc trong ngày, ai hỏi trước báo trước.

**Khóa gì:** khách tự đăng ký trên website (làm ở phiên web, sau). Giữ hàng cho khách.

**Khi lỗi:** 10 khách chờ mà về 3 cái → chỉ sinh 3 việc, báo hết thì sinh tiếp. Về rồi lại hết → việc ghi "Vừa hết hàng".

**API và cách kiểm:** thiếu toàn bộ. Kiểm: nhập kho nhiều lần trong ngày, hoàn hàng làm tồn tăng, khách đã mua trước khi báo.

## Việc 9. Báo cáo chăm sóc

**Mở từ đâu:** tab Báo cáo trong màn Chăm sóc khách hàng.

**Hiện gì,** theo khoảng ngày: số việc, làm đúng hạn, gặp được; lý do không hài lòng theo **từng mẫu, từng size** (để biết mẫu nào form chật); khách mua lại trong 30 ngày sau khi được chăm sóc, theo kịch bản. Ghi rõ dưới số: "mua sau khi được chăm sóc, không chắc là nhờ chăm sóc".

**Bấm từng bước:** chọn khoảng ngày → bấm một số → danh sách bên dưới.

**Khóa gì:** xếp hạng nhân viên, xuất Excel. **Khi lỗi:** chưa đủ dữ liệu → hiện số lượng, không hiện %.

**API và cách kiểm:** thiếu, làm mới `getCareReport`. Kiểm: 0 việc, đơn hoàn sau khi mua lại không tính.

## Việc 10 (khóa). Gửi tự động

Trạng thái: **chủ shop chốt kênh gửi 29/12/2026.** 14 luật gửi tin bên dưới còn là đề xuất. Chưa viết mã, chưa gửi tin nào.

### Điều mới biết 29/12: Pancake chat không gửi được tin mẫu ngoài 24 giờ

Tài liệu API của Pancake chat (thứ CRM đang nối) chỉ có tin thường trong hội thoại, trả lời bình luận, nhắn riêng từ bình luận, thẻ TikTok Shop và tin mẫu WhatsApp. **Không có** lệnh gửi Utility Messages, Marketing Messages của Facebook hay ZBS của Zalo. Mới đọc tài liệu, chưa hỏi Pancake. Pancake POS là phần mềm khác, gửi được Zalo theo SĐT, nhưng phải đưa đơn sang đó; CRM đã giữ đơn nên không dùng.

Hỏi thăm rơi vào 3 ngày sau giao, nên phần lớn khách đã quá 24 giờ. Đi qua Pancake thì máy nhắn được rất ít khách.

| Đường gửi | Tới được ai | Tốn | Vướng |
|---|---|---|---|
| Facebook qua Pancake | Khách vừa nhắn trong 24 giờ | 0đ | Rất ít khách ở ngày 3 |
| Facebook, Utility Messages nối thẳng Meta | Khách từng nhắn Page, có ở Việt Nam | Tài liệu không nêu phí | Phải xin Meta quyền `page_utility_messaging`; cấm nội dung bán hàng; chưa rõ câu hỏi thăm có được duyệt không |
| **Zalo, ZBS gửi theo SĐT** | Khách có SĐT dùng Zalo, không cần từng nhắn shop | 300đ mỗi tin thành công, thêm 100đ nếu có nút mở website; chưa VAT | Cần gói OA có mở API, Zalo duyệt từng mẫu; phải nối thẳng Zalo, khác ADR-55 |

### Chủ shop đã chốt 29/12/2026: chia theo kênh nhắn tới được, không theo nguồn đơn

| Khách | Máy làm gì |
|---|---|
| Vừa nhắn Page trong 24 giờ | Nhắn Facebook qua Pancake, không tốn phí gửi |
| Còn lại, dù mua từ Facebook, web hay nguồn khác | Gửi Zalo OA theo SĐT (ZBS) |
| Zalo không gửi được | Thành việc cho nhân viên gọi |
| Đơn sàn (Shopee, TikTok) | Không gửi |

- Mỗi khách chỉ nhận một tin ở một kênh. Không rõ kênh đầu đã gửi chưa thì không gửi kênh kia, thành việc cho nhân viên.
- Khách trả lời ở đâu thì nhân viên trả lời ở đó.
- **Làm Zalo trước,** nhánh Facebook thêm sau vì ít khách rơi vào. Trong lúc chưa có nhánh Facebook, khách vừa nhắn Page cũng nhận tin Zalo.
- Chưa có gói Zalo OA mở API thì nhân viên gọi như hiện tại.
- **Tốn:** 100 đơn giao khoảng 30.000đ chưa VAT, cộng gói OA. Giá gói các nguồn nói khác nhau: xem trong tài khoản OA của shop.

**Các bên khác** (đọc trang hướng dẫn 29/12): [Nhanh](https://pos.manual.nhanh.vn/pos/cai-dat/gui-zalo-zns/cai-dat-gui-zalo), [KiotViet](https://www.kiotviet.vn/gui-tin-nhan-zalo-zns-xac-nhan-mua-hang-tu-dong-ngay-tren-phan-mem-kiotviet/), [Haravan](https://help.haravan.com/docs/customers/automation-marketing/tao-cac-kich-ban-cskh-tu-dong-voi-marketing-automation/), [Sapo](https://www.sapo.vn/blog/tai-kich-hoat-mua-sam-tu-khach-hang-cu) đều gửi qua Zalo OA. [Pancake POS](https://docs.pos.pages.fm/pos/tinh-nang-nang-cao/tin-nhan-tu-dong) gửi cả Messenger, Zalo, SMS theo trạng thái đơn.

### Luật gửi tin (đề xuất, chung cho mọi kênh)

| # | Luật | Đề xuất |
|---|---|---|
| 1 | Kịch bản nào máy được nhắn | Chỉ **Hỏi thăm sau nhận**. Sau đơn hoàn, Xử lý không hài lòng: luôn là người. Mời mua lần 2, Kéo khách quay lại, VIP: máy không nhắn |
| 2 | Nội dung | Cảm ơn, hỏi vừa không. Không giá, không mã, không link sản phẩm, không mời mua |
| 3 | Tin có mã giảm giá | Máy không gửi, thành việc cho nhân viên (đã chốt 28/12) |
| 4 | Giờ gửi | 9h–20h. Rơi ngoài giờ thì dời sang 9h hôm sau |
| 5 | Số lần | Mỗi đơn 1 tin; hai đơn giao cùng tuần gộp 1 tin. Tính vào mức 2 lần liên hệ mỗi khách mỗi tuần |
| 6 | Ai không được nhắn | Khách bật Không liên hệ; đang có việc không hài lòng; đã gửi yêu cầu đổi trả; đơn đã hoàn; khách vừa nhắn mà nhân viên chưa trả lời |
| 7 | Kiểm lúc nào | Kiểm lại toàn bộ luật ngay trước khi gửi, không chỉ lúc xếp lịch |
| 8 | Khách trả lời | Máy dừng, chuyển cho nhân viên. Máy không tự trả lời tiếp |
| 9 | Khách xin dừng | Dừng ngay, bật Không liên hệ, ghi ngày giờ |
| 10 | Gửi không được | Không gửi lại. Thành việc gọi cho nhân viên trong ngày, ghi rõ vì sao. Không rõ đã gửi chưa cũng không gửi lại |
| 11 | Trần mỗi ngày | 50 tin, sửa được. Chạm trần thì dừng, phần còn lại thành việc |
| 12 | Tắt khẩn cấp | Một công tắc dừng mọi tin tự động, có hiệu lực với cả tin đang chờ |
| 13 | Bật lần đầu | Gửi thử tới số của shop, rồi chạy 10 khách đầu, xem lại mới mở hết. Chỉ tính đơn giao sau lúc bật |
| 14 | Nơi khác cũng tự nhắn | Tắt tin tự động cùng loại ở Pancake, Nhanh trước khi bật |

**Mẫu tin đề xuất** (Zalo duyệt, có thể bị sửa):

> Chào {tên}, ELIMAZ cảm ơn bạn đã nhận đơn {mã đơn}. Bạn mặc có vừa không? Nếu chật, rộng hay có lỗi, bạn nhắn lại đây, shop hỗ trợ đổi.

### Vì sao chưa cho máy nhắn mời mua

Nghị định 91/2020 áp cho tin quảng cáo: khách phải đồng ý trước (Điều 11), im lặng là không được gửi (Điều 13.3), 7h–22h và tối đa 3 tin trong 24 giờ (Điều 13.5, 13.6), phải có tên định danh (Điều 13.8), gắn nhãn [QC] ở đầu tin (Điều 15), có cách từ chối ở cuối tin (Điều 16), lưu bằng chứng đồng ý ít nhất 1 năm (Điều 11.7). CRM mới có cờ Không nhận quảng cáo, **chưa có nơi lưu bằng chứng khách đồng ý**. Muốn làm thì là một việc riêng: ô đồng ý trên website và lúc lên đơn.

- Tin hỏi thăm không quảng cáo thì theo cách đọc của agent không phải tin quảng cáo (Điều 3.1). Nghị định chỉ nêu rõ ngoại lệ chăm sóc khách cho doanh nghiệp viễn thông, nên **nhờ luật sư xem câu này trước khi bật thật**. Chưa đọc lại Luật 91/2025/QH15 về dữ liệu cá nhân.
- Nghị định thay thế đang là dự thảo (lấy ý kiến 9/2026), đề xuất hiệu lực 01/01/2027; chưa thấy ban hành. Kiểm lại trước khi bật.

### Màn và cách làm, sau khi chốt

**Mở từ đâu:** tab Kịch bản → Sửa Hỏi thăm sau nhận → **Máy tự nhắn**, tắt sẵn. Cần quyền sửa kịch bản (`customer.care.manage`).

**Hiện gì:** mẫu tin và xem trước; giờ gửi; trần mỗi ngày; số tin đã gửi, trả lời, không gửi được theo từng lý do; tiền đã tốn. Ở Lịch sử, tin máy gửi ghi "Tin tự động".

**Bấm từng bước:** chọn mẫu đã duyệt → Gửi thử cho số của shop → bật → hỏi lại, ghi rõ "Khách sẽ nhận tin thật" → bật thật.

**Khóa gì:** năm kịch bản còn lại; tự soạn mẫu trong CRM; gửi hàng loạt; tin quảng cáo.

**Khi lỗi:** hết tiền, mẫu bị gỡ, mất kết nối → tự tắt, báo ở tab Kịch bản, tin đang chờ thành việc cho nhân viên.

**API và cách kiểm:** gọi thử Zalo thật một lần trước khi thiết kế, rồi viết ADR bổ sung ADR-55. Kiểm: khách trả đơn giữa lúc xếp lịch và lúc gửi, khách bật Không liên hệ sát giờ gửi, chạy hai lần không gửi hai tin, hết giờ gửi, chạm trần, tắt khẩn cấp khi còn tin chờ.

**Thứ tự:** chủ shop chốt luật → mở gói OA, đăng ký mẫu → gọi thử → dựng màn bằng dữ liệu giả → chốt giao diện → nối API → gửi thử số của shop → 10 khách đầu.

**Nguồn, đọc 29/12/2026:** [Pancake API](https://developer.pancake.biz/openapi/openapi.yaml) · [Meta Utility Messages](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages/utility-messages) · [Meta Marketing Messages](https://developers.facebook.com/documentation/business-messaging/messenger-platform/marketing-messages-on-messenger/faq) · [Zalo, đơn giá ZBS](https://zalo.solutions/news/thong-bao-cap-nhat-cau-truc-va-don-gia-zbs-template-message/rb4ygyq8wdg7yvbue3qa7yli) · [Nghị định 91/2020, Điều 13](https://hethongphapluat.com/nghi-dinh-91-2020-nd-cp-ve-chong-tin-nhan-rac-thu-dien-tu-rac-cuoc-goi-rac/dieu-13) · [Dự thảo thay thế](https://luatvietnam.vn/thong-tin/du-thao-nghi-dinh-chong-tin-nhan-rac-thu-dien-tu-rac-va-cuoc-goi-rac-447610-d10.html).

## Quyền

Đề xuất: xem và làm việc chăm sóc cho Giám đốc, Cửa hàng trưởng, Trưởng nhóm CSKH, Chăm sóc khách hàng, Nhân viên bán hàng (cùng nhóm đang được trả lời Hộp chat). Sửa kịch bản, nhóm, lý do: Giám đốc, Cửa hàng trưởng, Trưởng nhóm CSKH. Đã thêm vào `phan-quyen-bang-khop.md`: `customer.care.read`, `customer.care.work`, `customer.care.manage`. Đặt hai cờ của khách cần `customer.write`. Chưa có `customer.phone.read` thì chỉ thấy 4 số cuối nên không bấm gọi được từ màn này.

## Tự kiểm trọn luồng đợt 1

Dữ liệu giả, 1512 và 375, rồi nối API:
1. Đơn giao xong → 3 ngày sau có việc → không nghe máy → hôm sau nổi lại → gặp, hài lòng → xong.
2. Khách nói chật → việc không hài lòng → tạo yêu cầu đổi → việc mời mua của khách dừng.
3. Đơn hoàn → việc hỏi lý do trong 24 giờ; đơn đó không nằm ở Cần gọi lại nữa.
4. Khách xin không liên hệ → mọi việc của khách đóng, đơn mới giao cũng không sinh việc.

## Chủ shop đã chốt (28/12/2026, theo đề xuất)

| Câu | Đề xuất |
|---|---|
| Làm việc hằng ngày trước, nhóm khách và tặng mã sau | Có |
| Hỏi thăm sau nhận mấy ngày | 3 ngày, như 16/12 |
| Không nghe máy thì gọi lại mấy lần | 2 lần, mỗi ngày một lần |
| Hai kịch bản bán hàng (mời mua lần 2, kéo khách quay lại) | Để tắt, bật khi shop quen việc |
| Tin có mã giảm giá sau 24 giờ | Không tự gửi, thành việc cho nhân viên |

## Nguồn

Nhanh `pos.manual.nhanh.vn` (hình thức, lý do, chăm sóc khách hàng, chu kỳ mua hàng) · Getfly `helpdesk4.getfly.vn` (thiết lập kịch bản chăm sóc, báo cáo lịch) · Klaviyo `help.klaviyo.com/115002775192` · Omnisend `omnisend.com/blog/email-marketing-benchmarks` · Bản 16/12: `git show b805a257:docs/yeu-cau/2026-12-16-cham-soc-khach-huong-dan.md`.
