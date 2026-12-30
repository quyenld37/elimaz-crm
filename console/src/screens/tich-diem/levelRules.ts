// Luật của bảng Cấp độ khách hàng (docs/plan/tich-diem.md, việc 2).
import type { CustomerLevel } from "../../shared/loyalty";
import { formatCount, moneyInput, parseMoney } from "../../shared/khung";

export interface LevelDraft {
  name: string;
  minSpent: string;
  /** Hệ số gõ kiểu "1,5". */
  multiplier: string;
}
export type LevelField = keyof LevelDraft;
export const NAME_MAX = 40;

export const levelDraft = (l: CustomerLevel): LevelDraft => ({
  name: l.name,
  minSpent: moneyInput(l.minSpent),
  multiplier: (l.multiplierPct / 100).toLocaleString("vi-VN"),
});

/** "1,5" hay "1.5" → 150; sai dạng, quá hai số lẻ → null. */
export function parseMultiplier(s: string): number | null {
  const m = /^(\d{1,2})(?:[.,](\d{1,2}))?$/u.exec(s.trim());
  if (m === null) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/** Mức lớn nhất của một hạng: ngay dưới mức nhỏ nhất của hạng trên; hạng cao nhất không có. */
export function maxSpentOf(levels: readonly CustomerLevel[], l: CustomerLevel): number | null {
  const above = levels.find((x) => x.position === l.position + 1);
  return above === undefined ? null : above.minSpent - 1;
}

/** Bảng xếp từ hạng cao xuống thấp, như Nhanh. */
export const byRank = (levels: readonly CustomerLevel[]) => [...levels].sort((a, b) => b.position - a.position);

export interface LevelPatch {
  name?: string;
  minSpent?: number;
  multiplierPct?: number;
}

/** `patch` null khi còn ô sai; chỉ gồm ô người dùng đã đổi. */
export function readLevel(
  d: LevelDraft,
  l: CustomerLevel,
  levels: readonly CustomerLevel[],
): { patch: LevelPatch | null; errors: Partial<Record<LevelField, string>> } {
  const errors: Partial<Record<LevelField, string>> = {};
  const name = d.name.trim();
  if (name === "") errors.name = "Nhập tên cấp độ";
  const minSpent = l.position === 1 ? 0 : parseMoney(d.minSpent);
  const below = levels.find((x) => x.position === l.position - 1);
  const above = levels.find((x) => x.position === l.position + 1);
  if (minSpent === null) errors.minSpent = "Nhập số tiền, VD: 2.000.000";
  else if (below !== undefined && minSpent <= below.minSpent) {
    errors.minSpent = `Phải cao hơn hạng ${below.name} (${formatCount(below.minSpent)}đ)`;
  } else if (above !== undefined && minSpent >= above.minSpent) {
    errors.minSpent = `Phải thấp hơn hạng ${above.name} (${formatCount(above.minSpent)}đ)`;
  }
  const pct = parseMultiplier(d.multiplier);
  if (pct === null || pct < 100 || pct > 1000) errors.multiplier = "Nhập từ 1 đến 10, VD: 1,5";
  if (Object.keys(errors).length > 0 || minSpent === null || pct === null) return { patch: null, errors };
  return {
    patch: {
      ...(name === l.name ? {} : { name }),
      ...(minSpent === l.minSpent ? {} : { minSpent }),
      ...(pct === l.multiplierPct ? {} : { multiplierPct: pct }),
    },
    errors,
  };
}
