// Luật của việc ghi đã trả một hay nhiều khoản và tin xin tài khoản nhận hoàn.
import type { PayRefundObligationRequest, RefundObligation } from "../../api";
import type { PayMethod } from "./refund";
import { formatMoney } from "../../shared/khung";
import { remaining } from "./refundRules";

/**
 * Thân của lệnh ghi đã trả. Chuyển khoản thì gửi kèm mã bản tài khoản đang thấy trên màn (không có = đang thấy "chưa có
 * tài khoản"): máy chủ chỉ chép đúng tài khoản người ghi đã xem, khách vừa đổi tài khoản thì từ chối (409).
 */
export function payBody(d: RefundObligation, amount: number, method: PayMethod): PayRefundObligationRequest {
  if (method === "Tiền mặt") return { amount, reference: method, method: "cash" };
  return {
    amount,
    reference: method,
    method: "transfer",
    ...(d.bankAccount === undefined ? {} : { bankAccountId: d.bankAccount.id }),
  };
}

/** Câu khi máy chủ từ chối vì khoản hoàn hay tài khoản nhận hoàn vừa đổi. */
export const TEXT_DEBT_CHANGED = "Khoản hoàn hoặc tài khoản nhận hoàn của khách vừa đổi. Xem lại rồi ghi lại.";

/** Các khoản ghi đã trả được trong một lượt: đang mở và còn tiền phải hoàn. */
export const payable = (rows: readonly RefundObligation[]) => rows.filter((d) => remaining(d) > 0);

export const totalRemaining = (rows: readonly RefundObligation[]) => rows.reduce((n, d) => n + remaining(d), 0);

/**
 * Tin xin tài khoản nhận hoàn, nhân viên đọc lại rồi tự gửi. Máy chủ nhận ra "đã nhắn xin" nhờ mã đơn và chữ "tài khoản"
 * trong tin đã gửi: sửa câu thì giữ hai thứ đó. Xưng "anh/chị": không đoán anh, chị từ tên (chủ shop 01/01/2027).
 */
export const askMessage = (d: RefundObligation): string =>
  `Dạ shop ELIMAZ hoàn ${formatMoney(remaining(d))} cho đơn ${d.orderCode ?? ""} ạ. ` +
  "Anh/chị gửi giúp shop ngân hàng, số tài khoản và tên chủ tài khoản để shop chuyển khoản nhé.";
