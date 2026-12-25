// Số liệu báo cáo mà máy chủ chưa có (plan docs/plan/ky-thuat/bao-cao-man-hinh.md). Dữ liệu giả: qa/fakeBaoCao.ts.
// Việc 7 nối API thật: thay bằng client sinh rồi xóa tệp này.
import type { ReportParams, ReportRun, RunInBackground } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import type { DateBasis, StatusCol } from "../../shared/orderReport";
import { useReport, type RunApi } from "./useReport";

export interface RevenueRow {
  /** "2026-12-25" hoặc "2026-12". */
  key: string;
  placed: number;
  delivered: number;
  returnFee: number;
  discount: number;
  revenue: number;
  cost?: number;
  profit?: number;
  missingCost?: number;
}
export interface RevenueReport {
  rows: RevenueRow[];
  total: RevenueRow;
}

export type StatusTab = "time" | "warehouse" | "staff" | "channel";
export interface Cell {
  orders: number;
  amount: number;
}
export type { DateBasis, StatusCol };
export interface StatusRow {
  key: string;
  label: string;
  cells: Record<StatusCol, Cell>;
}
export interface StatusReport {
  rows: StatusRow[];
  total: StatusRow;
}

export interface SourceRow {
  channel: string;
  /** Không có: dòng của cả kênh. Có: một nguồn trong kênh đó. */
  sourceId?: string;
  label: string;
  created: Cell;
  lost: Cell;
  net: Cell;
  delivered: Cell;
}
export interface SourceReport {
  rows: SourceRow[];
  total: SourceRow;
}

export interface SellerRow {
  key: string;
  name: string;
  /** Mã mẫu, để mở chi tiết; dòng Tổng không có. */
  productId?: string;
  sku?: string;
  thumbnail?: string;
  onHand?: number;
  sold: number;
  returned: number;
  soldAmount: number;
  returnedAmount: number;
  discount: number;
  revenue: number;
  profit?: number;
  missingCost?: number;
}
export interface SellersReport {
  /** Một trang, đã sắp xếp cả kỳ. */
  rows: SellerRow[];
  /** Tổng cả kỳ, mọi trang. */
  total: SellerRow;
  count: number;
}

export interface StockRow {
  variantId: string;
  /** Mã mẫu, để mở chi tiết; dòng Tổng không có. */
  productId?: string;
  sku: string;
  name: string;
  onHand: number;
  held: number;
  inTransit: number;
  available: number;
  /** Giá vốn × Có thể bán; không có khi chưa có giá vốn, hay khi Có thể bán ≤ 0 (như Nhanh). */
  costValue?: number;
  /** Số biến thể chưa có giá vốn (dòng Tổng). */
  missingCost?: number;
  /** Giá bán × Có thể bán; không có khi Có thể bán ≤ 0. */
  saleValue?: number;
}
export interface StockReport {
  /** Một trang, mặc định 100 dòng. */
  rows: StockRow[];
  /** Tổng của trang đang xem. */
  pageTotal: StockRow;
  /** Tổng mọi trang. */
  total: StockRow;
  count: number;
}

/** Tên báo cáo giả → dạng trả về và tham số (đều là chuỗi, "" được bỏ). */
export interface PendingReports {
  revenue: RevenueReport; // from, to, warehouseId, group = day | month
  status: StatusReport; // from, to, warehouseId, tab = StatusTab, basis = DateBasis, group = day | month (tab time)
  sources: SourceReport; // from, to, warehouseId, basis, channel, sourceId, pageId
  sellers: SellersReport; // from, to, warehouseId, parent = 1, categoryId, q, sort = sold | discount | revenue | profit, dir, page, size
  stock: StockReport; // warehouseId, stock = con-ton | con-ban, q, page, size
}

export type Ready<T> = T & { status: "ready" };

const BASE = "/api/v1/gia/bao-cao";

// Kết quả chạy nền là đối tượng tự do; dữ liệu giả nên chỉ kiểm trạng thái.
const isReady = <T>(v: unknown): v is Ready<T> =>
  typeof v === "object" && v !== null && "status" in v && v.status === "ready";

const runApi: RunApi = {
  create: (key, body) =>
    unwrap(
      client.post<{ 200: ReportRun }>({
        url: `${BASE}/runs`,
        body,
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      }),
    ),
  // Máy chủ thật báo "report.run_finished" qua kênh realtime; dữ liệu giả không có kênh đó nên tự hỏi lại cho tới
  // khi xong.
  get: async (id) => {
    for (;;) {
      const run = await unwrap(client.get<{ 200: ReportRun }>({ url: `${BASE}/runs/{id}`, path: { id } }));
      if (run.status !== "running" && run.status !== "queued") return run;
      await new Promise((done) => setTimeout(done, 1000));
    }
  },
};

export interface ReportPage {
  id: string;
  name: string;
}
/** Fanpage cho ô lọc của báo cáo Kênh bán. */
export const listReportPages = () => unwrap(client.get<{ 200: { items: ReportPage[] } }>({ url: `${BASE}/pages` }));

/** Số của một báo cáo, kèm trạng thái đang tải / lỗi / đang tính nền (useReport). Đưa thẳng vào ReportBody. */
export function usePendingReport<K extends keyof PendingReports>(
  kind: K,
  params: Record<string, string>,
  enabled = true,
) {
  type T = Ready<PendingReports[K]>;
  const query = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== ""));
  const runParams: ReportParams = { kind, ...query };
  return useReport<T>({
    report: "orders",
    params: runParams,
    enabled,
    runApi,
    load: () => unwrap(client.get<{ 200: T | RunInBackground }>({ url: `${BASE}/${kind}`, query })),
    parse: (v) => (isReady<PendingReports[K]>(v) ? v : null),
  });
}
