# Plan module Hộp chat

Trạng thái: **bản 1 (23/12/2026), chủ shop đã duyệt 24/12/2026 và nói "hộp chat là làm luôn".** Plan này vốn đã viết trên nền Pancake (xem Nguồn); ngày 24/12 sửa các chỗ còn theo luồng cũ (đơn nháp, mục nối thẳng Facebook, Zalo OA, thiếu quyền). Chưa code. Giao diện: `DESIGN.md`. Thêm đơn trong khung chat dùng lại form ở `don-hang.md`, việc 3.

**Chủ shop 23/12 (đêm): đập đi xây lại cả module Hộp chat.** Chỉ cần thông luồng đa kênh **Facebook và Zalo OA qua Pancake**; **luồng cũ xóa hết**. Nghĩa là: màn Hộp chat cũ và các phần nối thẳng Facebook, Zalo OA không giữ lại, không sửa tiếp; dựng mới theo plan này trên nền Pancake. Việc gỡ mã cũ là xóa code ở vùng có dữ liệu khách: làm thành một việc riêng, liệt kê trước những gì sẽ xóa cho chủ shop xem, rồi mới xóa. Việc 7 (Kênh kết nối) bỏ mọi mục nối thẳng Facebook, Zalo OA. **Thứ tự (chủ shop 24/12): làm luôn,** xếp sau các module ưu tiên (Đơn hàng, Sản phẩm, Kho, Khách hàng, Tổng quan, Báo cáo, Khuyến mãi, Cài đặt) theo `tong.md`. Việc 4 (Tạo đơn trong khung chat) cần form đơn của `don-hang.md` xong trước.
**"Xây lại" nghĩa là (rà 24/12):** dựng lại màn và gỡ đường nối thẳng Facebook, Zalo OA. Backend `conversation`, `channel` và adapter `pancake` (`internal/adapters/pancake`, có từ Task 703) **giữ**, nên các việc 1 đến 7 ghi API "đã có". Giữ gì, xóa gì: bảng ở việc 9b.

**Chủ shop 27/12: làm Facebook trước.** Gói Pancake hiện tại chưa kích hoạt được Zalo OA; việc 9 nối, thử và nghiệm thu với Facebook, Zalo OA mở sau (ADR-55).

**Trước việc 1:** đọc thật một page Zalo OA qua Pancake (chỉ đọc) và viết ADR Pancake (polling hay webhook, auth bằng `page_access_token`, endpoint dùng), theo luật "gọi API thật một lần trước khi thiết kế". Hiện `docs/adr/` chưa có ADR nào về Pancake. Chủ shop 24/12: Zalo OA qua Pancake đã test, API thông; không cần xin phép gọi thử nữa.

Làm lần lượt từ việc 1. Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:** khách nhắn → nhân viên nhận → trả lời → lên đơn ngay cạnh khung chat → gắn nhãn → xong. Không chuyển trang, không chuyển ứng dụng.

**Nguồn của plan này:**
- Quyết định của chủ shop: mọi kênh chat đi qua **Pancake** (15/12); bố cục 3 cột kiểu Pancake, ô chọn nền tảng, khung phải hai tab Thông tin và Tạo đơn (chốt 16/12); ảnh, video **chỉ lưu link**, không lưu tệp (16/12); gửi đi thì **chuyển thẳng qua Pancake, không lưu trên máy chủ** (chốt 23/12).
- Tên gọi, bộ lọc, câu báo: lấy từ màn Hộp chat cũ của CRM. Danh sách tính năng: đối chiếu với Vpage của Nhanh hồi tháng 11.
- **Chưa mở lại màn chat của Nhanh và Pancake để so từng chi tiết**, vì mở một hội thoại thật là đánh dấu đã đọc. Chốt 24/12: Hộp chat không phải bản chép màn của Nhanh (chủ shop: đi qua Pancake, xây lại cả module); nội dung theo đề bài của chủ shop và dữ liệu Pancake trả về; giao diện chủ shop chốt ở bước dựng màn. Chủ shop 24/12 (tối): đồng ý; giao diện dùng component dùng chung (`console/src/shared/khung`, shadcn), không viết component riêng cho Hộp chat.

**Khóa nghĩa là:** hiện đúng chỗ, chữ mờ, có ổ khóa, không bấm được.

## Tiến độ

Phần A, dữ liệu giả (luồng chính):

- [x] 1. Khung ba cột và danh sách hội thoại ✅
- [x] 2. Đọc và trả lời tin nhắn ✅
- [x] 3. Khung phải, tab Thông tin ✅
- [x] 4. Khung phải, tab Tạo đơn ✅ thử trọn ca đơn từ Facebook, bình luận, Zalo OA trên trang thật 31/12/2026, bản 3c818fff4
- [x] 5. Bình luận dưới bài viết ✅
- [x] 6. Mẫu trả lời và nhãn ✅
- [x] 7. Kênh kết nối ✅
- [x] 8. Tự kiểm trọn luồng ở 1512 và 375 → gửi chủ shop chốt ✅

Phần B:

- [x] 9. Nối API thật, mở gửi tin thật (cần OK riêng của chủ shop) ✅
- [ ] 9b. Gỡ luồng cũ: màn Hộp chat cũ và phần nối thẳng Facebook, Zalo OA. Liệt kê trước những gì sẽ xóa cho chủ shop xem, được OK mới xóa

**Khóa, để sau:**

- [x] 10. Khách chưa trả lời, ảnh trong mẫu trả lời ✅ dựng và nối API 01/01/2027 theo mockup chủ shop chốt; trang thật chờ deploy
- [x] 11. Tự động: tin chào, tự trả lời bình luận, tự nhắn lại, chia hội thoại ✅ dựng và nối API 01/01/2027 theo mockup chủ shop chốt; tự ẩn bình luận giữ khóa; trang thật chờ deploy

## Điều cần biết trước

| Việc | Hiện tại | Ảnh hưởng |
|---|---|---|
| Gửi tin | Trang đã nối đang ở chế độ **chỉ xem**: nhận tin, không gửi | Muốn trả lời từ CRM phải bật "Gửi thật" ở việc 7 |
| **Nhắn riêng người bình luận** | Pancake có sẵn lệnh nhắn riêng (trong 7 ngày), nhưng phần nối của CRM **chưa làm** | Theo số liệu tháng 11, shop dùng việc này rất nhiều. Phải làm ở việc 9 trước khi bỏ công cụ cũ |
| Ẩn bình luận | Tài liệu Pancake chưa thấy lệnh ẩn | Khóa, không hẹn ngày |
| Tốc độ nhận tin | CRM hỏi Pancake mỗi 15 giây, tin về sau khoảng 20 giây | Muốn nhanh hơn phải mua gói Pancake có webhook, và làm khóa bảo vệ cho đường nhận tin |
| TikTok | Chưa nối, cần chủ shop lấy mã | Ô nền tảng chỉ hiện nền tảng đã nối |
| Zalo OA | **Chủ shop 24/12: Zalo OA đã nối vào Pancake.** Facebook và Zalo OA đều đi qua Pancake | Ô nền tảng có cả Facebook và Zalo OA; lúc nối API thật (việc 9) kiểm tin Zalo về tới CRM. **Còn là giả định** tới khi đọc thật một page Zalo OA: tiền tố mã page Zalo trong `internal/adapters/pancake/adapter.go` ghi là "đoán", mới thấy thật Facebook và TikTok (15/12); luật 24 giờ đang áp tạm cho mọi nền tảng |
| Gửi ảnh, video | Máy chủ chỉ gửi được **ảnh**, lấy từ URL kho tệp của shop (`internal/adapters/pancake/send.go`); **chưa có video**; hợp đồng API upload thẳng qua Pancake chưa chốt | Nút Ảnh/Video dựng ở Phần A nhưng **khóa** tới khi chốt hợp đồng (việc 9, mục Rà 24/12 ở cuối tệp) |

---

## Việc 1. Khung ba cột và danh sách hội thoại

**Mở từ đâu:** menu trái "Hộp chat". Cạnh tên menu có số hội thoại chưa đọc.

**Hiện gì.** Ba cột, mỗi cột cuộn riêng, cả màn vừa màn hình:

```
┌ Danh sách 320 ───────┬ Khung chat (rộng nhất) ─────────┬ Khung phải 400 ───┐
│ Facebook ▾           │ Tên khách          Đang mở ▾    │ Thông tin │ Tạo đơn│
│ [Tìm tên, 4 số SĐT]▽ │ Facebook · Trang · An phụ trách │                   │
│ Tất cả Chưa đọc ...  │─────────────────────────────────│ Khách             │
│──────────────────────│  tin của khách                  │ Người phụ trách   │
│ ● Tên khách     5 ph │               tin của shop      │ Nhãn              │
│   Tin cuối…       2  │─────────────────────────────────│ Nhắc việc         │
│ ○ …                  │ [Nhắn cho khách…]               │ Đơn gần đây       │
│                      │ Ảnh  Mẫu  Nhãn            Gửi   │                   │
└──────────────────────┴─────────────────────────────────┴───────────────────┘
```

- Đầu danh sách: **ô nền tảng và trang** (Tất cả nền tảng, rồi từng nền tảng kèm logo, dưới là từng trang, mỗi dòng có số chưa đọc). Bấm nền tảng thì xem gộp, bấm trang thì chỉ xem trang đó; nhóm nhiều trang thu gọn sẵn, bấm mũi tên để mở, đóng; từ 6 trang có ô tìm (chủ shop 27/12). Có nút "Đặt làm mặc định", lúc đầu mặc định Facebook. Dưới là ô tìm và nút Bộ lọc.
- Bốn nút lọc nhanh: **Tất cả, Chưa đọc, Của tôi, Chưa nhận**.
- Bộ lọc: Trạng thái (Đang mở, Chờ khách, Mọi trạng thái), Người phụ trách, Nhãn, Loại (Tin và bình luận, Chỉ tin nhắn, Chỉ bình luận).
- Mỗi hội thoại **hai dòng** (đang xem gộp nhiều trang thì thêm dòng nhỏ tên trang): ảnh chữ cái đầu kèm dấu nhỏ của nền tảng, tên khách, giờ; dòng dưới là tin cuối và số chưa đọc. Tin shop gửi ghi "Bạn: …", bình luận ghi "Bình luận: …", gửi lỗi ghi chữ đỏ "Chưa gửi được".
- Chưa đọc: tên đậm và số nền xanh. Đang chọn: nền xanh nhạt. Không thêm màu nào khác, để mắt chỉ thấy hai thứ này.

**Bấm từng bước:**
1. Bấm một hội thoại → khung chat và khung phải mở ngay, danh sách đứng yên đúng chỗ.
2. Tin mới tới → hội thoại lên đầu danh sách, sáng nền một lát. Đang cuộn xem ở dưới thì danh sách không nhảy, có nút "n tin mới" để về đầu.
3. Đổi bộ lọc → danh sách đổi ngay, bộ lọc đang bật hiện thành chip có x. Lần sau mở lại vẫn giữ bộ lọc cũ.
4. Cuộn tới cuối → tự tải thêm 50 hội thoại.

**Điện thoại:** danh sách chiếm cả màn → bấm vào thì khung chat chiếm cả màn, có nút quay lại → nút "Thông tin khách" mở ngăn kéo từ dưới, trong đó có hai tab. Màn từ 768 đến 1359: hai cột, khung phải mở bằng nút; từ 1360 mới đủ ba cột (chủ shop 25/12, thay mốc 1100: menu trái mở thì khung chat quá hẹp).

**Khóa gì:** không.

**Khi lỗi:** mất mạng → một dòng "Mất kết nối, đang nối lại", nút Tải lại ngay; tin đang có vẫn đọc được. Một trang mất kết nối → một dòng ghi tên trang, nút Kết nối lại chỉ người có quyền thấy. Chưa nối trang nào → một câu và nút sang việc 7. Lọc không ra → một câu và nút Bỏ lọc.

**API và cách kiểm:** `listConversations`, `countConversations`, `listChannelAccounts` đã có. Thiếu: lọc theo nền tảng khi một nền tảng có nhiều trang (máy chủ chỉ lọc được một trang). Kiểm: 0, 5, 200 hội thoại; tên dài; tin chỉ có ảnh; số chưa đọc trên 99; tin tới liên tục lúc đang cuộn.

## Việc 2. Đọc và trả lời tin nhắn

**Mở từ đâu:** bấm một hội thoại.

**Hiện gì:**
- **Đầu khung:** tên khách; dòng phụ "nền tảng · trang · người phụ trách"; nút **Nhận xử lý** khi chưa ai nhận; nút trạng thái (Đang mở, Chờ khách, Xong, Spam). Có đồng nghiệp cùng mở thì hiện "An đang xem" hoặc "An đang trả lời", để hai người không cùng trả lời một khách.
- **Tin:** khách bên trái nền xám, shop bên phải nền xanh nhạt. Tin liền nhau của một người gom thành nhóm, chỉ tin cuối ghi giờ. Có dòng ngày ngăn giữa các ngày. Tin shop ghi tên nhân viên; tin tự động ghi "Tin tự động". Dòng Facebook tự chèn khi nhắn riêng từ bình luận thu thành một chú thích nhỏ giữa khung: "Nhắn riêng từ bình luận · Xem bình luận".
- **Ghi chú nội bộ:** nền vàng nhạt, ghi "Chỉ nhân viên thấy".
- **Ảnh, video:** hiện thẳng trong khung, bấm để xem to.
- **Ô soạn, dính đáy:** hai tab Trả lời và Ghi chú nội bộ; ô gõ tự cao theo chữ; nút Ảnh/Video (khóa tới khi chốt hợp đồng upload, việc 9), nút Mẫu; nút **Gửi** là nút đặc duy nhất của màn. Bên phải ghi "Còn 19 giờ để trả lời" khi Facebook giới hạn 24 giờ; còn dưới 1 giờ thì chữ vàng.
- **Nút Nhãn** ở hàng nút dưới ô soạn, thay thanh nhãn nhanh (chủ shop 27/12/2026): mở danh sách nhãn có màu, bấm là gắn, bấm lại là gỡ.
- **Trả lời thì tự nhận** (chủ shop 27/12/2026): nhân viên trả lời hội thoại chưa ai nhận thì thành người phụ trách; nút Nhận xử lý vẫn giữ.

**Bấm từng bước:**
1. Mở hội thoại → đứng ở tin mới nhất, tự đánh dấu đã đọc trong CRM (khách không thấy "đã xem").
2. Gõ, bấm Gửi (máy tính: Enter cũng gửi, Shift + Enter xuống dòng) → tin hiện ngay, dưới ghi "Đang gửi" rồi "Đã gửi".
3. (Khi nút Ảnh/Video mở khóa) Bấm Ảnh/Video, chọn tệp → thấy ảnh thu nhỏ trước khi gửi, bỏ được. Mỗi lần gửi một tệp. Có kèm chữ thì khách nhận hai tin: ảnh trước, chữ sau, vì Pancake không nhận cả hai trong một tin.
4. Kéo lên → "Xem tin cũ hơn".
5. Xong việc → bấm trạng thái, chọn Xong. Khách nhắn lại thì hội thoại tự mở lại.

**Khóa gì:** nút Ảnh/Video (tới khi chốt hợp đồng upload ở việc 9); gửi nhãn dán, gửi nhiều ảnh một lượt; thả cảm xúc; gửi nhiều khách một lúc.

**Khi lỗi:**
- Gửi lỗi → tin đổi viền đỏ, ghi lý do, hai nút Bỏ và Gửi lại. Chữ đã gõ không mất.
- **Không rõ đã gửi chưa** → hỏi lại trước khi gửi lại: "Khách có thể nhận tin này hai lần".
- Quá 24 giờ → ô soạn khóa, ghi lý do; tab Ghi chú vẫn dùng được.
- Trang đang chỉ xem → ô soạn khóa, ghi "Chỉ xem: CRM không gửi gì ra ngoài".
- Ảnh, video quá 15 MB (giới hạn của Pancake) → báo ngay lúc chọn, chưa tải lên.
- Facebook không nhận ảnh → "Facebook không nhận ảnh này, thử ảnh khác", không tự gửi lại.
- Mất mạng khi đang gửi ảnh, video → bấm Gửi lại; đã đóng màn thì phải chọn lại tệp, vì shop không giữ bản nào.
- Ảnh hết hạn → ô xám "Ảnh đã hết hạn", nút Mở trên Pancake.
- Người khác vừa nhận trước → báo tên người đó, không giành.

**API và cách kiểm:** `getConversation`, `listMessages`, `sendMessage`, `resendMessage`, `discardMessage`, `markConversationRead`, `setConversationStatus`, `claimConversation`, `addConversationNote`, `getPresence`, `setPresence` đã có. Ảnh, video gửi đi không lưu ở máy chủ của shop: chưa có đường này, làm ở việc 9; `sendMessage` hiện chỉ nhận ảnh đã nằm trong kho tệp. Kiểm: tin 1 chữ, tin 2.000 chữ, 200 tin, 5 ảnh, mất mạng lúc gửi, hai người cùng mở.

## Việc 3. Khung phải, tab Thông tin

**Mở từ đâu:** bấm một hội thoại; khung phải mở sẵn tab Thông tin. Điện thoại: nút "Thông tin khách" trong khung chat (việc 1).

**Hiện gì,** từ trên xuống, các khối ngăn bằng kẻ mảnh, không lồng thẻ trong thẻ:
1. **Khách:** tên, SĐT (bấm để gọi hoặc sao chép), nút Mở hồ sơ. Dòng số liệu: số đơn và tỷ lệ hoàn, đã chi, mua gần nhất, gọi gần nhất. Nhãn cần chú ý đứng trước: Không liên hệ, Hay hoàn, Khách tiềm năng mới; nhãn khách chỉ hiện khi máy chủ trả về, không có màn gắn nhãn khách ở đây (`khach-hang.md` việc 8 đang khóa).
2. **Đơn chưa xác nhận** (chỉ hiện khi khách có đơn đang ở trạng thái Mới): mã đơn, tiền, nút Mở đơn. CRM không có đơn nháp (chủ shop 23/12, 24/12).
3. **Người phụ trách:** tên, nút Giao cho…, Trả lại.
4. **Nhãn:** nhãn đang gắn, nút Thêm.
5. **Nhắc việc:** việc và giờ nhắc của tôi, nút Thêm nhắc, nút Xong.
6. **Đơn gần đây:** mã đơn, ngày, trạng thái, tiền; bấm mở popup chi tiết đơn (`don-hang.md`, việc 4) ngay trên khung chat. Có "Xem cả n đơn".

Nút Thao tác của khối Khách: Gọi điện, Ghi kết quả cuộc gọi, Đặt không liên hệ, Xem hai hồ sơ trùng (khóa).

**Bấm từng bước:**
1. Khách chưa có SĐT → bấm Thêm SĐT → gõ tại chỗ → Lưu. SĐT đã có ở hồ sơ khác → chỉ báo trùng, kèm link hồ sơ đó; không gộp ở đây.
2. Giao cho… → chọn nhân viên có quyền đọc hội thoại của trang này (`conversation.*`, theo `phan-quyen.md`; nhóm nào nhận quyền nào chưa xếp, xem mục Rà 24/12 ở cuối tệp) → Lưu → tên đổi ngay.
3. Ghi kết quả cuộc gọi → chọn một: Đã chốt, Không nghe máy, Hẹn gọi lại (phải chọn giờ, tự tạo nhắc việc), Sai số, Khách từ chối, Khác → ghi chú → Lưu.

**Khóa gì:** gọi điện trong trình duyệt; bấm Gọi điện chỉ mở ứng dụng gọi trên máy. Gộp khách và Xem hai hồ sơ trùng (`khach-hang.md` việc 10 đang khóa).

**Khi lỗi:** đang tải hiện khung xám, không vẽ như khách chưa có đơn. Thiếu quyền xem khách → ẩn SĐT và số liệu. Giờ nhắc đã qua → báo dưới ô.

**API và cách kiểm:** `getConversationCustomerCard`, `assignConversation`, `addConversationTag`, `removeConversationTag`, `createReminder`, `completeReminder`, `createCallLog`, `setCustomerDoNotContact` đã có. Kiểm: khách mới chưa có gì, khách 40 đơn, 8 nhãn, tên dài, không có quyền xem khách.

## Việc 4. Khung phải, tab Tạo đơn

**Mở từ đâu:** khung phải của hội thoại đang mở, bấm tab Tạo đơn. Điện thoại: tab Tạo đơn trong ngăn kéo "Thông tin khách".

**Hiện gì:** cùng ô, cùng cách tính tiền với form Thêm đơn của `don-hang.md`, việc 3, nhưng xếp gọn cho khung 400 (chủ shop chốt mockup 27/12/2026, thay bản một cột xếp như màn Đơn hàng). Màn Đơn hàng giữ nguyên. Thứ tự:
- **Sản phẩm** trên cùng. Bấm tab Tạo đơn trên máy tính thì con trỏ nằm sẵn ở ô tìm. Mỗi món: ảnh, tên, mã, tồn, tăng giảm số lượng, thành tiền; bấm vào tiền mới hiện ô Giá bán và Chiết khấu.
- **Khách hàng:** đủ thì chỉ hiện tên, SĐT, địa chỉ và nút Sửa. Thiếu địa chỉ thì các ô địa chỉ tự mở, thiếu SĐT thì ô SĐT, tên tự mở. Nút lấy địa chỉ từ tin luôn hiện khi khách vừa nhắn địa chỉ, kể cả khách đã có địa chỉ.
- **Vận chuyển:** ô phí ship sửa ngay, dưới là một dòng kích thước và phí khi từ chối nhận; nút Sửa mở khai giá, khối lượng, kích thước, các tùy chọn giao.
- Bốn nút **Chiết khấu đơn, Mã giảm giá, Ghi chú in phiếu, Ghi chú nội bộ:** bấm mới mở ô; ô đã có chữ thì tự mở.
- **Nguồn, nhân viên bán hàng** một dòng, nút Sửa. Tám mục còn khóa gom vào dòng "8 mục làm sau".
- Trạng thái, Thu khách, Lưu và in, Lưu dính đáy. Ô nào sai lúc bấm Lưu thì khối chứa ô đó tự mở.
- Tự điền sẵn: khách của hội thoại, nguồn đơn theo trang, nhân viên bán hàng là người đang mở.
- Tin mới nhất của khách giống một địa chỉ → nút "Lấy địa chỉ từ tin 14:05 của khách". Địa chỉ lấy được **lưu vào hồ sơ khách** (thêm một địa chỉ, `khach-hang.md` việc 3) rồi điền vào đơn, đúng luật chủ shop 23/12: khách gửi địa chỉ thì cập nhật ở Khách hàng. Đơn thiếu địa chỉ vẫn lưu được ở trạng thái Mới; bấm Xác nhận mới báo thiếu (`don-hang.md`, việc 2).

**Bấm từng bước:**
1. Bấm tab Tạo đơn → form mở, khung chat vẫn đọc và gõ được.
2. Tìm sản phẩm → chọn màu, size → sửa số lượng, chiết khấu → Lưu.
3. Lưu xong → báo "Đã lưu đơn DH…", bấm mã để mở đơn; gợi ý một nút **Gắn nhãn "Đã lên đơn"**, không tự gắn.
4. Chuyển sang tab Thông tin hoặc hội thoại khác rồi quay lại → phần đang gõ còn nguyên.

**Khóa gì:** như danh sách khóa ở việc 3 của Đơn hàng.

**Khi lỗi:** như việc 3 của Đơn hàng. Đổi hội thoại khi đơn đang gõ dở → giữ lại, hội thoại đó hiện chữ "Đang soạn đơn". Không có quyền tạo đơn → ẩn tab Tạo đơn (thiếu quyền thì ẩn, `DESIGN.md`).

**API và cách kiểm:** `getConversationOrderContext`, `createOrder`, `updateOrder`, `confirmOrder` đã có. Kiểm: khách mới từ chat, khách cũ, 1 và 5 món, địa chỉ lấy từ tin sai xã phường, đổi hội thoại giữa chừng.

## Việc 5. Bình luận dưới bài viết

**Mở từ đâu:** hội thoại loại bình luận trong danh sách.

**Hiện gì:** trên cùng là thẻ bài viết thu gọn (ảnh nhỏ, một dòng chữ, link Mở bài trên trang). Dưới là bình luận của khách, trả lời của shop thụt vào dưới từng bình luận. Dưới mỗi bình luận có chữ bấm được: **Trả lời công khai**, **Nhắn riêng** (khóa tới khi xong việc 9), Ẩn (khóa).

**Bấm từng bước:** bấm Trả lời công khai → ô soạn dưới đáy hiện "Trả lời công khai cho: …", có x để bỏ → gõ → Gửi → câu trả lời hiện ngay dưới bình luận đó.

**Khóa gì:** Nhắn riêng, Ẩn và Hiện lại bình luận (phần nối Pancake chưa có). Khi mở: mỗi bình luận chỉ nhắn riêng được một lần, trong 7 ngày; quá thì ghi rõ lý do.

**Khi lỗi:** khách đã xóa bình luận → vẫn hiện nội dung cũ, ghi "Khách đã xóa". Khách sửa → "Khách đã sửa", bấm xem bản cũ.

**API và cách kiểm:** `replyToComment`, `sendPrivateReply`, `hideComment`, `unhideComment`, `listMessageRevisions` có đường ở máy chủ; riêng Pancake mới chạy trả lời công khai. Kiểm: bài 1 và 50 bình luận, bình luận chỉ có ảnh, bình luận đã xóa.

## Việc 6. Mẫu trả lời và nhãn

**Mở từ đâu:** Cài đặt → Hộp chat, hai tab: Mẫu trả lời, Nhãn hội thoại. Trong ô soạn: nút Mẫu, hoặc gõ dấu /.

**Hiện gì:**
- **Mẫu trả lời:** bảng Tên gọi tắt, Tên mẫu, Nội dung, Áp cho (mọi trang hay một trang). Ô tìm. Nút Thêm mẫu.
- **Nhãn hội thoại:** bảng Tên nhãn, Màu. Nút Thêm nhãn. Nhãn dùng chung cả shop.

**Bấm từng bước:**
1. Trong ô soạn gõ / → danh sách mẫu hiện ngay trên ô, gõ tiếp để lọc → chọn → chữ đã điền sẵn tên khách, mã đơn **vào ô soạn để sửa**, không gửi luôn.
2. Thêm mẫu → popup: tên gọi tắt, tên, nội dung, nút chèn từ khóa (tên khách, mã đơn, mã vận đơn), bản xem trước → Lưu.
3. Xóa nhãn → hỏi lại, ghi "gỡ khỏi mọi hội thoại".

4. Ảnh kèm theo (chủ shop chốt 01/01/2027): tối đa 5 ảnh mỗi mẫu. Chọn mẫu trong ô soạn thì ảnh hiện trên ô, bỏ được từng ảnh; bấm Gửi thì ảnh đi trước, chữ đi sau. Bình luận và nhắn riêng chỉ chèn chữ.

**Khóa gì:** không.

**Khi lỗi:** tên gọi tắt hoặc tên nhãn đã có → báo dưới ô. Khách chưa có đơn mà mẫu cần mã đơn → báo thiếu gì, không để trống trong câu gửi đi.

**API và cách kiểm:** `listReplyTemplates`, `renderReplyTemplate` và thêm, sửa, xóa mẫu, nhãn đã có. Kiểm: 0, 3, 60 mẫu; nội dung dài; gõ / rồi không chọn gì.

## Việc 7. Kênh kết nối

**Mở từ đâu:** Cài đặt → Kênh kết nối.

**Hiện gì:** mỗi trang một dòng: ảnh, tên, nền tảng, trạng thái (Đang hoạt động, Mất kết nối, Đã ngắt), chế độ gửi (Chỉ xem, Đang gửi thật), lần kiểm gần nhất. Bấm dòng mở popup chi tiết.

**Bấm từng bước:**
1. Kiểm tra kết nối → kết quả hiện tại chỗ.
2. **Bật gửi thật** → hỏi lại, ghi rõ tên trang và "Khách sẽ nhận tin từ CRM" → bật. Tắt lại lúc nào cũng được.
3. Ngắt kết nối → hỏi lại → tin cũ vẫn giữ.

4. **Thêm trang** (chủ shop chốt mockup 01/01/2027) → popup dán Mã trang, Mã truy cập → Kiểm tra → hiện tên, nền tảng, "Mã đúng" → Nối trang. Trang mới ở chế độ Chỉ xem, tin 7 ngày kéo về. Trang đã có thì thay mã, giữ chế độ gửi. Pancake không cho biết tên trang thì có ô gõ tên.

**Khóa gì:** không. **Bỏ, không hiện:** mục nối thẳng Facebook, Zalo OA (chủ shop 23/12: luồng cũ xóa hết; gỡ ở việc 9b).

**Khi lỗi:** mã kết nối hết hạn → ghi rõ và cách làm lại. Bật gửi thật khi Pancake còn đang tự trả lời → nhắc tắt bên Pancake trước, vì khách sẽ nhận hai tin.

**API và cách kiểm:** `listChannelAccounts`, `setChannelSendMode`, `runChannelHealthCheck`, `disconnectChannel` đã có. Nối trang từ màn: `checkPancakePage` (chỉ đọc thử), `connectPancakePage`; mã truy cập lưu mã hóa, không trả lại, không vào nhật ký. Test: `TestPancakePage_Check`, `TestPancakePage_Connect`, `channelRules.test.ts`. Quyền: `channel.manage` (theo `phan-quyen.md`).

## Việc 8. Tự kiểm trọn luồng

Dữ liệu giả, ở 1512 và 375:
1. Khách mới nhắn → Nhận xử lý → trả lời bằng mẫu → tạo đơn 2 món → gắn nhãn Đã lên đơn → Xong → khách nhắn lại, hội thoại tự mở.
2. Khách cũ nhắn "đổi size" → xem đơn gần đây → mở đơn → ghi chú nội bộ → giao cho người khác.
3. Gửi tin bị lỗi → gửi lại; quá 24 giờ → ô soạn khóa đúng lý do.
4. Bình luận → trả lời công khai.

**Mức "mượt" phải đạt:** đổi hội thoại dưới 0,2 giây khi đã tải; gõ không giật khi có 200 tin; tin mới không làm nhảy chỗ đang đọc. Cách đo: chưa có; con số 0,2 giây là mục tiêu tự xem bằng mắt với dữ liệu giả 200 tin ở 1512 và 375, không phải ngưỡng có test.

## Việc 9. Nối API thật

Việc máy chủ và nối màn với API, không có màn mới.

**Mở từ đâu:** các màn của việc 1 đến 7, đổi từ dữ liệu giả sang API thật.

**Hiện gì:** như việc 1 đến 7. Mở khóa khi xong phần tương ứng: Nhắn riêng (việc 5), nút Ảnh/Video (việc 2).

**Bấm từng bước** (thứ tự làm):
1. Nhắn riêng người bình luận qua Pancake (làm trước tiên). Module Live cũng cần đúng phần này (`live.md`, việc 8), làm một lần dùng cho cả hai. Hiện adapter Pancake từ chối nhắn riêng và ẩn (`SendPolicy` trong `internal/adapters/pancake/adapter.go`). Ẩn bình luận: chỉ làm nếu Pancake có lệnh.
2. **Gửi ảnh, video thẳng qua Pancake, không lưu ở máy chủ** (chủ shop chốt 23/12, cách A của yêu cầu 16/12): tệp đi qua bộ nhớ máy chủ vài giây rồi bỏ, vì gửi thẳng từ trình duyệt thì lộ khóa của trang; CRM chỉ giữ link Pancake. Hiện máy chủ chỉ gửi được ảnh, lấy từ URL kho tệp (`uploadImage` trong `internal/adapters/pancake/send.go`), chưa có video: phải làm đường mới cho cả ảnh và video. **Dạng API (thêm vào `sendMessage` hay đường mới, giới hạn, `Idempotency-Key`) chưa chốt:** là việc thiết kế, xem mục Rà 24/12 ở cuối tệp; chưa chốt thì chưa sửa `openapi/openapi.yaml`.
3. Lọc theo nền tảng có nhiều trang (việc 1).
4. Nối màn với API thật, kiểm tin Zalo OA về tới CRM.

**Khóa gì:** ẩn bình luận nếu Pancake không có lệnh.

**Khi lỗi:** Pancake báo quá giới hạn (5 lần gọi mỗi giây một page) → chờ rồi thử lại, không gửi hai lần. Token page hỏng → trang hiện Mất kết nối (việc 7). Không rõ đã gửi chưa → hỏi lại như việc 2. Test lộ ra lỗi thật của máy chủ → dừng, báo chủ shop.

**API và cách kiểm:**
- Đổi hành vi máy chủ: viết test thất bại trước, rồi sửa. Đổi `openapi/openapi.yaml` thì `make gen`, không sửa tay mã sinh.
- Không ghi SĐT, địa chỉ, nội dung tin, token vào log. Vùng rủi ro: test trước, reviewer ĐẠT. Hook chưa ép vì các thư mục này (`internal/modules/conversation`, `internal/modules/channel`, `internal/adapters`) có thể chưa nằm trong `HIGH_RISK_DIRS`; phiên code tự gọi reviewer.
- Kiểm: gửi 1 ảnh, 1 video 12 MB, kho tệp không thêm dòng nào; nhắn riêng một bình luận, lần hai bị từ chối đúng lý do; lọc nền tảng có 2 trang.
- Gửi tin thật chỉ thử vào hội thoại của chủ shop, và chỉ khi chủ shop cho phép riêng.

## Việc 9b. Gỡ luồng cũ

Xóa code ở vùng có dữ liệu khách. **Chưa xóa gì khi chủ shop chưa duyệt bảng dưới** (mục Rà 24/12 ở cuối tệp). Làm sau việc 9.

**Mở từ đâu:** không có màn. Việc máy chủ và dọn mã màn cũ.

**Hiện gì:** sau khi gỡ, menu và Cài đặt không còn mục nào nối thẳng Facebook, Zalo OA (việc 7); Hộp chat chỉ còn màn mới.

| Nhóm | Gì | Ghi chú |
|---|---|---|
| **Giữ** | `internal/modules/conversation`, `internal/modules/channel`, `internal/adapters/pancake`, `cmd/crm/pancake_connect.go`, `migrations/0754_channel_pancake.sql` | Nền của plan này |
| **Giữ** | Dữ liệu hội thoại, tin, nhãn, mẫu đã có trong database | Plan không xóa dữ liệu; "Ngắt kết nối → tin cũ vẫn giữ" (việc 7) |
| ✅ **Đã gỡ 01/01/2027** | `internal/adapters/zalo`, trang xác thực tên miền và callback OA ở ingest, `startZaloOAuth`, `connectZaloOA`, lịch làm mới token Zalo, biến `ZALO_*` | Chủ shop: "Chốt, gỡ Zalo". Dữ liệu và cột token cũ trong database giữ nguyên |
| **Để lại** | `internal/adapters/facebook`; chỗ đăng ký ở `cmd/crm/wire_m4.go`, `cmd/crm/main.go` | Chờ module Live AI chốt đường đọc bình luận live (01/01/2027) |
| **Để lại** | 3 operation: `startFacebookOAuth`, `exchangeFacebookOAuth`, `connectFacebookPage` | Cùng adapter Facebook. Khi gỡ: sửa `openapi/openapi.yaml` rồi `make gen` |
| **Giữ** | `console/src/screens/inbox`, `console/src/screens/kenh` | Là màn mới đang dùng |
| **Phải xử lý trước khi xóa** | `cmd/crm/datadeletion.go` dùng `facebook.ParseSignedRequest` | Callback xóa dữ liệu của Meta: bỏ hay dời chỗ |
| **Phải xử lý trước khi xóa** | Phần Live nằm trong adapter Facebook (`live_detect.go`, `live_poll.go`, `live_stream.go`) | Live chỉ khóa, chưa bỏ (`live.md`) |
| **Phải xử lý trước khi xóa** | `tests/arch/m4contract_test.go` ghim 3 operation Facebook | Sửa cùng lúc với OpenAPI |
| **Phải xử lý trước khi xóa** | ADR-21 lấy test của adapter Facebook làm "Kiểm bằng" | Cập nhật ADR, trỏ sang test của Pancake |
| **Phải xử lý trước khi xóa** | Test của `conversation` dùng `internal/testkit/fbtest` | Chuyển sang kênh giả hoặc Pancake |
| **Phải xử lý trước khi xóa** | Ràng buộc `'facebook'`, `'zalo'` ở `migrations/0754` | Migration đã commit không sửa: thêm migration mới nếu cần thu hẹp |

**Bấm từng bước:**
1. Rà lại bảng trên bằng mã thật, bổ sung dòng còn sót, gửi chủ shop.
2. Chủ shop OK → xử lý hết nhóm "Phải xử lý trước" → xóa nhóm "Ứng viên xóa".
3. Xóa hay tắt test Go: ghi `Bỏ test: <tệp> — <lý do>` vào thông điệp commit; CI kiểm dòng này.

**Khóa gì:** không xóa bảng, không xóa dữ liệu trong database ở việc này.

**Khi lỗi:** build hoặc test kiến trúc (`tests/arch`) đỏ vì còn chỗ nhập gói đã xóa → sửa chỗ nhập, không tắt test. Phát hiện thứ ngoài bảng phụ thuộc mã cũ → dừng, báo chủ shop.

**API và cách kiểm:** bỏ 5 operation ở trên; không thêm API. Kiểm: build xanh, CI xanh trên pull request; Hộp chat qua Pancake vẫn nhận và gửi như trước khi gỡ; trang Kênh kết nối không còn mục nối thẳng. Vùng có dữ liệu khách: reviewer ĐẠT trước khi commit (phiên code tự gọi, hook có thể chưa ép).

## Việc 10. Khách chưa trả lời

**Mở từ đâu:** nút "Khách chưa trả lời" ở đầu danh sách, có số.

**Hiện gì:** các khách mà shop nhắn sau cùng và khách im quá số giờ đã chọn (1, 3, 6, 12, 20; mặc định 3), sắp hết hạn đứng trước. Mỗi dòng: tên, tin cuối của shop, im bao lâu, còn bao lâu để nhắn (dưới 2 giờ thì đỏ). Trên cùng chọn số giờ và mẫu nhắn lại (chọn sẵn mẫu `/nhac` nếu có), dưới đó là câu và ảnh của mẫu.

**Bấm từng bước:** chọn mẫu → bấm Gửi ở từng dòng → dòng ghi "Đã gửi HH:MM". Bấm vào khách thì mở hội thoại. Chữ đang soạn dở của hội thoại đó giữ nguyên.

**Khóa gì:** gửi cho tất cả một lần; nút Gửi của trang chỉ xem.

**Không có trong danh sách:** khách hết hạn gửi (Facebook 24 giờ, Zalo OA 48 giờ), đã chặn, "Không liên hệ", đã lên đơn từ hội thoại, đang có đơn nháp, đã đặt nhắc việc.

**Khi lỗi:** mẫu thiếu thông tin (khách chưa có đơn mà mẫu cần mã đơn) → báo, không gửi gì. Gửi hỏng → dòng ghi "Chưa gửi được", bấm vào mở hội thoại để Gửi lại hay Bỏ.

**API và cách kiểm:** `listFollowUps`, `renderReplyTemplate`, `sendMessage`. Test: `TestFollowUps_*`, `TestTemplateImages`, `TestReplyTemplatesAPI_Images`, `followUpRules.test.ts`, `FollowUps.test.tsx`, `drafts.test.ts`.

## Việc 11. Tự động

**Mở từ đâu:** Cài đặt → Hộp chat → tab Tự động (`/settings/automation`), chọn trang.

**Hiện gì:** mỗi việc một dòng: công tắc, câu tóm tắt, nút Sửa. Băng vàng nhắc tắt việc đó bên Pancake trước, không thì khách nhận hai tin.

- Tin chào khách mới: gửi một lần khi khách nhắn lần đầu, điền được `{ten_khach}`, `{ten_page}`. Có tên khách thì chờ 10 giây để CRM lấy tên trên trang rồi mới gửi; chưa lấy được thì gọi là "bạn".
- Tự trả lời bình luận: tối đa 5 câu thay phiên, nhắn riêng kèm theo, mọi bài hay chỉ bài đã chọn; mỗi khách một lần trên một bài.
- Tự nhắn lại khách im lặng: sau số giờ đã chọn thì gửi một mẫu, ảnh trước, chữ sau; mỗi lần khách im nhắc một lần. Vừa bật thì khách đang im sẵn cũng được nhắn.
- Chia đều hội thoại: chia lần lượt cho người đã chọn, chỉ người đang mở CRM hay tất cả. Đang mở CRM là có dùng trong 10 phút vừa rồi. Khách cũ về đúng người đang phụ trách.

**Bấm từng bước:** gạt công tắc → chưa đặt lần nào hay thiếu phần thì mở popup, đủ rồi thì bật luôn → Lưu → câu tóm tắt đổi theo.

**Khóa gì:** tự ẩn bình luận (Pancake chưa có lệnh); tự trả lời bình luận ở trang không có bình luận (Zalo OA); bật ba việc gửi tin ở trang Chỉ xem.

**Khi lỗi:** người khác vừa sửa → báo, tải lại. Không ai mở CRM thì hội thoại chờ nhân viên bấm Nhận xử lý. Một ảnh gửi hỏng thì các tin sau của lần nhắc đó bỏ, không gửi lại.

**API và cách kiểm:** `listAutomationRules`, `updateAutomationRule`, `getPageSettings`, `updatePageSettings`, `listAssignableUsers`, `listPagePosts`. Test: `TestGreeting_FillsVariables`, `TestFollowUps_TemplateImages`, `TestFollowUps_TemplateImageFails`, `TestRoundRobin_OnlineOnly`, `TestRoundRobin_ReturningCustomer`, `autoRules.test.ts`.

## Đối chiếu, không bỏ mục nào

| Mục | CRM | Ở đâu |
|---|---|---|
| Hộp thư gộp tin nhắn và bình luận, nhiều trang | Làm | Việc 1 |
| Trả lời, ghi chú nội bộ | Làm | Việc 2 |
| Gửi ảnh, video | Khóa tới khi chốt hợp đồng upload ở việc 9 | Việc 2 |
| Thông tin khách, lịch sử mua, nhãn, nhắc việc, kết quả gọi | Làm | Việc 3 |
| Tạo đơn trong khung chat | Làm | Việc 4 |
| Trả lời bình luận | Làm | Việc 5 |
| Nhắn riêng | Khóa tới khi xong việc 9 | Việc 5 |
| Ẩn bình luận | **Khóa**, chờ Pancake có lệnh | Việc 5 |
| Mẫu trả lời, nhãn | Làm | Việc 6 |
| Khách chưa trả lời | Làm, trừ Gửi tất cả | Việc 10 |
| Tin chào, tự trả lời, tự nhắn lại, chia hội thoại | Làm | Việc 11 |
| Tự ẩn bình luận | **Khóa**, chờ Pancake có lệnh | Việc 11 |
| Comment live, chốt đơn live | Module Live | `docs/plan/live.md` |
| Chatbot nhiều bước, gửi hàng loạt, báo cáo tốc độ trả lời | Chưa làm, chưa hẹn | |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Cửa sổ trả lời của Zalo OA qua Pancake | **Chốt:** tính 24 giờ như Facebook cho tới khi thử bằng tin thật ở việc 9 (gửi tin thật cần OK riêng của chủ shop). TikTok chưa nối, ngoài phạm vi |
| Khi nào ngừng dùng công cụ chat cũ | **Chốt:** chưa ngừng trước khi việc 9 xong |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Zalo OA qua Pancake:** chủ shop 24/12: "trước test ok rồi, API thông rồi". Không cần xin phép gọi thử nữa. ADR Pancake vẫn viết trước việc 1 (kỹ thuật). Tiền tố mã page Zalo trong adapter còn ghi là đoán: kiểm bằng page thật lúc nối.
- **Việc 9b, giữ gì xóa gì** (kỹ thuật): đợt này xóa màn cũ (`console/src/screens/inbox`, `kenh`) và mọi đường nối thẳng Facebook, Zalo trên giao diện. Giữ adapter Facebook, Zalo và 5 operation ở máy chủ, vì Live (đang khóa, chưa bỏ) và callback xóa dữ liệu của Meta còn dùng. Xóa code máy chủ khi chủ shop quyết về Live.
- **Nút Thêm trang (việc 7):** đã làm 01/01/2027; lệnh `crm pancake-connect` vẫn giữ cho máy chủ.
- **Gửi ảnh, video (việc 9):** dạng API là việc thiết kế của phiên làm việc 9, gọi thật Pancake trước khi thiết kế; nút Ảnh/Video khóa tới lúc đó (kỹ thuật).
- **Quyền:** bảng mặc định ở `phan-quyen.md`, mục Rà 24/12.
- **Đường vào Cài đặt:** trang Cài đặt thêm nhóm "Hộp chat" với hai mục Hộp chat và Kênh kết nối.
- **"Đang xem / đang trả lời", Nhắc việc, Ghi kết quả cuộc gọi:** giữ là làm (plan đã duyệt, máy chủ có API).

**Còn chờ chủ shop:** không.

## Rà 25/12: viết plan kỹ thuật

Plan: `ky-thuat/hop-chat-man-hinh.md`, `ky-thuat/hop-chat-may-chu.md`. Nguồn: tài liệu Pancake (`developer.pancake.biz`, đọc 25/12), mã trên `main`. Chưa gọi API thật. Chỗ nào ở trên khác thì theo mục này:

- **Ảnh gửi khách tối đa 500 KB**, không phải 15 MB. Màn tự thu nhỏ ảnh. Video vẫn 15 MB.
- **Ẩn bình luận:** Pancake chưa có lệnh ẩn, giữ khóa.
- **Thẻ bài viết:** đọc thêm từ Pancake (HC-4); tài liệu không nói có ảnh, nên có thể chỉ có chữ và link.
- **Khách sửa bình luận:** qua Pancake không thấy được, chỉ thấy bình luận mới và đã xóa.
- **Khối Đơn chưa xác nhận:** máy chủ đang tìm đơn nháp nên luôn trống, sửa ở HC-2.
- **Màn cũ** đã xóa từ 19/12; việc 9b chỉ còn dọn tệp thừa.
- **Chữ đang gõ dở** giữ theo từng hội thoại, đóng tab là mất (kỹ thuật: máy shop nhiều người dùng chung).
- **Hạn trả lời Zalo OA** giữ 24 giờ như đã chốt. Có bài viết nói dài hơn, chưa thấy ở tài liệu gốc.
