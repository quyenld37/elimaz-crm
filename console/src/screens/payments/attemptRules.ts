// Luật của lượt thanh toán trên một đơn (docs/plan/thanh-toan-truc-tuyen.md, việc 2): còn bao nhiêu phút, dòng chữ nhỏ
// dưới trạng thái, vì sao đơn đang khóa, số tiền chuyển khoản không được sửa thấp hơn.
import type { OrderLabel, Payment } from "../../api";
import { ApiError, errorMessage } from "../../app/errors";
import { formatMoney } from "../../shared/khung";
import { UNCONFIRMED, type PayLinkAccess } from "../don/orderMenu";
import type { PayAttempt, PaySettings } from "./pendingApi";

/** Còn bao lâu (ms) theo giờ máy chủ: giờ máy nhân viên chỉ dùng để đo thời gian trôi từ lúc tải. */
function msLeft(expiresAt: string, serverNow: string, clientNow: number, clientAtFetch: number): number {
  // Giờ của màn nhảy theo nhịp nên có thể cũ hơn lúc tải.
  const passed = Math.max(0, clientNow - clientAtFetch);
  return Math.max(0, Date.parse(expiresAt) - Date.parse(serverNow) - passed);
}

export const minutesLeft = (...at: Parameters<typeof msLeft>): number => Math.floor(msLeft(...at) / 60_000);

/** Đồng hồ của link thanh toán: "29:59", hết giờ là "Hết hạn". */
export function countdown(...at: Parameters<typeof msLeft>): string {
  const seconds = Math.ceil(msLeft(...at) / 1000);
  if (seconds === 0) return "Hết hạn";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
}

export function leftText(a: PayAttempt, clientNow: number, clientAtFetch: number): string {
  const left = minutesLeft(a.expiresAt, a.serverNow, clientNow, clientAtFetch);
  return left < 1 ? "sắp hết hạn" : `còn ${String(left)} phút`;
}

/** Đơn web đang chờ khách chuyển khoản. Link của đơn nhân viên lên không giữ đơn lại. */
const awaiting = (a: PayAttempt | null) => a?.status === "pending" && a.origin === "web_checkout";

/** Dòng chữ nhỏ dưới nhãn trạng thái. */
export function attemptNote(a: PayAttempt | null, clientNow: number, clientAtFetch: number): string | null {
  if (a === null) return null;
  if (a.status === "paid") return `Đã chuyển khoản ${formatMoney(a.amount)}`;
  return awaiting(a) ? `Chờ chuyển khoản, ${leftText(a, clientNow, clientAtFetch)}` : null;
}

/** Vì sao đơn chưa đổi trạng thái, gửi hãng, in được. */
export const holdReason = (a: PayAttempt | null): string | undefined =>
  awaiting(a) ? "Chờ khách chuyển khoản" : undefined;

export interface PayMark {
  note: string | null;
  hold: string | undefined;
}

/** Dấu thanh toán của một đơn. Chưa hỏi xong thì khóa đơn chưa xác nhận, để không bấm kịp vào đơn đang chờ tiền. */
export function payMark(
  o: { label?: OrderLabel | undefined },
  read: { attempt: PayAttempt | null | undefined; loading: boolean; now: number; fetchedAt: number },
): PayMark {
  if (read.attempt === undefined) {
    const wait = read.loading && UNCONFIRMED.includes(o.label ?? "new");
    return { note: null, hold: wait ? "Đang kiểm tra thanh toán" : undefined };
  }
  return { note: attemptNote(read.attempt, read.now, read.fetchedAt), hold: holdReason(read.attempt) };
}

/** Tiền chuyển khoản do Hệ thống ghi (phiếu không có người ghi): form đơn không cho gõ thấp hơn. */
export const bankFloor = (payments: readonly Payment[]): number =>
  payments.reduce((n, p) => (p.method === "bank_transfer" && p.actor === undefined ? n + p.amount : n), 0);

export const isJustReceived = (e: unknown) => e instanceof ApiError && e.code === "payment_just_received";

/** Câu của lỗi chưa có trong hợp đồng; lỗi khác trả lại nguyên để dùng câu chung. */
export function payErrorText(e: unknown): unknown {
  if (isJustReceived(e)) return "Khách vừa chuyển khoản";
  if (e instanceof ApiError && e.code === "payment_provider_unavailable") return "Chưa hỏi được ngân hàng, thử lại sau";
  return e;
}

// ---- Link thanh toán của đơn nhân viên lên (việc 3).

/** Trạng thái tạo được link: Mới (gồm nháp, chờ duyệt giảm giá), Chờ xác nhận, Đã xác nhận. */
const LINKABLE: readonly OrderLabel[] = [
  "draft",
  "new",
  "awaiting_discount_approval",
  "awaiting_customer",
  "confirmed",
];
const TEXT_LINK_OFF = "Chưa bật ở Cài đặt → Thanh toán";

/** Tạo link được không; undefined: đơn không thuộc loại này nên không hiện. `settings` undefined: người xem không đọc
 * được cài đặt, cứ cho bấm rồi máy chủ trả lời. */
export function linkAvailability(
  o: { label: OrderLabel; codAmount: number; tracking: boolean; isReturn?: boolean | undefined },
  settings: Pick<PaySettings, "orderLinkEnabled"> | undefined,
): PayLinkAccess | undefined {
  if (o.isReturn === true || o.tracking || o.codAmount <= 0 || !LINKABLE.includes(o.label)) return undefined;
  return settings?.orderLinkEnabled === false ? { ok: false, why: TEXT_LINK_OFF } : { ok: true };
}

/** Link đang nhận tiền: mở lại đúng link này, không tạo cái mới. */
export const isLiveLink = (a: PayAttempt | null, clientNow: number, clientAtFetch: number): a is PayAttempt =>
  a?.status === "pending" &&
  a.origin === "order_link" &&
  msLeft(a.expiresAt, a.serverNow, clientNow, clientAtFetch) > 0;

/** Câu của lỗi lúc tạo link. */
export function linkErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return errorMessage(e);
  if (e.code === "payment_link_disabled") return TEXT_LINK_OFF;
  if (e.code === "payment_link_unavailable") return "Đơn không còn tạo được link thanh toán";
  if (e.code === "payment_provider_unavailable") return "Chưa tạo được link, thử lại";
  return errorMessage(e);
}
