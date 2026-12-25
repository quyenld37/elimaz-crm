// Danh sách sản phẩm giả cho hồ sơ "thuong" của dev:gia: 65 sản phẩm, mấy dòng đầu là ca khó. Lọc, sắp xếp, phân trang
// chạy trong bộ nhớ. Câu trả lời theo kiểu của client sinh
// (src/api), tsc kiểm hình dạng.
// Thử thiếu quyền, đang tải, lỗi: POST /api/v1/gia/san-pham {"kho": false, "gia": false, "che": "tai" | "loi"}; gửi {} là
// về như đầu (rồi tải lại trang). Popup chi tiết: "che": "tai-chi-tiet" | "loi-chi-tiet" (sản phẩm), "tai-xnk" | "loi-xnk";
// "sua": false là chỉ xem; "motKho": true là shop một kho. 404: mở ?xem=<id không có>.
// Xóa, Đã xóa: "che": "tai-xoa" | "loi-xoa" | "rong-xoa" (tab Đã xóa); {"loi": "xoa" | "khoi-phuc"} là mất kết nối khi ghi;
// POST /api/v1/gia/san-pham/nguoi-khac {"code": "EA27.001"} rồi xóa hay khôi phục thì báo 409, thêm "xoa": true là người
// khác vừa xóa (hay vừa khôi phục) sản phẩm đó. Còn tồn: EA27.001; tồn 0: EA27.005; không ảnh: EA27.004; tên dài: EA27.003.
// Đã xóa có 55 dòng: EA27.101 tên dài, EA27.102 không ảnh, EA27.155 quá 30 ngày (trang 2).
import type {
  DeletedItem,
  ProductPage,
  ProductStatus,
  StockMoveLineItem,
  StockMoveLinePage,
  VariantStatus,
  VariantStock as Stock,
} from "../src/api/index.ts";
import { listFake, subtree } from "./fakeDanhMuc.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
  hang?: true;
}

const IMG = "https://pos.nvncdn.com/01693a-220244/ps/";
const PHOTOS = [
  "EA27-044-SM-DAI-TAY-LINEN-NU-XANH-S.jpg",
  "EA27-043-SM-DAI-TAY-THO-BOI-NU-BE-S.png",
  "EA27-032-SM-DAI-TAY-TO-GAM-NU-DO-S.png",
  "EA27-007-SO-MI-DAI-TAY-SOI-TRE-NU-TRANG-S.png",
  "EA27-038-SM-DAI-TAY-SATIN-NU-DEN-S.png",
  "EA27-039-SM-DAI-TAY-THO-BOI-THEU-NU-HONG-S.png",
];
const COLORS = [
  "Đen",
  "Trắng",
  "Be",
  "Xanh",
  "Đỏ",
  "Hồng",
  "Vàng",
  "Nâu",
  "Xám",
  "Tím",
  "Cam",
  "Rêu",
  "Kem",
  "Ghi",
  "Xanh than",
  "Xanh ngọc",
  "Đỏ đô",
  "Hồng phấn",
  "Vàng bơ",
  "Nâu tây",
  "Be sữa",
  "Trắng ngà",
  "Xanh bơ",
  "Xanh baby",
  "Cam đất",
  "Tím khoai môn",
  "Đỏ cherry",
  "Kẻ caro xanh trắng",
  "Hoa nhí nền đen",
  "Xanh rêu đậm pha ánh kim tuyến",
];
const SIZES = ["S", "M", "L", "XL", "XXL"];
const NAMES = [
  "Sơ mi dài tay linen nữ",
  "Sơ mi dài tay thô boi nữ",
  "Chân váy chữ A công sở",
  "Đầm suông cổ vuông",
  "Quần tây ống đứng nữ",
  "Áo thun cổ tròn cotton",
  "Áo khoác dạ dáng lửng",
];
const NAME_120 =
  "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối chất lụa Hàn mềm không nhăn màu be sữa bản giới hạn".slice(
    0,
    120,
  );

export const id = (kind: number, i: number) =>
  `0195f3b2-0000-7000-8000-${kind.toString(16).padStart(2, "0")}${i.toString(16).padStart(10, "0")}`;

export const WAREHOUSES = [
  { id: id(0x71, 0), code: "ELIMAZ", name: "ELIMAZ", status: "active" },
  { id: id(0x71, 1), code: "HD", name: "Kho Hà Đông", status: "active" },
];

export interface Variant {
  id: string;
  sku: string;
  barcode: string;
  color: string;
  size: string;
  price: number;
  costPrice?: number;
  avgCost?: number;
  status: VariantStatus;
  version?: number;
  weightGrams?: number;
  /** Tồn theo từng kho, cùng thứ tự WAREHOUSES. */
  at: readonly Stock[];
}
interface PostedMove {
  at: string;
  code: string;
  warehouseId: string;
  variantId: string;
  quantity: number;
  unitPrice?: number;
  note: string;
}
export interface Product {
  id: string;
  code: string;
  name: string;
  status: ProductStatus;
  categoryId: string;
  updatedAt: string;
  photo?: string;
  version?: number;
  measureCm?: Obj;
  tagIds?: string[];
  attributeValueIds?: string[];
  images?: { id: string; fileId: string; color?: string; url: string }[];
  /** Sản phẩm vừa thêm trên màn: đúng các dòng nhập đã ghi sổ, không bịa thêm. */
  moves?: PostedMove[];
  variants: Variant[];
}

/** available = tồn - đang giao - tạm giữ - lỗi. */
export function stockOf(onHand: number, inTransit = 0, held = 0, damaged = 0): Stock {
  return {
    onHand,
    inTransit,
    onShelf: onHand - inTransit,
    held,
    damaged,
    available: onHand - inTransit - held - damaged,
  };
}

/** Kho chính: vài dòng có hàng đang giao, tạm giữ; không quá số tồn. */
function spread(onHand: number, i: number): Stock {
  return stockOf(onHand, onHand > 2 && i % 4 === 0 ? 1 : 0, onHand > 2 && i % 5 === 0 ? 2 : 0);
}

interface Spec {
  name?: string;
  status?: ProductStatus;
  colors?: number;
  sizes?: number;
  noPhoto?: boolean;
  noCost?: boolean;
  stock?: (i: number) => [Stock, Stock];
}
const SPECIAL: readonly Spec[] = [
  { name: "Khăn lụa vuông", colors: 1, sizes: 1 },
  { name: "Áo thun cotton 30 màu", colors: 30, sizes: 5, status: "active" },
  { name: NAME_120, status: "active" },
  { name: "Sản phẩm chưa có ảnh", noPhoto: true },
  { name: "Quần jean đã hết tồn", status: "out_of_stock", stock: () => [stockOf(0), stockOf(0)] },
  { name: "Đầm giữ quá số tồn", status: "active", colors: 1, sizes: 2, stock: () => [stockOf(2, 1, 4), stockOf(0)] },
  { name: "Hàng mới chưa nhập kho", status: "draft", noCost: true, stock: () => [stockOf(0), stockOf(0)] },
  { name: "Áo len đã ngừng bán", status: "discontinued" },
];

function product(n: number): Product {
  const s = SPECIAL[n] ?? {};
  const code = `EA27.${String(n + 1).padStart(3, "0")}`;
  const price = 199_000 + (n % 9) * 30_000;
  const colors = s.colors ?? 1 + (n % 3);
  const sizes = s.sizes ?? 2 + (n % 3);
  const variants = COLORS.slice(0, colors).flatMap((color, c) =>
    SIZES.slice(0, sizes).map((size, z) => {
      const i = c * sizes + z;
      const cost = s.noCost === true ? {} : { avgCost: Math.round(price * 0.45) + (z % 2) * 5_000 };
      return {
        id: id(0x62, n * 1000 + i),
        sku: `${code}-${String(c + 1).padStart(2, "0")}-${size}`,
        barcode: `893${String(n * 1000 + i).padStart(10, "0")}`,
        color,
        size,
        price: price + (z >= 3 ? 20_000 : 0),
        weightGrams: 220 + (z >= 3 ? 30 : 0),
        costPrice: Math.round(price * 0.4),
        ...cost,
        status: n === 1 && i === 7 ? ("discontinued" as const) : ("active" as const),
        at: s.stock?.(i) ?? [spread((i * 7 + n + 5) % 23, i), stockOf((i + n) % 6)],
      };
    }),
  );
  return {
    id: id(0x63, n),
    code,
    name: s.name ?? `${NAMES[n % NAMES.length] ?? ""} ${code}`,
    status: s.status ?? (n % 13 === 12 ? "discontinued" : n % 4 === 1 ? "active" : "draft"),
    categoryId: id(0x61, [1, 2, 3, 4, 5, 6][n % 6] ?? 1), // thứ tự dòng của CATEGORIES ở fakeDanhMuc
    ...(n % 2 === 0 ? { tagIds: [id(0x82, n % 3)], measureCm: { length: 30, width: 22.5, height: 4 } } : {}),
    updatedAt: new Date(Date.UTC(2026, 11, 24) - n * 3_600_000).toISOString(),
    ...(s.noPhoto === true ? {} : { photo: `${IMG}${PHOTOS[n % PHOTOS.length] ?? ""}` }),
    variants,
  };
}
export const PRODUCTS = Array.from({ length: 65 }, (_, n) => product(n));

const DAY = 86_400_000;
export interface Deleted {
  p: Product;
  deletedAt: number;
}
/** "Đã xóa": mới xóa trước. Dòng cuối quá 30 ngày (màn mở lâu; máy chủ thật không còn trả dòng đó). */
export const DELETED: Deleted[] = Array.from({ length: 55 }, (_, i) => {
  const p = product(100 + i);
  if (i === 0) p.name = NAME_120;
  if (i === 1) delete p.photo;
  return { p, deletedAt: Date.now() - (i === 54 ? 31 * DAY : i * (DAY / 2) + 60_000) };
});

/** Chuyển sản phẩm vào "Đã xóa"; version tăng. */
export function trash(p: Product): Deleted {
  PRODUCTS.splice(PRODUCTS.indexOf(p), 1);
  p.version = (p.version ?? 1) + 1;
  const d = { p, deletedAt: Date.now() };
  DELETED.unshift(d);
  return d;
}

export function untrash(d: Deleted): Product {
  DELETED.splice(DELETED.indexOf(d), 1);
  d.p.version = (d.p.version ?? 1) + 1;
  d.p.updatedAt = new Date().toISOString();
  PRODUCTS.unshift(d.p);
  return d.p;
}

export const restoreExpiredFake = (d: Deleted) => Date.now() - d.deletedAt >= 30 * DAY;

/** Trường `cover` của mẫu; mẫu chưa có ảnh thì vắng trường, như máy chủ. */
function cover(p: Product): Pick<DeletedItem, "cover"> {
  if (p.photo === undefined || p.photo === "") return {};
  return { cover: { imageId: p.id, status: "ready", variants: [{ width: 160, format: "jpeg", url: p.photo }] } };
}

export function deletedItem({ p, deletedAt }: Deleted): DeletedItem {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    version: p.version ?? 1,
    deletedAt: new Date(deletedAt).toISOString(),
    restoreUntil: new Date(deletedAt + 30 * DAY).toISOString(),
    ...cover(p),
  };
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/giu, "d")
    .toLowerCase();

export let view: { kho?: boolean; gia?: boolean; sua?: boolean; che?: string; motKho?: boolean } = {};

function sumOf(stocks: readonly Stock[]): Stock {
  return stocks.reduce(
    (a, b) => stockOf(a.onHand + b.onHand, a.inTransit + b.inTransit, a.held + b.held, a.damaged + b.damaged),
    stockOf(0),
  );
}

function page(q: URLSearchParams): ProductPage {
  const at = WAREHOUSES.findIndex((w) => w.id === q.get("warehouseId"));
  const words = fold(q.get("q") ?? "").split(/\s+/u);
  const code = fold(q.get("code") ?? "");
  const statuses = q.getAll("status");
  const category = q.get("categoryId");
  const inCategory = subtree(category ?? "");
  const stockFilter = q.get("stock");
  const rows = PRODUCTS.map((p) => ({
    p,
    variants: p.variants.map((v) => ({
      v,
      stock: at < 0 ? sumOf(view.motKho === true ? v.at.slice(0, 1) : v.at) : (v.at[at] ?? stockOf(0)),
    })),
  })).filter(({ p, variants }) => {
    const hay = fold(`${p.code} ${p.name} ${p.variants.map((v) => v.sku).join(" ")}`);
    if (!words.every((w) => hay.includes(w))) return false;
    if (code !== "" && ![p.code, ...p.variants.flatMap((v) => [v.sku, v.barcode])].some((x) => fold(x) === code))
      return false;
    // Gõ đúng mã thì ra cả hàng Ngừng bán, như máy chủ.
    if (statuses.length === 0 ? p.status === "discontinued" && code === "" : !statuses.includes(p.status)) return false;
    if (category !== null && !inCategory.has(p.categoryId)) return false;
    const total = sumOf(variants.map((x) => x.stock));
    if (stockFilter === "in_stock" && total.onHand <= 0) return false;
    return !(stockFilter === "available" && total.available <= 0);
  });

  const sort = q.get("sort") ?? "updated";
  const dir = q.get("dir") === "desc" ? -1 : 1;
  const key = ({ p, variants }: (typeof rows)[number]): string | number | undefined => {
    const min = (xs: readonly (number | undefined)[]) => {
      const have = xs.filter((x) => x !== undefined);
      return have.length === 0 ? undefined : Math.min(...have);
    };
    if (sort === "code") return p.code;
    if (sort === "name") return fold(p.name);
    if (sort === "cost") return min(p.variants.map((v) => v.avgCost));
    if (sort === "price") return min(p.variants.map((v) => v.price));
    if (sort === "onHand") return sumOf(variants.map((x) => x.stock)).onHand;
    return undefined;
  };
  if (sort !== "updated") {
    rows.sort((x, y) => {
      const a = key(x);
      const b = key(y);
      // Chưa có giá vốn luôn đứng cuối.
      if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
      return dir * (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
    });
  }

  const from = Number(q.get("cursor") ?? "0");
  const end = from + Number(q.get("limit") ?? "50");
  const kho = view.kho !== false;
  const gia = view.gia !== false;
  return {
    total: rows.length,
    ...(end < rows.length ? { nextCursor: String(end) } : {}),
    items: rows.slice(from, end).map(({ p, variants }) => {
      const prices = p.variants.map((v) => v.price);
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        categoryId: p.categoryId,
        categoryPath: [],
        variantCount: variants.length,
        minPrice: Math.min(...prices),
        maxPrice: Math.max(...prices),
        updatedAt: p.updatedAt,
        ...cover(p),
        variants: variants.map(({ v, stock }) => ({
          id: v.id,
          sku: v.sku,
          barcode: v.barcode,
          color: v.color,
          size: v.size,
          price: v.price,
          status: v.status,
          // Thiếu quyền xem giá, hay chưa có số: không có trường (không phải 0, không phải null).
          ...(gia && v.costPrice !== undefined ? { costPrice: v.costPrice } : {}),
          ...(gia && v.avgCost !== undefined ? { avgCost: v.avgCost } : {}),
          ...(kho ? { stock } : {}),
        })),
      };
    }),
  };
}

/** Tab XNK: mỗi sản phẩm con có hàng vài lần nhập, xuất; mới nhất trước. */
function moves(q: URLSearchParams): StockMoveLinePage {
  const p = PRODUCTS.find((x) => x.id === q.get("productId"));
  const sources = ["supplier", "delivery", "delivery", "stocktake", "other"] as const;
  const variants = (p?.variants ?? []).filter((v) => q.get("variantId") === null || v.id === q.get("variantId"));
  const posted = (p?.moves ?? []).flatMap((m, n): StockMoveLineItem | never[] => {
    const v = variants.find((x) => x.id === m.variantId);
    if (v === undefined) return [];
    const { unitPrice, ...move } = m;
    return {
      ...move,
      id: `${v.id}:${String(n)}`,
      warehouseName: WAREHOUSES.find((w) => w.id === m.warehouseId)?.name ?? "",
      direction: "in",
      source: "supplier",
      sku: v.sku,
      productName: p?.name ?? "",
      color: v.color,
      size: v.size,
      ...(unitPrice === undefined || view.gia === false ? {} : { unitPrice, total: unitPrice * m.quantity }),
      createdByName: "Quyên",
      moveKey: `doc:${m.code}`,
    };
  });
  const made = (p?.moves === undefined ? variants : []).flatMap((v, i) =>
    Array.from({ length: p?.status === "draft" && i > 0 ? 0 : 3 + (i % 3) }, (_, n): StockMoveLineItem => {
      const source = sources[(i + n) % sources.length] ?? "other";
      const direction = source === "supplier" || (source === "stocktake" && i % 2 === 0) ? "in" : "out";
      const quantity = 1 + ((i + n * 7) % 9);
      const warehouse = WAREHOUSES[view.motKho === true ? 0 : n % 2];
      // Giá của phiếu tay là giá nhập: thiếu quyền xem giá thì không trả.
      const unitPrice = source === "delivery" ? v.price : view.gia === false ? undefined : v.costPrice;
      const at = new Date(Date.UTC(2026, 11, 23) - (n * 9 + (i % 9)) * 86_400_000 - i * 60_000).toISOString();
      return {
        id: `${v.id}:${String(n)}`,
        at,
        warehouseId: warehouse?.id ?? "",
        warehouseName: warehouse?.name ?? "",
        direction,
        source,
        variantId: v.id,
        sku: v.sku,
        productName: p?.name ?? "",
        color: v.color,
        size: v.size,
        quantity,
        ...(unitPrice === undefined || source === "stocktake" ? {} : { unitPrice, total: unitPrice * quantity }),
        note: n === 0 && i === 0 ? "Nhập tồn đầu khi thêm sản phẩm mới có thuộc tính" : "",
        createdByName: "Thủ kho (giả)",
        ...(source === "delivery" ? { orderCode: `DH${String(1000 + i * 10 + n)}`, customerName: "Khách giả" } : {}),
        moveKey: `doc:${v.id}:${String(n)}`,
        code: `${direction === "in" ? "PN" : "PX"}${String(5000 + i * 10 + n)}`,
      };
    }),
  );
  const all = [...posted, ...made];
  all.sort((a, b) => b.at.localeCompare(a.at));
  const from = Number(q.get("cursor") ?? "0");
  const end = from + Number(q.get("limit") ?? "50");
  return {
    total: all.length,
    ...(end < all.length ? { nextCursor: String(end) } : {}),
    items: all.slice(from, end),
  };
}

/** Bỏ khỏi /api/v1/me các quyền đang thử là thiếu. */
export function sanPhamGrants(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const off = [
    ...(view.kho === false ? ["inventory.read"] : []),
    ...(view.gia === false ? ["catalog.cost.read"] : []),
    ...(view.sua === false ? ["catalog.manage"] : []),
  ];
  return {
    ...body,
    grants: body.grants.filter(
      (g: unknown) => !(typeof g === "object" && g !== null && "permission" in g && off.includes(String(g.permission))),
    ),
  };
}

/** Trả lời giả cho các đường của danh sách sản phẩm; undefined: đường khác, để bộ sinh theo schema lo. */
export function sanPhamGia(method: string, url: URL, body: Obj): Reply | undefined {
  const call = `${method} ${url.pathname.replace("/api/v1", "")}`;
  const ok = (b: unknown): Reply => ({ status: 200, body: b });
  switch (call) {
    case "POST /gia/san-pham":
      view = body;
      return ok(view);
    case "GET /catalog/products":
      if (view.che === "tai") return { status: 0, body: null, hang: true };
      if (view.che === "loi") return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
      return ok(page(url.searchParams));
    case "GET /catalog/deleted-products":
      if (view.che === "tai-xoa") return { status: 0, body: null, hang: true };
      if (view.che === "loi-xoa") return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
      return ok(view.che === "rong-xoa" ? [] : DELETED.map(deletedItem));
    case "GET /catalog/categories":
      if (view.che === "tai-dm") return { status: 0, body: null, hang: true };
      if (view.che === "loi-dm") return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
      return ok(view.che === "rong-dm" ? [] : listFake(PRODUCTS.map((p) => p.categoryId)));
    case "GET /inventory/warehouses":
      return ok(view.motKho === true ? WAREHOUSES.slice(0, 1) : WAREHOUSES);
    case "GET /inventory/move-lines":
      if (view.che === "tai-xnk") return { status: 0, body: null, hang: true };
      if (view.che === "loi-xnk") return { status: 500, body: { error: "internal", request_id: "qa-7f3a2c" } };
      if (view.kho === false) return { status: 403, body: { error: "forbidden", request_id: "qa-7f3a2c" } };
      return ok(moves(url.searchParams));
    default:
      return undefined;
  }
}
