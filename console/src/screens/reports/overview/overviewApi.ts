// Gọi API thật cho các khối của Tổng quan.
import {
  countOrders,
  getInventoryStockTotals,
  getSalesOverview,
  listTopSellers,
  type OrderStatusGroup,
  type SalesOverview,
  type TopSellerRow,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { linkQuery } from "../../don/linkFilters";

export const loadSalesOverview = (q: { from: string; to: string; warehouseIds: string[] }): Promise<SalesOverview> =>
  unwrap(getSalesOverview({ query: q }));

export const loadStockTotals = () => unwrap(getInventoryStockTotals());

/** Bán nhiều nhất trước (SL bán trừ SL trả), cùng số với báo cáo Bán chạy; mã chỉ có hàng trả trong kỳ thì không tính là bán chạy. */
export async function loadTopSellers(q: { from: string; to: string; limit: number }): Promise<TopSellerRow[]> {
  const { rows } = await unwrap(listTopSellers({ query: q }));
  return rows.filter((r) => r.sums.sold > 0);
}

/** Số đơn theo nhóm trạng thái; cùng bộ lọc với link mở danh sách đơn nên hai số luôn bằng nhau. */
export async function loadStatusGroups(q: { from: string; to: string }): Promise<Record<OrderStatusGroup, number>> {
  const query = linkQuery({ createdFrom: q.from, createdTo: q.to, orderType: "ship" });
  const { statusGroups = [] } = await unwrap(countOrders({ query }));
  const of = (group: OrderStatusGroup) => statusGroups.find((g) => g.group === group)?.count ?? 0;
  return {
    new: of("new"),
    packing: of("packing"),
    shipping: of("shipping"),
    cancelled_returned: of("cancelled_returned"),
  };
}
