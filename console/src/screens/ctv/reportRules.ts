// Luật tính của Báo cáo CTV (plan docs/plan/ctv.md việc 7): ngày trống trên biểu đồ, xếp dòng, dòng tổng. Số từng CTV là
// của máy chủ, ở đây chỉ cộng cột.
import type { AffiliateDayRow, AffiliateReportRow } from "../../api";
import { addDays } from "../../shared/khung";

/** Cột số bấm xếp được. */
export const NUMBER_FIELDS = [
  "clicks",
  "orders",
  "returningOrders",
  "cancelledOrders",
  "deliveredAmount",
  "estimated",
  "pending",
  "approved",
  "paid",
] as const;
export type NumberField = (typeof NUMBER_FIELDS)[number];
export type SortField = "name" | "rate" | NumberField;
export interface Sort {
  by: SortField;
  dir: "asc" | "desc";
}
export type Totals = Record<NumberField, number>;

/** Số đơn trên mỗi lượt bấm; chưa có lượt bấm nào thì không có tỷ lệ. */
export const orderRate = (r: Pick<Totals, "clicks" | "orders">): number | null =>
  r.clicks === 0 ? null : r.orders / r.clicks;

const PERCENT = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
export const orderRateText = (r: Pick<Totals, "clicks" | "orders">) => {
  const v = orderRate(r);
  return v === null ? "—" : PERCENT.format(v);
};

export function totalsOf(rows: readonly AffiliateReportRow[]): Totals {
  const sum = (f: NumberField) => rows.reduce((n, r) => n + r[f], 0);
  return {
    clicks: sum("clicks"),
    orders: sum("orders"),
    returningOrders: sum("returningOrders"),
    cancelledOrders: sum("cancelledOrders"),
    deliveredAmount: sum("deliveredAmount"),
    estimated: sum("estimated"),
    pending: sum("pending"),
    approved: sum("approved"),
    paid: sum("paid"),
  };
}

/** Xếp theo một cột; bằng nhau thì theo tên. Chưa có tỷ lệ luôn đứng cuối, dù xếp chiều nào. */
export function sortRows(rows: readonly AffiliateReportRow[], sort: Sort): AffiliateReportRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  const byName = (a: AffiliateReportRow, b: AffiliateReportRow) =>
    a.fullName.localeCompare(b.fullName, "vi") || a.code.localeCompare(b.code);
  return [...rows].sort((a, b) => {
    if (sort.by === "name") return sign * byName(a, b);
    if (sort.by !== "rate") return sign * (a[sort.by] - b[sort.by]) || byName(a, b);
    const [x, y] = [orderRate(a), orderRate(b)];
    if (x === null || y === null) return Number(x === null) - Number(y === null) || byName(a, b);
    return sign * (x - y) || byName(a, b);
  });
}

/** Bấm một cột: cột mới thì số lớn trước (tên thì A trước), bấm lại thì đảo chiều. */
export function nextSort(now: Sort, by: SortField): Sort {
  if (now.by !== by) return { by, dir: by === "name" ? "asc" : "desc" };
  return { by, dir: now.dir === "asc" ? "desc" : "asc" };
}

/** Đủ mọi ngày của kỳ, cũ trước; ngày không có dòng nào là 0. */
export function fillDays(rows: readonly AffiliateDayRow[], from: string, to: string) {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: { day: string; orders: number; clicks: number }[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const r = byDay.get(day);
    out.push({ day, orders: r?.orders ?? 0, clicks: r?.clicks ?? 0 });
  }
  return out;
}
