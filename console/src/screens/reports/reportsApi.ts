// Gọi API của các báo cáo và đổi tham số màn sang tham số của máy chủ. Mỗi hook trả ReportState, đưa thẳng vào ReportBody.
import {
  getInventoryStock,
  getInventoryStockTotals,
  getOrderSourceFunnel,
  getOrderStatusMatrix,
  getSalesReportFilters,
  getSalesRevenue,
  listTopSellers,
  type InventoryStock,
  type InventoryStockTotals,
  type OrderSourceFunnel,
  type OrderStatusMatrix,
  type SalesRevenueReport,
  type SalesRevenueRow,
  type TopSellersReport,
} from "../../api";
import { unwrap } from "../../app/errors";
import type { DateBasis } from "../../shared/orderReport";
import { inventoryRunApi, parseStock } from "./inventoryData";
import { useReport, type ReportState } from "./useReport";

/** Bộ lọc chung; warehouseId "" là mọi kho. */
interface Common {
  from: string;
  to: string;
  warehouseId: string;
}

/** Tham số danh sách: "" thì không gửi. */
const listOf = <K extends string>(key: K, value: string): Partial<Record<K, string[]>> => {
  const out: Partial<Record<K, string[]>> = {};
  if (value !== "") out[key] = [value];
  return out;
};
const common = (q: Common) => ({ from: q.from, to: q.to, ...listOf("warehouseIds", q.warehouseId) });

type Ready<T> = T & { status: "ready" };

/** Báo cáo máy chủ luôn tính tại chỗ (không có lần chạy nền), nên `report` và `parse` không bao giờ được dùng. */
function useDirectReport<T extends object, Q extends Record<string, unknown>>(
  query: Q,
  load: (query: Q) => Promise<T>,
  enabled: boolean,
): ReportState<Ready<T>> {
  return useReport<Ready<T>>({
    report: "orders",
    params: query,
    enabled,
    load: async () => ({ ...(await load(query)), status: "ready" }),
    parse: () => null,
  });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);

function isRevenueRow(v: unknown): v is SalesRevenueRow {
  return (
    isRecord(v) &&
    typeof v.key === "string" &&
    [v.placed, v.delivered, v.discount, v.points, v.revenue, v.returnFee].every(isInt) &&
    [v.cost, v.profit, v.missingCost].every((x) => x === undefined || isInt(x))
  );
}

/** Kết quả lần chạy nền của Doanh thu → báo cáo; sai dạng → null. */
export function parseRevenue(v: unknown): SalesRevenueReport | null {
  if (!isRecord(v) || v.status !== "ready" || !isRecord(v.period)) return null;
  const { from, to } = v.period;
  if (typeof from !== "string" || typeof to !== "string") return null;
  if (!Array.isArray(v.rows) || !v.rows.every(isRevenueRow) || !isRevenueRow(v.total)) return null;
  return { status: "ready", period: { from, to }, rows: v.rows, total: v.total };
}

export function useRevenueReport(q: Common & { groupBy: "day" | "month" }, enabled: boolean) {
  const query = { ...common(q), groupBy: q.groupBy };
  return useReport<SalesRevenueReport>({
    report: "revenue",
    params: query,
    enabled,
    load: () => unwrap(getSalesRevenue({ query })),
    parse: parseRevenue,
  });
}

export type StatusRowBy = "day" | "month" | "warehouse" | "staff" | "channel";

export function useStatusReport(q: Common & { basis: DateBasis; rowBy: StatusRowBy }, enabled: boolean) {
  return useDirectReport(
    { ...common(q), basis: q.basis, rowBy: q.rowBy },
    (query): Promise<OrderStatusMatrix> => unwrap(getOrderStatusMatrix({ query })),
    enabled,
  );
}

export function useSourceReport(
  q: Common & { basis: DateBasis; channel: string; pageId: string; sourceId: string },
  enabled: boolean,
) {
  return useDirectReport(
    {
      ...common(q),
      basis: q.basis,
      ...listOf("channel", q.channel),
      ...listOf("pageId", q.pageId),
      ...listOf("sourceId", q.sourceId),
    },
    (query): Promise<OrderSourceFunnel> => unwrap(getOrderSourceFunnel({ query })),
    enabled,
  );
}

/** Fanpage và nguồn đơn cho ô lọc, trong phạm vi người xem. */
export const loadReportFilters = () => unwrap(getSalesReportFilters());

export interface SellersQuery extends Common {
  /** Gộp theo sản phẩm cha. */
  parent: boolean;
  categoryId: string;
  q: string;
  sort: "sold" | "discount" | "revenue" | "profit";
  dir: "asc" | "desc";
  limit: number;
  offset: number;
}

export function useSellersReport(q: SellersQuery, enabled: boolean) {
  return useDirectReport(
    {
      ...common(q),
      level: q.parent ? ("product" as const) : ("sku" as const),
      ...listOf("categoryIds", q.categoryId),
      ...(q.q === "" ? {} : { q: q.q }),
      sort: q.sort === "sold" ? ("quantity" as const) : q.sort,
      dir: q.dir,
      limit: q.limit,
      offset: q.offset,
    },
    (query): Promise<TopSellersReport> => unwrap(listTopSellers({ query })),
    enabled,
  );
}

export interface StockQuery {
  warehouseId: string;
  stockLevel: "all" | "on_hand" | "available";
  search: string;
  limit: number;
  /** nextCursor của trang trước; "" là trang đầu. */
  cursor: string;
}

export interface StockReportData {
  status: "ready";
  page: InventoryStock;
  /** Tổng mọi trang. */
  totals: InventoryStockTotals;
}

/** Một trang tồn kèm tổng mọi trang; đổi trang thì không tính lại tổng. */
export function useStockReport(q: StockQuery, enabled: boolean): ReportState<StockReportData> {
  const filter = { stockLevel: q.stockLevel, ...(q.search === "" ? {} : { search: q.search }) };
  const query = {
    ...filter,
    ...(q.warehouseId === "" ? {} : { warehouseId: q.warehouseId }),
    limit: q.limit,
    ...(q.cursor === "" ? {} : { cursor: q.cursor }),
  };
  const page = useReport<InventoryStock>({
    report: "stock",
    params: query,
    enabled,
    runApi: inventoryRunApi,
    load: () => unwrap(getInventoryStock({ query })),
    parse: parseStock,
  });
  const totals = useDirectReport(
    { ...filter, ...listOf("warehouseIds", q.warehouseId) },
    (t): Promise<InventoryStockTotals> => unwrap(getInventoryStockTotals({ query: t })),
    enabled,
  );
  const reload = () => {
    page.reload();
    totals.reload();
  };
  // Trang đã có mà tổng chưa có thì theo trạng thái của tổng (đang tải hay lỗi).
  const state = page.phase === "ready" ? totals : page;
  return {
    phase: state.phase,
    message: state.message,
    updatedAt: page.updatedAt,
    runId: page.runId,
    retryRun: page.retryRun,
    reload,
    data: page.data === null || totals.data === null ? null : { status: "ready", page: page.data, totals: totals.data },
  };
}
