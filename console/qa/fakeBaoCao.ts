// Số liệu báo cáo giả cho dev:gia (đường /api/v1/gia/bao-cao/*, kiểu ở src/screens/reports/pendingApi.ts). Doanh thu,
// Trạng thái và Kênh bán tính từ chính các đơn của fakeDon.ts, nên số ở ô bằng số đơn mở ra. Các báo cáo khác tất định: cùng tham số ra
// cùng số. Dòng Tổng luôn bằng tổng các dòng. Tên nhân viên, sản phẩm đều bịa (repo công khai).
//
// Để thử trạng thái: khoảng ngày kết thúc trước 2026 → không có số; bắt đầu đúng 01/01/2020 → lỗi; dài hơn 90 ngày →
// máy chủ tính nền, vài giây sau mới xong.
import type {
  Cell,
  PendingReports,
  RevenueRow,
  SellerRow,
  SourceRow,
  StatusRow,
  StockRow,
} from "../src/screens/reports/pendingApi.ts";
import {
  DATE_BASES,
  LOST_COLS,
  NO_STAFF,
  ORDER_CHANNEL_TEXT,
  STATUS_COLS,
  type StatusCol,
} from "../src/shared/orderReport.ts";
import type { FakeResult } from "./fakeApi.ts";
import { CATEGORIES, fold, inPeriod, PAGES, reportFacts, reportGoods, WAREHOUSE, type ReportFact } from "./fakeDon.ts";

const LONG_DAYS = 90;
const RUN_MS = 3000;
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

const cell = (orders: number, amount: number): Cell => ({ orders, amount });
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
      inPeriod(x, basis, q.from ?? "", q.to ?? "") && (str(q.warehouseId) === "" || x.warehouseId === q.warehouseId),
  );
}

const NOT_PLACED: readonly StatusCol[] = [
  "transfer",
  "cancel_customer",
  "cancel_system",
  "cancel_carrier",
  "returning",
  "return_confirm",
  "returned",
];

/** Đơn thành công theo ngày giao, Đơn đặt theo ngày tạo, tính từ chính các đơn giả. */
function revenue(q: Query): PendingReports["revenue"] {
  const gross = (list: readonly ReportFact[]) => list.reduce((n, x) => n + x.amount + x.discount, 0);
  const done = factsOf({ ...q, basis: "delivered" }).filter((x) => x.col === "delivered");
  const placed = factsOf({ ...q, basis: "created" }).filter((x) => !NOT_PLACED.includes(x.col));
  const byDay = daysOf(q).map((key): RevenueRow => {
    const own = done.filter((x) => x.days.delivered === key);
    const delivered = gross(own);
    const discount = own.reduce((n, x) => n + x.discount, 0);
    const returnFee = own.length === 0 ? 0 : seeded(`rf${key}`, 5) * 15_000;
    const net = delivered - discount;
    const cost = Math.round(delivered * 0.52);
    return {
      key,
      placed: gross(placed.filter((x) => x.days.created === key)),
      delivered,
      returnFee,
      discount,
      revenue: net,
      cost,
      profit: net - cost + returnFee,
      missingCost: own.length > 0 && seeded(`mc${key}`, 6) === 0 ? 1 : 0,
    };
  });
  const zero: RevenueRow = {
    key: "",
    placed: 0,
    delivered: 0,
    returnFee: 0,
    discount: 0,
    revenue: 0,
    cost: 0,
    profit: 0,
    missingCost: 0,
  };
  let rows = byDay;
  if (q.group === "month") {
    const months = [...new Set(byDay.map((r) => r.key.slice(0, 7)))];
    rows = months.map((m) => ({
      ...add(
        byDay.filter((r) => r.key.startsWith(m)),
        zero,
      ),
      key: m,
    }));
  }
  return { rows, total: add(rows, zero) };
}

const dayText = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Khóa và tên dòng của một đơn theo tab. */
function statusKey(x: ReportFact, q: Query): [string, string] {
  if (q.tab === "warehouse") return [x.warehouseId, WAREHOUSE.name];
  if (q.tab === "staff") return x.careBy === "" ? [NO_STAFF, "Chưa gán"] : [x.careBy, x.careName];
  if (q.tab === "channel") return [x.sourceId, x.sourceName];
  const basis = DATE_BASES.find((b) => b === q.basis) ?? "created";
  const day = x.days[basis];
  return q.group === "month" ? [day.slice(0, 7), `${day.slice(5, 7)}/${day.slice(0, 4)}`] : [day, dayText(day)];
}

function statusRow(key: string, label: string, facts: readonly ReportFact[]): StatusRow {
  const cells = Object.fromEntries(STATUS_COLS.map((c) => [c, cellOf(facts.filter((x) => x.col === c))])) as Record<
    StatusCol,
    Cell
  >;
  return { key, label, cells };
}

function status(q: Query): PendingReports["status"] {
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
    q.tab === "staff" || q.tab === "channel" ? a.label.localeCompare(b.label, "vi") : b.key.localeCompare(a.key),
  );
  return { rows, total: statusRow("total", "Tổng", facts) };
}

function sourceRow(channel: string, label: string, facts: readonly ReportFact[]): SourceRow {
  const lost = facts.filter((x) => LOST_COLS.includes(x.col));
  return {
    channel,
    label,
    created: cellOf(facts),
    lost: cellOf(lost),
    net: cellOf(facts.filter((x) => !LOST_COLS.includes(x.col))),
    delivered: cellOf(facts.filter((x) => x.col === "delivered")),
  };
}

function sources(q: Query): PendingReports["sources"] {
  const facts = factsOf(q).filter(
    (x) =>
      (str(q.channel) === "" || x.channel === q.channel) &&
      (str(q.sourceId) === "" || x.sourceId === q.sourceId) &&
      (str(q.pageId) === "" || x.pageId === q.pageId),
  );
  const channels = [...new Set(facts.map((x) => x.channel))].sort();
  const rows = channels.flatMap((channel) => {
    const own = facts.filter((x) => x.channel === channel);
    const ids = [...new Set(own.map((x) => x.sourceId))].sort();
    return [
      sourceRow(channel, ORDER_CHANNEL_TEXT[channel] ?? channel, own),
      ...ids.map((sourceId): SourceRow => {
        const mine = own.filter((x) => x.sourceId === sourceId);
        return { ...sourceRow(channel, mine[0]?.sourceName ?? "", mine), sourceId };
      }),
    ];
  });
  return { rows, total: sourceRow("", "Tổng", facts) };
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
  return { code, sku: `${code}-${color}-${size}`, name: `${goods}, ${color}, ${size}` };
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

function sellers(q: Query): PendingReports["sellers"] {
  const none = daysOf(q).length === 0 || (str(q.warehouseId) !== "" && q.warehouseId !== WAREHOUSE.id);
  const category = str(q.categoryId);
  const categories = CATEGORIES.filter((c) => c.id === category || c.parentId === category).map((c) => c.id);
  const needle = str(q.q);
  // Kỳ dài gấp mấy lần 7 ngày thì bán gấp bấy nhiêu.
  const weeks = daysOf(q).length / 7;
  const items = (none ? [] : sellerItems()).filter(
    (v) =>
      (category === "" || categories.includes(v.categoryId)) &&
      (needle === "" || v.sku === needle || v.sku.startsWith(`${needle}-`)),
  );
  const all = items.map((v): SellerRow & { productId: string; sku: string } => {
    // Hai ca khó: mẫu đầu bán nhiều nhất mà hết hàng; một mẫu trả nhiều hơn bán (số âm).
    const best = v.sku === "EA27.044-XANH-S";
    const back = v.sku === "EA27.043-BE-S";
    const sold = back ? 1 : Math.ceil(((best ? 60 : 0) + 1 + seeded(`sq${v.sku}`, 30)) * weeks);
    const returned = back ? 4 : Math.min(sold, Math.floor(seeded(`rt${v.sku}`, 3) * weeks));
    const discount = back ? 0 : Math.floor(seeded(`sc${v.sku}`, 10) * weeks) * 10_000;
    const revenue = (sold - returned) * v.price - discount;
    return {
      key: v.sku,
      productId: v.productId,
      name: `${v.productName}, ${v.color}, ${v.size}`,
      sku: v.sku,
      ...(v.thumbnail === undefined ? {} : { thumbnail: v.thumbnail }),
      onHand: best ? 0 : v.available,
      sold,
      returned,
      soldAmount: sold * v.price,
      returnedAmount: returned * v.price,
      discount,
      revenue,
      profit: Math.round(revenue * 0.45),
      missingCost: seeded(`ms${v.sku}`, 12) === 0 ? 1 : 0,
    };
  });
  const zero: SellerRow = {
    key: "",
    name: "",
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
  let rows: SellerRow[] = all;
  if (q.parent === "1") {
    rows = [...new Set(all.map((r) => productCode(r.sku)))].map((code) => {
      const own = all.filter((r) => productCode(r.sku) === code);
      const first = own[0];
      return {
        ...add<SellerRow>(own, zero),
        key: code,
        sku: code,
        name: (first?.name ?? "").replace(/(, [^,]+){2}$/u, ""),
        productId: first?.productId ?? "",
        ...(first?.thumbnail === undefined ? {} : { thumbnail: first.thumbnail }),
      };
    });
  }
  const sort = q.sort === "discount" || q.sort === "revenue" || q.sort === "profit" ? q.sort : "sold";
  const value = (r: SellerRow) => (sort === "sold" ? r.sold - r.returned : (r[sort] ?? 0));
  const sign = q.dir === "asc" ? 1 : -1;
  rows = [...rows].sort((a, b) => sign * (value(a) - value(b)) || a.key.localeCompare(b.key));
  const size = Math.max(1, Number(q.size ?? "20") || 20);
  const page = Math.max(1, Number(q.page ?? "1") || 1);
  return { rows: rows.slice((page - 1) * size, page * size), total: add<SellerRow>(all, zero), count: rows.length };
}

/** Tồn hiện tại của mọi màu, size, theo SKU như máy chủ. Có cả mã đã hết sạch, như Nhanh. */
function stockRows(): { row: StockRow; barcode: string }[] {
  return Array.from({ length: VARIANTS }, (_, i): StockRow => {
    const v = variant(i);
    const soldOut = seeded(`so${v.sku}`, 12) === 0;
    const onHand = soldOut ? 0 : seeded(`on${v.sku}`, 60) - 3;
    const held = soldOut ? 0 : seeded(`hd${v.sku}`, 4);
    const inTransit = soldOut ? 0 : seeded(`tr${v.sku}`, 3);
    // Máy chủ trừ cả hàng Lỗi (không có cột trên màn); dữ liệu giả để Lỗi bằng 0.
    const available = onHand - held - inTransit;
    const price = 299_000 + seeded(`pr${v.code}`, 6) * 30_000;
    // Biến thể chưa có giá vốn: không có giá trị theo giá vốn, đếm vào missingCost.
    const cost = seeded(`ms${v.sku}`, 15) === 0 ? undefined : Math.round(price * 0.52);
    return {
      variantId: v.sku,
      productId: `0195f3b2-0026-7000-8000-${v.code.slice(-3).padStart(12, "0")}`,
      sku: v.sku,
      name: v.name,
      onHand,
      held,
      inTransit,
      available,
      // Có thể bán ≤ 0: không tính giá trị, như Nhanh.
      ...(available > 0
        ? {
            saleValue: price * available,
            ...(cost === undefined ? { missingCost: 1 } : { costValue: cost * available, missingCost: 0 }),
          }
        : { missingCost: 0 }),
    };
  })
    .sort((a, b) => (a.sku < b.sku ? -1 : 1))
    .map((row, i) => ({ row, barcode: `893${String(i + 1).padStart(9, "0")}7` }));
}

const STOCK_KEPT: Record<string, (r: StockRow) => boolean> = {
  "con-ton": (r) => r.onHand !== 0,
  "con-ban": (r) => r.available !== 0,
};

function stock(q: Query): PendingReports["stock"] {
  const needle = fold(str(q.q).trim());
  const kept = STOCK_KEPT[str(q.stock)];
  const here = str(q.warehouseId) === "" || q.warehouseId === WAREHOUSE.id;
  const all = (here ? stockRows() : [])
    .filter(
      ({ row, barcode }) =>
        (kept === undefined || kept(row)) &&
        (needle === "" || [row.name, row.sku, barcode].some((t) => fold(t).includes(needle))),
    )
    .map((x) => x.row);
  const zero: StockRow = {
    variantId: "",
    sku: "",
    name: "",
    onHand: 0,
    held: 0,
    inTransit: 0,
    available: 0,
    costValue: 0,
    missingCost: 0,
    saleValue: 0,
  };
  const size = Math.max(1, Number(q.size ?? PAGE) || PAGE);
  const page = Math.max(1, Number(q.page ?? "1") || 1);
  const rows = all.slice((page - 1) * size, page * size);
  return { rows, pageTotal: add(rows, zero), total: add(all, zero), count: all.length };
}

const REPORTS: { [K in keyof PendingReports]: (q: Query) => PendingReports[K] } = {
  revenue,
  status,
  sources,
  sellers,
  stock,
};

const isKind = (k: string): k is keyof PendingReports => Object.hasOwn(REPORTS, k);

function result(kind: string, q: Query): FakeResult {
  if (!isKind(kind)) return { status: 404, body: { code: "not_found", message: "Không có báo cáo này" } };
  return { status: 200, body: { status: "ready", ...REPORTS[kind](q) } };
}

const isLong = (q: Query) => daysOf(q).length > LONG_DAYS;

/** Lần chạy nền đã tạo; `done`: tham số đã tính xong thì lần xem sau trả ngay. */
const runs = new Map<string, { at: number; kind: string; query: Query }>();
const done = new Set<string>();
const keyOf = (kind: string, q: Query) =>
  `${kind}?${new URLSearchParams(Object.entries(q).sort(([a], [b]) => a.localeCompare(b))).toString()}`;

function runBody(id: string, now: number) {
  const run = runs.get(id);
  if (run === undefined) return { status: 404, body: { code: "not_found", message: "Không có lần chạy này" } };
  const ready = now - run.at >= RUN_MS;
  if (ready) done.add(keyOf(run.kind, run.query));
  return {
    status: 200,
    body: {
      id,
      family: "sales",
      report: "orders",
      format: "json",
      params: run.query,
      status: ready ? "ready" : "running",
      createdAt: new Date(run.at).toISOString(),
      ...(ready ? { finishedAt: new Date(now).toISOString(), result: result(run.kind, run.query).body } : {}),
    },
  };
}

export function baoCaoGia(method: string, url: URL, body: Record<string, unknown>, now = Date.now()): FakeResult {
  const path = url.pathname.slice("/api/v1/gia/bao-cao/".length);
  if (method === "POST" && path === "runs") {
    const params = typeof body.params === "object" && body.params !== null ? body.params : {};
    const { kind, ...query } = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, str(v)]));
    const id = `run-${String(runs.size + 1)}`;
    runs.set(id, { at: now, kind: kind ?? "", query });
    return runBody(id, now);
  }
  if (path.startsWith("runs/")) return runBody(path.slice("runs/".length), now);
  if (path === "pages") return { status: 200, body: { items: PAGES } };
  const query = Object.fromEntries(url.searchParams);
  if (query.from === "2020-01-01") return { status: 500, body: { code: "internal", message: "Lỗi thử" } };
  if (isLong(query) && !done.has(keyOf(path, query))) {
    return { status: 200, body: { status: "run_in_background", reason: "timeout" } };
  }
  return result(path, query);
}
