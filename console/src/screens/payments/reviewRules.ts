// Luật của tab Cần xử lý (docs/plan/thanh-toan-truc-tuyen.md, việc 5): lý do nào có nút nào, bấm xong tiền của đơn ra sao,
// câu của lỗi theo ngữ cảnh của hộp.
import type { Order, OrderItem } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { PERM, allowed, isConflict, vnToday, writePeriod, type Need } from "../../shared/khung";
import type { BankTxn, Resolution, ReviewReason } from "./txnApi";
import { TXN_PATH } from "./txnRules";

export type ReviewAct =
  | "restore"
  | "refund"
  | "wait"
  | "cod"
  | "cancel"
  | "excess"
  | "attach"
  | "byHand"
  | "notOrder"
  | "ack"
  | "duplicate"
  | "separate";

interface Action {
  act: ReviewAct;
  text: string;
  /** Quyền cần thêm ngoài quyền ghi tiền. */
  need?: Need;
}

const REFUND: Action = { act: "refund", text: "Hoàn tiền khách" };
const RESTORE: Action = { act: "restore", text: "Khôi phục đơn", need: PERM.orderRead };
/** Chuyển thiếu mà đơn đã hủy: không còn gì để chờ hay thu khi giao. */
const UNDERPAID_CANCELLED = [RESTORE, REFUND];
const ACTIONS: Readonly<Record<ReviewReason, readonly Action[]>> = {
  order_cancelled: [RESTORE, REFUND],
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
  // Trả theo mã cũ: tiền đã nằm trong đơn, dòng chỉ để báo.
  old_code: [{ act: "ack", text: "Đã xem, đóng dòng" }],
  // Nghi trùng: tiền CHƯA ghi vào đơn nào, nhân viên đối chiếu sao kê rồi chọn.
  possible_duplicate: [
    { act: "duplicate", text: "Là khoản trùng, bỏ qua" },
    { act: "separate", text: "Là khoản riêng, ghi vào đơn" },
  ],
};

/**
 * Tiền về lúc đơn đã hủy, sau đó đơn được mở lại ở màn đơn: không còn gì để khôi phục hay hoàn. Tiền đã nằm trong đơn, trừ khi
 * shop đã hoàn hết cho khách trước khi mở lại (`refundedBeforeReopen`): khi đó đơn không nhận tiền này.
 */
const REOPENED: readonly Action[] = [{ act: "ack", text: "Đã xem, đóng dòng" }];

const IN_ORDER = "Tiền này đã nằm trong đơn từ lúc về, bấm xong tiền của đơn không đổi";

/** Hai câu của hộp Đã xem, đóng dòng: vì sao có dòng này, và tiền của nó đang ở đâu. */
export function ackText(t: Pick<BankTxn, "reviewReason" | "refundedBeforeReopen">): { why: string; money: string } {
  if (t.reviewReason !== "order_cancelled")
    return { why: "Khách chuyển theo mã chuyển khoản đã được thay bằng mã mới", money: IN_ORDER };
  if (t.refundedBeforeReopen === true)
    return {
      why: "Tiền về lúc đơn đã hủy, shop đã hoàn lại cho khách, sau đó đơn được mở lại",
      money: "Tiền này đã hoàn cho khách, đơn không nhận khoản này. Bấm xong tiền của đơn không đổi",
    };
  return { why: "Tiền về lúc đơn đã hủy, sau đó đơn được mở lại", money: IN_ORDER };
}

/** Nút của một dòng; rỗng: đã xử lý hoặc người xem không có quyền ghi tiền. */
export function actionsFor(t: BankTxn, can: (p: string) => boolean): readonly Action[] {
  if (t.state !== "review" || t.reviewReason === undefined || !can(PERM.paymentRecord)) return [];
  const list =
    t.reviewReason === "underpaid" && t.orderCancelled
      ? UNDERPAID_CANCELLED
      : t.reviewReason === "order_cancelled" && t.orderCancelled === false
        ? REOPENED
        : ACTIONS[t.reviewReason];
  return list.filter((a) => allowed(a.need, can));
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

/** Tiền của đơn khi khôi phục. Chuyển thiếu thì tiền đã ghi vào đơn lúc về, không cộng giao dịch lần nữa. */
export function restoreMoney(o: OrderMoney, t: Pick<BankTxn, "reviewReason" | "amount">) {
  const incoming = t.reviewReason === "underpaid" ? 0 : t.amount;
  const { cod, excess } = moneyAfter(o, incoming);
  return { received: (o.prepaidTotal ?? 0) + incoming, cod, excess };
}

/** Gắn giao dịch vào đơn này thì ra ca nào; paid: đơn đã trả đủ, máy chủ không cho gắn. */
export function attachOutcome(o: OrderMoney & Pick<Order, "label" | "currentShipmentId">, amount: number) {
  if ((o.prepaidTotal ?? 0) >= o.grandTotal) return "paid";
  if (o.label === "cancelled") return "cancelled";
  if (o.currentShipmentId !== undefined) return "shipped";
  return moneyAfter(o, amount).kind;
}

/** Khôi phục đơn mà hết hàng: kể đủ từng món thiếu. null: lỗi khác. */
export function restoreErrorText(e: unknown, items: readonly Pick<OrderItem, "variantId" | "name">[]): string | null {
  if (!(e instanceof ApiError) || (e.code !== "out_of_stock" && e.code !== "insufficient_stock")) return null;
  // Máy chủ trả danh sách ở `items`; thân cũ chỉ có một món.
  const short: unknown[] = Array.isArray(e.details.items) ? e.details.items : [e.details];
  const lines = short.map((x) => {
    const one = typeof x === "object" && x !== null ? x : {};
    const variantId = "variantId" in one ? one.variantId : undefined;
    const available = "available" in one && typeof one.available === "number" ? one.available : 0;
    const name = items.find((i) => i.variantId === variantId)?.name ?? "một sản phẩm";
    return `${name} còn ${String(available)}`;
  });
  return `Không đủ hàng: ${lines.join("; ")}`;
}

/** Khoản hoàn đã ghi trả trước đó thì máy chủ chỉ đóng giao dịch. null: khoản hoàn đang mở như thường. */
export const refundDoneText = (t: Pick<BankTxn, "resolution">): string | null =>
  t.resolution === "refunded" || t.resolution === "excess_refunded"
    ? "Khoản này đã hoàn trước đó, giao dịch đã được đóng."
    : null;

/** Máy ghi khoản phải hoàn sau lệnh hủy vài giây: gặp lỗi này thì chờ rồi thử lại được. */
export const isRefundNotOpen = (e: unknown) => e instanceof ApiError && e.code === "refund_not_open";

const isOrderPaid = (e: unknown) => e instanceof ApiError && e.code === "order_already_paid";
const PAID_LATER = "Đơn đã thu đủ tiền, giao dịch này không còn cần xử lý. Tải lại để xem.";

/** Lệnh của dòng chuyển thiếu bị máy chủ từ chối vì đơn đã thu đủ (dòng đó tự đóng). null: lỗi khác. */
export const paidLaterWhy = (e: unknown): string | null => (isOrderPaid(e) ? PAID_LATER : null);

/** Dòng đang mở trong hộp đã cũ: chỉ còn tải lại. */
export const isStale = (e: unknown, reason: ReviewReason | undefined) =>
  isConflict(e) || (isOrderPaid(e) && reason === "underpaid");

/** Đơn chưa hủy đã thu đủ tiền: dòng chuyển thiếu của nó không còn gì để chờ, thu khi giao hay hoàn. */
export const orderPaid = (o: OrderMoney & Pick<Order, "label">) =>
  o.label !== "cancelled" && (o.prepaidTotal ?? 0) >= o.grandTotal;

/** `reason`: lý do của dòng đang xử lý; đơn đã trả đủ có câu riêng cho dòng chuyển thiếu. */
export function reviewErrorText(e: unknown, reason?: ReviewReason): string {
  if (isConflict(e)) return "Người khác vừa xử lý giao dịch này. Tải lại để xem.";
  if (isRefundNotOpen(e)) return "Đơn chưa có khoản phải hoàn nào đang mở. Chờ vài giây rồi bấm lại";
  if (isOrderPaid(e)) return reason === "underpaid" ? PAID_LATER : "Đơn đã trả đủ, không gắn thêm được";
  return errorMessage(e);
}

/** Từ chi tiết đơn tới dòng cần xử lý. Kỳ mặc định của màn là 30 ngày nên mang theo ngày của giao dịch. */
export function reviewLink(orderCode: string, occurredAt: string | undefined, today: string): string {
  const sp = new URLSearchParams({ nhom: "can-xu-ly", ma: orderCode });
  if (occurredAt !== undefined) writePeriod(sp, { preset: "custom", from: vnToday(new Date(occurredAt)), to: today });
  return `${TXN_PATH}?${sp.toString()}`;
}
