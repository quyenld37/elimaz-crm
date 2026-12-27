// Luật thuần của tab Thông tin: phần nào của khách được hiện, giờ nhắc và giờ hẹn gọi, nhãn đơn, nhắc việc của hội thoại.
import type {
  CallOutcome,
  ChatCustomerCardInfo,
  CreateCallLogRequest,
  OrderLabel,
  OrderStatus,
  Reminder,
} from "../../../api";
import { oftenReturns } from "../../../shared/CustomerBar";
import { ORDER_HUE, toKey, type Hue } from "../../../shared/khung";
import { floorPercent, localInputToIso } from "./labels";

/** Tỷ lệ hoàn = hoàn / (giao + hoàn); chưa có đơn nào xong hay hoàn thì không có tỷ lệ. */
export function returnRateText(
  s: Pick<ChatCustomerCardInfo, "deliveredCount" | "returnedCount" | "returnRateBp">,
): string {
  return s.deliveredCount + s.returnedCount === 0 ? "—" : `${String(floorPercent(s.returnRateBp))}%`;
}

/**
 * SĐT và số liệu của khách; thiếu customer.read thì null, không mảnh nào được hiện. Máy chủ cũng chặn (HC-2):
 * số liệu về 0; ở đây ẩn hẳn để số 0 đó không bị đọc nhầm là khách chưa mua.
 */
export function customerPrivate(info: ChatCustomerCardInfo, canRead: boolean) {
  if (!canRead) return null;
  return {
    phones: info.phones ?? [],
    orderCount: info.orderCount,
    returnRate: returnRateText(info),
    totalSpent: info.totalSpent,
    lastOrderAt: info.lastOrderAt,
    oftenReturns: oftenReturns(info),
  };
}

/** Máy chủ nhận nhắc việc trong 90 ngày tới. */
const MAX_AHEAD_MS = 90 * 86_400_000;

/** Ngày sớm nhất, muộn nhất chọn được trên lịch. */
export const reminderDays = (nowMs: number) => ({
  min: toKey(new Date(nowMs)),
  max: toKey(new Date(nowMs + MAX_AHEAD_MS)),
});

/** Lỗi của ô ngày giờ; đúng thì null. */
export function timeError(input: string, nowMs: number): string | null {
  const iso = localInputToIso(input);
  if (iso === null) return "Chọn ngày và giờ";
  const ahead = Date.parse(iso) - nowMs;
  if (ahead <= 0) return "Giờ này đã qua, chọn giờ khác";
  return ahead > MAX_AHEAD_MS ? "Chỉ đặt được trong 90 ngày tới" : null;
}

/** Chỉ Hẹn gọi lại mới cần giờ. */
export const callTimeError = (outcome: CallOutcome, input: string, nowMs: number) =>
  outcome === "callback" ? timeError(input, nowMs) : null;

export function callBody(
  outcome: CallOutcome,
  note: string,
  callbackInput: string,
  conversationId: string,
): CreateCallLogRequest {
  const text = note.trim();
  const at = outcome === "callback" ? localInputToIso(callbackInput) : null;
  return {
    outcome,
    conversationId,
    ...(text === "" ? {} : { note: text }),
    ...(at === null ? {} : { callbackAt: at }),
  };
}

/** Nhắc việc còn mở của tôi ở hội thoại này (đang chờ và đã tới giờ), sớm nhất trước. */
export function myReminders(
  pending: readonly Reminder[],
  fired: readonly Reminder[],
  conversationId: string,
): Reminder[] {
  return [...pending, ...fired]
    .filter((r) => r.conversationId === conversationId)
    .sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt));
}

// Chữ theo bảng trạng thái của màn Đơn (screens/don/labels.ts); ở đây không nhập được từ màn khác.
const STATUS_CHIP: Readonly<Record<OrderStatus, { text: string; hue: Hue }>> = {
  draft: { text: "Mới", hue: ORDER_HUE.new },
  new: { text: "Mới", hue: ORDER_HUE.new },
  confirmed: { text: "Đã xác nhận", hue: ORDER_HUE.confirmed },
  cancel_requested: { text: "Đang yêu cầu hủy", hue: ORDER_HUE.cancel_requested },
  cancelled: { text: "Đã hủy", hue: ORDER_HUE.cancelled },
  delivered: { text: "Thành công", hue: ORDER_HUE.delivered },
  returned: { text: "Đã hoàn", hue: ORDER_HUE.returned },
};
const PENDING_CHIP: Partial<Record<OrderLabel, { text: string; hue: Hue }>> = {
  awaiting_customer: { text: "Chờ xác nhận", hue: ORDER_HUE.awaiting_customer },
  out_of_stock: { text: "Hết hàng", hue: ORDER_HUE.out_of_stock },
};
const isStatus = (s: string): s is OrderStatus => Object.hasOwn(STATUS_CHIP, s);

/** Nhãn của một đơn trên thẻ khách. Trạng thái lạ thì hiện nguyên chữ, không vỡ màn. */
export function orderChip(o: { status: string; label?: OrderLabel }): { text: string; hue: Hue } {
  const pending = o.label === undefined ? undefined : PENDING_CHIP[o.label];
  if (pending !== undefined) return pending;
  return isStatus(o.status) ? STATUS_CHIP[o.status] : { text: o.status, hue: "gray" };
}
