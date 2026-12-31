// Luật thuần của danh sách "Khách chưa trả lời": khách nào hiện, còn bao lâu, trạng thái nút Gửi. Không gọi API.
import type { FollowUpItem, ReplyTemplate } from "../../api";
import type { Outgoing } from "./conversation/drafts";

/** Khách im từ mấy giờ thì vào danh sách (máy chủ nhận 1 đến 23). */
export const HOURS = [1, 3, 6, 12, 20] as const;
export const DEFAULT_HOURS = 3;
/** Máy chủ trả tối đa chừng này khách một lần. */
export const FOLLOW_UP_LIMIT = 100;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export function duration(ms: number): string {
  if (ms < HOUR) return `${String(Math.max(1, Math.floor(ms / MINUTE)))} phút`;
  return `${String(Math.floor(ms / HOUR))} giờ`;
}

/** Thời gian im và thời gian còn gửi được. urgent: còn chưa tới 2 giờ. */
export function clock(item: Pick<FollowUpItem, "lastStaffMessageAt" | "windowEndsAt">, now: number) {
  const left = Date.parse(item.windowEndsAt) - now;
  const quiet = `Im ${duration(now - Date.parse(item.lastStaffMessageAt))}`;
  if (left <= 0) return { text: `${quiet} · hết hạn gửi`, urgent: true, expired: true };
  return { text: `${quiet} · còn ${duration(left)}`, urgent: left < 2 * HOUR, expired: false };
}

/** Mẫu dùng được cho mọi khách đang hiện: mẫu chung, thêm mẫu riêng khi chỉ xem một trang. */
export const usableTemplates = (items: readonly ReplyTemplate[], pageIds: readonly string[]): ReplyTemplate[] =>
  items.filter((t) => t.pageId === undefined || (pageIds.length === 1 && t.pageId === pageIds[0]));

/** Mẫu chọn sẵn: mẫu đang chọn nếu còn dùng được, không thì mẫu có tên gọi tắt "nhac". */
export const chosenTemplate = (items: readonly ReplyTemplate[], id: string): ReplyTemplate | undefined =>
  items.find((t) => t.id === id) ?? items.find((t) => t.shortcut === "nhac");

/** Máy chủ còn liệt kê khách sau khi gửi chừng này lâu nghĩa là tin không tới: cho gửi lại. */
const SETTLE = MINUTE;

export type RowState =
  | { kind: "ready" }
  | { kind: "sending" }
  | { kind: "sent"; at: number }
  /** Tin nằm trong khung chat với nút Gửi lại, Bỏ. */
  | { kind: "stuck" };

export function rowState(
  outbox: readonly Outgoing[],
  sentAt: number | undefined,
  listedAt: number | undefined,
): RowState {
  const mine = outbox.filter((o) => o.followUp === true);
  if (mine.some((o) => o.phase === "failed" || o.phase === "unknown")) return { kind: "stuck" };
  if (mine.length > 0) return { kind: "sending" };
  if (sentAt === undefined) return { kind: "ready" };
  if (listedAt !== undefined && listedAt > sentAt + SETTLE) return { kind: "ready" };
  return { kind: "sent", at: sentAt };
}

/** Khách vừa gửi xong rời danh sách của máy chủ: giữ dòng lại để nhân viên thấy "Đã gửi". */
export function keepSent(
  shown: readonly FollowUpItem[],
  fresh: readonly FollowUpItem[],
  touched: (conversationId: string) => boolean,
): FollowUpItem[] {
  const now = new Set(fresh.map((i) => i.conversationId));
  return [...shown.filter((i) => !now.has(i.conversationId) && touched(i.conversationId)), ...fresh];
}
