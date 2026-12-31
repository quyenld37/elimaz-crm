// Luật của lượt thanh toán trên một đơn (docs/plan/thanh-toan-truc-tuyen.md, việc 2): còn bao nhiêu phút, dòng chữ nhỏ
// dưới trạng thái, vì sao đơn đang khóa, số tiền chuyển khoản không được sửa thấp hơn.
import type { OrderLabel, Payment, PaymentAttempt, PaymentSettings } from "../../api";
import { ApiError } from "../../app/errors";
import { formatMoney } from "../../shared/khung";
import type { PayLinkAccess } from "../don/orderMenu";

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

/** Hạn của lượt, kèm giờ máy chủ lúc trả lời. */
export type Deadline = Pick<PaymentAttempt, "expiresAt" | "serverNow">;

export function leftText(a: Deadline, clientNow: number, clientAtFetch: number): string {
  const left = minutesLeft(a.expiresAt, a.serverNow, clientNow, clientAtFetch);
  return left < 1 ? "sắp hết hạn" : `còn ${String(left)} phút`;
}

export interface PayMark {
  /** Dòng chữ nhỏ dưới nhãn trạng thái. */
  note: string | null;
  /** Vì sao đơn chưa đổi trạng thái, gửi hãng, in được. */
  hold: string | undefined;
}

/** Dấu thanh toán theo nhãn của máy chủ. `deadline`: hạn của lượt đang chờ, không có thì không ghi số phút. */
export function payMark(
  o: { label?: OrderLabel | undefined },
  deadline: Deadline | undefined,
  clientNow: number,
  clientAtFetch: number,
): PayMark {
  if (o.label !== "awaiting_payment") return { note: null, hold: undefined };
  const left = deadline === undefined ? "" : `, ${leftText(deadline, clientNow, clientAtFetch)}`;
  return { note: `Chờ chuyển khoản${left}`, hold: "Chờ khách chuyển khoản" };
}

/**
 * Dấu của đơn đầy đủ: biết cả lượt đã trả. Link của đơn nhân viên lên không giữ đơn lại. Số ghi ở dòng "Đã chuyển khoản" là
 * tổng tiền chuyển khoản đơn thật sự đã nhận (khách trả làm nhiều lần, trả thừa), không phải số của lượt.
 */
export function attemptMark(
  o: { label?: OrderLabel | undefined; prepaid?: { bankTransfer: number } | undefined },
  a: PaymentAttempt | null,
  clientNow: number,
  clientAtFetch: number,
): PayMark {
  const mark = payMark(o, a?.status === "pending" ? a : undefined, clientNow, clientAtFetch);
  if (a?.status !== "paid") return mark;
  const received = o.prepaid?.bankTransfer ?? 0;
  return { ...mark, note: `Đã chuyển khoản ${formatMoney(received > 0 ? received : a.amount)}` };
}

/** Tiền chuyển khoản do Hệ thống ghi (phiếu không có người ghi): form đơn không cho gõ thấp hơn. */
export const bankFloor = (payments: readonly Payment[]): number =>
  payments.reduce((n, p) => (p.method === "bank_transfer" && p.actor === undefined ? n + p.amount : n), 0);

export const isJustReceived = (e: unknown) => e instanceof ApiError && e.code === "payment_just_received";

// ---- Link thanh toán của đơn nhân viên lên (việc 3).

/** Trạng thái tạo được link: Mới (gồm chờ duyệt giảm giá, không gồm nháp), Chờ xác nhận, Đã xác nhận. */
const LINKABLE: readonly OrderLabel[] = ["new", "awaiting_discount_approval", "awaiting_customer", "confirmed"];
const TEXT_LINK_OFF = "Chưa bật ở Cài đặt → Thanh toán";

/** Tạo link được không; undefined: đơn không thuộc loại này nên không hiện. `settings` undefined: người xem không đọc
 * được cài đặt, cứ cho bấm rồi máy chủ trả lời. */
export function linkAvailability(
  o: { label: OrderLabel; codAmount: number; tracking: boolean; isReturn?: boolean | undefined },
  settings: Pick<PaymentSettings, "orderLinkEnabled"> | undefined,
): PayLinkAccess | undefined {
  if (o.isReturn === true || o.tracking || o.codAmount <= 0 || !LINKABLE.includes(o.label)) return undefined;
  return settings?.orderLinkEnabled === false ? { ok: false, why: TEXT_LINK_OFF } : { ok: true };
}

/** Link đang nhận tiền: mở lại đúng link này, không tạo cái mới. */
export const isLiveLink = (a: PaymentAttempt | null, clientNow: number, clientAtFetch: number): a is PaymentAttempt =>
  a?.status === "pending" &&
  a.origin === "order_link" &&
  msLeft(a.expiresAt, a.serverNow, clientNow, clientAtFetch) > 0;
