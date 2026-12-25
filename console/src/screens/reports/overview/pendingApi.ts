// Số Tổng quan cần mà API chưa có hay chưa đủ (plan docs/plan/ky-thuat/tong-quan-man-hinh.md). Việc 5: thay bằng client
// sinh từ openapi.yaml rồi xóa tệp này. Dữ liệu giả trả ở qa/fakeTongQuan.ts.
import { client } from "../../../api/client.gen";
import { unwrap } from "../../../app/errors";

export interface Trio {
  revenue: number;
  orders: number;
  items: number;
  /** Doanh thu trừ giá vốn. Không có khóa: người xem thiếu quyền giá vốn. null: chưa món nào có giá vốn. */
  profit?: number | null;
  /** Số dòng hàng chưa có giá vốn, chưa trừ vào lợi nhuận. Đi cùng khóa profit. */
  missingCost?: number;
}
export interface ChannelRow {
  channel: "facebook" | "web" | "manual" | "unknown";
  now: Trio;
  previous: Trio;
}
export interface SalesOverview {
  from: string;
  to: string;
  total: { now: Trio; previous: Trio };
  channels: ChannelRow[];
  days: { date: string; channel: ChannelRow["channel"]; revenue: number; orders: number }[];
}
export type StatusGroup = "new" | "packing" | "shipping" | "cancelled_returned";
export interface TopSeller {
  productId: string;
  variantId: string;
  sku: string;
  name: string;
  color: string;
  size: string;
  sold: number;
  returned: number;
  revenue: number;
}
export interface StockTotals {
  quantity: number;
  saleValue: number;
  costValue?: number;
  missingCost: number;
}

const BASE = "/api/v1/gia/tong-quan";

export function getSalesOverview(q: { from: string; to: string; warehouseIds: string[] }): Promise<SalesOverview> {
  return unwrap(
    client.get<{ 200: SalesOverview }>({
      url: `${BASE}/doanh-thu`,
      query: { from: q.from, to: q.to, warehouseId: q.warehouseIds },
    }),
  );
}

export function getStatusGroupCounts(q: { from: string; to: string }): Promise<Record<StatusGroup, number>> {
  return unwrap(client.get<{ 200: Record<StatusGroup, number> }>({ url: `${BASE}/nhom-trang-thai`, query: q }));
}

export function getTopSellers(q: { from: string; to: string; limit: 10 | 30 | 50 }): Promise<TopSeller[]> {
  return unwrap(client.get<{ 200: TopSeller[] }>({ url: `${BASE}/ban-chay`, query: q }));
}

export function getStockTotals(): Promise<StockTotals> {
  return unwrap(client.get<{ 200: StockTotals }>({ url: `${BASE}/ton-kho` }));
}
