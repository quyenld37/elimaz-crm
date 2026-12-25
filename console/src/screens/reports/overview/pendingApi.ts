// Phần Tổng quan cần mà API chưa có: lợi nhuận theo kênh (TQ-4) và sản phẩm bán chạy (BC-3). Có rồi thì dùng kiểu của
// client sinh và xóa tệp này. Dữ liệu giả ở qa/fakeTongQuan.ts.
import type { SalesOverview as ApiOverview, SalesOverviewChannelRow, SalesOverviewTrio } from "../../../api";
import { client } from "../../../api/client.gen";
import { unwrap } from "../../../app/errors";

export type Trio = SalesOverviewTrio & {
  /** Doanh thu trừ giá vốn. Không có khóa: máy chủ chưa trả hoặc thiếu quyền giá vốn. null: chưa món nào có giá vốn. */
  profit?: number | null;
  /** Số dòng hàng chưa có giá vốn, chưa trừ vào lợi nhuận. Đi cùng khóa profit. */
  missingCost?: number;
};
export type ChannelRow = Omit<SalesOverviewChannelRow, "now" | "previous"> & { now: Trio; previous: Trio };
export type SalesOverview = Omit<ApiOverview, "total" | "channels"> & {
  total: { now: Trio; previous: Trio };
  channels: ChannelRow[];
};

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

export function getTopSellers(q: { from: string; to: string; limit: 10 | 30 | 50 }): Promise<TopSeller[]> {
  return unwrap(client.get<{ 200: TopSeller[] }>({ url: "/api/v1/gia/tong-quan/ban-chay", query: q }));
}
