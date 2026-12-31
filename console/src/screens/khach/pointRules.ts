// Luật của Sổ điểm và popup Tặng/trừ điểm (docs/plan/tich-diem.md, việc 3, 4).
import type { PointEntry } from "../../shared/loyalty";
import { formatCount, parseMoney } from "../../shared/khung";

/**
 * Tên lý do của một dòng sổ điểm theo plan ("Còn thiếu điểm" là dòng phụ, xem shortText).
 * `cause` có từ TD-4 ("returned" là khách trả hàng); chưa có thì dòng trừ điểm của đơn hiện "Đơn hoàn".
 */
export function reasonText(e: Pick<PointEntry, "kind" | "points"> & { cause?: string }): string {
  switch (e.kind) {
    case "earn":
      return "Đơn giao thành công";
    case "redeem":
      return "Tiêu điểm";
    case "earn_reversal":
      return e.cause === "returned" ? "Trả hàng" : "Đơn hoàn";
    case "redeem_release":
      // Không có cause: nhân viên sửa đơn cho tiêu ít điểm hơn, đơn vẫn còn.
      if (e.cause === "cancelled") return "Hủy đơn trả điểm";
      return e.cause === "carrier_return" ? "Đơn hoàn trả điểm" : "Trả lại điểm đã tiêu";
    case "adjust":
      return e.points > 0 ? "Tặng tay" : "Trừ tay";
  }
}

/** "+90" · "−100" (dấu trừ thật). */
export const signed = (n: number) => (n < 0 ? `−${formatCount(-n)}` : `+${formatCount(n)}`);

/** Khách hết điểm nên trừ không đủ: dòng phụ dưới lý do. */
export const shortText = (e: Pick<PointEntry, "shortfall">) =>
  e.shortfall > 0 ? `Còn thiếu ${formatCount(e.shortfall)} điểm, số dư về 0` : null;

/** Một lần tặng hay trừ tối đa chừng này điểm (máy chủ cũng chặn). */
export const ADJUST_MAX = 100_000;
export const REASON_MAX = 200;

export interface AdjustDraft {
  give: boolean;
  points: string;
  reason: string;
}

/** `points` (có dấu) null khi còn ô sai. `after`: số dư sau khi lưu, null khi chưa gõ số hợp lệ. */
export function readAdjust(
  d: AdjustDraft,
  balance: number,
): { points: number | null; after: number | null; errors: { points?: string; reason?: string } } {
  const errors: { points?: string; reason?: string } = {};
  const n = parseMoney(d.points);
  if (n === null || n <= 0) errors.points = "Nhập số điểm lớn hơn 0";
  else if (n > ADJUST_MAX) errors.points = "Số quá lớn, kiểm tra lại";
  else if (!d.give && n > balance) errors.points = `Khách chỉ có ${formatCount(balance)} điểm`;
  if (d.reason.trim() === "") errors.reason = "Nhập lý do, VD: tặng khách quen";
  const valid = n !== null && n > 0 && n <= ADJUST_MAX;
  const after = valid ? balance + (d.give ? n : -n) : null;
  const ok = errors.points === undefined && errors.reason === undefined && n !== null;
  return { points: ok ? (d.give ? n : -n) : null, after: after !== null && after < 0 ? null : after, errors };
}
