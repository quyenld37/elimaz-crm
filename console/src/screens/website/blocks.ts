// Mục của một website: tên, thứ tự trong cột mục, quyền để mở. Máy chủ vẫn là nơi chặn.
import { allowed, type Need } from "../../shared/khung";
import type { Website, WebsiteBlock } from "./pendingApi";

export const BLOCKS: readonly { key: WebsiteBlock; label: string; need: Need }[] = [
  { key: "banners", label: "Banner", need: "content.read" },
  { key: "looks", label: "Bộ phối", need: "content.read" },
  { key: "carriers", label: "Hãng giao", need: "fulfillment.carrier_accounts.read" },
  // Đọc trạng thái cần order.read, nhưng ai xem đơn cũng có quyền này: chỉ người đổi được mới thấy mục.
  { key: "intake", label: "Nhận đơn", need: ["order.web_intake.manage", "order.read"] },
  { key: "settings", label: "Cài đặt", need: "website.manage" },
  { key: "keys", label: "Khóa kết nối", need: "identity.service_keys.manage" },
];

/** Mục của Nhanh chưa làm, hiện dưới cột mục. */
export const LATER: readonly string[] = [
  "Nội dung",
  "Menu",
  "Tin tức",
  "Tag",
  "Album",
  "Liên hệ",
  "Newsletter",
  "Javascript",
  "Ngôn ngữ",
  "User đăng nhập",
];

/** Các mục website có bật và người xem có quyền. */
export function blocksOf(site: Pick<Website, "blocks">, can: (p: string) => boolean): WebsiteBlock[] {
  return BLOCKS.filter((b) => site.blocks.includes(b.key) && allowed(b.need, can)).map((b) => b.key);
}
