// Chỗ màn Hộp chat cần mà API chưa có (plan docs/plan/ky-thuat/hop-chat-man-hinh.md). Nối API (việc 9) thì dùng client
// sinh rồi xóa tệp này.

import type { ChatMessage } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/**
 * HC-5: máy chủ nhận ảnh, video gửi khách. Chưa gộp nên bản thật khóa nút Ảnh/Video; bản dữ liệu giả mở sẵn.
 */
export const MEDIA_READY = import.meta.env.MODE === "gia";

/**
 * HC-3: máy chủ nhắn riêng được qua Pancake. Chưa gộp nên nút Nhắn riêng khóa. Xem thử với dữ liệu giả:
 * `VITE_HOP_CHAT_PRIVATE=1 npm run dev:gia`.
 */
export const PRIVATE_REPLY_READY = import.meta.env.VITE_HOP_CHAT_PRIVATE === "1";

export interface UploadedMedia {
  mediaId: string;
  kind: "image" | "video";
  expiresAt: string;
}

/** HC-5: tải ảnh, video của hội thoại lên Pancake, lấy mã tệp (hạn 1 giờ). Thân là nguyên byte tệp. */
export const uploadConversationMedia = (conversationId: string, file: Blob, key: string) =>
  unwrap(
    client.post<{ 201: UploadedMedia }>({
      url: "/api/v1/conversations/{id}/media",
      path: { id: conversationId },
      body: file,
      bodySerializer: null,
      headers: { "Content-Type": file.type, "Idempotency-Key": key },
    }),
  );

/** HC-5: sendMessage nhận thêm mediaId (đúng một trong text, attachmentFileId, mediaId). */
export const sendMedia = (conversationId: string, mediaId: string, key: string) =>
  unwrap(
    client.post<{ 201: ChatMessage }>({
      url: "/api/v1/conversations/{id}/messages",
      path: { id: conversationId },
      body: { mediaId },
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
