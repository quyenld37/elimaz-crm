// Số liệu báo cáo giả cho dev:gia, trả đúng đường và hình dạng của máy chủ thật (/api/v1/reports/sales/*,
// /api/v1/reports/inventory/stock*). Doanh thu, Trạng thái và Kênh bán tính từ chính các đơn của fakeDon.ts, nên số ở ô
// bằng số đơn mở ra. Các báo cáo khác tất định: cùng tham số ra cùng số. Dòng Tổng luôn bằng tổng các dòng. Tên nhân
// viên, sản phẩm đều bịa (repo công khai).
//
// Để thử trạng thái: khoảng ngày kết thúc trước 2026 → không có số; bắt đầu đúng 01/01/2020 → lỗi; Doanh thu dài hơn 90
// ngày → máy chủ tính nền (devGia.ts trả kết quả sau vài giây).
import type {
  InventoryStock,
  InventoryStockRow,
  InventoryStockTotals,
  OrderSourceFunnel,
  OrderSourceFunnelRow,
  OrderStatusCell,
  OrderStatusCells,
  OrderStatusMatrix,
  OrderStatusMatrixRow,
  ProductCover,
  SalesReportFilters,
  SalesRevenueReport,
  SalesRevenueRow,
  TopSellerRow,
  TopSellerSums,
  TopSellersReport,
} from "../src/api/index.ts";
import {
  DATE_BASES,
  LOST_COLS,
  NO_SOURCE,
  NO_STAFF,
  ORDER_CHANNEL_TEXT,
  STATUS_COLS,
  type StatusCol,
} from "../src/shared/orderReport.ts";
import type { FakeResult } from "./fakeApi.ts";
import { soDaLuuGia, soKeToanGia } from "./fakeSoKeToan.ts";
import {
  CATEGORIES,
  fold,
  inPeriod,
  PAGES,
  reportFacts,
  reportGoods,
  SOURCE_ROWS,
  WAREHOUSE,
  type ReportFact,
} from "./fakeDon.ts";

const LONG_DAYS = 90;
const PAGE = 100;
const VARIANTS = 3000;

type Query = Readonly<Record<string, string>>;

/** Số "ngẫu nhiên" tất định trong [0, n). */
function seeded(key: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) % n;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Các ngày của khoảng, mới nhất trước. */
function daysOf(q: Query): string[] {
  const from = Date.parse(q.from ?? "");
  const to = Date.parse(q.to ?? "");
  if (Number.isNaN(from) || Number.isNaN(to) || str(q.to) < "2026-01-01") return [];
  const out: string[] = [];
  for (let t = to; t >= from && out.length < 400; t -= 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

function add<T extends object>(rows: readonly T[], zero: T): T {
  const out = new Map<string, unknown>(Object.entries(zero));
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) {
      const sum = out.get(k);
      if (typeof v === "number" && typeof sum === "number") out.set(k, sum + v);
    }
  }
  return Object.fromEntries(out) as T;
}

const cell = (orders: number, amount: number): OrderStatusCell => ({ orders, amount });
/** Số đơn và tiền của một nhóm đơn giả. */
const cellOf = (facts: readonly ReportFact[]) =>
  cell(
    facts.length,
    facts.reduce((n, x) => n + x.amount, 0),
  );

/** Đơn của kỳ, theo mốc ngày và kho đang lọc. */
function factsOf(q: Query): ReportFact[] {
  const basis = DATE_BASES.find((b) => b === q.basis) ?? "created";
  return reportFacts().filter(
    (x) =>
      inPeriod(x, basis, q.from ?? "", q.to ?? "") && (str(q.warehouseIds) === "" || x.warehouseId === q.warehouseIds),
  );
}

const NOT_PLACED: readonly StatusCol[] = [
  "transfer",
  "failed",
  "cancel_customer",
  "cancel_system",
  "cancel_carrier",
  "returning",
  "return_confirm",
  "returned",
];

const periodOf = (q: Query) => ({ from: str(q.from), to: str(q.to) });

/** Đơn thành công theo ngày giao, Đơn đặt theo ngày tạo, tính từ chính các đơn giả. */
function revenue(q: Query): SalesRevenueReport {
  const gross = (list: readonly ReportFact[]) => list.reduce((n, x) => n + x.amount + x.discount, 0);
  const done = factsOf({ ...q, basis: "delivered" }).filter((x) => x.col === "delivered");
  const placed = factsOf({ ...q, basis: "created" }).filter((x) => !NOT_PLACED.includes(x.col));
  const byDay = daysOf(q).map((key): SalesRevenueRow => {
    const own = done.filter((x) => x.days.delivered === key);
    const delivered = gross(own);
    const cut = own.reduce((n, x) => n + x.discount, 0);
    // Tiêu điểm (plan tích điểm, việc 6): vài ngày một phần tiền giảm là do tiêu điểm, tách khỏi Chiết khấu.
    const points = seeded(`diem${key}`, 3) === 0 ? Math.floor(cut / 2 / 100) * 100 : 0;
    const discount = cut - points;
    const net = delivered - discount - points;
    const cost = Math.round(delivered * 0.52);
    const returnFee = own.length > 0 && seeded(`phi${key}`, 5) === 0 ? 20_000 : 0;
    return {
      key,
      placed: placed.filter((x) => x.days.created === key).reduce((n, x) => n + x.amount, 0),
      delivered,
      discount,
      ...{ points },
      revenue: net,
      returnFee,
      cost,
      profit: net - cost + returnFee,
      missingCost: own.length > 0 && seeded(`mc${key}`, 6) === 0 ? 1 : 0,
    };
  });
  const zero: SalesRevenueRow = {
    key: "",
    placed: 0,
    delivered: 0,
    discount: 0,
    ...{ points: 0 },
    revenue: 0,
    returnFee: 0,
    cost: 0,
    profit: 0,
    missingCost: 0,
  };
  let rows = byDay;
  if ((q.groupBy ?? q.rowBy) === "month") {
    const months = [...new Set(byDay.map((r) => r.key.slice(0, 7)))];
    rows = months.map((m) => ({
      ...add(
        byDay.filter((r) => r.key.startsWith(m)),
        zero,
      ),
      key: m,
    }));
  }
  // Như máy chủ: chỉ trả ngày có số.
  const own = rows.filter((r) => r.placed !== 0 || r.delivered !== 0);
  return { status: "ready", period: periodOf(q), rows: own, total: { ...add(own, zero), key: "total" } };
}

const dayText = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Khóa và tên dòng của một đơn theo tab. */
function statusKey(x: ReportFact, q: Query): [string, string] {
  if (q.rowBy === "warehouse") return [x.warehouseId, WAREHOUSE.name];
  if (q.rowBy === "staff") return x.careBy === "" ? [NO_STAFF, "Chưa gán"] : [x.careBy, x.careName];
  if (q.rowBy === "channel") return x.sourceId === "" ? [NO_SOURCE, "Không rõ nguồn"] : [x.sourceId, x.sourceName];
  const basis = DATE_BASES.find((b) => b === q.basis) ?? "created";
  const day = x.days[basis];
  return (q.groupBy ?? q.rowBy) === "month"
    ? [day.slice(0, 7), `${day.slice(5, 7)}/${day.slice(0, 4)}`]
    : [day, dayText(day)];
}

function statusRow(key: string, label: string, facts: readonly ReportFact[]): OrderStatusMatrixRow {
  const cells = Object.fromEntries(
    STATUS_COLS.map((c) => [c, cellOf(facts.filter((x) => x.col === c))]),
  ) as OrderStatusCells;
  return { key, label, cells };
}

function status(q: Query): OrderStatusMatrix {
  const facts = factsOf(q);
  const groups = new Map<string, { label: string; facts: ReportFact[] }>();
  for (const x of facts) {
    const [key, label] = statusKey(x, q);
    const g = groups.get(key) ?? { label, facts: [] };
    g.facts.push(x);
    groups.set(key, g);
  }
  const rows = [...groups].map(([key, g]) => statusRow(key, g.label, g.facts));
  rows.sort((a, b) =>
    q.rowBy === "staff" || q.rowBy === "channel" ? a.label.localeCompare(b.label, "vi") : b.key.localeCompare(a.key),
  );
  return { ...periodOf(q), rows, total: statusRow("total", "Tổng", facts) };
}

function sourceRow(channel: string, label: string, facts: readonly ReportFact[]): OrderSourceFunnelRow {
  const lost = facts.filter((x) => LOST_COLS.includes(x.col));
  const delivered = facts.filter((x) => x.col === "delivered");
  // Vài đơn đã giao có khách trả cả đơn, kho đã nhận.
  const returned = delivered.reduce(
    (n, x) => n + (seeded(`tra${x.days.created}${String(x.amount)}`, 12) === 0 ? x.amount : 0),
    0,
  );
  return {
    channel,
    label,
    created: cellOf(facts),
    lost: cellOf(lost),
    net: cellOf(facts.filter((x) => !LOST_COLS.includes(x.col))),
    delivered: cellOf(delivered),
    createdReturns: returned,
    deliveredReturns: returned,
  };
}

function sources(q: Query): OrderSourceFunnel {
  const facts = factsOf(q).filter(
    (x) =>
      (str(q.channel) === "" || x.channel === q.channel) &&
      (str(q.sourceId) === "" || x.sourceId === q.sourceId) &&
      (str(q.pageId) === "" || x.pageId === q.pageId),
  );
  const channels = [...new Set(facts.map((x) => x.channel))].sort();
  const rows = channels.flatMap((channel) => {
    const own = facts.filter((x) => x.channel === channel);
    // Không rõ nguồn đứng cuối.
    const ids = [...new Set(own.map((x) => x.sourceId))].sort((a, b) =>
      b === "" ? -1 : a === "" ? 1 : a < b ? -1 : 1,
    );
    return [
      sourceRow(channel, ORDER_CHANNEL_TEXT[channel] ?? channel, own),
      ...ids.map((sourceId): OrderSourceFunnelRow => {
        const mine = own.filter((x) => x.sourceId === sourceId);
        return {
          ...sourceRow(channel, mine[0]?.sourceName ?? "", mine),
          sourceId: sourceId === "" ? NO_SOURCE : sourceId,
        };
      }),
    ];
  });
  return { ...periodOf(q), rows, total: sourceRow("", "Tổng", facts) };
}

const GOODS = [
  "Sơ mi dài tay linen nữ cổ đức phối túi ngực dáng suông",
  "Sơ mi dài tay thô boi nữ",
  "Sơ mi dài tay tơ gấm nữ",
  "Quần ống rộng cạp cao",
  "Chân váy xếp ly dáng dài",
  "Đầm suông cổ tròn",
];
const LONG_PRODUCT =
  "Chân váy xếp ly dáng dài qua gối phối đai da bản to, vải tuyết mưa dày dặn không nhăn, hợp đi làm và dự tiệc cuối năm";

const COLORS = ["Xanh", "Be", "Đỏ", "Trắng", "Đen", "Hồng"];
const SIZES = ["S", "M", "L", "XL"];

function variant(i: number) {
  const product = Math.floor(i / (COLORS.length * SIZES.length));
  const color = COLORS[Math.floor(i / SIZES.length) % COLORS.length] ?? "";
  const size = SIZES[i % SIZES.length] ?? "";
  const code = `EA27.${String(product).padStart(3, "0")}`;
  // Mẫu đầu tên rất dài, để thử dòng tên ở bảng Tồn kho.
  const goods = product === 0 ? LONG_PRODUCT : `${GOODS[product % GOODS.length] ?? ""} ${String(product + 1)}`;
  return { code, sku: `${code}-${color}-${size}`, name: goods, color, size };
}

/** Một dòng hàng của báo cáo Bán chạy trước khi tính số. */
interface Item {
  productId: string;
  categoryId: string;
  sku: string;
  productName: string;
  color: string;
  size: string;
  price: number;
  available: number;
  thumbnail?: string;
}

const coverOf = (id: string, url: string): ProductCover => ({
  imageId: id,
  status: "ready",
  variants: [{ format: "jpeg", width: 320, url }],
});

/** Hàng của đơn giả (tìm được ở ô Sản phẩm) rồi thêm 7 mẫu quần, váy, đầm cho đủ nhiều trang. */
function sellerItems(): Item[] {
  const goods: readonly Item[] = reportGoods();
  const names = [LONG_PRODUCT, "Quần ống rộng cạp cao", "Quần âu nữ ống đứng", "Chân váy bút chì"];
  const dresses = ["Đầm suông cổ tròn", "Đầm xòe tay lỡ", "Đầm sơ mi thắt eo"];
  const extra = [...names, ...dresses].flatMap((productName, p) =>
    COLORS.slice(0, 3).flatMap((color) =>
      SIZES.slice(0, 2).map((size): Item => {
        const code = `EH26.${String(p).padStart(3, "0")}`;
        const sku = `${code}-${color}-${size}`;
        return {
          productId: `0195f3b2-0025-7000-8000-${String(p).padStart(12, "0")}`,
          categoryId: CATEGORIES[p < names.length ? 2 : 3]?.id ?? "",
          sku,
          productName,
          color,
          size,
          price: 299_000 + seeded(`pr${code}`, 6) * 30_000,
          available: seeded(`oh${sku}`, 50),
        };
      }),
    ),
  );
  return [...goods, ...extra];
}

const productCode = (sku: string) => sku.split("-")[0] ?? "";

function sellers(q: Query): TopSellersReport {
  const none = daysOf(q).length === 0 || (str(q.warehouseIds) !== "" && q.warehouseIds !== WAREHOUSE.id);
  const category = str(q.categoryIds);
  const categories = CATEGORIES.filter((c) => c.id === category || c.parentId === category).map((c) => c.id);
  const needle = str(q.q);
  // Kỳ dài gấp mấy lần 7 ngày thì bán gấp bấy nhiêu.
  const weeks = daysOf(q).length / 7;
  const items = (none ? [] : sellerItems()).filter(
    (v) => (category === "" || categories.includes(v.categoryId)) && (needle === "" || v.sku.startsWith(needle)),
  );
  const all = items.map((v): TopSellerRow => {
    // Hai ca khó: mẫu đầu bán nhiều nhất mà hết hàng; một mẫu trả nhiều hơn bán (số âm).
    const best = v.sku === "EA27.044-XANH-S";
    const back = v.sku === "EA27.043-BE-S";
    const sold = back ? 1 : Math.ceil(((best ? 60 : 0) + 1 + seeded(`sq${v.sku}`, 30)) * weeks);
    const returned = back ? 4 : Math.min(sold, Math.floor(seeded(`rt${v.sku}`, 3) * weeks));
    const discount = back ? 0 : Math.floor(seeded(`sc${v.sku}`, 10) * weeks) * 10_000;
    const revenue = (sold - returned) * v.price - discount;
    return {
      productId: v.productId,
      variantId: v.sku,
      name: v.productName,
      color: v.color,
      size: v.size,
      sku: v.sku,
      ...(v.thumbnail === undefined ? {} : { cover: coverOf(v.sku, v.thumbnail) }),
      sums: {
        onHand: best ? 0 : v.available,
        sold,
        returned,
        soldAmount: sold * v.price,
        returnedAmount: returned * v.price,
        discount,
        revenue,
        profit: Math.round(revenue * 0.45),
        missingCost: seeded(`ms${v.sku}`, 12) === 0 ? 1 : 0,
      },
    };
  });
  const zero: TopSellerSums = {
    onHand: 0,
    sold: 0,
    returned: 0,
    soldAmount: 0,
    returnedAmount: 0,
    discount: 0,
    revenue: 0,
    profit: 0,
    missingCost: 0,
  };
  const sumOf = (list: readonly TopSellerRow[]) =>
    add(
      list.map((r) => r.sums),
      zero,
    );
  let rows: TopSellerRow[] = all;
  if (q.level === "product") {
    rows = [...new Set(all.map((r) => productCode(r.sku)))].map((code) => {
      const own = all.filter((r) => productCode(r.sku) === code);
      const first = own[0];
      return {
        productId: first?.productId ?? "",
        sku: code,
        name: first?.name ?? "",
        ...(first?.cover === undefined ? {} : { cover: first.cover }),
        sums: sumOf(own),
      };
    });
  }
  const sort = q.sort === "discount" || q.sort === "revenue" || q.sort === "profit" ? q.sort : "quantity";
  const value = ({ sums }: TopSellerRow) => (sort === "quantity" ? sums.sold - sums.returned : (sums[sort] ?? 0));
  const sign = q.dir === "asc" ? 1 : -1;
  rows = [...rows].sort((a, b) => sign * (value(a) - value(b)) || a.sku.localeCompare(b.sku));
  const from = Number(q.offset ?? "0");
  const page = rows.slice(from, from + Number(q.limit ?? "20"));
  return { period: periodOf(q), rows: page, total: sumOf(all), count: rows.length };
}

/** Tồn hiện tại của mọi màu, size, theo SKU như máy chủ. Có cả mã đã hết sạch, như Nhanh. */
function stockRows(): { row: InventoryStockRow; barcode: string }[] {
  return Array.from({ length: VARIANTS }, (_, i): InventoryStockRow => {
    const v = variant(i);
    const soldOut = seeded(`so${v.sku}`, 12) === 0;
    const onHand = soldOut ? 0 : seeded(`on${v.sku}`, 60) - 3;
    const held = soldOut ? 0 : seeded(`hd${v.sku}`, 4);
    const inTransit = soldOut ? 0 : seeded(`tr${v.sku}`, 3);
    // Máy chủ trừ cả hàng Lỗi (không có cột trên màn); dữ liệu giả để Lỗi bằng 0.
    const available = onHand - held - inTransit;
    const price = 299_000 + seeded(`pr${v.code}`, 6) * 30_000;
    // Biến thể chưa có giá vốn: không có costValue, đếm vào missingCostRows.
    const cost = seeded(`ms${v.sku}`, 15) === 0 ? undefined : Math.round(price * 0.52);
    return {
      variantId: v.sku,
      productId: `0195f3b2-0026-7000-8000-${v.code.slice(-3).padStart(12, "0")}`,
      sku: v.sku,
      productName: v.name,
      color: v.color,
      size: v.size,
      warehouseId: WAREHOUSE.id,
      warehouseName: WAREHOUSE.name,
      onHand,
      held,
      inTransit,
      damaged: 0,
      available,
      // Có thể bán ≤ 0: không tính giá trị, như Nhanh.
      ...(available > 0 ? { saleValue: price * available } : {}),
      ...(available > 0 && cost !== undefined ? { costValue: cost * available } : {}),
    };
  })
    .sort((a, b) => (a.sku < b.sku ? -1 : 1))
    .map((row, i) => ({ row, barcode: `893${String(i + 1).padStart(9, "0")}7` }));
}

const STOCK_KEPT: Record<string, (r: InventoryStockRow) => boolean> = {
  all: () => true,
  on_hand: (r) => r.onHand !== 0,
  available: (r) => r.available !== 0,
};
/** Không gửi mức tồn: ẩn dòng mọi ngăn bằng 0. */
const notEmpty = (r: InventoryStockRow) => [r.onHand, r.held, r.inTransit, r.damaged].some((n) => n !== 0);

/** Dòng khớp bộ lọc; `warehouse` là kho đang lọc. */
function stockMatches(q: Query, warehouse: string): InventoryStockRow[] {
  const needle = fold(str(q.search).trim());
  const kept = STOCK_KEPT[str(q.stockLevel)] ?? notEmpty;
  if (warehouse !== "" && warehouse !== WAREHOUSE.id) return [];
  return stockRows()
    .filter(
      ({ row, barcode }) =>
        kept(row) &&
        (needle === "" ||
          fold([row.productName, row.color, row.size].join(" ")).includes(needle) ||
          fold(row.sku).startsWith(needle) ||
          barcode === needle),
    )
    .map((x) => x.row);
}

function stock(q: Query): InventoryStock {
  const all = stockMatches(q, str(q.warehouseId));
  const from = Number(q.cursor ?? "0");
  const to = from + Number(q.limit ?? String(PAGE));
  return {
    status: "ready",
    date: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10),
    source: "live",
    rows: all.slice(from, to),
    ...(to < all.length ? { nextCursor: String(to) } : {}),
  };
}

function stockTotals(q: Query): InventoryStockTotals {
  const all = stockMatches(q, str(q.warehouseIds));
  const sum = (of: (r: InventoryStockRow) => number | undefined) => all.reduce((n, r) => n + (of(r) ?? 0), 0);
  const missing = all.filter((r) => r.available > 0 && r.costValue === undefined).length;
  return {
    quantity: sum((r) => r.onHand),
    held: sum((r) => r.held),
    inTransit: sum((r) => r.inTransit),
    available: sum((r) => r.available),
    saleValue: sum((r) => r.saleValue),
    costValue: sum((r) => r.costValue),
    missingCost: missing,
    missingCostRows: missing,
    rowCount: all.length,
  };
}

const filters = (): SalesReportFilters => ({
  sources: SOURCE_ROWS.map(({ id, name }) => ({ id, name })),
  staff: [],
  pages: PAGES,
  carrierKeys: [],
});

export const REPORTS = {
  "sales/revenue": revenue,
  "sales/status-matrix": status,
  "sales/source-funnel": sources,
  "sales/top-sellers": sellers,
  "sales/filters": filters,
  "inventory/stock": stock,
  "inventory/stock/totals": stockTotals,
};
export type ReportPath = keyof typeof REPORTS;
const isReport = (k: string): k is ReportPath => Object.hasOwn(REPORTS, k);

/** Tham số của các lần chạy nền đã tạo. */
const runs = new Map<string, Query>();

function runBody(id: string, ready: boolean): FakeResult {
  const params = runs.get(id);
  if (params === undefined) return { status: 404, body: { error: "not_found", request_id: "qa-bc-404" } };
  const now = new Date().toISOString();
  return {
    status: ready ? 200 : 202,
    body: {
      id,
      family: "sales",
      report: "revenue",
      format: "json",
      params,
      status: ready ? "ready" : "queued",
      createdAt: now,
      ...(ready ? { finishedAt: now, result: revenue(params) } : {}),
    },
  };
}

/** undefined: đường này không phải của các màn báo cáo, để API giả chung trả lời. */
export function baoCaoGia(
  method: string,
  url: URL,
  body: Record<string, unknown>,
  /** Có quyền này không: ca thiếu quyền của dev:gia (?thu=bo-<khóa>). */
  can: (permission: string) => boolean = () => true,
): FakeResult | undefined {
  const path = url.pathname.slice("/api/v1/reports/".length);
  if (path === "sales/runs" && method === "POST" && body.report === "revenue") {
    const params = typeof body.params === "object" && body.params !== null ? body.params : {};
    const id = `0195f3b2-0099-7000-8000-${String(runs.size + 1).padStart(12, "0")}`;
    // Danh sách mã (warehouseIds) đổi thành chữ như trên địa chỉ; dữ liệu giả chỉ có một kho.
    runs.set(id, Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])));
    return runBody(id, false);
  }
  const run = /^sales\/runs\/([^/]+)$/u.exec(path)?.[1];
  if (run !== undefined && runs.has(run)) return runBody(run, true);
  const saved = soDaLuuGia(method, path, body);
  if (saved !== undefined) return saved;
  if (method === "GET" && path === "sales/ledger") {
    const q = url.searchParams;
    return {
      status: 200,
      body: soKeToanGia({
        from: q.get("from") ?? "",
        to: q.get("to") ?? "",
        channels: q.getAll("channel"),
        vatRate: q.get("vatRate") ?? undefined,
        pitRate: q.get("pitRate") ?? undefined,
      }),
    };
  }
  if (method !== "GET" || !isReport(path)) return undefined;
  const query = Object.fromEntries(url.searchParams);
  if (query.from === "2020-01-01") return { status: 500, body: { error: "internal", request_id: "qa-bc-500" } };
  if (path === "sales/revenue" && daysOf(query).length > LONG_DAYS) {
    return { status: 200, body: { status: "run_in_background", reason: "timeout" } };
  }
  if (path === "sales/source-funnel") {
    // Như máy chủ: lọc theo phần không có quyền thì 403; dòng của phần không có quyền thì không trả.
    const [bySource, byChannel] = [can("report.source.read"), can("report.channel.read")];
    if ((!bySource && (!byChannel || str(query.sourceId) !== "")) || (!byChannel && str(query.channel) !== "")) {
      return { status: 403, body: { error: "forbidden", request_id: "qa-bc-403" } };
    }
    const d = sources(query);
    const rows = d.rows.filter((r) => (r.sourceId === undefined ? byChannel : bySource));
    return { status: 200, body: { ...d, rows } };
  }
  return { status: 200, body: REPORTS[path](query) };
}
