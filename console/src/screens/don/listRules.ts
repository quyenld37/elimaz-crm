// Quy tắc thuần của danh sách đơn (chuyển từ OrderList cũ, Task 564/693, sang khung mới ở Task 719): kỳ lọc theo giờ
// Việt Nam, chữ giờ trên dòng, đơn làm được việc nào của thanh chọn nhiều, câu lý do khi một đơn chưa làm được.
import type { OrderLabel, OrderListItem, ProductCover } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { shortTime } from "../../app/time";

export const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

export type Range = "7d" | "today" | "yesterday" | "30d" | "all";
export const RANGES: readonly Range[] = ["7d", "today", "yesterday", "30d", "all"];
export const RANGE_TEXT: Readonly<Record<Range, string>> = {
  "7d": "7 ngày qua",
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "30d": "30 ngày qua",
  all: "Mọi ngày",
};

export const EMPTY_HINT: Partial<Readonly<Record<OrderLabel, string>>> = {
  cancel_requested: "Đơn đã gửi hãng mà bị hủy sẽ nằm ở đây cho tới khi hãng xác nhận.",
  awaiting_discount_approval: "Đơn giảm tay vượt mức của shop sẽ nằm ở đây chờ Chủ hoặc Quản lý duyệt.",
  draft: "Đơn nháp giữ hàng tới khi hết hạn rồi tự hủy.",
};

/** 0 giờ (giờ Việt Nam) của ngày cách ngày của `now` `daysAgo` ngày. */
export function vnMidnight(now: number, daysAgo: number): number {
  return Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS - daysAgo * DAY_MS;
}

export function rangeQuery(r: Range, today: number): { createdFrom?: string; createdTo?: string } {
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (r) {
    case "7d":
      return { createdFrom: iso(today - 6 * DAY_MS) };
    case "today":
      return { createdFrom: iso(today) };
    case "yesterday":
      return { createdFrom: iso(today - DAY_MS), createdTo: iso(today) };
    case "30d":
      return { createdFrom: iso(today - 29 * DAY_MS) };
    case "all":
      return {};
  }
}

/** Giờ trong ngày chỉ ghi giờ; hôm qua ghi "Hôm qua"; ngày khác ghi ngày/tháng. `today` là 0 giờ hôm nay. */
export function listTime(iso: string, today: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  if (t >= today) return shortTime(iso).split(" ")[0] ?? "";
  if (t >= today - DAY_MS) return "Hôm qua";
  return shortTime(iso).split(" ")[1] ?? "";
}

/** "Nhận d/n": d giao xong, n giao xong + hoàn; khách chưa có đơn kết thúc thì không có. */
export function receivedText(o: Pick<OrderListItem, "customerDeliveredCount" | "customerReturnedCount">): string {
  const done = o.customerDeliveredCount ?? 0;
  const ended = done + (o.customerReturnedCount ?? 0);
  return ended > 0 ? `Nhận ${String(done)}/${String(ended)}` : "";
}

/** Số khách còn trả và phần đã cọc (Thu khách = COD; không thu hộ mà đã trả hết thì hiện tổng đơn). */
export function collect(o: Pick<OrderListItem, "grandTotal" | "codAmount">): { amount: number; paid: number } {
  const paid = o.grandTotal - o.codAmount;
  return { amount: o.codAmount > 0 || paid <= 0 ? o.codAmount : o.grandTotal, paid: Math.max(0, paid) };
}

/** Ảnh nhỏ của món: bản nhỏ nhất (jpeg trước) của ảnh bìa đã sẵn sàng; ảnh mất hay chưa có → undefined. */
export function thumbSrc(c: ProductCover | undefined): string | undefined {
  const vs = c?.status === "ready" ? (c.variants ?? []) : [];
  const jpeg = vs.filter((v) => v.format === "jpeg");
  return [...(jpeg.length > 0 ? jpeg : vs)].sort((a, b) => a.width - b.width).at(0)?.url;
}

// Đơn làm được từng việc của thanh chọn nhiều (máy chủ vẫn kiểm từng đơn).
export const confirmable = (o: OrderListItem) =>
  (o.status === "new" || o.status === "draft") && o.pendingReason !== "discount_approval";
export const sendable = (o: OrderListItem) => o.status === "confirmed" && o.shipment === undefined;
export const waitsPickup = (o: OrderListItem) => o.shipment?.status === "awaiting_pickup";
export const packable = (o: OrderListItem) => waitsPickup(o) && o.packingStatus !== "packed";

/** Lý do một đơn chưa làm được, không bảo người dùng tải lại (danh sách tự cập nhật). */
export function bulkReason(e: unknown): string {
  if (e instanceof ApiError && e.code === "version_conflict") return "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.";
  return errorMessage(e);
}

/** Câu "n đơn còn lại … nên bỏ qua" khi chỉ một phần đơn đã chọn làm được việc chính. */
export function skippedText(rest: readonly OrderListItem[]): string | undefined {
  if (rest.length === 0) return undefined;
  const shipped = rest.filter((o) => o.shipment !== undefined).length;
  const n = String(rest.length);
  if (shipped === rest.length) return `${n} đơn còn lại đã có vận đơn nên bỏ qua.`;
  if (shipped === 0) return `${n} đơn còn lại chưa xác nhận được nên bỏ qua.`;
  return `${n} đơn còn lại bỏ qua (${String(shipped)} đã có vận đơn, ${String(rest.length - shipped)} chưa xác nhận).`;
}
