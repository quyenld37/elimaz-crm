// Phép tính và luật ẩn hiện của màn Báo cáo. Màn chỉ hiện số máy chủ trả; phép chia nằm ở đây.
import { CATALOG, type ReportGroup } from "./catalog";
import type { RevenueRow } from "./pendingApi";
import { addDays } from "./period";

/** a chia b; mẫu số 0 thì không có tỷ lệ (màn ghi "—"). */
export function ratio(a: number, b: number): number | null {
  return b === 0 ? null : a / b;
}

/** Trung bình mỗi ngày, làm tròn đồng (0,5 lên). */
export function averagePerDay(total: number, days: number): number {
  return days <= 0 ? 0 : Math.round(total / days);
}

/** Cột lộ giá vốn. Lợi nhuận đi cùng: còn nó thì vẫn suy ra được giá vốn. */
const COST_COLUMNS = new Set(["cost", "profit", "costValue"]);

export function visibleColumns<T extends { id: string }>(
  cols: readonly T[],
  can: (permission: string) => boolean,
): T[] {
  return can("catalog.cost.read") ? [...cols] : cols.filter((c) => !COST_COLUMNS.has(c.id));
}

/** Báo cáo làm được mà thiếu quyền thì ẩn hẳn; báo cáo khóa vẫn hiện. */
export function visibleReports(can: (permission: string) => boolean): ReportGroup[] {
  return CATALOG.map((g) => ({
    title: g.title,
    items: g.items.filter((i) => i.permission === undefined || can(i.permission)),
  })).filter((g) => g.items.length > 0);
}

export type MoneyField = "placed" | "delivered" | "returnFee" | "discount" | "revenue" | "cost" | "profit";

/** Dòng "Tỷ lệ / Tổng" của báo cáo Doanh thu: mọi cột chia cho Đơn thành công. */
export function shareOfTotal(total: RevenueRow): Record<MoneyField, number | null> {
  const of = (f: MoneyField) => {
    const v = total[f];
    return v === undefined ? null : ratio(v, total.delivered);
  };
  return {
    placed: of("placed"),
    delivered: of("delivered"),
    returnFee: of("returnFee"),
    discount: of("discount"),
    revenue: of("revenue"),
    cost: of("cost"),
    profit: of("profit"),
  };
}

/** Khóa mọi ngày (hay tháng) của kỳ, mới nhất trước. */
export function periodKeys(from: string, to: string, group: "day" | "month"): string[] {
  const keys = new Set<string>();
  for (let d = to; d >= from; d = addDays(d, -1)) keys.add(group === "month" ? d.slice(0, 7) : d);
  return [...keys];
}

/** Đủ mỗi ngày (hay tháng) của kỳ một dòng, mới nhất trước; ngày máy chủ không trả số là 0. */
export function fillRevenue(
  rows: readonly RevenueRow[],
  from: string,
  to: string,
  group: "day" | "month",
): RevenueRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return periodKeys(from, to, group).map(
    (key) =>
      byKey.get(key) ?? {
        key,
        placed: 0,
        delivered: 0,
        returnFee: 0,
        discount: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        missingCost: 0,
      },
  );
}
