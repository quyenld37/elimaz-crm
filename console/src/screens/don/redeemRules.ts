// Luật ô Tiêu điểm của form đơn (docs/plan/tich-diem.md, việc 5).
import { ApiError } from "../../app/errors";
import { earnPoints, maxRedeemPoints, type LoyaltySettings } from "../../shared/loyalty";
import { formatCount, parseMoney } from "../../shared/khung";

/** Điểm của một đơn; máy chủ không gửi trường nào thì coi như 0. */
export function orderPoints(
  order: { pointsRedeemed?: number; pointsDiscount?: number; pointsEarned?: number } | undefined,
) {
  return {
    redeemed: order?.pointsRedeemed ?? 0,
    discount: order?.pointsDiscount ?? 0,
    earned: order?.pointsEarned ?? 0,
  };
}

export interface Redeem {
  /** Số điểm tiêu hợp lệ; 0 khi ô trống hoặc đang sai. */
  points: number;
  /** Tiền giảm của số điểm đó. */
  discount: number;
  /** Tối đa tiêu được cho đơn này; 0: chưa đủ điều kiện. */
  max: number;
  error: string | null;
}

/**
 * `base`: tiền hàng sau chiết khấu và mã giảm giá. `balance`: điểm khách đang có. `had`: điểm đơn này đã tiêu từ
 * lần lưu trước (đã trừ khỏi `balance`).
 */
export function readRedeem(text: string, base: number, balance: number, had: number, s: LoyaltySettings): Redeem {
  const own = balance + had;
  const max = maxRedeemPoints(base, own, s);
  const none = { points: 0, discount: 0, max };
  if (text.trim() === "") return { ...none, error: null };
  const n = parseMoney(text);
  if (n === null || n < 0) return { ...none, error: "Nhập số điểm, ví dụ 200" };
  if (n === 0) return { ...none, error: null };
  if (n > own) return { ...none, error: `Khách chỉ có ${formatCount(own)} điểm` };
  if (n < s.minRedeem) return { ...none, error: `Tiêu ít nhất ${formatCount(s.minRedeem)} điểm` };
  if (n > max) {
    return {
      ...none,
      error:
        max === 0
          ? `Đơn này chưa tiêu điểm được, tiền giảm không quá ${formatCount(s.maxRedeemPct)}% tiền hàng`
          : `Đơn này tiêu tối đa ${formatCount(max)} điểm (${formatCount(s.maxRedeemPct)}% tiền hàng)`,
    };
  }
  return { points: n, discount: n * s.redeemValue, max, error: null };
}

/** Điểm đơn này được cộng khi giao thành công (ước tính, máy chủ tính lại lúc giao). */
export function earnEstimate(
  goodsNet: number,
  o: { redeemed: number; discounted: boolean; multiplierPct: number },
  s: LoyaltySettings,
): number {
  if (!s.enabled) return 0;
  if (s.skipRedeemed && o.redeemed > 0) return 0;
  if (s.skipDiscounted && o.discounted) return 0;
  return earnPoints(goodsNet, s.earnUnit, o.multiplierPct);
}

/** Câu của lỗi máy chủ về điểm lúc lưu đơn; null: lỗi khác. */
export function redeemErrorText(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const n = (k: string) => {
    const v = err.details[k];
    return typeof v === "number" ? formatCount(v) : "…";
  };
  switch (err.code) {
    case "points_insufficient":
      return `Điểm của khách vừa đổi, còn ${n("balance")} điểm. Sửa số điểm tiêu rồi lưu lại`;
    case "points_over_limit":
      // maxPoints 0: chương trình vừa tắt, hoặc trần của đơn thấp hơn mức tiêu tối thiểu.
      return err.details.maxPoints === 0
        ? "Đơn này không tiêu điểm được. Xóa số điểm tiêu rồi lưu lại"
        : `Đơn này tiêu tối đa ${n("maxPoints")} điểm. Sửa số điểm tiêu rồi lưu lại`;
    case "points_below_min":
      return "Số điểm tiêu thấp hơn mức tối thiểu. Sửa số điểm tiêu rồi lưu lại";
    case "points_disabled":
      return "Chương trình tích điểm vừa tắt. Xóa số điểm tiêu rồi lưu lại";
    default:
      return null;
  }
}
