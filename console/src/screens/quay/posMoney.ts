// Tính tiền của một hóa đơn bán tại quầy để HIỆN TRƯỚC (docs/plan/kenh-ban.md, việc A2): thành tiền từng dòng, tổng
// tiền, chiết khấu hóa đơn, mã giảm giá, tổng thanh toán, tiền thừa, tiền thiếu, chia tiền mặt và chuyển khoản. Thuần,
// không gọi API; số máy chủ trả là số cuối. Tiền là số nguyên đồng.
import { parseMoney } from "../../shared/khung/format";

export type DiscountKind = "money" | "percent";

export interface LineInput {
  /** Chữ trong ô Số lượng. */
  qty: string;
  /** Đơn giá đang bán (đã trừ chiến dịch, hoặc giá nhân viên sửa tay). */
  unitPrice: number;
  /** Chữ trong ô Chiết khấu của dòng. */
  discount: string;
  discountKind: DiscountKind;
  /** Số bán được ở kho; undefined: chưa biết (máy chủ vẫn kiểm lúc lưu). */
  available?: number | undefined;
}

export type LineError = "price" | "qty" | "discount" | "discount_exceeds" | "out_of_stock" | "short_stock";

export interface LineMoney {
  qty: number;
  /** Tiền hàng: số lượng × đơn giá. */
  gross: number;
  discount: number;
  /** Thành tiền của dòng. */
  total: number;
  error?: LineError;
}

const MAX = Number.MAX_SAFE_INTEGER;

/** Số lượng: số nguyên từ 1; sai → null. */
export function parseQty(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,6}$/u.test(t)) return null;
  const n = Number(t);
  return n >= 1 ? n : null;
}

/** Phần trăm "10", "12,5", "12.5" (tối đa hai số lẻ, 0 đến 100) thành phần vạn; sai → null. */
export function parsePercent(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/u.exec(text.trim());
  if (m === null) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return bp <= 10_000 ? bp : null;
}

/**
 * Số tiền giảm của một ô chiết khấu trên `base`. Ô trống là 0. Phần trăm làm tròn xuống đồng. Sai dạng → null; tiền giảm
 * lớn hơn base vẫn trả nguyên để nơi gọi báo "vượt".
 */
export function discountAmount(kind: DiscountKind, text: string, base: number): number | null {
  if (text.trim() === "") return 0;
  if (kind === "money") return parseMoney(text);
  const bp = parsePercent(text);
  return bp === null ? null : Number((BigInt(base) * BigInt(bp)) / 10_000n);
}

export function lineMoney(l: LineInput): LineMoney {
  if (!Number.isSafeInteger(l.unitPrice) || l.unitPrice < 0) {
    return { qty: 0, gross: 0, discount: 0, total: 0, error: "price" };
  }
  const qty = parseQty(l.qty);
  if (qty === null || qty * l.unitPrice > MAX) {
    return { qty: 0, gross: 0, discount: 0, total: 0, error: "qty" };
  }
  const gross = qty * l.unitPrice;
  const discount = discountAmount(l.discountKind, l.discount, gross);
  if (discount === null) return { qty, gross, discount: 0, total: gross, error: "discount" };
  if (discount > gross) return { qty, gross, discount: 0, total: gross, error: "discount_exceeds" };
  const money = { qty, gross, discount, total: gross - discount };
  // Bán tại quầy không bán âm: hàng phải cầm trên tay (chủ shop chốt 30/12).
  if (l.available !== undefined && l.available <= 0) return { ...money, error: "out_of_stock" };
  if (l.available !== undefined && qty > l.available) return { ...money, error: "short_stock" };
  return money;
}

/** Câu báo đỏ dưới dòng. */
export function lineErrorText(e: LineError, available: number | undefined): string {
  switch (e) {
    case "price":
      return "Giá bán chưa đúng: gõ số tiền, ví dụ 350.000.";
    case "qty":
      return "Số lượng phải là số nguyên từ 1.";
    case "discount":
      return "Chiết khấu chưa đúng: gõ số tiền, hoặc phần trăm từ 0 đến 100.";
    case "discount_exceeds":
      return "Chiết khấu lớn hơn tiền hàng của dòng.";
    case "out_of_stock":
      return "Hết hàng. Bán tại quầy không bán khi kho báo hết.";
    case "short_stock":
      return `Kho chỉ còn ${String(available ?? 0)}. Giảm số lượng.`;
  }
}

export type BillError = "lines" | "discount" | "discount_exceeds";

export interface BillMoney {
  lines: LineMoney[];
  /** Tổng số lượng các dòng hợp lệ. */
  qty: number;
  /** Tổng tiền: cộng Thành tiền các dòng. */
  goods: number;
  /** Chiết khấu hóa đơn (F6). */
  discount: number;
  /** Số để kiểm mã giảm giá: tổng tiền trừ chiết khấu hóa đơn. */
  couponBase: number;
  coupon: number;
  /** Tổng thanh toán. */
  total: number;
  error?: BillError;
}

export function billMoney(b: {
  lines: readonly LineInput[];
  discount: string;
  discountKind: DiscountKind;
  /** Số máy chủ báo giảm cho mã; chưa kiểm hay bị từ chối là 0. */
  couponDiscount: number;
}): BillMoney {
  const lines = b.lines.map(lineMoney);
  const goods = lines.reduce((s, l) => s + l.total, 0);
  const qty = lines.reduce((s, l) => s + l.qty, 0);
  const none = { lines, qty, goods, discount: 0, couponBase: goods, coupon: 0, total: goods };
  if (lines.some((l) => l.error !== undefined) || goods > MAX) return { ...none, error: "lines" };
  const discount = discountAmount(b.discountKind, b.discount, goods);
  if (discount === null) return { ...none, error: "discount" };
  if (discount > goods) return { ...none, error: "discount_exceeds" };
  const couponBase = goods - discount;
  // Mã không bao giờ giảm quá số còn lại.
  const coupon = Math.min(Math.max(0, b.couponDiscount), couponBase);
  return { lines, qty, goods, discount, couponBase, coupon, total: couponBase - coupon };
}

export interface PayInput {
  cashOn: boolean;
  /** Tiền mặt khách đưa. */
  cash: string;
  bankOn: boolean;
  /** Chuyển khoản; null: chưa gõ, tự bằng phần còn lại sau tiền mặt. */
  bank: string | null;
}

export type PayError = "method" | "cash" | "bank" | "bank_exceeds";

export interface Settlement {
  /** Tiền mặt khách đưa. */
  tendered: number;
  /** Tiền mặt ghi thu (đã trừ tiền thừa). */
  cash: number;
  bank: number;
  /** Tiền thừa trả khách, chỉ từ tiền mặt. */
  change: number;
  /** Còn thiếu; lớn hơn 0 thì không lưu (bán tại quầy không ghi nợ). */
  short: number;
  error?: PayError;
}

/** Chuyển khoản khi chưa gõ: phần còn lại sau tiền mặt. */
export function autoBank(total: number, tendered: number): number {
  return Math.max(0, total - tendered);
}

/** Chia tổng thanh toán cho tiền mặt và chuyển khoản. Chuyển khoản không được quá tổng (không có tiền thừa). */
export function settle(total: number, p: PayInput): Settlement {
  const none = { tendered: 0, cash: 0, bank: 0, change: 0, short: total };
  if (!p.cashOn && !p.bankOn) return { ...none, error: "method" };
  const tendered = !p.cashOn || p.cash.trim() === "" ? 0 : parseMoney(p.cash);
  if (tendered === null) return { ...none, error: "cash" };
  const bank = !p.bankOn
    ? 0
    : p.bank === null
      ? autoBank(total, tendered)
      : p.bank.trim() === ""
        ? 0
        : parseMoney(p.bank);
  if (bank === null) return { ...none, tendered, error: "bank" };
  if (bank > total) return { ...none, tendered, bank, error: "bank_exceeds" };
  const due = total - bank;
  const cash = Math.min(tendered, due);
  return { tendered, cash, bank, change: tendered - cash, short: due - cash };
}

export function payErrorText(e: PayError): string {
  switch (e) {
    case "method":
      return "Chọn ít nhất một hình thức: Tiền mặt hoặc Chuyển khoản.";
    case "cash":
      return "Tiền mặt chưa đúng: gõ số tiền, ví dụ 500.000.";
    case "bank":
      return "Chuyển khoản chưa đúng: gõ số tiền, ví dụ 500.000.";
    case "bank_exceeds":
      return "Chuyển khoản không được lớn hơn Tổng thanh toán.";
  }
}
