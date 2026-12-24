# Plan module Live

Trạng thái: **KHÓA (chủ shop 24/12/2026: Live chưa làm, mục Live trên menu để khóa).** Phần dưới giữ để tới lượt thì dùng. **Chủ shop sửa lại tối 23/12/2026: việc 3 và việc 4 phải viết lại trước khi dựng** (xem đoạn ngay dưới); **dựng sau khi module Đơn hàng nối xong API thật** (việc 9 của `don-hang.md`), vì Live dùng lại form đơn, ô tìm sản phẩm, hộp hủy đơn. Nội dung và nguồn từng mục: `docs/luong-nhanh/live.md`. Giao diện: `DESIGN.md`.

**Chủ shop sửa tối 23/12/2026.** Thay cho phần trái với nó ở việc 3, việc 4 và mục "Chủ shop đã quyết":
- Đơn nhân viên tạo từ bình luận ở trạng thái **Mới** như Nhanh, không phải đơn nháp.
- Không làm luồng riêng "Thiếu địa chỉ" và nút "Hoàn tất đơn". Làm đồng bộ với Đơn hàng: đơn thiếu địa chỉ mà bấm Xác nhận thì báo thiếu địa chỉ; khách gửi địa chỉ thì cập nhật ở module Khách hàng.
- Phải kiểm trước khi viết lại: máy chủ có cho tạo đơn Mới chưa có địa chỉ không; đơn Mới giữ hàng bao lâu; đơn nhận địa chỉ mới của khách: **đã chốt 23/12 (tối)**, đơn chưa có địa chỉ thì lúc mở hoặc bấm Xác nhận lấy địa chỉ mặc định của khách (`khach-hang.md`, việc 3).
- Live: **khóa** (chủ shop nhắc lại đêm 23/12).
Làm lần lượt từ việc 1, xong việc nào đánh dấu `[x]`. Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:** trong ca live, nhân viên nhìn bình luận, bấm, chọn món, xong một đơn nháp có giữ hàng và tin xin địa chỉ đã gửi. Hết ca, không sót khách nào thiếu địa chỉ.

**Khóa nghĩa là:** vẫn hiện đúng chỗ, chữ mờ, có ổ khóa, không bấm được.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Vào ca: phiên live
- [ ] 2. Dòng bình luận
- [ ] 3. Khung chốt đơn
- [ ] 4. Thiếu địa chỉ: nhắc khách, hoàn tất đơn
- [ ] 5. Trả lời khách tại bình luận
- [ ] 6. Cài đặt Live
- [ ] 7. Điện thoại, tự kiểm trọn luồng

Phần B:

- [ ] 8. Nối API thật, nối Pancake, thử một phiên live thật

## Thiết kế chung

Màn cũ là hai trang rời: Live và Đã chốt, thiếu địa chỉ. Nay **một màn, hai tab**. Trong ca đứng ở tab Bình luận, hết ca sang tab Thiếu địa chỉ, không phải đi đâu khác.

```
Live      [● Đang live · Live tối 23/12 · từ 20:01  ▾]               [Cài đặt] [Thêm ▾]
Đã live 42 phút · 753 bình luận · 38 trong 2 phút qua
[ Bình luận ]  [ Thiếu địa chỉ 12 ]
┌ Tìm tên, nội dung   (Có SĐT) (Chưa xử lý) ─────┬ Chốt đơn ────────────────────────┐
│ L  Lan Anh                           20:41:12  │ "chốt đầm lụa be size L ạ"       │
│    chốt đầm lụa be size L ạ                    │ Lan Anh · 3 đơn · nhận 3/3       │
│ H  Hồng Nhung    [Có SĐT]            20:41:15  │ Tìm sản phẩm: mã, tên            │
│    áo len kem M 0987 112 233                   │ Vừa chốt: [Đầm lụa be L] [Áo…]   │
│ M  Mai           [Đã lên đơn DH1024] 20:41:20  │ Đầm lụa be L   [- 1 +]  590.000đ │
│    lấy em 2 cái nhé        bởi An              │ [x] Nhắn riêng xin địa chỉ       │
│              [ ↓ 14 bình luận mới ]            │ [ Tạo đơn nháp và xin địa chỉ ]  │
└────────────────────────────────────────────────┴──────────────────────────────────┘
```

- **Vừa một màn hình:** đầu màn, tab, bộ lọc, khung chốt đứng yên; chỉ dòng bình luận cuộn.
- **Bên trái để đọc, bên phải để làm.** Bình luận rộng, chữ lời khách 14px, dễ đọc lướt. Khung chốt rộng 420px, luôn ở đó, không bật tắt làm nhảy màn.
- **Một nút đặc duy nhất:** "Tạo đơn nháp và xin địa chỉ". Các nút khác là nút viền hoặc chữ.
- **Mượt lúc đông:** chỉ vẽ các dòng đang thấy; bình luận mới vào không đẩy dòng đang đọc.
- **Nhãn:** Đang live và Đã lên đơn màu green; Khách đã có đơn nháp màu amber; còn lại màu gray. Dòng đang chọn nền `primary-soft`.
- Popup, toast, ô nhập theo mục 4 của `DESIGN.md`. Không phím tắt, không có gì chỉ hiện khi trỏ chuột.

---

## Việc 1. Vào ca: phiên live

**Mở từ đâu:** menu trái "Live". Trên mục menu có số đơn hôm nay còn thiếu địa chỉ.

**Hiện gì:**
- **Ô chọn phiên:** các phiên hôm nay, phiên đang live lên đầu. Mỗi phiên: tên, Page, giờ bắt đầu và kết thúc, nhãn Đang live hoặc Đã kết thúc. Tự chọn sẵn phiên đang live mới nhất.
- **Dòng số liệu:** đã live bao lâu, bình luận nhận được, bình luận trong 2 phút qua. Phiên đã kết thúc: thời gian, số nhận được, số trên bài; hai số lệch nhau thì báo vàng "Thiếu n bình luận".
- **Nút Thêm:** Thêm phiên bằng link video; Kết thúc theo dõi; ba mục khóa: Báo cáo phiên, Tự chốt theo cú pháp, In bình luận.
- **Chưa có phiên:** một câu "Chưa có phiên live hôm nay. Page bắt đầu live thì CRM tự nhận." và nút Thêm phiên bằng link video.

**Bấm từng bước:**
1. Mở Live → vào thẳng phiên đang live, không phải chọn.
2. Đổi phiên → bình luận và tab Thiếu địa chỉ đổi theo. Đường link giữ phiên đang xem.
3. CRM chưa tự nhận → Thêm → Thêm phiên bằng link video → popup: Page, link video → Thêm phiên → mở phiên đó. Dán trùng video đã có thì mở phiên cũ, không tạo thêm.
4. Kết thúc theo dõi → popup hỏi lại, ghi rõ: CRM ngừng nhận bình luận mới; bình luận và đơn đã có vẫn giữ; **không mở lại được**; video trên Facebook không bị tắt.

**Khóa gì:** Báo cáo phiên, Tự chốt theo cú pháp, In bình luận (trong nút Thêm); Page TikTok trong popup Thêm phiên.

**Khi lỗi:** link không có mã video → câu lỗi dưới ô, kèm ví dụ. Mất kết nối Page → băng đỏ, nút Kết nối lại (mở Hộp chat, phần kênh). Tải lỗi → một câu và nút Thử lại.

**API và cách kiểm:** `listLiveSessions`, `startLiveSessionManually`, `endLiveSessionManually`, `countLivePending`, `listChannelAccounts`. Kiểm: 0 phiên, 1 phiên, 5 phiên, hai Page live cùng lúc, tên phiên rất dài, phiên vừa kết
thúc khi đang mở, người không có quyền Live.

## Việc 2. Dòng bình luận

**Mở từ đâu:** tab Bình luận, tab mặc định.

**Hiện gì:** ô tìm (tên khách, nội dung), nút lọc **Có SĐT**, **Chưa xử lý**, số "khớp lọc / tổng". Mỗi dòng: ảnh đại diện (không có thì chữ cái đầu), tên khách, giờ đến giây, lời khách, các nhãn:

| Nhãn | Khi nào |
|---|---|
| Có SĐT | Lời khách có số điện thoại; số trong lời hiện đậm |
| Khách đã có đơn nháp | Khách này đã chốt món khác trong cùng phiên |
| Đã lên đơn + mã đơn, "bởi" + tên nhân viên | Bình luận đã chốt; bấm mã đơn mở đơn |
| Đã nhắn riêng | Đã gửi tin riêng từ bình luận này |
| Đã ẩn trên Page | Bình luận đang bị ẩn |

Bình luận đã chốt thì mờ đi để mắt tự dồn vào dòng chưa chốt.

**Bấm từng bước:**
1. Đang ở cuối danh sách → bình luận mới tự hiện.
2. Cuộn lên đọc → danh sách **đứng yên**, hiện nút "↓ n bình luận mới". Bấm nút → về cuối.
3. Bấm một dòng → dòng sáng nền, khung chốt bên phải mở đúng khách đó (việc 3). Bình luận mới vào không làm mất dòng đang chọn.
4. Bật lọc hoặc gõ tìm → chỉ còn dòng khớp. Xóa lọc → về như cũ.

**Khóa gì:** các mục khóa đã ở nút Thêm (việc 1).

**Khi lỗi:** đang tải → khung xám. Phiên chưa có bình luận → "Chưa có bình luận nào", không hiện như lỗi. Lọc không ra → một câu và nút Bỏ lọc. Mất mạng → giữ nguyên các dòng đã có, báo "Đang kết nối lại"; có mạng thì tải bù phần thiếu.

**API và cách kiểm:** `listLiveComments` (có sẵn lọc, tìm, tải tiếp), tín hiệu realtime `live.comments`. Ô tìm không đưa lên đường link vì có thể là SĐT. Kiểm: 0, 1, 753, 5.000 bình luận; vài trăm bình luận mỗi phút; lời khách rất dài, chỉ có biểu tượng; tên
dài; đang đọc giữa danh sách mà bình luận vào liên tục.

## Việc 3. Khung chốt đơn

**Mở từ đâu:** bấm một bình luận ở tab Bình luận.

**Hiện gì,** từ trên xuống:
1. **Lời khách** nguyên văn, giờ. Có người khác đang mở khách này: "An đang lên đơn".
2. **Khách:** tên, số đơn, nhận được bao nhiêu trên tổng; khách mới thì ghi "Khách mới, chưa có đơn". Nút Mở hội thoại. SĐT có trong bình luận.
3. **Sản phẩm:** ô tìm (mã, tên, mã vạch), kết quả có ảnh, màu, size, giá, còn bán được bao nhiêu. Dưới ô là hàng **Vừa chốt**: các món vừa chọn ở máy này trong phiên, bấm một lần là thêm vào đơn.
4. **Món đã chọn:** tên, màu, size, nút tăng giảm số lượng (1 đến 20), giá; dòng Tạm tính.
5. Ô tích **Nhắn riêng xin địa chỉ**, bật sẵn, ghi tên mẫu tin sẽ gửi.
6. Nút **Tạo đơn nháp và xin địa chỉ**; bỏ tích thì nút thành "Tạo đơn nháp".

Dưới nút ghi rõ: "Giữ hàng tới khi hết hạn đơn nháp. Chưa thu tiền, chưa gửi hãng. Bỏ thì hủy đơn nháp, hàng trả lại."

**Bấm từng bước:**
1. Bấm bình luận → bấm món ở Vừa chốt (hoặc tìm) → bấm Tạo đơn nháp. **Ba lần bấm một đơn.**
2. Xong → khung đổi thành thẻ xanh lá: mã đơn, món, đã gửi tin xin địa chỉ hay chưa và vì sao; toast kèm mã đơn. Nút **Bình luận kế tiếp chưa chốt** nhảy tới dòng sau, theo bộ lọc đang bật.
3. **Khách đã có đơn nháp trong phiên** → khung hiện đơn đó và hỏi: "Thêm vào đơn DH…" (nút đặc) hoặc "Tạo đơn mới".
4. Bình luận đã chốt → khung chỉ hiện đơn đã lên và người lên, không có nút tạo.

**Khóa gì:** không có mục riêng. Người chưa có quyền tạo đơn vẫn đọc được, nút khóa kèm câu "Cần quyền tạo đơn".

**Khi lỗi:**
- Hết hàng → báo ngay ở dòng món, còn bao nhiêu; **không tạo đơn, không giữ món nào**.
- Người khác vừa chốt trước → "An đã lên đơn DH… cho bình luận này", nút Mở đơn.
- Sản phẩm không bán trên Page này, hoặc đã ngừng bán → báo, chọn món khác.
- Đơn nháp vừa bị người khác sửa → chưa thêm món nào, nút Tải lại.
- Không gửi được tin xin địa chỉ → **đơn vẫn tạo**, báo vàng kèm lý do, đơn nằm ở tab Thiếu địa chỉ để xử lý tay.
- Bấm hai lần hoặc mạng chậm → chỉ một đơn.

**API và cách kiểm:** `getLiveCommentContext`, `searchVariants`, `claimLiveComment`, `getPresence`, `setPresence`, `getPageSettings`, `listReplyTemplates`. Thiếu: ảnh và số còn bán được ở ô tìm sản phẩm (đã ghi ở việc 9 của `don-hang.md`, làm một lần dùng chung).
"Vừa chốt" lưu trên máy, không cần API. Kiểm: khách mới, khách cũ, khách tỷ lệ nhận thấp; 1 món, 6 món; hết hàng 1 trong 2 món; đủ các lỗi trên; hai người cùng bấm một bình luận.

## Việc 4. Thiếu địa chỉ: nhắc khách, hoàn tất đơn

**Mở từ đâu:** tab Thiếu địa chỉ, có số đơn của phiên đang chọn. Số trên menu trái cũng mở tab này.

**Hiện gì:**
- **Dòng tóm tắt:** còn thiếu, khách đã trả lời, đã xác nhận, hết hạn tự hủy. Bấm "Khách đã trả lời" để lọc. Đây là một dòng chữ, không phải các ô số lớn.
- **Bảng,** khách đã trả lời lên đầu, rồi tới đơn sắp hết hạn: Khách và mã đơn (giờ chốt, người chốt); Món; Tổng tiền; Hết hạn (dưới 1 giờ thì chữ đỏ "còn 35 phút"); Xin địa chỉ (Đã xin, Chưa xin, Chưa xin được kèm lý do); Khách trả lời; nút.
- Nút góc phải: **Nhắc tất cả (n)**.

**Bấm từng bước:**
1. Khách đã trả lời → nút của dòng là **Hoàn tất đơn** → mở form đơn dùng chung (việc 3 của `don-hang.md`) ngay trên danh sách. Đầu form có khối **Tin khách vừa gửi** và nút **Lấy địa chỉ**, **Lấy SĐT**: bấm thì điền vào ô, nhân viên đọc
   lại rồi mới lưu. Lưu → đơn "Đã xác nhận", rời danh sách, đi tiếp bên module Đơn hàng.
2. Khách chưa trả lời → nút **Nhắc** → gửi một tin theo mẫu xin địa chỉ, dòng đó ghi "Đã nhắc lúc 21:05".
3. **Nhắc tất cả** → popup: gửi cho bao nhiêu khách, xem trước mẫu tin, ghi rõ "Tin đã gửi không thu lại được" → gửi → toast "Đã nhắc 9, bỏ qua 3"; lý do bỏ qua ghi ngay tại dòng.
4. Mũi tên cuối dòng: Mở hội thoại, Xem đơn, Hủy đơn nháp (dùng hộp hủy đơn của module Đơn hàng; hàng trả lại bán tiếp). Popup ghi rõ: **bình luận đó không chốt lại được nữa**, khách muốn mua lại thì chốt ở bình luận khác hoặc tạo đơn bên Đơn hàng.
5. Đơn quá hạn → hệ thống tự hủy, trả hàng. Dòng tóm tắt có số này. Chưa có link mở riêng nhóm đơn đó, vì Đơn hàng chưa lọc được theo loại hủy (việc 9 của `don-hang.md`).

**Khóa gì:** không có mục riêng. Chưa chọn mẫu xin địa chỉ → hai nút Nhắc khóa, có link mở Cài đặt Live.

**Khi lỗi:** vừa nhắc trong 60 phút → nút Nhắc khóa, ghi giờ đã nhắc. Quá thời gian Facebook cho nhắn → nút khóa kèm lý do, gợi ý gọi điện nếu có SĐT. Khách gửi thiếu phường, xã → form báo thiếu như đơn thường. Không còn đơn nào → "Không còn đơn nào thiếu địa chỉ", kèm số đơn đã xác nhận.

**API và cách kiểm:** `listPendingDrafts`, `remindPendingDrafts`, `listMessages`, `updateOrder`, `confirmOrder`, `cancelOrder`; cách nhận ra địa chỉ trong tin dùng lại `addressRules.ts` của Hộp chat. Kiểm: 0, 3, 60 đơn; khách trả lời nhiều tin; tin
không có địa chỉ; đơn hết hạn lúc đang mở form; nhắc khi vài khách vừa nhắc xong.

## Việc 5. Trả lời khách tại bình luận

**Mở từ đâu:** nút "Trả lời" cạnh tên khách trong khung chốt.

**Hiện gì:** ô soạn ngay trong khung chốt, hai lựa chọn: **Trả lời công khai** (hiện dưới bình luận, ai cũng thấy) hoặc **Nhắn riêng** (chỉ khách thấy). Chọn được mẫu trả lời có sẵn.

**Bấm từng bước:** chọn loại → gõ hoặc chọn mẫu → Gửi → toast báo đã gửi, dòng bình luận có nhãn tương ứng. **Mỗi bình luận chỉ nhắn riêng được một lần**; đã dùng cho tin xin địa chỉ thì mục Nhắn riêng khóa, ghi "Đã nhắn riêng", chuyển sang Mở hội thoại.

**Khóa gì:** Ẩn bình luận.

**Khi lỗi:** gửi không được → giữ nguyên chữ đã gõ, ghi lý do, nút Gửi lại. Chưa rõ đã gửi hay chưa → ghi đúng như vậy, không tự gửi lại. Page đang ở chế độ chỉ xem → ô soạn khóa kèm lý do.

**API và cách kiểm:** `replyToComment`, `sendPrivateReply`, `listReplyTemplates`. Kiểm: đã nhắn riêng rồi, bình luận bị khách xóa, Page chỉ xem, câu dài 2.000 chữ.

## Việc 6. Cài đặt Live

**Mở từ đâu:** nút Cài đặt trên màn Live, mở popup. Người không có quyền cài đặt thì không thấy nút.

**Hiện gì,** theo từng Page:
- **Mẫu tin xin địa chỉ:** chọn trong các mẫu trả lời, có xem trước với tên khách và mã đơn mẫu.
- **Nguồn đơn theo khung giờ:** từ giờ, đến giờ, nguồn đơn (VD: 12:00 đến 13:30 là "Live ca trưa"). Tối đa 12 khung.
- **Hạn giữ hàng của đơn nháp:** hiện số đang dùng, kèm link sang Cài đặt đơn hàng. Hạn này dùng chung cho mọi đơn nháp, mặc định 24 giờ.

**Bấm từng bước:** chọn mẫu, thêm khung giờ → Lưu → đơn live sau đó dùng cài đặt mới. Đơn đã tạo không đổi.

**Khóa gì:** cú pháp chốt đơn tự động.

**Khi lỗi:** hai khung giờ chồng nhau → đỏ đúng hai dòng đó, không lưu. Người khác vừa sửa → tải lại, giữ phần mình đang nhập. Nguồn đơn đã tắt → báo chọn nguồn khác.

**API và cách kiểm:** `getPageSettings`, `updatePageSettings`, `listReplyTemplates`, `listTrafficSources`. API lưu cả các mục của Hộp chat trong cùng một lần, nên màn này phải gửi lại nguyên các mục đó, không được xóa. Kiểm: chưa cài gì, 12 khung giờ, khung chồng nhau.

## Việc 7. Điện thoại, tự kiểm trọn luồng

**Mở từ đâu:** cùng đường dẫn, màn hình dưới 768px.

**Hiện gì:** ô chọn phiên và hai tab ở trên cùng; bình luận tràn hết bề ngang; bấm một dòng thì khung chốt mở từ dưới lên, nút Tạo đơn nháp ghim đáy, cao 44px. Tab Thiếu địa chỉ: mỗi đơn một thẻ, nút Hoàn tất đơn hoặc Nhắc nằm trên thẻ.

**Bấm từng bước:** chốt xong → bấm Bình luận kế tiếp, khung ở yên và đổi sang khách sau; hoặc vuốt xuống để về danh sách, đúng chỗ đang đọc.

**Khóa gì:** như máy tính.

**Khi lỗi:** bàn phím mở lên không che nút chính và ô đang gõ.

**API và cách kiểm:** không thêm API. Tự kiểm trọn luồng ở 1512, 768 và 375 với dữ liệu khó: vào ca → chốt 5 khách (một người chốt hai lần, một món hết hàng) → nhắc → khách gửi địa chỉ → hoàn tất đơn → thấy đơn bên Đơn hàng.

## Việc 8. Nối API thật, nối Pancake

**Phần màn hình:** API của Live đã đủ cho việc 1 đến 6, trừ ảnh và số còn bán được ở ô tìm sản phẩm.

**Phần nối Pancake, phải làm mới:**
1. Nhận hội thoại loại `LIVESTREAM`; hiện adapter bỏ qua loại này.
2. Tự nhận phiên: bình luận đầu tiên của bài loại `livestream` thì mở phiên. Phải mở phiên **trước khi** lưu bình luận đó, vì CRM chỉ đánh dấu bình luận live lúc lưu.
3. Ghép đúng bài: Pancake ghi mã bài dạng `<page>_<bài>`, CRM đang so theo mã video.
4. Nhắn riêng từ bình luận (`private_replies`). Thiếu phần này thì tin xin địa chỉ không gửi được.
5. Cuối phiên so số bình luận với số Pancake đếm.
6. Đã bấm Kết thúc theo dõi thì ngừng ghi bình luận vào phiên. Hiện CRM ghép bình luận theo bài, không xét phiên đã kết thúc hay chưa.

**Cần webhook của Pancake.** Hỏi định kỳ 15 giây một lần không kịp lúc đông: Pancake cho 5 lần gọi mỗi giây một Page, mà mỗi khách bình luận tốn ít nhất một lần gọi, tức tối đa chừng 300 khách mỗi phút và còn dùng chung với tin nhắn thường (tính theo giới hạn, chưa đo).

**Cách làm:** đọc dữ liệu thật của một phiên live trước, tài liệu khác thực tế thì theo thực tế và báo chủ shop. Đổi hành vi thì viết test trước; phần tạo đơn, giữ hàng đã có test, giữ nguyên. Chỉ gửi tin thật cho khách khi chủ shop cho phép riêng.

**Xong khi:** một phiên live thật, số bình luận CRM nhận được bằng số trên bài; một đơn đi trọn từ bình luận tới "Đã xác nhận".

---

## Khóa, để sau

| Mục | Vì sao khóa | Mở khi |
|---|---|---|
| Tự chốt theo cú pháp (mã + size) | Spec xếp giai đoạn sau; cần bảng mã live của từng món | Chốt tay chạy ổn |
| Báo cáo phiên | CRM chưa có API gom theo phiên | Chủ shop cần số nào thì làm số đó |
| In bình luận | Chưa có mẫu in, chưa rõ shop có dùng | Chủ shop cần |
| Live TikTok | Chưa có token TikTok, chưa thử | Nối xong TikTok ở Hộp chat |
| Ẩn bình luận | Tài liệu Pancake chưa thấy lệnh ẩn | Pancake có lệnh này |

## Chủ shop đã quyết (23/12/2026): làm cả ba

| # | Việc | Được | Mất, rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 1 | **Webhook Pancake** | Bình luận về gần như ngay, không sót lúc đông | Phụ thuộc Pancake | Slot trong gói Pancake: tài liệu ghi 1, màn hình ghi 2 mỗi Page; giá chưa rõ | Hỏi định kỳ 15 giây: không tốn slot, chậm, dễ sót lúc đông |
| 2 | **Hàng "Vừa chốt"** (đề xuất mới) | Cùng một món nhiều khách chốt thì không phải tìm lại | Chỉ nhớ trên từng máy | Chỉ thêm phần màn hình | Bỏ, lần nào cũng tìm |
| 3 | **Hoàn tất đơn ngay tab Thiếu địa chỉ** (đề xuất mới) | Không phải chuyển sang Hộp chat từng khách | Form có thêm một khối tin khách | Chỉ thêm phần màn hình | Mở Hộp chat như bản cũ |

Mục 1 chọn webhook. Bật webhook, mua slot là việc trên tài khoản Pancake của shop, chỉ cần khi tới việc 8; hỏi rõ giá trước khi mua.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Pancake có báo lúc live kết thúc không; tài liệu chưa thấy | Có nút Kết thúc theo dõi; xem lại khi thử phiên thật |
| Bình luận live qua Pancake có đủ và nhanh bao nhiêu | Đo trong phiên live thử |
| Page nào của shop hay live, có live TikTok không | Vẽ cho nhiều Page Facebook; TikTok khóa |
| Mẫu tin xin địa chỉ shop đang dùng | Dữ liệu giả dùng câu mẫu; chủ shop đưa câu thật lúc nối API |
