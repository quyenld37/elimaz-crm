# Hộp chat, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/hop-chat.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** khách nhắn → nhận → trả lời → lên đơn cạnh khung chat → gắn nhãn → xong, chạy bằng dữ liệu giả; chủ shop chốt rồi mới nối API.

**Cách làm:** thay `DangLamLai` ở `/inbox`, `/settings/channels`, `/settings/inbox`. Giao diện cũ đã xóa ngày 19/12; các tệp luật còn lại trong `screens/inbox` và `screens/kenh` đọc lại, dùng được thì giữ. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/hop-chat.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module (đọc tài liệu Pancake và mã 25/12):**
- **Ảnh tối đa 500 KB, không phải 15 MB.** Ảnh điện thoại thường 2 đến 5 MB, nên màn tự thu nhỏ trước khi gửi, nhân viên không phải làm gì. Video vẫn 15 MB, quá thì báo.
- Khách nhận ảnh trước, chữ sau: màn chờ ảnh **đã gửi** rồi mới gửi chữ, vì máy chủ không giữ thứ tự hai tin. Ảnh lỗi thì chữ ở lại ô soạn.
- Chữ đang gõ dở giữ theo từng hội thoại, như Chatwoot (phần mềm chat mã nguồn mở nhiều người dùng). Khác một điểm: Chatwoot lưu lâu dài trên máy, ở đây dùng `sessionStorage`, đóng tab là mất, vì máy shop nhiều người dùng chung. Đơn đang gõ có SĐT, địa chỉ nên chỉ giữ trong bộ nhớ, tải lại trang là mất và có hỏi trước.
- Bình luận khách đã sửa: Pancake không báo, nên chỉ hiện khi có dữ liệu.

## Chỗ dễ sai, người soát xem kỹ

1. Chuyển hội thoại lúc đang gõ hay đang gửi: chữ, ảnh, đơn sang nhầm khách. Có test (việc 2, 4).
2. "Không rõ đã gửi chưa" mà bấm Gửi lại không hỏi. Có test (việc 2).
3. Enter lúc đang gõ dấu tiếng Việt bằng bộ gõ gửi mất tin dở. Có test (việc 2).
4. Tin mới làm danh sách, khung chat nhảy khỏi chỗ đang đọc. Kiểm tay (việc 1, 2).
5. Thiếu quyền xem SĐT mà số vẫn hiện ở khối Khách, form đơn, câu mẫu. Có test (việc 3).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `screens/inbox/`: `platform.ts`, `prefs.ts`, `inboxRules.ts`, `useConversationList.ts`, `useConversationCounts.ts`, `ChatNavCount.tsx`, `tagWrite.ts`, `conversation/*`, `side-panel/*` | Lọc, gộp dòng, đếm, hiện diện, lấy địa chỉ từ tin |
| `screens/kenh/kenhRules.ts` | Giới hạn chữ của mẫu, từ khóa, màu nhãn |
| `realtime/client.ts` | Tin mới, trạng thái gửi, ai đang xem |
| `shared/khung`: `Section`, `Popup`, `FormDialog`, `Suggest`, `PickField`, `LockedItem`, `StatusBadge`, khối đang tải, lỗi, rỗng, `usePerms` | Mọi khối của màn |
| `app/idempotency.ts` `useWriteAction` | Mọi thao tác ghi, kèm `Idempotency-Key` |
| `shared/khung/orderSlots.ts` | Chi tiết đơn và form đơn của `screens/don/`, không nhập thẳng từ thư mục màn khác |

Không thêm thư viện danh sách ảo: danh sách tải 50 dòng một lần, khung chat 30 đến 50 tin một lần, dùng `content-visibility: auto` của CSS. Thử 200 tin mà gõ còn giật thì dừng, báo điều phối.

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type Platform = "facebook" | "zalo" | "zalo_personal" | "tiktok" | "instagram" | "shopee" | "other";
export interface UnconfirmedOrder { id: string; code: string; label: "new" | "awaiting_customer" | "out_of_stock"; grandTotal: number; createdAt: string }
/** HC-2 */ export type ListQueryExtra = { platform?: Platform };
/** HC-5 */ export function uploadConversationMedia(conversationId: string, file: Blob, key: string): Promise<{ mediaId: string; kind: "image" | "video"; expiresAt: string }>;
/** HC-5 */ export function sendMedia(conversationId: string, mediaId: string, key: string): Promise<ChatMessage>;
```

Còn lại dùng client sinh. Dữ liệu giả: tạo `console/qa/fakeHopChat.ts`, đăng ký ở `devGia.ts`; tên khách, SĐT bịa.

## Các việc

### Việc 1. Khung ba cột và danh sách hội thoại (Sonnet)

**Tệp:** tạo trong `screens/inbox/`: `InboxScreen.tsx`, `ConversationList.tsx`, `ConversationRow.tsx`, `FilterPanel.tsx`; sửa `route.tsx`, `platform.ts`, `inboxRules.ts` và test, `console/qa/devGia.ts`; tạo `console/qa/fakeHopChat.ts`.

- [ ] **Bước 1:** dữ liệu giả: 0, 5, 200 hội thoại; Facebook 2 page, Zalo OA 1 page; tên dài; tin chỉ có ảnh; chưa đọc 120; tin gửi lỗi; bình luận; nút bơm tin mới liên tục để thử cuộn.
- [ ] **Bước 2:** ba cột 320, co giãn, 400; từ 768 đến 1359 hai cột; 375 một cột có nút quay lại. Bộ lọc nằm trên URL, chữ tìm thì không; lần sau mở lại giữ bộ lọc cũ. Tìm từ 2 chữ hoặc 4 số.
- [ ] **Bước 3:** tin mới: đang ở đầu danh sách thì dòng lên đầu; đang cuộn thì hiện "n tin mới", danh sách đứng yên. Mất kết nối, page hỏng, chưa có page, lọc không ra là bốn câu khác nhau. Nút Khách chưa trả lời khóa.
- [ ] **Bước 4:** sửa test cũ của `platform.ts` cho tiền tố mới (`zl_`, `pzl_`, `ttm_`, `tts_`). Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Đọc và trả lời tin nhắn (Opus)

**Tệp:** tạo trong `screens/inbox/conversation/`: `Thread.tsx`, `MessageBubble.tsx`, `Composer.tsx`, `composerRules.ts`, `drafts.ts`, `shrinkImage.ts` và test của ba tệp cuối.

- [ ] **Bước 1: test đỏ trước.**
  - `drafts.ts`: gõ ở hội thoại A, sang B, về A → còn chữ của A; B trống. Gửi xong ở A sau khi đã sang B → chỉ xóa bản nháp của A. Đăng xuất → xóa hết.
  - `composerRules.ts` `keyAction(e)`: Enter → gửi; Shift + Enter → xuống dòng; `isComposing` → không làm gì; màn cảm ứng → Enter xuống dòng.
  - `sendState(policy, sendMode, now)`: chỉ xem, quá 24 giờ, khách chặn, thiếu quyền → khóa đúng lý do; còn 59 phút → chữ vàng.
  - `canResend(m)`: `in_doubt` → phải hỏi "Khách có thể nhận tin này hai lần"; `failed` → gửi lại luôn.
  - `shrinkImage.ts` `nextTry(size, w, h, quality)`: thử giảm chất lượng rồi giảm cạnh dài (2.048 → 1.600 → 1.280 → 1.024) tới khi ≤ 500.000 byte; ảnh đã nhỏ → giữ nguyên; không xuống được → báo "Ảnh này quá nặng, chọn ảnh khác".
- [ ] **Bước 2:** khung tin: gom nhóm, dòng ngày, ghi chú nền vàng, ảnh và video trong khung, ảnh hết hạn; "Xem tin cũ hơn" giữ nguyên chỗ đang đọc; đang đọc ở trên mà có tin mới thì hiện nút, không tự cuộn.
- [ ] **Bước 3:** ô soạn: Trả lời, Ghi chú nội bộ (hai bản nháp riêng), thanh nhãn nhanh tối đa 10, thời gian còn lại, Nhận xử lý, trạng thái, "đang xem", "đang trả lời". Mỗi lần bấm Gửi một `Idempotency-Key`; gửi lại sau mất mạng giữ khóa cũ.
- [ ] **Bước 4:** nút Ảnh/Video dựng đủ (chọn, xem trước, bỏ, thu nhỏ, ảnh xong mới gửi chữ) nhưng **khóa** sau cờ tới khi HC-5 gộp.
- [ ] **Bước 5:** thử tin 1 chữ, 2.000 chữ, 200 tin, 5 ảnh, mất mạng lúc gửi, hai người cùng mở. Kiểm, commit, báo điều phối đánh ✅.

### Việc 3. Khung phải, tab Thông tin (Sonnet)

**Tệp:** tạo trong `screens/inbox/side-panel/`: `SidePanel.tsx`, `InfoTab.tsx`, `ReminderDialog.tsx`, `CallDialog.tsx`, `AssignPopover.tsx`, `infoRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** `infoRules.ts`: không có `customer.read` → không trả SĐT, số liệu, nút Gọi; giờ nhắc đã qua → lỗi dưới ô; Hẹn gọi lại thiếu giờ → lỗi; tỷ lệ hoàn khi 0 đơn → "—".
- [ ] **Bước 2:** sáu khối theo plan. Khối Đơn chưa xác nhận đọc `unconfirmedOrders`. Thêm SĐT tại chỗ, trùng thì chỉ báo kèm link. Mở đơn bằng `orderSlots().Peek` ngay trên khung chat. Gộp khách khóa.
- [ ] **Bước 3:** Giao cho lấy danh sách từ `listAssignableUsers`; người khác vừa nhận trước → báo tên, tải lại. Lúc tải là khung xám. Kiểm với khách mới, khách 40 đơn, 8 nhãn, tên dài; commit, báo điều phối đánh ✅.

### Việc 4. Khung phải, tab Tạo đơn (Opus)

**Tệp:** tạo `screens/inbox/side-panel/{OrderTab.tsx,orderDrafts.ts}` và test; sửa `shared/khung/orderSlots.ts`, `screens/don/{OrderForm,route}.tsx`.

**Cổng:** màn Sản phẩm, Kho, Khách đang cùng sửa `OrderForm.tsx`: chờ chúng gộp, kéo `main` mới nhất rồi mới làm. Việc 5, 6, 7 làm trước được.

- [ ] **Bước 1: test đỏ trước** `orderDrafts.ts`: đơn gõ dở ở A, sang B, về A → còn nguyên; B là form trống của khách B; lưu xong → bản dở của A mất; đơn dở không vào `localStorage`, `sessionStorage`.
- [ ] **Bước 2:** `OrderSlots` thêm `Form`. `OrderForm` nhận thêm `layout: "column"` và `initial` (khách, nguồn, nhân viên bán, hội thoại, kênh) từ `getConversationOrderContext`. **Không tách bản thứ hai**, công thức tiền không đổi; test cũ của `screens/don` vẫn xanh.
- [ ] **Bước 3:** "Lấy địa chỉ từ tin 14:05": điền vào form, lưu vào hồ sơ khách bằng API địa chỉ của Khách hàng; xã phường không khớp thì để trống ô đó và báo. Lưu xong có nút Gắn nhãn "Đã lên đơn", không tự gắn. Danh sách hiện "Đang soạn đơn". Thiếu `order.write` → ẩn tab.
- [ ] **Bước 4:** kiểm khách mới, khách cũ, 1 và 5 món, địa chỉ sai xã; Thêm đơn ở màn Đơn hàng vẫn như cũ ở 1512 và 375. Commit, báo điều phối đánh ✅.

### Việc 5. Bình luận dưới bài viết (Sonnet)

**Tệp:** tạo `screens/inbox/conversation/{PostCard,CommentThread}.tsx`.

- [ ] Thẻ bài thu gọn; không có ảnh hay link thì ẩn phần đó. Trả lời công khai có dòng "Trả lời công khai cho: …" và nút bỏ. Nhắn riêng dựng đủ ba trạng thái (còn hạn, đã nhắn, quá 7 ngày) nhưng khóa sau cờ tới khi HC-3 gộp. Ẩn khóa.
- [ ] Đổi giữa trả lời công khai và nhắn riêng thì ô soạn đổi nhãn rõ ràng và giữ hai bản nháp riêng, để không gửi nhầm ra công khai. Kiểm bài 1 và 50 bình luận, bình luận chỉ có ảnh, bình luận đã xóa; commit, báo điều phối đánh ✅.

### Việc 6. Mẫu trả lời và nhãn (Sonnet)

**Tệp:** tạo trong `screens/kenh/`: `InboxSettings.tsx`, `TemplateTable.tsx`, `TemplateDialog.tsx`, `TagTable.tsx`; tạo `screens/inbox/conversation/TemplatePicker.tsx`; sửa `screens/kenh/route.tsx`.

- [ ] Gõ `/` ở đầu ô hoặc sau dấu cách → danh sách mẫu, lên xuống bằng phím, Enter chọn, Esc đóng và giữ nguyên chữ. Chữ chèn lấy từ `renderReplyTemplate`; thiếu mã đơn thì báo, không chèn câu có chỗ trống. `/` trong "24/12" hay đường link không mở danh sách.
- [ ] Trang Cài đặt hai tab. Tên gọi tắt, tên nhãn trùng → báo dưới ô. Xóa nhãn hỏi lại. Ảnh trong mẫu khóa. Kiểm 0, 3, 60 mẫu; commit, báo điều phối đánh ✅.

### Việc 7. Kênh kết nối, menu (Sonnet)

**Tệp:** tạo `screens/kenh/{ChannelList,ChannelDetail}.tsx`; sửa `screens/kenh/route.tsx`, `app/menu.ts`.

- [ ] Danh sách, chi tiết, Kiểm tra kết nối, Bật gửi thật (hỏi lại, ghi tên page, nhắc tắt trả lời tự động bên Pancake), Tắt, Ngắt kết nối. Thêm trang khóa. Không còn mục nối thẳng Facebook, Zalo OA; đường `/settings/channels/facebook/callback` bỏ khỏi `route.tsx`.
- [ ] Cài đặt có nhóm Hộp chat gồm hai mục Hộp chat, Kênh kết nối. Thiếu quyền thì ẩn. Kiểm, commit, báo điều phối đánh ✅.

### Việc 8. Tự kiểm trọn luồng (Opus)

- [ ] Bốn luồng ở việc 8 của plan module, tại 1512, 768, 375; thêm: chuyển hội thoại lúc đang gửi, lúc đang soạn đơn; tin tới liên tục lúc cuộn; mất mạng rồi có lại; tài khoản thiếu từng quyền.
- [ ] Gói ảnh ở `docs/plan/bang-chung/hop-chat/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt.

### Việc 9. Nối API thật (Sonnet; nhánh và pull request riêng)

- [ ] Chờ HC-2 đến HC-5 gộp. Thay `pendingApi.ts` bằng client sinh; mở nút Ảnh/Video, Nhắn riêng.
- [ ] Bản dev, page ở chế độ chỉ xem: tin Facebook và Zalo OA về đủ, đúng giờ, đúng khách; tạo đơn từ chat, đơn mang đúng nguồn và hội thoại.
- [ ] **Bật gửi thật: chỉ khi chủ shop OK riêng**, chỉ gửi vào hội thoại của chủ shop: chữ, ảnh, video, trả lời bình luận, nhắn riêng. Xong trả page về chỉ xem. Kiểm, commit, báo điều phối đánh ✅.

### Việc 9b. Gỡ luồng cũ trên giao diện (Sonnet; pull request riêng)

- [ ] Tìm tệp không còn ai dùng trong `screens/inbox`, `screens/kenh` (gồm `isZaloAuthorizeUrl`, `zaloReturn`, `isFacebookAuthorizeUrl`), lập danh sách, **chủ shop OK mới xóa**. Mã máy chủ Facebook, Zalo giữ nguyên tới khi chủ shop quyết về Live.
