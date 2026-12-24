// Phép tính và luật ẩn hiện của màn Báo cáo. Màn chỉ hiện số máy chủ trả; phép chia nằm ở đây.
import { CATALOG, type ReportGroup } from "./catalog";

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
