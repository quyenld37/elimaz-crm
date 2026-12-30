// Luật của lượt thanh toán trên một đơn (docs/plan/thanh-toan-truc-tuyen.md, việc 2): còn bao nhiêu phút, dòng chữ nhỏ
// dưới trạng thái, vì sao đơn đang khóa, số tiền chuyển khoản không được sửa thấp hơn.
import type { OrderLabel, Payment } from "../../api";
import { ApiError } from "../../app/errors";
import { formatMoney } from "../../shared/khung";
import { UNCONFIRMED } from "../don/orderMenu";
import type { PayAttempt } from "./pendingApi";

/** Số phút còn lại theo giờ máy chủ: giờ máy nhân viên chỉ dùng để đo thời gian trôi từ lúc tải. */
export function minutesLeft(expiresAt: string, serverNow: string, clientNow: number, clientAtFetch: number): number {
  // Giờ của màn nhảy mỗi 30 giây nên có thể cũ hơn lúc tải.
  const passed = Math.max(0, clientNow - clientAtFetch);
  return Math.max(0, Math.floor((Date.parse(expiresAt) - Date.parse(serverNow) - passed) / 60_000));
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
