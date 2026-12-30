// Luật tính của Tổng quan (plan docs/plan/tong-quan.md việc 1, 2). Không phụ thuộc React để test được.
import { addDays, daysBetween } from "../period";
import type { InventoryStockTotals } from "../../../api";
import type { SalesOverview, SalesOverviewChannelRow } from "../../../api";

export type BlockKey = "channels" | "chart" | "orders" | "latest" | "top" | "stock";

/** Quyền của API mà mỗi khối gọi; thứ tự ở đây là thứ tự khối trả về. */
const BLOCK_PERMISSION: readonly (readonly [BlockKey, string])[] = [
  ["channels", "report.revenue.read"],
  ["chart", "report.revenue.read"],
  ["orders", "order.read"],
  ["latest", "order.read"],
  ["top", "report.best_sellers.read"],
  ["stock", "report.inventory.read"],
];

/** Khối không có trong danh sách thì không render, nên cũng không gửi request. */
export function visibleBlocks(can: (permission: string) => boolean): BlockKey[] {
  return BLOCK_PERMISSION.filter(([, p]) => can(p)).map(([key]) => key);
}

/** % so kỳ trước; kỳ trước bằng 0 hoặc lỗ thì không có (chia cho số âm ra mũi tên ngược nghĩa). */
export function changePct(now: number, prev: number): number | null {
  return prev <= 0 ? null : ((now - prev) / prev) * 100;
}

/** Tỷ trọng %; tổng bằng 0 thì không có. */
export function share(part: number, total: number): number | null {
  return total === 0 ? null : (part / total) * 100;
}

/** %DT = lợi nhuận chia doanh thu; chưa có giá vốn hoặc doanh thu bằng 0 thì không có. */
export function profitPct(t: { revenue: number; profit?: number | null }): number | null {
  return t.profit === undefined || t.profit === null ? null : share(t.profit, t.revenue);
}

/** Giá trị trung bình một đơn, làm tròn đến đồng; 0 đơn thì không có. */
export function averageOrder(revenue: number, orders: number): number | null {
  return orders === 0 ? null : Math.round(revenue / orders);
}

/** Giá trị tồn theo giá vốn. Chưa mã nào có giá vốn thì `value` null (không ghi 0đ); `missing` là số mã còn thiếu. */
export function costState(s: Pick<InventoryStockTotals, "costValue" | "missingCost">): {
  value: number | null;
  missing: number;
} {
  const { costValue, missingCost: missing = 0 } = s;
  const none = costValue === undefined || (costValue === 0 && missing > 0);
  return { value: none ? null : costValue, missing };
}

const ONE_DECIMAL = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** 12.54 → "12,5". */
export function oneDecimal(n: number): string {
  return ONE_DECIMAL.format(n);
}

/** % so kỳ trước, không dấu (mũi tên đã nói tăng hay giảm); quá 999% thì con số không còn ý nghĩa để so. */
export function changeText(pct: number): string {
  const n = Math.abs(pct);
  const whole = Math.round(n);
  if (whole > 999) return ">999%";
  return whole >= 100 ? `${String(whole)}%` : `${oneDecimal(n)}%`;
}

/** Tỷ trọng tròn số; có phần nhưng chưa tới 1% thì "<1%". */
export function shareText(pct: number | null): string {
  if (pct === null) return "—";
  return pct > 0 && pct < 1 ? "<1%" : `${String(Math.round(pct))}%`;
}

/**
 * "store": kênh Cửa hàng, hóa đơn bán tại quầy (docs/plan/kenh-ban.md, việc A8). Hợp đồng API chưa có kênh này (việc
 * A9); máy chủ chưa trả dòng nào thì bảng và biểu đồ không hiện.
 */
export type Channel = SalesOverviewChannelRow["channel"] | "store";
/** Kênh chỉ hiện khi có số: chưa rõ kênh, và Cửa hàng tới khi máy chủ có. */
export const QUIET_CHANNELS: readonly Channel[] = ["store", "unknown"];

/** Tên kênh trên màn và thứ tự bày, chung cho bảng và biểu đồ. */
export const CHANNEL_TEXT: Readonly<Record<Channel, string>> = {
  manual: "Admin",
  facebook: "Facebook",
  web: "Website",
  store: "Cửa hàng",
  unknown: "Chưa rõ kênh",
};
/** Màu theo kênh, không theo thứ hạng; chung cho bảng và biểu đồ. Màu chính (chart-1) để dành cho cột hôm nay. */
export const CHANNEL_COLOR: Readonly<Record<Channel, string>> = {
  manual: "var(--chart-2)",
  facebook: "var(--chart-3)",
  web: "var(--chart-4)",
  store: "var(--chart-5)",
  unknown: "var(--chart-6)",
};
export const CHANNEL_ORDER: readonly Channel[] = ["manual", "facebook", "web", "store", "unknown"];

export interface DayValue {
  revenue: number;
  orders: number;
}
export interface Day {
  date: string;
  channels: Record<Channel, DayValue>;
}

/** Mỗi ngày của kỳ một dòng, đủ mọi kênh; ngày không có đơn là 0. */
export function fillDays(rows: SalesOverview["days"], from: string, to: string): Day[] {
  const zero = (): DayValue => ({ revenue: 0, orders: 0 });
  const days: Day[] = Array.from({ length: daysBetween(from, to) }, (_, i) => ({
    date: addDays(from, i),
    channels: { manual: zero(), facebook: zero(), web: zero(), store: zero(), unknown: zero() },
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const r of rows) {
    const value = byDate.get(r.date)?.channels[r.channel];
    if (value === undefined) continue;
    value.revenue += r.revenue;
    value.orders += r.orders;
  }
  return days;
}

export function dayTotal(d: Day): DayValue {
  return Object.values(d.channels).reduce(
    (sum, v) => ({ revenue: sum.revenue + v.revenue, orders: sum.orders + v.orders }),
    { revenue: 0, orders: 0 },
  );
}

/** Số trên trục tiền: 1.200.000.000 → "1,2 tỷ", 500.000.000 → "500 tr". Dấu cách không ngắt để nhãn không gãy dòng. */
export function shortMoney(n: number): string {
  if (n >= 1_000_000_000) return `${oneDecimal(n / 1_000_000_000)}\u00a0tỷ`;
  if (n >= 1_000_000) return `${oneDecimal(n / 1_000_000)}\u00a0tr`;
  return n >= 1_000 ? `${oneDecimal(n / 1_000)}\u00a0N` : oneDecimal(n);
}
