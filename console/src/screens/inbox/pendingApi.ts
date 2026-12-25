// Chỗ màn Hộp chat cần mà API chưa có (plan docs/plan/ky-thuat/hop-chat-man-hinh.md). Nối API (việc 9) thì dùng client
// sinh rồi xóa tệp này.

import type { ChatMessage, ConversationCustomerCard } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

/** Nền tảng của một page. */
export type Platform = "facebook" | "zalo" | "zalo_personal" | "tiktok" | "instagram" | "shopee" | "other";

/** HC-2: lọc hội thoại theo nền tảng (mọi page của nền tảng đó). Máy chủ chưa có thì bỏ qua tham số này. */
export interface ListQueryExtra {
  platform?: Platform;
}

export interface UnconfirmedOrder {
  id: string;
  code: string;
  label: "new" | "awaiting_customer" | "out_of_stock";
  grandTotal: number;
  createdAt: string;
}

/** HC-2: thẻ khách có thêm đơn chưa xác nhận; recentOrders không lặp lại các đơn này. */
export type CustomerCard = ConversationCustomerCard & { unconfirmedOrders?: UnconfirmedOrder[] };

/**
 * HC-5: máy chủ nhận ảnh, video gửi khách. Chưa gộp nên nút Ảnh/Video khóa. Xem thử với dữ liệu giả:
 * `VITE_HOP_CHAT_MEDIA=1 npm run dev:gia`.
 */
export const MEDIA_READY = import.meta.env.VITE_HOP_CHAT_MEDIA === "1";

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
