// Tiền của một ca làm việc tại quầy (docs/plan/kenh-ban.md, việc A6). Công thức chép của Nhanh:
//   Tiền mặt trong ca = Tiền mặt − (chi phí + trả hàng bằng tiền mặt)
//   Tiền mặt cuối ca  = Tiền đầu ca + Tiền mặt trong ca
//   Chênh lệch ca     = Tiền bàn giao thực tế − Tiền mặt cuối ca
// Thuần, không gọi API, không nhập tệp khác (bộ giả qa/fakeQuay.ts dùng chung); máy chủ tính lại lúc kết ca.

/** Các khoản máy chủ cộng cho một ca. */
export interface ShiftSums {
  openingCash: number;
  /** Tiền mặt bán được. */
  cashSales: number;
  /** Trả hàng bằng tiền mặt. */
  cashRefunds: number;
  /** Chi phí khác. */
  expenses: number;
}

export interface ShiftCash {
  /** Tiền mặt trong ca. */
  inShift: number;
  /** Tiền mặt cuối ca phải có. */
  expected: number;
}

export function shiftCash(s: ShiftSums): ShiftCash {
  const inShift = s.cashSales - (s.expenses + s.cashRefunds);
  return { inShift, expected: s.openingCash + inShift };
}

/** Chênh lệch ca: dương là thừa tiền, âm là thiếu. */
export const shiftVariance = (counted: number, expected: number) => counted - expected;

export type CloseError = "counted" | "note";

export interface CloseCheck {
  /** Tiền bàn giao thực tế; chưa gõ hoặc gõ sai là null. */
  counted: number | null;
  /** Chỉ có khi đã gõ đúng số. */
  variance: number | null;
  error?: CloseError;
}

/**
 * Kiểm form Kết ca: phải gõ tiền bàn giao (`counted` null: chưa gõ hoặc gõ sai); chênh lệch khác 0 thì vẫn cho kết nhưng
 * bắt buộc ghi chú.
 */
export function closeCheck(expected: number, counted: number | null, note: string): CloseCheck {
  if (counted === null) return { counted: null, variance: null, error: "counted" };
  const variance = shiftVariance(counted, expected);
  if (variance !== 0 && note.trim() === "") return { counted, variance, error: "note" };
  return { counted, variance };
}

export function closeErrorText(e: CloseError): string {
  return e === "counted"
    ? "Gõ số tiền mặt đếm được trong két, ví dụ 2.350.000. Két trống thì gõ 0."
    : "Tiền lệch so với máy tính: ghi chú lý do rồi mới kết ca.";
}

/** Số tiền của ô Chi phí khác (đã đọc từ ô): phải lớn hơn 0. */
export const expenseAmount = (n: number | null): number | null => (n !== null && n > 0 ? n : null);

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const vnDay = (ms: number) => Math.floor((ms + VN_OFFSET_MS) / DAY_MS);

/** Ca mở từ hôm trước (giờ Việt Nam) mà chưa kết: phải kết ca cũ rồi mới bán tiếp. */
export function shiftStale(openedAt: string, now: number): boolean {
  const t = Date.parse(openedAt);
  return !Number.isNaN(t) && vnDay(t) < vnDay(now);
}
