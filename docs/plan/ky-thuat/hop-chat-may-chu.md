# Hộp chat, phần máy chủ (việc 9): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** đủ API cho màn Hộp chat mới chạy trên Pancake: lọc theo nền tảng, nhắn riêng người bình luận, thẻ bài viết, gửi ảnh và video không lưu ở shop.

**Cách làm:** giữ nguyên `conversation`, `channel` và đường gửi tin đang có; chỉ thêm phần adapter `pancake` còn thiếu. **Công nghệ:** Go, pgx, sqlc, ogen, goose. **Spec:** `docs/plan/hop-chat.md`, tài liệu Pancake `https://developer.pancake.biz/openapi/openapi.yaml` (đọc 25/12). **Làn:** B.

**Đọc tài liệu Pancake 25/12, khác mã và plan đang có:**

| Điều | Mã, plan đang ghi | Tài liệu Pancake ghi | Xử lý |
|---|---|---|---|
| Cỡ ảnh | 15 MB (`maxImageBytes`) | **500 KB**; video và tệp khác 15 MB | HC-5; màn tự thu nhỏ ảnh trước khi gửi |
| Nhắn riêng | Adapter từ chối | Có lệnh `private_replies`: cần mã bài, mã bình luận, mã người viết; trong 7 ngày | HC-3 |
| Ẩn bình luận | Khóa | Chỉ có cờ `can_hide`, **không có lệnh ẩn** | Giữ khóa |
| Tiền tố page Zalo OA | "Đoán" | `zl_` là Zalo OA; `pzl_` là Zalo cá nhân; `ttm_`, `tts_` là TikTok | HC-2 |
| Bài viết | Adapter chưa đọc | Có `GET /pages/{page_id}/posts?post_ids=` | HC-4 |
| Webhook | Tắt | Không ký, chỉ có danh sách IP nguồn | Giữ tắt, giữ hỏi 15 giây một lần |

Tài liệu có thể khác API thật. PR nào gọi lệnh mới thì gọi thật một lần trước khi thiết kế, xem cột Cổng.

## Chỗ dễ sai, người soát xem kỹ

1. Nhắn riêng hai lần một bình luận, kể cả khi hai người bấm cùng lúc. `TestPrivateReply_Pancake_OnlyOnce` (HC-3).
2. Gọi Pancake xong mà mất mạng rồi tự gửi lại, khách nhận hai tin. `TestPrivateReply_Pancake_Unknown` (HC-3), `TestMediaSend_Unknown` (HC-5).
3. Ảnh, video của hội thoại này gửi được sang hội thoại hay shop khác bằng mã tệp. `TestMediaSend_OtherConversation`, `TestOutgoingMedia_OtherTenant` (HC-5).
4. Token page, mã khách, nội dung tin lọt vào log hay lỗi trả về. `TestUploadMedia_NoLeak` (HC-5).
5. Lọc nền tảng làm lộ hội thoại của page người xem không có quyền. `TestList_PlatformRespectsPages` (HC-2).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| HC-1 | ADR Pancake | Không màn nào; mọi PR dưới | Không còn: chủ shop 27/12 cho làm Facebook trước, Zalo OA chờ gói Pancake (ADR-55) |
| HC-2 | Lọc nền tảng, khối Đơn chưa xác nhận | Việc 1, 3 | HC-1 |
| HC-3 | Nhắn riêng người bình luận | Việc 5 | HC-1; gọi thật một lần vào bình luận của chính chủ shop, **OK riêng** |
| HC-4 | Thẻ bài viết | Việc 5 | HC-1 |
| HC-5 | Gửi ảnh, video thẳng qua Pancake | Việc 2 | HC-1; gửi thật một ảnh, một video vào hội thoại của chủ shop, **OK riêng** |

HC-2 đến HC-5 không chờ nhau. HC-3 và HC-5 cùng sửa `internal/adapters/pancake/send.go` nên làm lần lượt. Chưa có OK gọi thật: vẫn viết code và test theo tài liệu, để sau cờ tính năng của adapter đang tắt, task giữ 🔄.

Quyền: dùng khóa đang có (`conversation.read`, `conversation.reply`), không thêm khóa. `conversation`, `channel`, `internal/adapters` chưa nằm trong `HIGH_RISK_DIRS`: phiên code vẫn tự gọi `reviewer`.

---

## Quyết định thêm (chủ shop 27/12/2026)

- **HC-6, trả lời thì tự nhận:** nhân viên gửi tin, trả lời công khai hay nhắn riêng ở hội thoại chưa ai phụ trách thì thành người phụ trách (lý do `self`, sự kiện và audit như bấm Nhận xử lý). Đã có người thì giữ nguyên. Người gửi không đủ điều kiện phụ trách: tin vẫn gửi, không nhận. Nhắn riêng xét cả hội thoại bình luận và hộp thư nhận tin. Gửi lại tin của nhân viên cũng tính là trả lời, chỉ xét hội thoại chứa tin đó (tin riêng: hộp thư). Không tính: tin tự động, tin của phiên live (xin địa chỉ, nhắc địa chỉ), ghi chú nội bộ. `version` của hội thoại tăng: màn đọc lại hội thoại sau khi gửi rồi mới giao người hay đổi trạng thái.

---

## PR HC-1. ADR Pancake

**Model:** Opus. **Tệp:** tạo `docs/adr/00NN-pancake.md` (số tiếp theo lúc mở nhánh; 50, 51 đã dành cho Đơn hàng); sửa `docs/threat-model-m4.md`, chú thích tiền tố ở `internal/adapters/pancake/adapter.go`.

**Hướng chọn cho ADR:**

| Câu | Chọn | Vì sao | Không chọn |
|---|---|---|---|
| Nhận tin | Hỏi định kỳ 15 giây (`PancakePollSchedule`), cửa sổ 2 phút, hỏi bù 10 phút | Đang chạy, không cần mở đường vào, không phụ thuộc gói cước | Webhook: nhanh hơn, nhưng Pancake không ký gói; và tự ngưng gửi khi máy nhận lỗi nhiều. Mở sau, kèm khóa bí mật trong đường dẫn |
| Xác thực | `page_access_token` theo từng page, mã hóa trong `channel_accounts` | Lộ một page không lộ page khác | Token của cả tài khoản |
| Giới hạn 5 lần gọi mỗi giây một page | Gửi tin lấy lượt ở `AcquireSendToken`; 429 thì chờ `Retry-After`, ít nhất 5 giây | Đang có | Tự gửi lại ngay |
| Tệp khách gửi tới | Chỉ lưu link (`attLink`) | Chủ shop 16/12 | Tải về kho |
| Tệp shop gửi đi | Đi qua bộ nhớ máy chủ, không ghi kho (HC-5) | Chủ shop 23/12 | Gửi thẳng từ trình duyệt: lộ token page |
| Cửa sổ trả lời | 24 giờ cho mọi nền tảng | Chủ shop 24/12; an toàn nhất | Zalo OA nhiều bài viết nói 7 ngày qua API, 48 giờ đầu miễn phí. Chưa thấy ở tài liệu gốc, chưa thử: nới sau khi thử thật |

- [ ] **Bước 1 (dời tới khi gói Pancake có Zalo OA, chủ shop 27/12):** đọc thật một page Zalo OA: danh sách hội thoại, một hội thoại, 30 tin. Ghi vào ADR: tiền tố mã page, dạng mã hội thoại, loại tin. **Không chép tên, SĐT, nội dung tin.** Kết quả khác bảng trên thì dừng, báo điều phối.
- [x] **Bước 2:** viết ADR, thêm mục Pancake vào threat model (token nằm trong query, gói webhook không ký, tệp đi qua máy chủ) → commit → pull request → báo điều phối đánh ✅.

## PR HC-2. Lọc nền tảng, khối Đơn chưa xác nhận

**Model:** Sonnet. **Tệp:** tạo `internal/modules/channel/platform.go` và test; sửa `internal/adapters/pancake/adapter.go`, `internal/modules/conversation/internal/query/{list_dynsql,card}.go` và test, `queries/conversation/card.sql`, handler hội thoại và kênh trong `internal/httpapi/`, `openapi/openapi.yaml`.

```go
// channel: một chỗ duy nhất biết tiền tố; adapter pancake.Platform gọi lại hàm này.
type Platform string // facebook, zalo, zalo_personal, tiktok, instagram, shopee, other
func PlatformOf(channelKey, externalID string) Platform
```

- API: `listConversations` nhận thêm `platform`; `ChannelAccount` trả thêm `platform`. Có cả `pageId` và `platform` mà không khớp nhau → danh sách rỗng, không lỗi.
- `platform` đổi thành danh sách page trước khi dựng câu SQL, giao với page người xem được đọc. Không thêm cột, không thêm migration.
- **Đơn chưa xác nhận:** thẻ khách đang lấy đơn `status = 'draft'` vào `openDrafts`, mà CRM không còn đơn nháp nên khối này luôn trống. Thêm trường `unconfirmedOrders` lấy đơn `status = 'new'`, kèm nhãn (Mới, Chờ xác nhận, Hết hàng). Giữ `openDrafts` cũ cho đúng luật chỉ mở rộng. `recentOrders` không lặp lại đơn đã nằm ở khối trên.

- [ ] **Bước 1: test thất bại.** `TestPlatformOf` (số thuần → facebook, `zl_` → zalo, `pzl_` → zalo_personal, `tt_`, `ttm_`, `tts_` → tiktok, lạ → other). `TestList_Platform` (Facebook 2 page, Zalo 1 page: lọc Facebook ra đủ hội thoại của cả hai page, sang trang không sót). `TestList_PlatformRespectsPages`. `TestCard_UnconfirmedOrders` (1 đơn Mới, 1 Chờ xác nhận, 1 Đã xác nhận → khối có 2, gần đây có 1).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR HC-3. Nhắn riêng người bình luận

**Model:** Opus. **Tệp:** sửa `internal/modules/channel/types.go`, `internal/adapters/pancake/{adapter,send}.go` và test, `internal/modules/conversation/internal/send/{action,private_reply}.go` và test, `queries/conversation/comment_actions.sql`.

Module `send` đã đủ: khóa hai hội thoại, chặn lần hai, trạng thái, gửi lại. Chỉ thiếu phần adapter và hai mã Pancake đòi thêm.

```go
type OutboundCommand struct { …; PostID, CommenterID string } // chỉ dùng cho nhắn riêng
```

- Thân gửi: `action: private_replies`, `post_id`, `message_id` (mã bình luận, bỏ phần mã hội thoại của `commentRef`), `from_id`, `message`. Chỉ chữ; ảnh trong nhắn riêng để sau.
- Hai mã lấy từ `external_thread_ref` của hội thoại bình luận (`<bài>:<người viết>`).
- `Features` của adapter: `PrivateReply: true`. `SendPolicy`: chưa nhắn, bình luận còn, chưa quá **7 ngày**; page không phải Facebook, Instagram → từ chối `no_permission`.
- Người nhận: trả lời của Pancake không có mã người nhận nên `RecipientID` để trống, không gắn danh tính mới. Hỏi bù đọc trường `private_reply_conversation` của bình luận; hộp thư đó khác hộp thư CRM vừa tạo thì **không tự gộp**, dùng gợi ý gộp hồ sơ đang có.
- Lỗi mạng sau khi đã gửi → `unknown`, hỏi nhân viên; không tự gửi lại. Pancake báo đã nhắn rồi → `private_reply_used`: mã lỗi thật lấy từ lần gọi thật.
- Module Live dùng lại đúng đường này (`live.md` việc 8), không viết bản thứ hai.

- **Gửi thật 27/12/2026 (chủ shop OK):** một tin tới chính chủ shop. Hộp thư nhận tin đúng là `<page>_<người bình luận>`, trùng cách CRM tạo hộp thư, nên không đọc thêm `private_reply_conversation`. Mã lỗi khi nhắn lần hai chưa biết (không gửi thử lần hai): Pancake từ chối thì tin báo lỗi kèm mã Pancake.
- [x] **Bước 1:** gọi thật một lần (cổng ở bảng), ghi mẫu trả lời đã xóa dữ liệu riêng vào test.
- [ ] **Bước 2: test thất bại.** `TestSend_PrivateReplyBody` (đúng 5 trường, không có `content_ids`). `TestSendPolicy_PrivateReply` (6 ngày 23 giờ được; 7 ngày 1 phút → `private_reply_expired`; Zalo → từ chối). `TestPrivateReply_Pancake_OnlyOnce` (tuần tự và hai lần cùng lúc → một lần gọi Pancake, lần sau 409 `private_reply_used`). `TestPrivateReply_Pancake_Unknown`. `TestPrivateReply_ReadOnlyPage` → 409 `channel_read_only`. Các ca `TestPrivateReply_*` đang có vẫn xanh.
- [ ] **Bước 3:** vet → sửa → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR HC-4. Thẻ bài viết

**Model:** Sonnet. **Tệp:** tạo `internal/adapters/pancake/posts.go` và test; sửa `internal/modules/conversation/internal/inbound/posts.go` khi cần cho phép không có ảnh.

```go
func (c *Channel) FetchPost(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, postID string) (channel.PostInfo, error)
```

- Adapter hiện thực `channel.PostFetcher` là lệnh `fetch_post` đang có tự chạy khi gặp bài mới. Đọc bằng `post_ids`, một bài một lần.
- Chữ: 200 ký tự đầu. Link: mã bài dạng số của Facebook → `https://www.facebook.com/<mã bài>`; nền tảng khác để trống, màn ẩn nút Mở bài.
- **Đọc thật 27/12/2026 (chủ shop OK):** có ảnh ở `attachments.data[].url`. Chỉ lưu link: thêm cột `conversation.posts.picture_url`, API trả `imageUrl`.
- Ảnh: tài liệu không ghi trường ảnh. Lần gọi thật có thì điền `PictureURL`; không có thì thẻ chỉ có chữ. Không thêm đường tải ảnh mới.
- Bài cũ đã ghi trước PR này: hội thoại có bình luận mới thì đọc lại một lần; không quét lại toàn bộ.

- [ ] **Bước 1: test thất bại.** `TestFetchPost` (chữ, ngày, link). `TestFetchPost_Missing` (danh sách rỗng → bài thiếu, không lỗi lặp). `TestFetchPost_LinkOnlyFacebook`. `TestFetchPost_RateLimited` (429 → chờ rồi thử lại).
- [ ] **Bước 2:** vet → sửa → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR HC-5. Gửi ảnh, video thẳng qua Pancake

**Model:** Opus. **Tệp:** tạo `migrations/08xx_conversation_outgoing_media.sql`, `internal/modules/conversation/internal/send/media.go` và test, `queries/conversation/media.sql`; sửa `internal/adapters/pancake/{client,send}.go`, `internal/modules/channel/{adapter,types}.go`, `internal/modules/conversation/internal/send/{send,command,merge,resend}.go`, `queries/conversation/{send,inbound}.sql`, `internal/httpapi/`, `openapi/openapi.yaml`, ADR-46.

**Hai bước như Pancake:** tải tệp lên lấy mã, rồi gửi tin bằng mã đó.

| Hướng | Được | Mất | Quyết |
|---|---|---|---|
| A. Đường tải riêng, `sendMessage` nhận mã tệp | Gửi lại không phải tải lại; đường gửi, trạng thái, chống trùng giữ nguyên | Thêm một bảng nhỏ | **Chọn** |
| B. Nhét tệp vào `sendMessage` | Một lần gọi | Lệnh gửi chạy nền, phải giữ 15 MB ở đâu đó, tức là lưu | Không |
| C. Lưu kho rồi xóa | Dùng lại đường ảnh cũ | Trái lời chủ shop "không lưu" | Không |

```go
// channel (tùy chọn, như PostFetcher)
type MediaUploader interface {
	UploadMedia(ctx context.Context, acc ChannelAccount, cred Credentials, kind, name string, data []byte) (contentID string, err error)
}
type OutboundCommand struct { …; ContentID string }
type SendInput struct { …; MediaID *uuid.UUID } // đúng một trong Text, AttachmentFileID, MediaID
```

- Bảng `conversation.outgoing_media`: `tenant_id`, `conversation_id`, `channel_account_id`, `content_id`, `kind` (`image`, `video`), `size`, `created_by`, `created_at`, `expires_at`. RLS, khóa ngoại hội thoại. **Không có cột nội dung, tên tệp hay link.** Lịch dọn dòng quá 7 ngày, dùng lại cách dọn đang có của module.
- API: `uploadConversationMedia`: `POST /api/v1/conversations/{id}/media`, `conversation.reply`, thân là nguyên byte tệp, `x-body-limit: 15000000`, có `Idempotency-Key`; mẫu làm theo `webUploadRequestFile`. Trả `mediaId`, `kind`, `expiresAt`. `sendMessage` nhận thêm `mediaId`.
- Thứ tự: đọc quyền, chính sách gửi, chế độ chỉ xem trong transaction ngắn → gọi Pancake **ngoài transaction** → ghi dòng. Không được gửi thì từ chối trước khi đọc hết tệp.
- Nhận: JPEG, PNG, WebP tới **500.000 byte**; MP4, MOV tới 15.000.000 byte. Nhận dạng theo nội dung, không tin tên tệp. Sai loại → 422 `file_type_not_allowed`; quá cỡ → 413 `body_too_large`. Đường ảnh cũ (`uploadImage`, từ mẫu trả lời) cũng đổi giới hạn, chọn biến thể lớn nhất **còn dưới 500.000 byte**.
- Tối đa 4 tệp đi qua máy chủ cùng lúc, quá thì 503 `retry_later`: bộ nhớ dùng nhiều nhất khoảng 60 MB. Hạn riêng cho lần tải: 60 giây, vì 15 giây của `callTimeout` không đủ cho video.
- Mã tệp hết hạn phía Facebook: `expiresAt` là 1 giờ (tự đặt, tài liệu chỉ nói "có hạn"). Gửi sau hạn, hoặc Pancake báo `invalid_upload_fb_attachments_result` → tin lỗi, câu "Tệp đã hết hạn, chọn lại tệp" hoặc "Facebook không nhận tệp này"; không tự gửi lại.
- **Link để xem lại:** trả lời lúc tải không có link. Link lấy từ bản sao tin mà hỏi bù đọc về. Hiện `DeleteUnmatchedEcho` xóa bản sao mà không giữ tệp đính kèm, còn bản sao tới sau thì bị bỏ: phải chép `attachments` của bản sao sang tin của CRM ở **cả hai chiều**.
- Log chỉ có loại, cỡ, thời gian.

- **Đã viết khác plan (27/12/2026, ADR-54):** hạn tải 55 giây thay 60, vì khóa chống trùng chỉ giữ 60 giây. Đường tải tắt mặc định (`PANCAKE_MEDIA_ENABLED`), kênh chưa bật → 422 `media_not_supported`. Bước 1 chưa làm: chủ shop chưa cho gọi Pancake thật, mã viết theo tài liệu.

- [ ] **Bước 1:** gọi thật (cổng ở bảng): ảnh 480 KB, ảnh 600 KB, video 12 MB. Ảnh 600 KB được nhận thì vẫn giữ 500.000, ghi vào ADR.
- [ ] **Bước 2: test thất bại.** `TestUploadMedia_Limits` (500.000 nhận, 500.001 → 413; video 15.000.000 nhận). `TestUploadMedia_NothingStored` (kho tệp không thêm đối tượng, `platform.files` không thêm dòng). `TestUploadMedia_Idempotent` (cùng khóa → một lần gọi Pancake). `TestUploadMedia_ReadOnly`, `TestUploadMedia_WindowClosed` (không gọi Pancake). `TestUploadMedia_NoLeak`. `TestMediaSend_OtherConversation` → 404. `TestOutgoingMedia_OtherTenant`. `TestMediaSend_Expired`. `TestMediaSend_Unknown`. `TestMediaSend_EchoKeepsLink` (bản sao tới trước; tới sau). `TestMediaSend_ResendReusesID` (chưa hết hạn thì gửi lại không tải lại).
- [ ] **Bước 3:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## Không làm ở đợt này

- Ẩn bình luận: Pancake chưa có lệnh. Webhook: chờ gói cước và khóa bí mật. Nối page từ màn: vẫn dùng lệnh `crm pancake-connect`.
- "Khách đã sửa bình luận": hỏi bù chỉ biết bình luận mới và bình luận đã xóa. Màn vẫn có chỗ hiện, nhưng qua Pancake sẽ không thấy.
- Xóa adapter Facebook, Zalo và 5 operation cũ: chờ chủ shop quyết về Live (`hop-chat.md` việc 9b).
