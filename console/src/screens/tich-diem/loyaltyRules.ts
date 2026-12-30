// Luật của form Cài đặt tích điểm (docs/plan/tich-diem.md, việc 1): đọc ô gõ thành số, báo lỗi dưới ô, dòng ví dụ.
import { earnPoints, type LoyaltySettings } from "../../shared/loyalty";
import { formatCount, formatMoney, moneyInput, parseMoney } from "../../shared/khung";

export type NumberField = "earnUnit" | "redeemValue" | "minRedeem" | "maxRedeemPct";
export interface SettingsDraft {
  enabled: boolean;
  earnUnit: string;
  redeemValue: string;
  minRedeem: string;
  maxRedeemPct: string;
  skipDiscounted: boolean;
  skipRedeemed: boolean;
}

/** Giới hạn của máy chủ (TD-1). */
const BOUNDS: Readonly<Record<NumberField, readonly [number, number]>> = {
  earnUnit: [1000, 10_000_000],
  redeemValue: [1, 100_000],
  minRedeem: [1, 1_000_000],
  maxRedeemPct: [1, 100],
};

export function settingsDraft(s: LoyaltySettings): SettingsDraft {
  const { enabled, skipDiscounted, skipRedeemed } = s;
  const money = {
    earnUnit: moneyInput(s.earnUnit),
    redeemValue: moneyInput(s.redeemValue),
    minRedeem: moneyInput(s.minRedeem),
  };
  return { enabled, skipDiscounted, skipRedeemed, ...money, maxRedeemPct: String(s.maxRedeemPct) };
}

function fieldError(key: NumberField, n: number | null): string | undefined {
  const [min, max] = BOUNDS[key];
  if (n === null || n <= 0) return "Nhập số lớn hơn 0";
  if (key === "maxRedeemPct") return n > max ? "Nhập từ 1 đến 100" : undefined;
  if (n < min) return `Nhập từ ${formatCount(min)} trở lên`;
  if (n > max) return `Nhập không quá ${formatCount(max)}`;
  return undefined;
}

export type SettingsFields = Omit<LoyaltySettings, "version">;

/** `fields` null khi còn ô sai. */
export function readSettings(d: SettingsDraft): {
  fields: SettingsFields | null;
  errors: Partial<Record<NumberField, string>>;
} {
  const nums = {
    earnUnit: parseMoney(d.earnUnit),
    redeemValue: parseMoney(d.redeemValue),
    minRedeem: parseMoney(d.minRedeem),
    maxRedeemPct: parseMoney(d.maxRedeemPct),
  };
  const errors: Partial<Record<NumberField, string>> = {};
  for (const key of ["earnUnit", "redeemValue", "minRedeem", "maxRedeemPct"] as const) {
    const e = fieldError(key, nums[key]);
    if (e !== undefined) errors[key] = e;
  }
  if (Object.keys(errors).length > 0) return { fields: null, errors };
  return {
    fields: {
      enabled: d.enabled,
      earnUnit: nums.earnUnit ?? 0,
      redeemValue: nums.redeemValue ?? 0,
      minRedeem: nums.minRedeem ?? 0,
      maxRedeemPct: nums.maxRedeemPct ?? 0,
      skipDiscounted: d.skipDiscounted,
      skipRedeemed: d.skipRedeemed,
    },
    errors,
  };
}

/** Dòng ví dụ dưới form, tính theo số đang gõ: đơn 450.000đ, khách hạng Vàng (×2). */
export function exampleText(f: Pick<SettingsFields, "earnUnit" | "redeemValue">): string {
  const points = earnPoints(450_000, f.earnUnit, 200);
  return `Ví dụ: đơn 450.000đ, khách hạng Vàng (×2) được ${formatCount(points)} điểm, đáng ${formatMoney(points * f.redeemValue)}.`;
}
