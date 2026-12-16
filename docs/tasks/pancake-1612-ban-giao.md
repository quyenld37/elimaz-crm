# Bàn giao: kênh Pancake (16/12/2026)

Phiên trước (mở từ thư mục gốc, không chạy được hook duyệt/commit của CRM) đã làm phần dưới, **chưa commit**. Phiên này
mở trong worktree `apps/crm/.worktrees/pancake` (nhánh `pancake-1612`), làm tiếp rồi commit qua reviewer.

## Quyết định của chủ shop
- 15/12: mọi kênh chat qua Pancake; gỡ Facebook và Zalo nối thẳng sau, cùng đợt, khi Pancake chạy ổn (phiên trước đề
  nghị: trước khi chạy thật chỉ *ngắt* tài khoản Facebook nối thẳng, gỡ code là task riêng — chờ chủ shop chốt).
- 15/12: hộp chat theo mockup `docs/mockups/ux-1612/` (chốt 16/12): ô nền tảng (mặc định Facebook), khung phải 2 tab
  Thông tin / Tạo đơn, thanh nhãn nhanh.
- 16/12 (OK cuối): **chỉ lưu link media, không lưu tệp trên server** — cả chiều vào lẫn chiều ra (xem Việc tiếp theo).
- 16/12: test chạy trên GitHub (`CRM_CI_RUNNER=github scripts/agent/ci-task.sh`), **không dựng Docker trên Mac**.
- Tin thử chỉ gửi vào hội thoại của chủ shop: khách "Quyền", page Nàng Công Sở (1487628587763358), có chữ [TEST CRM].

## Đã làm (chưa commit)
- `internal/adapters/pancake/`: Split (webhook messaging), Backfill (đọc hội thoại cập nhật từ mốc + 30 tin mỗi hội
  thoại), Send (reply_inbox chữ/ảnh qua upload_contents, reply_comment), SendPolicy 24 giờ, HealthCheck, FetchProfile,
  Classify. Webhook **tắt** (`Options.WebhookEnabled` false: Pancake không ký, IP lấy từ header giả được) — bật khi có
  khóa bí mật theo tenant trong đường webhook. Ảnh gửi chỉ tải từ `FILES_PUBLIC_BASE_URL`, không theo chuyển hướng.
- Migration `0754_channel_pancake.sql` (channel 'pancake', token_kind 'pancake_page', loại tuyến 'pancake_page').
- `internal/modules/channel`: kênh `ChannelPancake`, `TokenPancakePage`, Connect không lệnh subscribe, Disconnect xóa
  token ngay, lịch `channel.pancake_poll` 15 s (hỏi bù 2 phút), không canh im lặng cho Pancake.
- `cmd/crm/pancake_connect.go`: `PANCAKE_PAGE_TOKEN=… crm pancake-connect --staff-email … --page … --name …` (kéo 7 ngày).
- Console: `screens/inbox/platform.ts`, `PlatformSelect.tsx`, `SidePanel.tsx` 2 tab, `conversation/TagBar.tsx` (≤ 10
  nhãn), nhãn kênh theo nền tảng gốc (`inboxRules.ts`), cột 340 | chat | 420.
- Test: adapter, channel (`pancake_test.go`), `cmd/crm`, console 3118 test xanh; golangci-lint, eslint sạch. Đã chạy
  `ci-task.sh` trên GitHub lúc 16/12 — **xem kết quả lại** trước khi review.

## Đã kiểm với API thật
- Đọc hội thoại 0,09 s, đọc tin 0,14 s; gửi chữ 1,1 s; tải ảnh + gửi 3,3 s. Mã tin gửi trả về = mã trong danh sách tin.
- Trường `message` là HTML (`<div>…</div>`), dùng `original_message`. Mã page Facebook số thuần, TikTok `tt_…`.
- crm-thu: page đã nối (tài khoản 01a27ace-a20e-7919-b505-f70b2c7d510c, `read_only`), poll chạy, tin về ~20 s.
  Deploy bằng `/opt/elimaz-crm-thu/deploy-pancake-1612.sh` (tar của worktree → `crm-pancake-1612.tgz`).

## Việc tiếp theo (chủ shop OK 16/12)
1. **Media chỉ lưu link, chiều vào:** ảnh/video/sticker khách gửi về hiện `failed` (job `command.fb.fetch_attachment`
   → `rejected: no_downloader`) vì inbound luôn tải tệp về kho. Với kênh pancake: lưu URL trong attachments, không ghi
   lệnh tải; màn hình hiện thẳng từ URL; URL hết hạn (ảnh lỗi) → "Ảnh đã hết hạn · Mở trên Pancake".
2. **Media chỉ lưu link, chiều ra:** nhân viên gửi ảnh/video: trình duyệt gửi tệp lên CRM, CRM chuyển thẳng sang
   `upload_contents` của Pancake (không ghi kho), gửi bằng content_ids, chỉ giữ link/mã Pancake. Video ≤ 15 MB.
   Đường mới ở `openapi/` là vùng rủi ro: tệp yêu cầu + reviewer opus.
3. Hiện cảm xúc khách thả (attachment type `reaction` của Pancake → `channel.EventMessageReaction`).
4. Commit theo luật CRM (task file, reviewer, ci-task trên GitHub), rồi deploy lại crm-thu.

## Còn chờ chủ shop
Mở gửi tin cho page (xác nhận đã tắt tự động trả lời trên Pancake) · nghiệm thu · token page TikTok "Mèo" (OTP) · gói
cước Pancake có slot để bật webhook · quyết gỡ hay chỉ ngắt Facebook/Zalo nối thẳng.

Token: `apps/crm/.env.pancake` (git bỏ qua). Ghi nhớ: memory `omnichannel-via-pancake-1512`.

## Tiến độ 16/12 ~02:00 (hết hạn mức giữa chừng)
- Việc 1 (chiều vào, chỉ lưu link) **đã code, chưa có test Go**: `inbound/attachments.go` kênh không có bộ tải → mục
  `status: link` giữ URL (`keepLink`), lệnh done; `query.Attachment.URL` chỉ trả khi link; openapi `ChatAttachment.url`
  + `make gen` đã chạy; console `AttachmentView.tsx` hiện ảnh/nhãn dán/video từ link, lỗi → "… đã hết hạn · Mở trên
  Pancake" (test `AttachmentView.test.tsx`, inbox 188 test xanh). Còn: test Go cho keepLink (env của
  `inbound/attachments_test.go` dùng adapter không có Downloader), chạy ci-task trên GitHub, deploy crm-thu.
- Việc 2 (chiều ra không lưu tệp), việc 3 (cảm xúc khách thả), việc 4 (commit): chưa làm.
- Đã sửa 2 lỗi bảo mật (ảnh gửi chỉ từ FILES_PUBLIC_BASE_URL, không chuyển hướng; webhook tắt mặc định) và đã deploy crm-thu.
- ci-task.sh đã chạy trên GitHub (CRM_CI_RUNNER=github) trước các sửa này — chạy lại.
- ci-task GitHub (bản trước sửa link/bảo mật): mọi test XANH; cổng tĩnh ĐỎ ở jscpd (dò trùng code) — xem run 49614292647, trả lời trong mục Tái dùng hoặc gộp đoạn trùng.

## Tiến độ 16/12 sau khi hạn mức reset
- jscpd: đã gộp mọi đoạn trùng của Pancake (`outcall.RetryAfter`, `channel.RefuseBlocked` dùng cho cả Zalo, hook
  `screens/inbox/tagWrite.ts` cho TagBar + TagPicker, helper `openInbox` trong platform.test). Còn 1 đoạn trùng KHÔNG
  phải của task này: `console/src/screens/products/ProductEdit.test.tsx` 490–495 / 721–726 (đến từ main) — Việc phát hiện thêm.
- Việc 1 xong: test `TestInboundAttachment_LinkOnly` (fileenv dùng `newFileEnvWith` + `noDownloader`). Đã deploy
  crm-thu; ảnh thật về với `status: link`, url `content.pancake.vn/...` (Pancake tự lưu lại ảnh).
- Việc 3 xong: cảm xúc khách thả (tệp `reaction` có `user_id` ≠ page) → `message.reaction` sau tin 1 ms (`TestSplitReaction`).
- Việc 2 (chiều ra không lưu tệp) CHƯA làm. Hướng: đường API mới nhận tệp từ màn hình, chuyển thẳng lên Pancake
  `upload_contents`, gửi bằng content_ids; tin lưu link Pancake (echo về có url `content.pancake.vn`). Cần tệp yêu cầu
  + reviewer opus (openapi là vùng rủi ro).
- ci-task GitHub lần 2 (run 49645420035): mọi test XANH; tĩnh đỏ: catalog-check (đã `make catalog` thêm
  `outcall.RetryAfter`) và jscpd chỉ còn `ProductEdit.test.tsx` — đoạn này có sẵn trên origin/main 240c81a7, không phải
  của task (main cũng đỏ jscpd). Đã deploy crm-thu bản có cảm xúc khách thả.
- Việc 2 chờ chủ shop duyệt `docs/yeu-cau/2026-12-16-pancake-media-ra.md` (2 câu hỏi, phương án A/B).
