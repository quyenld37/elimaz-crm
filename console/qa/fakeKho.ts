// Phiếu xuất nhập kho giả cho hồ sơ "thuong" của dev:gia. Tồn nằm ở sản phẩm của fakeSanPhamList; mọi phiếu ghi trong
// phiên đi qua `ghiPhieu` để cộng trừ đúng số đó. 120 phiếu sẵn là lịch sử, đã nằm trong tồn rồi nên không cộng lại.
// Danh sách phiếu và tab Sản phẩm xuất nhập kho (move-lines) cùng đọc PHIEU.
// Thử: POST /api/v1/gia/san-pham {"che": "tai-phieu" | "loi-phieu" | "rong-phieu" | "tai-xem" | "loi-xem" | "tai-xnk" | "loi-xnk"};
// {"gia": false} thiếu quyền giá; {"ghi": false} thiếu quyền ghi sổ; {"lap": false} thiếu quyền lập phiếu; gửi {} là về
// như đầu (rồi tải lại trang).
import { donGia } from "./fakeDon.ts";
import { DELETED, PRODUCTS, WAREHOUSES, id, stockOf, view, type Product, type Variant } from "./fakeSanPhamList.ts";
import type { MoveSource } from "../src/shared/moveLine.ts";

type Obj = Record<string, unknown>;

export interface Dong {
  variantId: string;
  /** Luôn dương, dấu lấy từ direction. */
  quantity: number;
  /** Sau giảm giá. */
  unitPrice?: number;
  /** Giảm giá của cả dòng. */
  discount?: number;
}
export interface Phieu {
  key: string;
  code: string;
  at: string;
  warehouseId: string;
  direction: "in" | "out";
  source: MoveSource;
  lines: Dong[];
  note: string;
  orderNote?: string;
  createdByName?: string;
  customerName?: string;
  orderCode?: string;
  orderId?: string;
  documentId?: string;
  stocktakeId?: string;
  version: number;
}

const owners = (): Product[] => [...PRODUCTS, ...DELETED.map((d) => d.p)];
function find(variantId: string): { p: Product; v: Variant } | undefined {
  for (const p of owners()) {
    const v = p.variants.find((x) => x.id === variantId);
    if (v !== undefined) return { p, v };
  }
  return undefined;
}

/** Cộng (sign 1) hay trừ (sign -1) các dòng vào tồn của một kho. */
export function congTon(warehouseId: string, lines: readonly Dong[], sign: 1 | -1): void {
  const at = WAREHOUSES.findIndex((w) => w.id === warehouseId);
  if (at < 0) return;
  for (const l of lines) {
    const v = find(l.variantId)?.v;
    if (v === undefined) continue;
    v.at = v.at.map((s, i) => (i === at ? stockOf(s.onHand + sign * l.quantity, s.inTransit, s.held, s.damaged) : s));
  }
}

/** Dòng đầu tiên xuất quá số có thể bán ở kho đó. */
export function thieuHang(
  warehouseId: string,
  lines: readonly Obj[],
): { variantId: string; available: number } | undefined {
  const at = WAREHOUSES.findIndex((w) => w.id === warehouseId);
  for (const l of lines) {
    const variantId = String(l.variantId);
    const available = find(variantId)?.v.at[at]?.available ?? 0;
    if (Number(l.quantity) > available) return { variantId, available };
  }
  return undefined;
}

/** Ghi một phiếu mới: vào đầu danh sách và đổi tồn. */
export function ghiPhieu(p: Omit<Phieu, "key" | "version">): Phieu {
  const phieu = { ...p, key: `doc:${p.code}`, version: 1 };
  congTon(p.warehouseId, p.lines, p.direction === "in" ? 1 : -1);
  PHIEU.unshift(phieu);
  return phieu;
}

const manualSource = (s: MoveSource) => s === "supplier" || s === "other";
const fail = (status: number, error: string, extra: Obj = {}) => ({
  status,
  body: { error, ...extra, request_id: "qa-7f3a2c" },
});

/** Ảnh đại diện như ProductCover của máy chủ; mẫu chưa có ảnh thì không có trường. */
export const imageOf = (p: Product): Obj =>
  p.photo === undefined || p.photo === ""
    ? {}
    : { image: { imageId: p.id, status: "ready", variants: [{ width: 160, format: "jpeg", url: p.photo }] } };

/** Thân StockDocument: dòng kèm tên, mã, ảnh; giá nhập chỉ cho người xem được giá. */
export function docOut(doc: Obj, lines: readonly Obj[]): Obj {
  return {
    ...doc,
    lines: lines.flatMap((l) => {
      const hit = find(String(l.variantId));
      if (hit === undefined) return [];
      return {
        variantId: l.variantId,
        productId: hit.p.id,
        sku: hit.v.sku,
        barcode: hit.v.barcode,
        productName: hit.p.name,
        color: hit.v.color,
        size: hit.v.size,
        quantity: l.quantity,
        ...(view.gia !== false && typeof l.unitCost === "number" ? { unitCost: l.unitCost } : {}),
        ...imageOf(hit.p),
      };
    }),
  };
}

/** Sửa (PUT /posted) và xóa (POST /delete) phiếu lập tay đã ghi sổ; undefined: đường khác. */
/** Phiếu đã xóa: máy chủ còn giữ dòng nên trả document_not_editable, không phải not_found. */
const DA_XOA = new Set<string>();

export function suaXoaPhieu(method: string, path: string, b: Obj): { status: number; body: unknown } | undefined {
  const m = /^\/inventory\/documents\/([^/]+)\/(posted|delete)$/u.exec(path);
  if (m === null || method !== (m[2] === "posted" ? "PUT" : "POST")) return undefined;
  const at = PHIEU.findIndex((x) => x.documentId === m[1]);
  const p = PHIEU[at];
  if (p === undefined) return DA_XOA.has(m[1] ?? "") ? fail(409, "document_not_editable") : fail(404, "not_found");
  if (!manualSource(p.source)) return fail(409, "document_not_editable");
  if (Number(b.version) !== p.version) return fail(409, "version_conflict");
  const sent: unknown = m[2] === "posted" ? b.lines : [];
  const lines = (Array.isArray(sent) ? sent : []).map((l: Obj): Dong => {
    const variantId = String(l.variantId);
    // Không gửi unitCost: giữ giá cũ; null: bỏ giá.
    const old = p.lines.find((x) => x.variantId === variantId)?.unitPrice;
    const unitPrice = !("unitCost" in l) ? old : typeof l.unitCost === "number" ? l.unitCost : undefined;
    return { variantId, quantity: Number(l.quantity), ...(unitPrice === undefined ? {} : { unitPrice }) };
  });
  // Chênh từng mã = mới − cũ; phần làm giảm tồn không được quá số có thể bán.
  const diff = new Map<string, number>();
  for (const l of p.lines) diff.set(l.variantId, (diff.get(l.variantId) ?? 0) - l.quantity);
  for (const l of lines) diff.set(l.variantId, (diff.get(l.variantId) ?? 0) + l.quantity);
  const sign = p.direction === "in" ? 1 : -1;
  const change = [...diff].map(([variantId, n]) => ({ variantId, quantity: sign * n }));
  const short = thieuHang(
    p.warehouseId,
    change.map((c) => ({ variantId: c.variantId, quantity: -c.quantity })),
  );
  if (short !== undefined) return fail(409, "insufficient_stock", { ...short });
  congTon(p.warehouseId, change, 1);
  if (m[2] === "delete") {
    PHIEU.splice(at, 1);
    DA_XOA.add(m[1] ?? "");
    return { status: 204, body: null };
  }
  p.lines = lines;
  p.note = String(b.note);
  p.source = b.party === "supplier" ? "supplier" : "other";
  p.version += 1;
  const doc = {
    id: m[1],
    code: p.code,
    warehouseId: p.warehouseId,
    kind: p.direction === "in" ? "import" : "export",
    status: "posted",
    party: p.source,
    supplierName: "",
    note: p.note,
    version: p.version,
    createdAt: p.at,
    postedAt: p.at,
  };
  const priced = lines.map((l) => ({ ...l, unitCost: l.unitPrice }));
  return { status: 200, body: docOut(doc, priced) };
}

const HOUR = 3_600_000;
const NOTE_500 = "Hàng về đợt cuối năm, đã đếm lại từng thùng, một số túi rách nên phải đóng gói lại trước khi xếp kệ. "
  .repeat(6)
  .slice(0, 500);

/** Sản phẩm con có hàng của các mẫu đầu, bỏ mẫu chưa nhập kho lần nào. */
const POOL = PRODUCTS.slice(0, 24)
  .filter((p) => p.status !== "draft" || p.variants.some((v) => v.at.some((s) => s.onHand > 0)))
  .flatMap((p) => p.variants);

function orders(): { id: string; code: string; customerName: string }[] {
  const body = donGia("GET", new URL("http://gia/api/v1/orders?label=delivered&limit=100"), {})?.body;
  const items = typeof body === "object" && body !== null && "items" in body ? body.items : [];
  return (Array.isArray(items) ? items : []).map((o: Obj) => ({
    id: String(o.id),
    code: String(o.code),
    customerName: String(o.customerName),
  }));
}

// Đủ bốn kiểu, hai kho. Phiếu 0: 1 món; phiếu 1: 60 món; phiếu 2: ghi chú 500 ký tự; phiếu 3: không giá.
const KINDS: readonly [MoveSource, "in" | "out"][] = [
  ["delivery", "out"],
  ["delivery", "out"],
  ["supplier", "in"],
  ["delivery", "out"],
  ["other", "in"],
  ["stocktake", "out"],
  ["delivery", "out"],
  ["other", "out"],
  ["stocktake", "in"],
  ["supplier", "out"],
  ["delivery", "in"],
];
const SPECIAL: readonly [MoveSource, "in" | "out"][] = [
  ["delivery", "out"],
  ["supplier", "in"],
  ["other", "in"],
  ["other", "out"],
];

function history(): Phieu[] {
  const delivered = orders();
  const now = Date.now();
  let order = 0;
  return Array.from({ length: 120 }, (_, i) => {
    const [source, direction] = SPECIAL[i] ?? KINDS[i % KINDS.length] ?? ["other", "in"];
    const count = i === 0 ? 1 : i === 1 ? 60 : 1 + (i % 4);
    const lines = Array.from({ length: count }, (_, n): Dong => {
      const v = POOL[(i * 7 + n) % POOL.length] ?? POOL[0];
      const unitPrice = i === 3 || source === "stocktake" ? undefined : source === "delivery" ? v?.price : v?.costPrice;
      const quantity = 1 + ((i + n) % (source === "supplier" ? 48 : 3));
      return {
        variantId: v?.id ?? "",
        quantity,
        ...(unitPrice === undefined ? {} : { unitPrice }),
        ...(source !== "delivery" || direction === "in" ? {} : { discount: n % 2 === 0 ? 20_000 * quantity : 0 }),
      };
    });
    const o = source === "delivery" ? delivered[order++ % Math.max(delivered.length, 1)] : undefined;
    const code = `${direction === "in" ? "PN" : "PX"}${String(9_000 - i)}`;
    const manual = manualSource(source);
    return {
      key: `doc:${code}`,
      code,
      // 100 phiếu gần đây cách nhau 5 giờ (hơn một trang trong 30 ngày), phần còn lại cũ hơn 30 ngày.
      at: new Date(now - (i < 100 ? i * 5 * HOUR + HOUR : (35 + (i - 100) * 4) * 24 * HOUR)).toISOString(),
      warehouseId: WAREHOUSES[i % 5 === 4 ? 1 : 0]?.id ?? "",
      direction,
      source,
      lines,
      note:
        i === 2
          ? NOTE_500
          : source === "stocktake"
            ? `Phiếu ${direction === "in" ? "nhập" : "xuất"} bù kiểm kho số ${String(130 - (i % 40))}`
            : o !== undefined
              ? `${direction === "out" ? "Từ đơn hàng" : "Trả từ đơn:"} ${o.code}`
              : i % 6 === 0
                ? "Hỏng"
                : "",
      // Phiếu xuất theo đơn: người phụ trách đơn; đơn web không có ai.
      ...(source === "delivery"
        ? direction === "in" || i % 3 === 0
          ? {}
          : { createdByName: "Nhân viên bán hàng (giả)", orderNote: "Khách hẹn giao sau 17h" }
        : { createdByName: i % 5 === 0 ? "quan-ly-kho@elimaz.example" : "Thủ kho (giả)" }),
      ...(o === undefined ? {} : { orderCode: o.code, orderId: o.id, customerName: o.customerName }),
      ...(manual ? { documentId: id(0x86, 800_000 + i) } : {}),
      ...(source === "stocktake" ? { stocktakeId: id(0x88, i) } : {}),
      version: 1,
    };
  });
}

/** Một màu, size được nhập, xuất 200 lần trong 30 ngày, để thử phân trang của tab Sản phẩm xuất nhập kho. */
export const MA_200 = PRODUCTS[30]?.variants[0];
function busy(): Phieu[] {
  const now = Date.now();
  const kinds: readonly [MoveSource, "in" | "out"][] = [
    ["supplier", "in"],
    ["other", "out"],
    ["other", "out"],
    ["stocktake", "in"],
  ];
  return Array.from({ length: 200 }, (_, i) => {
    const [source, direction] = kinds[i % kinds.length] ?? ["other", "in"];
    const code = `${direction === "in" ? "PN" : "PX"}${String(6_000 - i)}`;
    const price = source === "stocktake" ? undefined : MA_200?.costPrice;
    return {
      key: `doc:${code}`,
      code,
      at: new Date(now - i * 3.5 * HOUR - 2 * HOUR).toISOString(),
      warehouseId: WAREHOUSES[i % 7 === 6 ? 1 : 0]?.id ?? "",
      direction,
      source,
      lines: [
        { variantId: MA_200?.id ?? "", quantity: 1 + (i % 5), ...(price === undefined ? {} : { unitPrice: price }) },
      ],
      note: "",
      createdByName: "Thủ kho (giả)",
      ...(manualSource(source) ? { documentId: id(0x86, 900_000 + i) } : {}),
      ...(source === "stocktake" ? { stocktakeId: id(0x88, 1_000 + i) } : {}),
      version: 1,
    };
  });
}

/** Phiếu của hóa đơn quầy: xuất khi bán, nhập lại khi khách trả. */
const quay = (): Phieu[] =>
  (["retail", "retail_return"] as const).map((source, i) => ({
    key: `doc:quay-${String(i)}`,
    code: i === 0 ? "PX9900" : "PN9901",
    at: new Date(Date.now() - (40 + i) * HOUR).toISOString(),
    warehouseId: WAREHOUSES[0]?.id ?? "",
    direction: i === 0 ? "out" : "in",
    source,
    lines: [{ variantId: POOL[0]?.id ?? "", quantity: 1, unitPrice: POOL[0]?.price ?? 0 }],
    note: "",
    customerName: "Khách lẻ",
    version: 1,
  }));

export const PHIEU: Phieu[] = [...history(), ...busy(), ...quay()];

/** Phiếu mang giá bán: ai xem được phiếu cũng thấy. */
const SOLD: ReadonlySet<MoveSource> = new Set(["delivery", "retail", "retail_return"]);
/** Giá của phiếu tay là giá nhập: thiếu quyền xem giá thì không trả. */
const priceOf = (p: Phieu, l: Dong) => (view.gia === false && !SOLD.has(p.source) ? undefined : l.unitPrice);
const warehouseName = (wid: string) => WAREHOUSES.find((w) => w.id === wid)?.name ?? "";

/** Một dòng của phiếu kèm tên, mã, ảnh, tiền; mẫu đã mất thì bỏ. */
function lineOf(p: Phieu, l: Dong): { productId: string; line: Obj } | undefined {
  const hit = find(l.variantId);
  if (hit === undefined) return undefined;
  const unitPrice = priceOf(p, l);
  return {
    productId: hit.p.id,
    line: {
      variantId: l.variantId,
      sku: hit.v.sku,
      productName: hit.p.name,
      color: hit.v.color,
      size: hit.v.size,
      quantity: l.quantity,
      ...(unitPrice === undefined
        ? {}
        : { unitPrice, total: unitPrice * l.quantity, ...(l.discount === undefined ? {} : { discount: l.discount }) }),
      ...imageOf(hit.p),
    },
  };
}

/** Trường chung của dòng danh sách và dòng xuất nhập, chỉ những gì có giá trị. */
const about = (p: Phieu): Obj => ({
  code: p.code,
  at: p.at,
  warehouseId: p.warehouseId,
  warehouseName: warehouseName(p.warehouseId),
  direction: p.direction,
  source: p.source,
  note: p.note,
  orderNote: p.orderNote,
  createdByName: p.createdByName,
  customerName: p.customerName,
  orderCode: p.orderCode,
  orderId: p.orderId,
});

const editable = (p: Phieu) => manualSource(p.source) && p.documentId !== undefined;

function rowOf(p: Phieu): Obj {
  // Tổng chỉ có khi mọi dòng có giá (kiểm kho, dòng thiếu giá, thiếu quyền giá thì không).
  const prices = p.lines.map((l) => priceOf(p, l));
  const total = prices.every((x) => x !== undefined)
    ? p.lines.reduce((n, l, i) => n + (prices[i] ?? 0) * l.quantity, 0)
    : undefined;
  return {
    ...about(p),
    key: p.key,
    documentId: p.documentId,
    stocktakeId: p.stocktakeId,
    skus: p.lines.length,
    units: p.lines.reduce((n, l) => n + l.quantity, 0),
    total,
    ...(total === undefined || p.lines.every((l) => l.discount === undefined)
      ? {}
      : { discount: p.lines.reduce((n, l) => n + (l.discount ?? 0), 0) }),
    editable: editable(p),
  };
}

/** Lợi nhuận của phiếu xuất theo đơn: tiền bán trừ giá vốn, thiếu quyền giá hay thiếu giá vốn thì không có. */
function profitOf(p: Phieu): Obj {
  if (view.gia === false || p.source !== "delivery" || p.direction === "in") return {};
  let profit = 0;
  for (const l of p.lines) {
    const cost = find(l.variantId)?.v.costPrice;
    if (cost === undefined || l.unitPrice === undefined) return {};
    profit += (l.unitPrice - cost) * l.quantity;
  }
  return { profit };
}

function detailOf(p: Phieu): Obj {
  return {
    ...rowOf(p),
    ...profitOf(p),
    ...(editable(p) ? { version: p.version } : {}),
    // Dòng của phiếu (StockMoveLine) có productId, dòng xuất nhập (StockMoveLineItem) thì không.
    lines: p.lines.flatMap((l) => {
      const hit = lineOf(p, l);
      return hit === undefined ? [] : { ...hit.line, productId: hit.productId };
    }),
  };
}

function lineRows(p: Phieu): { productId: string; line: Obj }[] {
  return p.lines.flatMap((l) => {
    const hit = lineOf(p, l);
    if (hit === undefined) return [];
    return {
      productId: hit.productId,
      line: { ...about(p), ...hit.line, id: `${p.key}:${l.variantId}`, moveKey: p.key },
    };
  });
}

const DAY = 24 * HOUR;
/** Khoảng ngày như máy chủ: không gửi `from` thì 30 ngày trước `to`. */
function window_(q: URLSearchParams): { from: number; to: number } {
  const to = Date.parse(q.get("to") ?? new Date().toISOString());
  const from = q.get("from");
  return { from: from === null ? to - 30 * DAY : Date.parse(from), to };
}

/** Tham số máy chủ từ chối (400 invalid_input). */
function invalid(q: URLSearchParams): boolean {
  const limit = Number(q.get("limit") ?? "50");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return true;
  if ((q.get("code") ?? "").trim() !== "") return false;
  const { from, to } = window_(q);
  return !(from < to && to - from <= 366 * DAY);
}

function matches(q: URLSearchParams): Phieu[] {
  const { from, to } = window_(q);
  const code = (q.get("code") ?? "").trim().toUpperCase();
  const warehouseId = q.get("warehouseId");
  const direction = q.get("direction");
  const source = q.get("source");
  return PHIEU.filter((p) => {
    const at = Date.parse(p.at);
    return (
      // Gõ mã: khớp đúng mã phiếu hay mã đơn, không theo ngày.
      (code === "" ? at >= from && at < to : p.code === code || p.orderCode?.toUpperCase() === code) &&
      (warehouseId === null || p.warehouseId === warehouseId) &&
      (direction === null || p.direction === direction) &&
      (source === null || p.source === source)
    );
  }).sort((a, b) => b.at.localeCompare(a.at));
}

function paged(q: URLSearchParams, all: readonly Obj[]): Obj {
  const from = Number(q.get("cursor") ?? "0");
  const end = from + Number(q.get("limit") ?? "50");
  return { total: all.length, ...(end < all.length ? { nextCursor: String(end) } : {}), items: all.slice(from, end) };
}

/** Trả lời giả cho danh sách phiếu, một phiếu và dòng xuất nhập; undefined: đường khác. */
export function khoGia(method: string, url: URL): { status: number; body: unknown; hang?: true } | undefined {
  const call = `${method} ${url.pathname.replace("/api/v1", "")}`;
  const one = /^GET \/inventory\/moves\/([^/]+)$/u.exec(call)?.[1];
  if (one !== undefined) {
    if (view.che === "tai-xem") return { status: 0, body: null, hang: true };
    if (view.che === "loi-xem") return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
    if (view.kho === false) return { status: 403, body: { error: "forbidden", request_id: "qa-7f3a2c" } };
    const p = PHIEU.find((x) => x.key === decodeURIComponent(one));
    return p === undefined
      ? { status: 404, body: { error: "not_found", request_id: "qa-7f3a2c" } }
      : { status: 200, body: detailOf(p) };
  }
  const lines = call === "GET /inventory/move-lines";
  if (!lines && call !== "GET /inventory/moves") return undefined;
  const q = url.searchParams;
  const tab = lines ? "xnk" : "phieu";
  if (view.che === `tai-${tab}`) return { status: 0, body: null, hang: true };
  if (view.che === `loi-${tab}`) return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
  if (view.kho === false) return { status: 403, body: { error: "forbidden", request_id: "qa-7f3a2c" } };
  if (invalid(q)) return fail(400, "invalid_input");
  if (!lines) return { status: 200, body: paged(q, view.che === "rong-phieu" ? [] : matches(q).map(rowOf)) };
  const productId = q.get("productId");
  const variantId = q.get("variantId");
  const rows = matches(q)
    .flatMap(lineRows)
    .filter(
      (r) =>
        (productId === null || r.productId === productId) && (variantId === null || r.line.variantId === variantId),
    )
    .map((r) => r.line);
  return { status: 200, body: paged(q, rows) };
}
