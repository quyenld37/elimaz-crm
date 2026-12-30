// Luật của tab Cần xử lý (docs/plan/thanh-toan-truc-tuyen.md, việc 5): lý do nào có nút nào, bấm xong tiền của đơn ra sao,
// câu của lỗi. Mã lỗi chưa có trong openapi.yaml nên câu nằm ở đây, chưa vào ERROR_MESSAGES.
import type { Order, OrderItem } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { PERM, allowed, isConflict, vnToday, writePeriod, type Need } from "../../shared/khung";
import type { BankTxn, Resolution, ReviewReason } from "./pendingApi";
import { TXN_PATH } from "./txnRules";

export type ReviewAct = "restore" | "refund" | "wait" | "cod" | "cancel" | "excess" | "attach" | "byHand" | "notOrder";

interface Action {
  act: ReviewAct;
  text: string;
  /** Quyền cần thêm ngoài quyền ghi tiền. */
  need?: Need;
}

const REFUND: Action = { act: "refund", text: "Hoàn tiền khách" };
const ACTIONS: Readonly<Record<ReviewReason, readonly Action[]>> = {
  order_cancelled: [{ act: "restore", text: "Khôi phục đơn", need: PERM.orderRead }, REFUND],
  underpaid: [
    { act: "wait", text: "Chờ khách chuyển thêm", need: PERM.orderRead },
    { act: "cod", text: "Chuyển phần còn lại sang COD", need: PERM.orderRead },
    { act: "cancel", text: "Hoàn tiền khách và hủy đơn", need: [PERM.orderRead, PERM.orderCancel] },
  ],
  overpaid: [{ act: "excess", text: "Xem khoản phải hoàn" }],
  unmatched: [
    { act: "attach", text: "Gắn vào đơn", need: PERM.orderRead },
    { act: "byHand", text: "Đã hoàn tay" },
    { act: "notOrder", text: "Không phải tiền đơn hàng" },
  ],
  order_shipped: [REFUND],
};

/** Nút của một dòng; rỗng: đã xử lý hoặc người xem không có quyền ghi tiền. */
export function actionsFor(t: BankTxn, can: (p: string) => boolean): readonly Action[] {
  if (t.state !== "review" || t.reviewReason === undefined || !can(PERM.paymentRecord)) return [];
  return ACTIONS[t.reviewReason].filter((a) => allowed(a.need, can));
}

const NOTE_MIN = 5;
export const NOTE_MAX = 300;

/** Lỗi của ô ghi chú; undefined: gửi được. */
export function validateNote(r: Resolution, note: string): string | undefined {
  if (r !== "refunded_manually" && r !== "not_order_money") return undefined;
  const n = note.trim().length;
  return n < NOTE_MIN || n > NOTE_MAX ? `Ghi từ ${String(NOTE_MIN)} đến ${String(NOTE_MAX)} ký tự` : undefined;
}

type OrderMoney = Pick<Order, "grandTotal" | "prepaidTotal">;

/** Tiền của đơn sau khi nhận thêm `amount`. */
export function moneyAfter(o: OrderMoney, amount: number) {
  const left = o.grandTotal - (o.prepaidTotal ?? 0) - amount;
  const kind = left === 0 ? ("full" as const) : left > 0 ? ("short" as const) : ("over" as const);
  return { kind, cod: Math.max(0, left), excess: Math.max(0, -left) };
}

/** Gắn giao dịch vào đơn này thì ra ca nào; paid: đơn đã trả đủ, máy chủ không cho gắn. */
export function attachOutcome(o: OrderMoney & Pick<Order, "label" | "currentShipmentId">, amount: number) {
  if ((o.prepaidTotal ?? 0) >= o.grandTotal) return "paid";
  if (o.label === "cancelled") return "cancelled";
  if (o.currentShipmentId !== undefined) return "shipped";
  return moneyAfter(o, amount).kind;
}

/** Khôi phục đơn mà hết hàng: gọi đúng tên món. null: lỗi khác. */
export function restoreErrorText(e: unknown, items: readonly Pick<OrderItem, "variantId" | "name">[]): string | null {
  if (!(e instanceof ApiError) || (e.code !== "out_of_stock" && e.code !== "insufficient_stock")) return null;
  const { variantId, available } = e.details;
  const name = items.find((x) => x.variantId === variantId)?.name ?? "một sản phẩm";
  return `Không đủ hàng: ${name} còn ${String(typeof available === "number" ? available : 0)}`;
}

/** Máy ghi khoản phải hoàn sau lệnh hủy vài giây: gặp lỗi này thì chờ rồi thử lại được. */
export const isRefundNotOpen = (e: unknown) => e instanceof ApiError && e.code === "refund_not_open";

export function reviewErrorText(e: unknown): string {
  if (isConflict(e)) return "Người khác vừa xử lý giao dịch này. Tải lại để xem.";
  if (isRefundNotOpen(e)) return "Đơn chưa có khoản phải hoàn nào đang mở. Chờ vài giây rồi bấm lại";
  if (e instanceof ApiError && e.code === "order_already_paid") return "Đơn đã trả đủ, không gắn thêm được";
  return errorMessage(e);
}

/** Từ chi tiết đơn tới dòng cần xử lý. Kỳ mặc định của màn là 30 ngày nên mang theo ngày của giao dịch. */
export function reviewLink(orderCode: string, occurredAt: string | undefined, today: string): string {
  const sp = new URLSearchParams({ nhom: "can-xu-ly", ma: orderCode });
  if (occurredAt !== undefined) writePeriod(sp, { preset: "custom", from: vnToday(new Date(occurredAt)), to: today });
  return `${TXN_PATH}?${sp.toString()}`;
}
