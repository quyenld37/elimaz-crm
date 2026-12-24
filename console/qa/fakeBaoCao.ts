// Số liệu báo cáo giả cho dev:gia (đường /api/v1/gia/bao-cao/*, kiểu ở src/screens/reports/pendingApi.ts). Tất định: cùng
// tham số ra cùng số; dòng Tổng luôn bằng tổng các dòng. Tên nhân viên, sản phẩm đều bịa (repo công khai).
//
// Để thử trạng thái: khoảng ngày kết thúc trước 2026 → không có số; bắt đầu đúng 01/01/2020 → lỗi; dài hơn 90 ngày →
// máy chủ tính nền, vài giây sau mới xong.
import type {
  Cell,
  PendingReports,
  RevenueRow,
  SellerRow,
  SourceRow,
  StatusCol,
  StatusRow,
  StockRow,
} from "../src/screens/reports/pendingApi.ts";
import { STATUS_COLS } from "../src/screens/reports/statusCols.ts";
import type { FakeResult } from "./fakeApi.ts";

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
const sumCells = (cells: readonly Cell[]) => add(cells, cell(0, 0));

function revenue(q: Query): PendingReports["revenue"] {
  const byDay = daysOf(q).map((key): RevenueRow => {
    const delivered = (8 + seeded(`rv${key}`, 30)) * 389_000;
    const discount = seeded(`dc${key}`, 40) * 10_000;
    const returnFee = seeded(`rf${key}`, 5) * 15_000;
    const net = delivered - discount;
    const cost = Math.round(delivered * 0.52);
    return {
      key,
      placed: delivered + seeded(`pl${key}`, 20) * 359_000,
      delivered,
      returnFee,
      discount,
      revenue: net,
      cost,
      profit: net - cost + returnFee,
      missingCost: seeded(`mc${key}`, 6) === 0 ? 1 + seeded(`mn${key}`, 3) : 0,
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

const STAFF = ["Thu Hà", "Minh Anh", "Công Tằng Tôn Nữ Huyền Trân Ngọc Anh"];
const SOURCES: readonly { channel: string; label: string; sources: readonly string[] }[] = [
  { channel: "facebook", label: "Facebook", sources: ["ELIMAZ Fanpage", "ELIMAZ Sale cuối mùa, đồ công sở nữ"] },
  { channel: "web", label: "Website", sources: ["elimaz.vn"] },
  { channel: "manual", label: "Nhập tay", sources: ["Zalo", "Khách quen"] },
];

const dayText = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function statusRow(key: string, label: string, seed: string): StatusRow {
  // Mọi ô theo seed; hai cột CRM chưa có (đổi kho, xác nhận hoàn) luôn 0.
  const one = (col: StatusCol): Cell => {
    const n =
      col === "transfer" || col === "return_confirm" ? 0 : seeded(`${seed}${col}`, col === "delivered" ? 25 : 4);
    return cell(n, n * 389_000);
  };
  return { key, label, cells: Object.fromEntries(STATUS_COLS.map((c) => [c, one(c)])) as Record<StatusCol, Cell> };
}

function status(q: Query): PendingReports["status"] {
  const days = daysOf(q);
  const seed = `st${q.from ?? ""}${q.to ?? ""}${q.basis ?? ""}`;
  let rows: StatusRow[] = [];
  if (days.length > 0) {
    if (q.tab === "warehouse") rows = [statusRow("kho-1", "Kho chính", seed)];
    else if (q.tab === "staff") rows = STAFF.map((s) => statusRow(s, s, `${seed}${s}`));
    else if (q.tab === "channel") {
      rows = SOURCES.flatMap((c) => c.sources).map((s) => statusRow(s, s, `${seed}${s}`));
    } else rows = days.map((d) => statusRow(d, dayText(d), `${q.basis ?? ""}${d}`));
  }
  const cells = Object.fromEntries(STATUS_COLS.map((c) => [c, sumCells(rows.map((r) => r.cells[c]))])) as Record<
    StatusCol,
    Cell
  >;
  return { rows, total: { key: "total", label: "Tổng", cells } };
}

function sumSources(rows: readonly SourceRow[], channel: string, label: string): SourceRow {
  return {
    channel,
    label,
    created: sumCells(rows.map((r) => r.created)),
    lost: sumCells(rows.map((r) => r.lost)),
    net: sumCells(rows.map((r) => r.net)),
    delivered: sumCells(rows.map((r) => r.delivered)),
  };
}

function sources(q: Query): PendingReports["sources"] {
  const n = daysOf(q).length;
  const children = SOURCES.flatMap((c) =>
    n === 0 || (str(q.channel) !== "" && q.channel !== c.channel)
      ? []
      : c.sources.map((label): SourceRow => {
          const made = n * (1 + seeded(`sm${label}${q.from ?? ""}`, 9));
          const lost = Math.floor((made * seeded(`sl${label}`, 20)) / 100);
          const done = Math.floor(((made - lost) * (50 + seeded(`sd${label}`, 45))) / 100);
          const at = (k: number) => cell(k, k * 389_000);
          return {
            channel: c.channel,
            sourceId: label,
            label,
            created: at(made),
            lost: at(lost),
            net: at(made - lost),
            delivered: at(done),
          };
        }),
  ).filter((r) => str(q.sourceId) === "" || r.sourceId === q.sourceId);
  const channels = SOURCES.flatMap((c) => {
    const own = children.filter((r) => r.channel === c.channel);
    return own.length === 0 ? [] : [sumSources(own, c.channel, c.label)];
  });
  return { rows: [...channels, ...children], total: sumSources(channels, "", "Tổng") };
}

const GOODS = [
  "Sơ mi dài tay linen nữ cổ đức phối túi ngực dáng suông",
  "Sơ mi dài tay thô boi nữ",
  "Sơ mi dài tay tơ gấm nữ",
  "Quần ống rộng cạp cao",
  "Chân váy xếp ly dáng dài",
  "Đầm suông cổ tròn",
];
const COLORS = ["Xanh", "Be", "Đỏ", "Trắng", "Đen", "Hồng"];
const SIZES = ["S", "M", "L", "XL"];

function variant(i: number) {
  const product = Math.floor(i / (COLORS.length * SIZES.length));
  const color = COLORS[Math.floor(i / SIZES.length) % COLORS.length] ?? "";
  const size = SIZES[i % SIZES.length] ?? "";
  const code = `EA27.${String(product).padStart(3, "0")}`;
  const goods = `${GOODS[product % GOODS.length] ?? ""} ${String(product + 1)}`;
  return { code, goods, sku: `${code}-${color}-${size}`, name: `${goods}, ${color}, ${size}` };
}

function sellers(q: Query): PendingReports["sellers"] {
  const n = daysOf(q).length;
  const all = Array.from({ length: n === 0 ? 0 : 60 }, (_, i): SellerRow => {
    const v = variant(i * 7);
    const price = 299_000 + seeded(`pr${v.code}`, 6) * 30_000;
    // Dòng 3 bị trả nhiều hơn bán (số âm); dòng 1 bán nhiều mà hết hàng.
    const sold = i === 2 ? 1 : (i === 0 ? 40 : 0) + 1 + seeded(`sq${v.sku}${q.from ?? ""}`, 30);
    const returned = i === 2 ? 4 : seeded(`rt${v.sku}`, 3);
    const discount = seeded(`sc${v.sku}`, 10) * 10_000;
    const net = (sold - returned) * price - discount;
    return {
      key: v.sku,
      name: v.name,
      sku: v.sku,
      onHand: i === 0 ? 0 : seeded(`oh${v.sku}`, 50),
      sold,
      returned,
      soldAmount: sold * price,
      returnedAmount: returned * price,
      discount,
      revenue: net,
      profit: Math.round(net * 0.45),
      missingCost: i % 17 === 5 ? 1 : 0,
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
  let rows = all;
  if (q.parent === "1") {
    rows = [...new Set(all.map((r) => r.key.split("-")[0] ?? ""))].map((code) => {
      const own = all.filter((r) => r.key.startsWith(`${code}-`));
      const name = (own[0]?.name ?? "").split(",")[0] ?? "";
      return { ...add(own, zero), key: code, sku: code, name };
    });
  }
  const sort = q.sort === "discount" || q.sort === "revenue" || q.sort === "profit" ? q.sort : "sold";
  rows = [...rows].sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0));
  return { rows, total: add(rows, zero) };
}

function stock(q: Query): PendingReports["stock"] {
  const needle = str(q.q).toLowerCase();
  const all = Array.from({ length: VARIANTS }, (_, i): StockRow => {
    const v = variant(i);
    const onHand = seeded(`on${v.sku}`, 60) - 3;
    const held = seeded(`hd${v.sku}`, 4);
    const inTransit = seeded(`tr${v.sku}`, 3);
    const available = onHand - held;
    const price = 299_000 + seeded(`pr${v.code}`, 6) * 30_000;
    return {
      variantId: v.sku,
      sku: v.sku,
      name: v.name,
      onHand,
      held,
      inTransit,
      available,
      costValue: Math.round(price * 0.52) * available,
      saleValue: price * available,
    };
  }).filter((r) => needle === "" || `${r.sku} ${r.name}`.toLowerCase().includes(needle));
  const zero: StockRow = {
    variantId: "",
    sku: "",
    name: "",
    onHand: 0,
    held: 0,
    inTransit: 0,
    available: 0,
    costValue: 0,
    saleValue: 0,
  };
  const page = Math.max(1, Number(q.page ?? "1") || 1);
  const rows = all.slice((page - 1) * PAGE, page * PAGE);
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
  const query = Object.fromEntries(url.searchParams);
  if (query.from === "2020-01-01") return { status: 500, body: { code: "internal", message: "Lỗi thử" } };
  if (isLong(query) && !done.has(keyOf(path, query))) {
    return { status: 200, body: { status: "run_in_background", reason: "timeout" } };
  }
  return result(path, query);
}
