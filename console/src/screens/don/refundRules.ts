// Luật chữ và số của khoản cần hoàn khách (máy chủ: cash.refund_obligations).
import type { RefundObligation } from "../../api";

export type DebtStatus = RefundObligation["status"];

/** Vì sao shop phải hoàn, nói theo việc đã xảy ra với đơn. */
export const DEBT_REASON: Record<RefundObligation["source"], string> = {
  order_cancel: "Đơn đã hủy, khách đã trả trước",
  customer_return: "Khách trả hàng",
  exchange: "Đổi hàng, còn dư tiền món cũ",
  order_excess: "Đơn giảm tiền hoặc giao hỏng, khách đã trả trước",
  partial_delivery: "Giao một phần",
};

export const DEBT_STATUS: Record<DebtStatus, string> = {
  open: "Cần hoàn",
  paid: "Đã hoàn",
  waived: "Không hoàn",
};

/** Lý do đóng do máy ghi; chữ khác là lý do người bấm gõ. */
const CLOSED_BY_SYSTEM: Readonly<Record<string, string>> = {
  order_reopened: "Đơn đã mở lại",
  no_longer_due: "Đơn đổi giá, không còn phải hoàn",
};

export const waiveText = (reason: string | undefined): string =>
  reason === undefined ? "" : (CLOSED_BY_SYSTEM[reason] ?? reason);

/** Vì sao chưa ghi được số tiền đã trả; undefined: ghi được. */
export function payProblem(d: RefundObligation, amount: number): string | undefined {
  if (!(amount > 0)) return "Nhập số tiền đã trả";
  return amount > remaining(d) ? "Nhiều hơn số cần hoàn" : undefined;
}

export const remaining = (d: RefundObligation): number => (d.status === "open" ? d.amount - d.paidAmount : 0);
