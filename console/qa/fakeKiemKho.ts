// Kiểm kho giả cho hồ sơ "thuong" của dev:gia: đúng kiểu của API thật (Stocktake, StocktakeSummary, Balance). Bù trừ đổi
// tồn thật qua ghiPhieu nên sinh phiếu "Bù trừ kiểm kho" ở màn Phiếu; phiếu bù trừ có sẵn ở đó mở ra đúng phiếu kiểm.
// Thử: POST /api/v1/gia/san-pham {"che": "tai-kiem" | "loi-kiem" | "rong-kiem" | "tai-dem" | "loi-dem" | "loi-ten"};
// {"loi": "dem"} mất mạng khi ghi số đếm, {"loi": "bu"} khi Bù trừ, Hủy (thêm "sau": true: máy chủ đã làm, mất câu trả
// lời); {"bu": false} thiếu quyền bù trừ; gửi {} là về như đầu (số đếm đang chờ tự gửi lại).
// Người khác vừa quét: POST /api/v1/gia/san-pham/kiem-kho {"code": "<SKU>", "id": "<phiếu, bỏ trống: phiếu đang mở mới nhất>"}
import { donGia } from "./fakeDon.ts";
import { PHIEU, ghiPhieu } from "./fakeKho.ts";
import { DELETED, PRODUCTS, WAREHOUSES, id, stockOf, view, type Product, type Variant } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
  hang?: true;
  drop?: true;
}
interface Line {
  variantId: string;
  expectedOnShelf: number;
  counted: number;
  countedAt: string;
  version: number;
}
interface Count {
  id: string;
  code: string;
  warehouseId: string;
  status: "open" | "applied" | "cancelled";
  version: number;
  createdAt: string;
  appliedAt?: string;
  lines: Line[];
  /** Người lập trong phiên; vắng: phiếu dựng sẵn. */
  by?: { id: string; name: string };
}

/** Người đang đăng nhập, cùng tên với phiếu nhập, xuất lập trong phiên. */
const ME = { id: id(0x91, 2), name: "Quyên" };
const STAFF = { id: id(0x91, 0), name: "Thủ kho (giả)" };
const LONG_STAFF = { id: id(0x91, 1), name: "Nguyễn Thị Phương Thảo Kho Hà Đông Ca Tối (giả)" };
const owners = (): Product[] => [...PRODUCTS, ...DELETED.map((d) => d.p)];
const variants = (): { p: Product; v: Variant }[] => owners().flatMap((p) => p.variants.map((v) => ({ p, v })));
const found = (variantId: string) => variants().find((x) => x.v.id === variantId);
const stockAt = (variantId: string, warehouseId: string) =>
  found(variantId)?.v.at[WAREHOUSES.findIndex((w) => w.id === warehouseId)] ?? stockOf(0);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const main = WAREHOUSES[0]?.id ?? "";
const other = WAREHOUSES[1]?.id ?? "";

/** Một dòng đếm lệch `delta` so với số đang ở trên kệ. */
function counted(warehouseId: string, variantId: string, delta: number, minutes: number): Line {
  const shelf = stockAt(variantId, warehouseId).onShelf;
  const n = Math.max(0, shelf + delta);
  return { variantId, expectedOnShelf: n - delta, counted: n, countedAt: ago(minutes), version: 1 };
}

function seed(): Count[] {
  const all = PRODUCTS.flatMap((p) => p.variants);
  // Phiếu 200 mã: phần lớn khớp, vài mã thừa, thiếu.
  const big = all.slice(0, 200).map((v, i) => counted(main, v.id, i % 17 === 3 ? 2 : i % 23 === 5 ? -1 : 0, 200 - i));
  // Phiếu nhỏ: có khớp, thừa, thiếu; một mã đang giữ cho đơn đếm ra 0 (bù trừ thì đơn thiếu hàng).
  const held = all.slice(8).find((v) => (v.at[0]?.held ?? 0) > 0 && (v.at[0]?.inTransit ?? 0) === 0) ?? all[0];
  const small = [
    ...all.slice(1, 4).map((v, i) => counted(main, v.id, 0, 12 - i)),
    ...all.slice(4, 6).map((v, i) => counted(main, v.id, i + 1, 8 - i)),
    ...all.slice(6, 8).map((v) => counted(main, v.id, -1, 5)),
    counted(main, held?.id ?? "", -(held?.at[0]?.onShelf ?? 0), 2),
  ];
  const open = (n: number, warehouseId: string, minutes: number, lines: Line[]): Count => ({
    id: id(0x88, 500 + n),
    code: `KK${String(1000 + n)}`,
    warehouseId,
    status: "open",
    version: lines.length + 1,
    createdAt: ago(minutes),
    lines,
  });
  // Phiếu bù trừ đã có ở màn Phiếu.
  const applied = PHIEU.filter((p) => p.source === "stocktake").map((p, i): Count => {
    const code = `KK${String(990 - i)}`;
    p.note = `Phiếu ${p.direction === "in" ? "nhập" : "xuất"} bù kiểm kho số ${code}`;
    return {
      id: p.stocktakeId ?? id(0x88, i),
      code,
      warehouseId: p.warehouseId,
      status: "applied",
      version: 3,
      createdAt: new Date(Date.parse(p.at) - 7 * 60_000).toISOString(),
      appliedAt: p.at,
      lines: p.lines.map((l) =>
        counted(p.warehouseId, l.variantId, p.direction === "in" ? l.quantity : -l.quantity, 30),
      ),
    };
  });
  const cancelled = Array.from({ length: 35 }, (_, i): Count => ({
    id: id(0x88, 900 + i),
    code: `KK${String(900 - i)}`,
    warehouseId: i % 4 === 0 ? other : main,
    status: "cancelled",
    version: 2,
    createdAt: ago(60 * 24 * (i + 2)),
    lines: [],
  }));
  return [
    open(4, main, 3, []),
    open(3, main, 20, small),
    open(2, main, 90, big),
    open(1, other, 300, [counted(other, all[0]?.id ?? "", 1, 100)]),
    ...[...applied, ...cancelled].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  ];
}

let counts: Count[] | undefined;
const list = () => (counts ??= seed());
/** Kết quả đã trả theo Idempotency-Key: gửi lại cùng khóa thì trả y như cũ, không cộng hai lần. */
const done = new Map<string, Reply>();

const fail = (status: number, error: string): Reply => ({ status, body: { error, request_id: "qa-7f3a2c" } });
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const DROP: Reply = { status: 0, body: null, drop: true };
const HANG: Reply = { status: 0, body: null, hang: true };

function lineOf(c: Count, l: Line): Obj {
  const s = stockAt(l.variantId, c.warehouseId);
  const delta = l.counted - l.expectedOnShelf;
  return {
    ...l,
    delta,
    onHand: s.onHand,
    held: s.held,
    inTransit: s.inTransit,
    damaged: s.damaged,
    available: s.available,
    availableAfter: c.status === "open" ? s.available + delta : s.available,
  };
}

const detail = (c: Count): Obj => ({ ...c, lines: c.lines.map((l) => lineOf(c, l)) });

function summary(c: Count): Obj {
  const deltas = c.lines.map((l) => l.counted - l.expectedOnShelf);
  const { lines, by, ...head } = c;
  return {
    ...head,
    // StocktakeSummary không có version.
    version: undefined,
    startedBy: by ?? (Number(c.code.slice(2)) % 7 === 2 ? LONG_STAFF : STAFF),
    linesCounted: lines.length,
    unitsDelta: deltas.reduce((a, b) => a + b, 0),
    linesDiff: deltas.filter((d) => d !== 0).length,
  };
}

function byCode(code: string): string | undefined {
  const want = code.toLowerCase();
  return variants().find((x) => x.v.sku.toLowerCase() === want || x.v.barcode.toLowerCase() === want)?.v.id;
}

/** Ghi số đếm của một dòng (mới thì chụp số trên kệ lúc ghi). */
function write(c: Count, variantId: string, next: number): Line {
  let l = c.lines.find((x) => x.variantId === variantId);
  if (l === undefined) {
    const shelf = stockAt(variantId, c.warehouseId).onShelf;
    l = { variantId, expectedOnShelf: shelf, counted: next, countedAt: "", version: 0 };
    c.lines.push(l);
  }
  l.counted = next;
  l.countedAt = new Date().toISOString();
  l.version += 1;
  c.version += 1;
  return l;
}

function increment(c: Count, code: string, by: number): Reply {
  if (c.status !== "open") return fail(409, "stocktake_not_open");
  const variantId = byCode(code);
  if (variantId === undefined) return fail(422, "unknown_code");
  const next = (c.lines.find((x) => x.variantId === variantId)?.counted ?? 0) + by;
  if (next < 0) return fail(422, "negative_count");
  write(c, variantId, next);
  return ok({ variantId, counted: next });
}

function record(c: Count, variantId: string, b: Obj): Reply {
  if (c.status !== "open") return fail(409, "stocktake_not_open");
  const l = c.lines.find((x) => x.variantId === variantId);
  if (l !== undefined && Number(b.lineVersion) !== l.version) return fail(409, "version_conflict");
  return ok(lineOf(c, write(c, variantId, Number(b.counted))));
}

/** Bù trừ: cộng chênh của đúng các dòng trong phiếu, thành một phiếu nhập và một phiếu xuất. */
function apply(c: Count): Reply {
  const diffs = c.lines
    .map((l) => ({ variantId: l.variantId, delta: l.counted - l.expectedOnShelf }))
    .filter((d) => d.delta !== 0);
  for (const direction of ["in", "out"] as const) {
    const lines = diffs
      .filter((d) => (direction === "in" ? d.delta > 0 : d.delta < 0))
      .map((d) => ({ variantId: d.variantId, quantity: Math.abs(d.delta) }));
    if (lines.length === 0) continue;
    ghiPhieu({
      code: `${direction === "in" ? "PN" : "PX"}B${c.code}`,
      at: new Date().toISOString(),
      warehouseId: c.warehouseId,
      direction,
      source: "stocktake",
      stocktakeId: c.id,
      lines,
      note: `Phiếu ${direction === "in" ? "nhập" : "xuất"} bù kiểm kho số ${c.code}`,
      createdByName: ME.name,
    });
  }
  c.status = "applied";
  c.version += 1;
  c.appliedAt = new Date().toISOString();
  const orders = donGia("GET", new URL("http://gia/api/v1/orders?limit=2"), {})?.body;
  const items: unknown = typeof orders === "object" && orders !== null && "items" in orders ? orders.items : [];
  const shortages = diffs.flatMap(({ variantId }) => {
    const s = stockAt(variantId, c.warehouseId);
    if (s.available >= 0) return [];
    return {
      variantId,
      available: s.available,
      // Đơn đầu giữ 1, đơn sau giữ phần còn lại: cộng lại đúng bằng Tạm giữ.
      orders: (Array.isArray(items) ? items : []).slice(0, s.held).map((o: Obj, i) => ({
        orderId: String(o.id),
        orderCode: String(o.code),
        quantity: i === 0 && s.held > 1 ? 1 : Math.max(1, s.held - i),
      })),
    };
  });
  return ok({ stocktake: detail(c), adjusted: diffs.length, shortages });
}

function balances(q: URLSearchParams): Reply {
  if (view.che === "loi-ten") return fail(500, "internal");
  const warehouseId = q.get("warehouseId") ?? "";
  const all = PRODUCTS.flatMap((p) => p.variants.map((v) => ({ p, v })));
  const from = Number(q.get("cursor") ?? "0");
  const end = from + Number(q.get("limit") ?? "50");
  const page = all.slice(from, end);
  return ok({
    ...(end < all.length ? { nextCursor: String(end) } : {}),
    items: page.map(({ p, v }) => ({
      variantId: v.id,
      sku: v.sku,
      barcode: v.barcode,
      productCode: p.code,
      productName: p.name,
      color: v.color,
      size: v.size,
      productStatus: p.status,
      variantStatus: v.status,
      ...stockAt(v.id, warehouseId),
    })),
    products: [...new Set(page.map((x) => x.p))].map((p) => ({
      productId: p.id,
      productCode: p.code,
      ...(p.photo === undefined || p.photo === ""
        ? {}
        : { cover: { imageId: p.id, status: "ready", variants: [{ width: 160, format: "jpeg", url: p.photo }] } }),
    })),
  });
}

function listed(q: URLSearchParams): Reply {
  if (view.che === "tai-kiem") return HANG;
  if (view.che === "loi-kiem") return fail(500, "internal");
  const warehouseId = q.get("warehouseId");
  const rows =
    view.che === "rong-kiem" ? [] : list().filter((c) => warehouseId === null || c.warehouseId === warehouseId);
  const from = Number(q.get("cursor") ?? "0");
  const end = from + Number(q.get("limit") ?? "50");
  return ok({ items: rows.slice(from, end).map(summary), ...(end < rows.length ? { nextCursor: String(end) } : {}) });
}

function start(warehouseId: string): Reply {
  const c: Count = {
    id: id(0x88, 2000 + list().length),
    code: `KK${String(2000 + list().length)}`,
    warehouseId,
    status: "open",
    version: 1,
    createdAt: new Date().toISOString(),
    lines: [],
    by: ME,
  };
  list().unshift(c);
  return ok(detail(c), 201);
}

/** Ghi: mất mạng giả, gửi lại cùng khóa trả kết quả đã lưu. */
function ghi(kind: "dem" | "bu", key: string, run: () => Reply): Reply {
  const down = view.loi === kind;
  if (down && view.sau !== true) return DROP;
  const reply = done.get(key) ?? run();
  if (reply.status < 300) done.set(key, reply);
  return down ? DROP : reply;
}

/** Trả lời giả cho các đường của kiểm kho; undefined: đường khác. */
export function kiemKhoGia(method: string, url: URL, b: Obj, key: string): Reply | undefined {
  const call = `${method} ${url.pathname.replace("/api/v1", "")}`;
  if (call === "GET /inventory/balances") return balances(url.searchParams);
  if (call === "POST /gia/san-pham/kiem-kho") {
    const c = list().find((x) => (typeof b.id === "string" ? x.id === b.id : x.status === "open"));
    return c === undefined ? fail(404, "not_found") : increment(c, String(b.code), 1);
  }
  if (call === "GET /inventory/stocktakes") return listed(url.searchParams);
  if (call === "POST /inventory/stocktakes") return ghi("bu", key, () => start(String(b.warehouseId)));
  const m = /^\S+ \/inventory\/stocktakes\/([^/]+)(?:\/(.+))?$/u.exec(call);
  if (m === null) return undefined;
  const c = list().find((x) => x.id === m[1]);
  const rest = m[2] ?? "";
  if (method === "GET" && rest === "") {
    if (view.che === "tai-dem") return HANG;
    if (view.che === "loi-dem") return fail(500, "internal");
    return c === undefined ? fail(404, "not_found") : ok(detail(c));
  }
  if (c === undefined) return fail(404, "not_found");
  if (rest === "increments") return ghi("dem", key, () => increment(c, String(b.code), Number(b.by)));
  const variantId = /^lines\/(.+)$/u.exec(rest)?.[1];
  if (variantId !== undefined) return ghi("dem", key, () => record(c, variantId, b));
  if (rest !== "apply" && rest !== "cancel") return undefined;
  return ghi("bu", key, () => {
    if (c.status !== "open") return fail(409, "stocktake_not_open");
    if (Number(b.version) !== c.version) return fail(409, "version_conflict");
    if (rest === "apply") return apply(c);
    c.status = "cancelled";
    c.version += 1;
    return ok(detail(c));
  });
}
