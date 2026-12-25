// Chỗ màn Hộp chat cần mà API chưa có (plan docs/plan/ky-thuat/hop-chat-man-hinh.md). Nối API (việc 9) thì dùng client
// sinh rồi xóa tệp này.

/** Nền tảng của một page. */
export type Platform = "facebook" | "zalo" | "zalo_personal" | "tiktok" | "instagram" | "shopee" | "other";

/** HC-2: lọc hội thoại theo nền tảng (mọi page của nền tảng đó). Máy chủ chưa có thì bỏ qua tham số này. */
export interface ListQueryExtra {
  platform?: Platform;
}
