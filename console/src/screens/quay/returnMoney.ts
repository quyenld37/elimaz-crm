// Tiền của phiếu trả hàng tại quầy để HIỆN TRƯỚC (docs/plan/kenh-ban.md, việc A5): tiền trả lại từng dòng theo giá đã bán
// sau giảm, phí trả hàng, tiền trả khách. Thuần, không gọi API, không nhập tệp khác (bộ giả qa/fakeQuay.ts dùng chung); máy
// chủ tính lại và số của máy chủ là số cuối.

/** Một dòng của hóa đơn gốc, đủ để tính tiền trả. */
export interface SoldLine {
  qty: number;
  /** Tiền khách thật trả cho cả dòng, sau chiết khấu dòng, chiết khấu hóa đơn và mã giảm giá. */
  netTotal: number;
  /** Số đã trả ở các phiếu trước. */
  returnedQty: number;
  /** Tiền đã trả lại cho dòng này ở các phiếu trước. */
  refunded: number;
}

/**
 * Tiền trả lại khi trả thêm `now` cái của một dòng: chia đều theo số lượng, làm tròn xuống đồng; cái cuối cùng của dòng
 * nhận phần còn lại, để trả hết dòng thì tiền trả bằng đúng tiền khách đã trả. Đầu vào sai → 0.
 */
export function lineRefund(l: SoldLine, now: number): number {
  const left = l.qty - l.returnedQty;
  if (!Number.isSafeInteger(now) || now <= 0 || now > left || l.qty <= 0 || l.netTotal < 0) return 0;
  const rest = Math.max(0, l.netTotal - l.refunded);
  if (now === left) return rest;
  return Math.min(Number((BigInt(l.netTotal) * BigInt(now)) / BigInt(l.qty)), rest);
}

/** Số trả lần này: trống là 0, số nguyên không âm; sai → null. */
export function parseReturnQty(text: string): number | null {
  const t = text.trim();
  if (t === "") return 0;
  return /^\d{1,6}$/u.test(t) ? Number(t) : null;
}

export type ReturnLineError = "qty" | "exceeds";
export type ReturnError = "lines" | "none" | "fee" | "fee_exceeds";

export interface ReturnMoney {
  lines: { qty: number; refund: number; error?: ReturnLineError }[];
  /** Tổng số cái trả lần này. */
  qty: number;
  /** Trả lại: cộng tiền trả lại các dòng. */
  goods: number;
  fee: number;
  /** Tiền trả khách: Trả lại trừ Phí trả hàng. */
  refund: number;
  error?: ReturnError;
}

/** `fee`: Phí trả hàng đã đọc từ ô (ô trống là 0); null là gõ sai. */
export function returnMoney(sold: readonly SoldLine[], qtyTexts: readonly string[], fee: number | null): ReturnMoney {
  const lines = sold.map((l, i) => {
    const qty = parseReturnQty(qtyTexts[i] ?? "");
    if (qty === null) return { qty: 0, refund: 0, error: "qty" as const };
    // Trả quá số đã mua (trừ số đã trả trước): chặn ngay ở ô đó.
    if (qty > l.qty - l.returnedQty) return { qty: 0, refund: 0, error: "exceeds" as const };
    return { qty, refund: lineRefund(l, qty) };
  });
  const qty = lines.reduce((s, l) => s + l.qty, 0);
  const goods = lines.reduce((s, l) => s + l.refund, 0);
  const none = { lines, qty, goods, fee: 0, refund: goods };
  if (lines.some((l) => l.error !== undefined)) return { ...none, error: "lines" };
  if (qty === 0) return { ...none, error: "none" };
  if (fee === null) return { ...none, error: "fee" };
  if (fee > goods) return { ...none, fee, error: "fee_exceeds" };
  return { lines, qty, goods, fee, refund: goods - fee };
}

/** Câu báo vì sao chưa lưu được phiếu trả. */
const ERROR_TEXT: Readonly<Record<ReturnError, string>> = {
  lines: "Có dòng chưa đúng: xem chữ đỏ dưới ô số trả.",
  none: "Chưa chọn món trả. Gõ số trả ở ít nhất một dòng.",
  fee: "Phí trả hàng chưa đúng: gõ số tiền, ví dụ 20.000.",
  fee_exceeds: "Phí trả hàng lớn hơn tiền trả lại.",
};

export const returnErrorText = (e: ReturnError): string => ERROR_TEXT[e];

/** Còn trả được bao nhiêu cái của cả hóa đơn; 0 là hóa đơn đã trả hết. */
export const returnableQty = (sold: readonly Pick<SoldLine, "qty" | "returnedQty">[]) =>
  sold.reduce((s, l) => s + Math.max(0, l.qty - l.returnedQty), 0);

export interface CreditUse {
  /** Phần tiền trả hàng trừ vào hóa đơn mới. */
  used: number;
  /** Khách trả thêm phần chênh. */
  due: number;
  /** Hàng mới rẻ hơn: trả lại khách phần thừa. */
  back: number;
}

/** Đổi hàng: trừ tiền trả hàng vào Tổng thanh toán của hóa đơn mới. */
export function applyCredit(total: number, credit: number): CreditUse {
  const used = Math.min(Math.max(0, credit), Math.max(0, total));
  return { used, due: total - used, back: Math.max(0, credit) - used };
}
