// Kiểm kho: chia dòng theo chênh lệch, chữ trạng thái.
import type { StocktakeStatus } from "../../api";
import type { Hue } from "../../shared/khung";
import { formatUnits } from "./documentRules";

export type DiffTab = "all" | "matched" | "over" | "under" | "off";

export const TABS: readonly { id: DiffTab; param: string; label: string }[] = [
  { id: "all", param: "", label: "Tất cả" },
  { id: "matched", param: "khop", label: "Khớp" },
  { id: "over", param: "thua", label: "Thừa" },
  { id: "under", param: "thieu", label: "Thiếu" },
  { id: "off", param: "lech", label: "Thừa thiếu" },
];

/** `over`, `under`: số cái, cả hai dương. */
export function diffTabs<T extends { counted: number; delta: number }>(lines: readonly T[]) {
  const tabs: Record<DiffTab, T[]> = {
    all: [...lines],
    matched: lines.filter((l) => l.delta === 0),
    over: lines.filter((l) => l.delta > 0),
    under: lines.filter((l) => l.delta < 0),
    off: lines.filter((l) => l.delta !== 0),
  };
  const sum = (xs: readonly T[], of: (l: T) => number) => xs.reduce((n, l) => n + of(l), 0);
  return {
    tabs,
    counted: sum(lines, (l) => l.counted),
    over: sum(tabs.over, (l) => l.delta),
    under: sum(tabs.under, (l) => -l.delta),
  };
}

export const STOCKTAKE_STATUS: Readonly<Record<StocktakeStatus, { text: string; hue: Hue }>> = {
  open: { text: "Đang kiểm", hue: "amber" },
  applied: { text: "Đã bù trừ", hue: "green" },
  cancelled: { text: "Đã hủy", hue: "gray" },
};

export const signed = (n: number) => (n > 0 ? `+${formatUnits(n)}` : formatUnits(n));
