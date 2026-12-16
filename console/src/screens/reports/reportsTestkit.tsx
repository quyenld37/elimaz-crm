// API giả (fetch) cho test vitest của màn Báo cáo (Task 239, M6-16). Chỉ test nhập tệp này. Số của kịch bản chín đơn
// (docs/m6/tieu-chi.md, mockup tong-quan.html trạng thái A): 8 đơn lên, 7 chưa hủy, doanh số 1.910.000, TB 272.857.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import type {
  BirthdayGift,
  CustomerListItem,
  Grant,
  Me,
  ReportRun,
  SalesBestSellerRow,
  SalesDashboardHourRow,
  SalesDashboardReport,
  SalesOrdersDrilldownItem,
  Todo,
  Warehouse,
} from "../../api";
import { onRealtimeChanged } from "../../app/queryClient";
import { NOT_FOUND, ORDER_PAGE, bodyOf, page, renderScreens, reply, type Write } from "../../app/screenTestkit";
import { screens } from "./route";

export { ORDER_PAGE };

export const amounts = (orders: number, goodsAmount: number, shippingFeeCharged = 0) => ({
  orders,
  goodsAmount,
  shippingFeeCharged,
});

export const DASH: SalesDashboardReport = {
  status: "ready",
  period: { from: "2026-11-27", to: "2026-11-27" },
  generatedAt: "2026-11-27T07:32:05Z",
  placed: amounts(8, 2160000, 150000),
  active: amounts(7, 1910000, 150000),
  cancelled: amounts(1, 250000),
  delivered: amounts(2, 750000, 60000),
  returned: amounts(1, 250000, 30000),
  avgGoodsAmount: 272857,
  profit: { grossProfit: 490000, linesWithCost: 3, linesMissingCost: 1 },
  customerReturns: { items: 1, refundAmount: 150000 },
  pending: { confirm: 1, ship: 1, cancelRequested: 1 },
  byChannel: [
    { channel: "facebook", placed: amounts(6, 1550000, 120000), active: amounts(5, 1300000, 120000) },
    { channel: "web", placed: amounts(1, 360000, 30000), active: amounts(1, 360000, 30000) },
    { channel: "manual", placed: amounts(1, 250000), active: amounts(1, 250000) },
  ],
  byDay: [],
};

const hex = (n: number) => n.toString(16).padStart(12, "0");

/** 24 giờ VN: doanh số theo giờ của `vals` (giờ không nêu = 0); mỗi giờ có doanh số thì có 1 đơn. */
export const hoursOf = (vals: Record<number, number>): SalesDashboardHourRow[] =>
  Array.from({ length: 24 }, (_, hour) => ({
    hour,
    active: amounts(vals[hour] === undefined ? 0 : 1, vals[hour] ?? 0),
  }));

/** Hôm nay (tới 14h) so với hôm qua, đúng hình mockup man-chinh.html; tổng hôm nay 1.910.000. */
export const DASH_HOURS: SalesDashboardReport = {
  ...DASH,
  byHour: hoursOf({ 8: 100000, 9: 300000, 10: 600000, 11: 410000, 14: 500000 }),
  previous: {
    period: { from: "2026-11-26", to: "2026-11-26" },
    placed: amounts(10, 1900000),
    active: amounts(9, 1618000),
    cancelled: amounts(1, 282000),
    delivered: amounts(3, 900000),
    returned: amounts(0, 0),
    avgGoodsAmount: 179777,
    byHour: hoursOf({ 9: 200000, 12: 400000, 17: 700000, 20: 318000 }),
  },
};

export const WH_ID = "0195f3b2-0000-7000-8000-00000000e001";
export const WAREHOUSES: Warehouse[] = [
  { id: "0195f3b2-0000-7000-8000-00000000e000", code: "OLD", name: "Kho cũ", status: "closed" },
  { id: WH_ID, code: "HN", name: "Kho Hà Nội", status: "active" },
];
const pid = (n: number) => `0195f3b2-0000-7000-8000-${hex(0xe100 + n)}`;
export const LONG_PRODUCT =
  "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa, chất liệu lụa Hàn mềm mát";
const cover = (n: number): SalesBestSellerRow["cover"] => ({
  imageId: `img-${String(n)}`,
  status: "ready",
  variants: [{ width: 480, format: "jpeg", url: `https://img.example.test/p${String(n)}.jpg` }],
});
/** Mẫu bán chạy hôm nay (mockup man-chinh.html): đầm 4 cái còn 46, áo sơ mi 2 cái còn 2 (sắp hết), mẫu thứ ba mất ảnh. */
export const BEST_TODAY: SalesBestSellerRow[] = [
  {
    productId: pid(1),
    name: LONG_PRODUCT,
    quantity: 4,
    orders: 3,
    goodsAmount: 1520000,
    returnedQuantity: 0,
    cover: cover(1),
    available: 46,
  },
  {
    productId: pid(2),
    name: "Áo sơ mi lụa cổ đức tay dài",
    quantity: 2,
    orders: 2,
    goodsAmount: 578000,
    returnedQuantity: 0,
    cover: cover(2),
    available: 2,
  },
  {
    productId: pid(3),
    name: "Quần ống rộng",
    quantity: 1,
    orders: 1,
    goodsAmount: 250000,
    returnedQuantity: 0,
    cover: { imageId: "x", status: "lost" },
    available: -3,
  },
];
export const TODO: Todo = {
  items: [
    { kind: "callbacks", count: 5, overdue: 2 },
    { kind: "unread_conversations", count: 12 },
    { kind: "stuck_shipments", count: 0 },
    { kind: "awaiting_shipment", count: 3 },
    { kind: "low_stock", count: 7 },
  ],
};

export const EMPTY_DASH: SalesDashboardReport = {
  ...DASH,
  placed: amounts(0, 0),
  active: amounts(0, 0),
  cancelled: amounts(0, 0),
  delivered: amounts(0, 0),
  returned: amounts(0, 0),
  avgGoodsAmount: null,
  profit: { grossProfit: 0, linesWithCost: 0, linesMissingCost: 0 },
  customerReturns: { items: 0, refundAmount: 0 },
  pending: { confirm: 0, ship: 0, cancelRequested: 0 },
  byChannel: [],
};

export const LONG_NAME =
  "Trần Nguyễn Hoàng Bảo Bình — trưởng ca live tối thứ Bảy và Chủ nhật, phụ trách đơn đặt trước của khách Hà Nội và các tỉnh";

export const orderId = (n: number) => `0195f3b2-0000-7000-8000-${hex(0xd000 + n)}`;

export function orderRow(n: number, p: Partial<SalesOrdersDrilldownItem> = {}): SalesOrdersDrilldownItem {
  return {
    orderId: orderId(n),
    code: `DH000480${String(n)}`,
    customerCode: `KH001204${String(n)}`,
    placedAt: "2026-11-27T06:58:00Z",
    statusLabel: "new",
    channel: "facebook",
    careByName: "Nguyễn Thị An",
    goodsAmount: 450000,
    shippingFeeCharged: 30000,
    ...p,
  };
}

export const OWNER: Grant[] = [
  { permission: "report.sales.read", scope: { type: "all", id: "" } },
  { permission: "report.export", scope: { type: "all", id: "" } },
];
/** Task 700: thêm quyền đọc đơn, quà sinh nhật, khách (ô Việc cần làm ghép, khối Khách đáng chú ý). */
export const FULL_OWNER: Grant[] = [
  ...OWNER,
  ...["order.read", "promotion.read", "customer.read", "inventory.read"].map((permission) => ({
    permission,
    scope: { type: "all" as const, id: "" },
  })),
];
/** Chủ shop có thêm quyền đọc kho (để tính "Còn bán được" ở kho). */
export const INVENTORY_OWNER: Grant[] = [...OWNER, { permission: "inventory.read", scope: { type: "all", id: "" } }];
export const ONE_PAGE: Grant[] = [{ permission: "report.sales.read", scope: { type: "page", id: "p1" } }];

/** Một bước trả lời của GET tổng quan; retryAfter (giây) đặt header Retry-After. */
export interface Step {
  status: number;
  body: unknown;
  retryAfter?: string;
}

/** GET tổng quan trả "chạy nền" (hết chỗ hay quá hạn giờ). */
export const BACKGROUND: Step = { status: 200, body: { status: "run_in_background", reason: "timeout" } };

/** Năm lần liền 503 retry_later (Retry-After 60 giây: không tự thử lại trong lúc test). */
export const busySteps = (): Step[] =>
  Array.from({ length: 5 }, () => ({
    status: 503,
    body: { error: "retry_later", request_id: "r" },
    retryAfter: "60",
  }));

/** QueryClient của test (không tự thử lại) và vỏ bọc cho renderHook. */
export const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
export const clientWrapper =
  (qc: QueryClient) =>
  ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

/** Báo hiệu "lần chạy nền id vừa xong" như máy chủ gửi (chủ đề report.run_finished). */
export const finishRun = (qc: QueryClient, id: string) => {
  act(() => {
    onRealtimeChanged(qc, { topic: "report.run_finished", entity: { type: "report_run", id } });
  });
};

/** Chờ máy chủ giả nhận lần chạy nền đầu (run-1), đặt nó thành `patch` rồi báo hiệu xong như máy chủ. */
export async function settleRun(f: ReportsFake, qc: QueryClient, patch: Partial<ReportRun>) {
  await waitFor(() => {
    if (f.runs.size !== 1) throw new Error("chưa có lần chạy nền");
  });
  f.runs.set("run-1", makeRun("run-1", patch));
  finishRun(qc, "run-1");
}

export interface ReportsFake {
  writes: Write[];
  /** Số yêu cầu ghi tới đây còn bị mất mạng (không có câu trả lời); mỗi lần mất giảm một. */
  failPosts: number;
  replies: { status: number; body: unknown }[];
  hold: Promise<void> | null;
  grants: Grant[];
  /** Mọi GET báo cáo đã nhận: "đường?truy vấn". */
  gets: string[];
  /** Câu trả lời xếp sẵn của GET tổng quan (lấy lần lượt); hết thì trả dashboard. */
  steps: Step[];
  dashboard: unknown;
  /** Mọi đơn của danh sách chi tiết theo metric (mặc định rỗng). */
  drill: Record<string, SalesOrdersDrilldownItem[]>;
  /** Có thì trang có con trỏ này trả status busy (trang sau của danh sách chi tiết bận). */
  drillBusyCursor?: string;
  runs: Map<string, ReportRun>;
  /** Có thì trả đường tải của getSalesReportRunFile. */
  fileUrl: string;
  /** Câu trả lời của GET /api/v1/todo (HV12); `null` = lỗi 500. */
  todo: Todo | null;
  /** Số lần GET /api/v1/todo đã nhận. */
  todoCalls: number;
  warehouses: Warehouse[];
  /** Bán chạy hôm nay (mức mẫu); `null` = lỗi 500. */
  best: SalesBestSellerRow[] | null;
  /** Task 700: số đơn nhãn Mới của countOrders; mục tiêu doanh số ngày (Cài đặt đơn); quà sinh nhật chờ nhắn; khách
   * "Lâu không mua" chi nhiều nhất. */
  /** `null` = countOrders lỗi 500. */
  newOrders: number | null;
  target: number;
  birthdays: BirthdayGift[];
  /** `null` = lỗi 500. */
  lapsed: CustomerListItem[] | null;
}

export function fakeReports(p: Partial<ReportsFake> = {}): ReportsFake {
  return {
    writes: [],
    replies: [],
    hold: null,
    grants: OWNER,
    failPosts: 0,
    gets: [],
    steps: [],
    dashboard: DASH,
    drill: {
      pending_confirm: [orderRow(4, { statusLabel: "new", customerCode: "KH0012044", goodsAmount: 360000 })],
    },
    runs: new Map(),
    fileUrl: "https://files.example.test/reports/run-1.xlsx",
    todo: TODO,
    todoCalls: 0,
    warehouses: WAREHOUSES,
    best: BEST_TODAY,
    newOrders: 0,
    target: 0,
    birthdays: [],
    lapsed: [],
    ...p,
  };
}

export function makeRun(id: string, p: Partial<ReportRun> = {}): ReportRun {
  return {
    id,
    family: "sales",
    report: "dashboard",
    format: "json",
    status: "queued",
    params: { from: "2026-11-27", to: "2026-11-27" },
    truncated: false,
    createdAt: "2026-11-27T07:00:00Z",
    expiresAt: "2026-12-04T07:00:00Z",
    requestedByName: "Nguyễn Thị Lan",
    ...p,
  };
}

const RUN_PATH = /^\/api\/v1\/reports\/sales\/runs\/([^/]+)(\/file)?$/;

export function readRoute(f: ReportsFake, path: string, q: URLSearchParams): Response {
  if (path === "/api/v1/me") return reply({ userId: "me", email: "a@elimaz.vn", grants: f.grants } satisfies Me);
  if (path === "/api/v1/todo") {
    f.todoCalls++;
    return f.todo === null ? reply({ error: "internal", request_id: "t" }, 500) : reply(f.todo);
  }
  if (path === "/api/v1/inventory/warehouses") return reply(f.warehouses);
  if (path === "/api/v1/orders/counts") {
    f.gets.push(path);
    if (f.newOrders === null) return reply({ error: "internal", request_id: "o" }, 500);
    return reply({ labels: [{ label: "new", count: f.newOrders }], groups: [], total: f.newOrders });
  }
  if (path === "/api/v1/order-settings") {
    return reply({
      draftTtlMinutes: 1440,
      duplicateWindowMinutes: 1440,
      discountApprovalThresholdBp: 1000,
      returnWarningDays: 7,
      dailyRevenueTarget: f.target,
      version: 1,
    });
  }
  if (path === "/api/v1/birthday-gifts/todo") {
    f.gets.push(`${path}?${q.toString()}`);
    return reply({ items: f.birthdays });
  }
  if (path === "/api/v1/customers") {
    f.gets.push(`${path}?${q.toString()}`);
    return f.lapsed === null ? reply({ error: "internal", request_id: "c" }, 500) : reply({ items: f.lapsed });
  }
  if (path === "/api/v1/reports/sales/best-sellers") {
    f.gets.push(`${path}?${q.toString()}`);
    if (f.best === null) return reply({ error: "internal", request_id: "b" }, 500);
    const limit = Number(q.get("limit") ?? "50");
    const withStock = q.get("warehouseId") !== null;
    const rows = f.best.slice(0, limit).map((r) => (withStock ? r : { ...r, available: undefined }));
    return reply({
      status: "ready",
      period: { from: q.get("from"), to: q.get("to") },
      level: "product",
      basis: "placed",
      rows,
      totalRows: f.best.length,
    });
  }
  if (path.startsWith("/api/v1/reports/")) f.gets.push(`${path}?${q.toString()}`);
  if (path === "/api/v1/reports/sales/dashboard") {
    const step = f.steps.shift();
    if (step === undefined) return reply(f.dashboard);
    const headers = new Headers();
    if (step.retryAfter !== undefined) headers.set("Retry-After", step.retryAfter);
    return Response.json(step.body, { status: step.status, headers });
  }
  if (path === "/api/v1/reports/sales/orders/drilldown") {
    const all = f.drill[q.get("metric") ?? ""] ?? [];
    if (f.drillBusyCursor !== undefined && q.get("cursor") === f.drillBusyCursor) return reply({ status: "busy" });
    return reply({ status: "ready", total: all.length, ...page(all, q) });
  }
  const m = RUN_PATH.exec(path);
  if (m !== null) {
    const run = f.runs.get(m[1] ?? "");
    if (run === undefined) return reply(NOT_FOUND, 404);
    return m[2] === undefined ? reply(run) : reply({ url: f.fileUrl, expiresAt: "2026-11-28T07:00:00Z" });
  }
  return reply(NOT_FOUND, 404);
}

/** POST …/runs: tạo lần chạy xếp hàng với số thứ tự (run-1, run-2…) và ghi vào f.runs. */
export function writeRoute(f: ReportsFake, path: string, body: Record<string, unknown>): Response {
  if (path !== "/api/v1/reports/sales/runs") return reply(NOT_FOUND, 404);
  const id = `run-${String(f.runs.size + 1)}`;
  const params = typeof body.params === "object" && body.params !== null ? { ...body.params } : {};
  const run = makeRun(id, {
    format: body.format === "xlsx" ? "xlsx" : "json",
    params,
  });
  f.runs.set(id, run);
  return reply(run, 202);
}

/**
 * Thay fetch bằng API giả: đọc theo `read`; ghi (ghi lại kèm Idempotency-Key) theo câu trả lời xếp sẵn hoặc `write`.
 * Dùng chung cho test của Tổng quan và của báo cáo tồn (inventoryTestkit).
 */
export function stubApi<F extends Pick<ReportsFake, "writes" | "failPosts" | "hold" | "replies">>(
  f: F,
  read: (f: F, path: string, q: URLSearchParams) => Response,
  write: (f: F, path: string, body: Record<string, unknown>) => Response,
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      if (req.method === "GET") return read(f, url.pathname, url.searchParams);
      const body = await bodyOf(req);
      f.writes.push({ method: req.method, path: url.pathname, key: req.headers.get("Idempotency-Key"), body });
      if (f.failPosts > 0) {
        f.failPosts--;
        throw new TypeError("network");
      }
      if (f.hold !== null) await f.hold;
      const queued = f.replies.shift();
      return queued === undefined ? write(f, url.pathname, body) : reply(queued.body, queued.status);
    }),
  );
}

/** Giả ngày 27/11/2026 14:32 giờ Việt Nam cho cả tệp test (chỉ giả ngày; waitFor vẫn chạy bằng đồng hồ thật). */
export function installFakeNow() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T07:32:05Z"));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}

/** Thay fetch bằng API giả của Tổng quan (đọc: readRoute; ghi: trả lần chạy mới). */
export function stubReports(f: ReportsFake): ReportsFake {
  stubApi(f, readRoute, writeRoute);
  return f;
}

/** Dựng màn Tổng quan ở đường path với API giả f. */
export function renderDashboard(f: ReportsFake, path = "/bao-cao/tong-quan") {
  stubReports(f);
  return renderScreens(screens, path, ORDER_PAGE);
}
