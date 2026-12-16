// "Đủ bán … ngày" (Task 700, 701; mockup ux-1612 Báo cáo bán chạy, ý từ Nhanh): còn ÷ tốc độ bán (đã bán ÷ số ngày của
// kỳ). Dùng chung cho cột Đủ bán của Báo cáo bán chạy và khối "Sắp hết, đang bán chạy" của Tổng quan.
import type { Tone } from "../../ui";

/** Dưới mức này (ngày) là đỏ; dưới COVER_WARN là vàng. */
export const COVER_DANGER = 3;
export const COVER_WARN = 10;

/** Số ngày đủ bán; còn ≤ 0 → 0; chưa bán cái nào → Infinity (không tính được tốc độ). */
export function coverDays(available: number, sold: number, days: number): number {
  if (available <= 0) return 0;
  if (sold <= 0 || days <= 0) return Infinity;
  return (available * days) / sold;
}

export function coverTone(d: number): Tone {
  if (d < COVER_DANGER) return "danger";
  if (d < COVER_WARN) return "attention";
  return "success";
}

/** Chữ của ô Đủ bán: "hết hàng", "dưới 1 ngày", "6 ngày"; chưa bán → "—". */
export function coverText(available: number, d: number): string {
  if (available <= 0) return "hết hàng";
  if (!Number.isFinite(d)) return "—";
  if (d < 1) return "dưới 1 ngày";
  return `${String(Math.floor(d))} ngày`;
}
