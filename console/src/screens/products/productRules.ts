// Luật hiển thị của màn Danh sách sản phẩm (kế hoạch M1 Task 50; mockup docs/mockups/m1/san-pham-danh-sach.html).
// Tìm không dấu, lọc danh mục gồm con, tính "có thể bán" đều ở API (catalog.ListProducts); ở đây chỉ dựng chữ.
import type { Tone } from "../../ui";
import type {
  Category,
  FileVariant,
  ProductCover,
  ProductListItem,
  ProductSizeStock,
  ProductStatus,
  Warehouse,
} from "../../api";

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** Tiền (số nguyên đồng) kiểu "350.000 ₫". */
export function formatMoney(v: number): string {
  return `${NUM.format(v)} ₫`;
}

/** Một giá, hay khoảng "thấp – cao" khi các biến thể khác giá; mẫu chưa có biến thể → "—". */
export function priceText(p: ProductListItem): string {
  if (p.minPrice === undefined || p.maxPrice === undefined) return "—";
  if (p.minPrice === p.maxPrice) return formatMoney(p.minPrice);
  return `${formatMoney(p.minPrice)} – ${formatMoney(p.maxPrice)}`;
}

export interface AvailableView {
  text: string;
  tone: "short" | "zero" | "normal";
  note?: string;
}

/**
 * Cột "Có thể bán" (chỉ có khi gửi warehouseId). Âm (kiểm kho đếm thiếu, Q8) → đỏ kèm "Thiếu N so với phần giữ";
 * 0 của mẫu đang bán → "Hết hàng".
 */
export function availableView(p: ProductListItem): AvailableView | null {
  const a = p.available;
  if (a === undefined) return null;
  if (a < 0) return { text: `−${NUM.format(-a)}`, tone: "short", note: `Thiếu ${NUM.format(-a)} so với phần giữ` };
  if (a === 0 && p.status === "active") return { text: "0", tone: "zero", note: "Hết hàng" };
  return { text: NUM.format(a), tone: "normal" };
}

/** Chữ trên chip trạng thái của dòng. */
/** Chip trạng thái mẫu (ux-0312, sáu tông): đang bán = xong tốt, nháp = mới (chưa đăng), ngừng bán = đã tắt. */
export const STATUS_CHIP: Readonly<Record<ProductStatus, { label: string; tone: Tone }>> = {
  active: { label: "Đang bán", tone: "success" },
  draft: { label: "Nháp · ẩn với khách", tone: "new" },
  discontinued: { label: "Ngừng bán", tone: "off" },
};

export const STATUSES: readonly ProductStatus[] = ["active", "draft", "discontinued"];

export interface Option {
  id: string;
  label: string;
}

/** Danh mục đang dùng theo cây (con ngay sau cha, xếp theo position rồi tên), nhãn "Cha > Con". */
export function categoryOptions(cats: readonly Category[]): Option[] {
  const active = cats.filter((c) => c.status === "active");
  const byParent = new Map<string, Category[]>();
  for (const c of active) {
    const k = c.parentId ?? "";
    byParent.set(k, [...(byParent.get(k) ?? []), c]);
  }
  const out: Option[] = [];
  const walk = (parent: string, prefix: string) => {
    const kids = [...(byParent.get(parent) ?? [])].sort(
      (a, b) => a.position - b.position || a.name.localeCompare(b.name, "vi"),
    );
    for (const c of kids) {
      const label = prefix === "" ? c.name : `${prefix} > ${c.name}`;
      out.push({ id: c.id, label });
      walk(c.id, label);
    }
  };
  walk("", "");
  return out;
}

/**
 * Kho để tính "Có thể bán": kho đang dùng trong danh sách listWarehouses trả (máy chủ đã lọc theo inventory.read, kể
 * cả quyền toàn shop), theo thứ tự API, nhãn là tên kho (E-07 review độc lập M1; thay cách tạm của Task 50).
 */
export function warehouseOptions(warehouses: readonly Warehouse[]): Option[] {
  return warehouses.filter((w) => w.status === "active").map((w) => ({ id: w.id, label: w.name }));
}

/** Nhãn lọc nhanh (S1): "" là tất cả; ba trạng thái; ba lọc theo tồn ở kho đang chọn; thiếu ảnh. */
export type QuickKey = "" | ProductStatus | "low" | "out" | "shortage" | "noimage";
export const QUICK_KEYS: readonly QuickKey[] = [
  "",
  "active",
  "draft",
  "discontinued",
  "low",
  "out",
  "shortage",
  "noimage",
];
/** Ba nhãn chỉ có khi có kho tính (máy chủ đòi warehouseId đi cùng stock). */
export const STOCK_QUICK: readonly QuickKey[] = ["low", "out", "shortage"];
export const QUICK_LABEL: Readonly<Record<QuickKey, string>> = {
  "": "Tất cả",
  active: "Đang bán",
  draft: "Nháp",
  discontinued: "Ngừng bán",
  low: "Sắp hết",
  out: "Hết hàng",
  shortage: "Thiếu so với phần giữ",
  noimage: "Thiếu ảnh",
};
const QUICK_URL: Readonly<Record<QuickKey, string>> = {
  "": "",
  active: "dang-ban",
  draft: "nhap",
  discontinued: "ngung-ban",
  low: "sap-het",
  out: "het-hang",
  shortage: "thieu",
  noimage: "thieu-anh",
};

export interface Filters {
  q: string;
  quick: QuickKey;
  categoryId: string;
  tagId: string;
  warehouseId: string;
}

export const DEFAULT_FILTERS: Filters = { q: "", quick: "", categoryId: "", tagId: "", warehouseId: "" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOr = (v: string | null) => (v !== null && UUID.test(v) ? v : "");
/** Giới hạn của tham số q trong hợp đồng listProducts. */
export const MAX_Q = 100;

function readQuick(v: string | null, hasWarehouse: boolean): QuickKey {
  const k = QUICK_KEYS.find((q) => q !== "" && QUICK_URL[q] === v) ?? "";
  return !hasWarehouse && STOCK_QUICK.includes(k) ? "" : k;
}

/** Bộ lọc từ URL; giá trị lạ bị bỏ (API sẽ từ chối), kho phải là kho có quyền, mặc định kho đầu. */
export function readFilters(sp: URLSearchParams, warehouses: readonly string[]): Filters {
  const kho = sp.get("kho");
  const warehouseId = kho !== null && warehouses.includes(kho) ? kho : (warehouses[0] ?? "");
  return {
    q: (sp.get("q") ?? "").slice(0, MAX_Q),
    quick: readQuick(sp.get("loc"), warehouseId !== ""),
    categoryId: uuidOr(sp.get("category")),
    tagId: uuidOr(sp.get("tag")),
    warehouseId,
  };
}

export type ListView = "table" | "grid";
export type ListTab = "list" | "deleted";

/** Cách xem trên URL (HV17): "?xem=luoi" là lưới ảnh; thiếu hay lạ là bảng. */
export function readView(sp: URLSearchParams): ListView {
  return sp.get("xem") === "luoi" ? "grid" : "table";
}

/** Thẻ trên URL (HV23): "?tab=da-xoa" là Đã xóa. */
export function readTab(sp: URLSearchParams): ListTab {
  return sp.get("tab") === "da-xoa" ? "deleted" : "list";
}

export function writeFilters(f: Filters, mode: { view?: ListView; tab?: ListTab } = {}): URLSearchParams {
  const sp = new URLSearchParams();
  if (mode.view === "grid") sp.set("xem", "luoi");
  if (mode.tab === "deleted") sp.set("tab", "da-xoa");
  if (f.q !== "") sp.set("q", f.q);
  if (f.quick !== "") sp.set("loc", QUICK_URL[f.quick]);
  if (f.categoryId !== "") sp.set("category", f.categoryId);
  if (f.tagId !== "") sp.set("tag", f.tagId);
  if (f.warehouseId !== "") sp.set("kho", f.warehouseId);
  return sp;
}

/** Có lọc hay tìm (kho chỉ là cách tính cột, không phải bộ lọc). */
export function hasFilters(f: Filters): boolean {
  return f.q.trim() !== "" || f.quick !== "" || f.categoryId !== "" || f.tagId !== "";
}

export interface FilterNames {
  category: ReadonlyMap<string, string>;
  tag: ReadonlyMap<string, string>;
}

/** Câu "Đang lọc: …" của trạng thái E (không tính ô tìm, đã nằm trong tiêu đề). */
export function filterSummary(f: Filters, names: FilterNames): string {
  const parts: string[] = [];
  if (f.quick !== "") parts.push(QUICK_LABEL[f.quick]);
  if (f.categoryId !== "") parts.push(`danh mục ${names.category.get(f.categoryId) ?? "đã chọn"}`);
  if (f.tagId !== "") parts.push(`nhãn ${names.tag.get(f.tagId) ?? "đã chọn"}`);
  return parts.join(", ");
}

export type CoverPicture =
  | { kind: "none" }
  | { kind: "lost" }
  | { kind: "ready"; sources: { type: string; srcSet: string }[]; src: string; srcSet: string };

const srcSetOf = (vs: readonly FileVariant[]) =>
  [...vs]
    .sort((a, b) => a.width - b.width)
    .map((v) => `${v.url} ${String(v.width)}w`)
    .join(", ");

/** Ảnh bìa: chưa có, mất (ô trống có ghi chú), hay <picture> avif → webp → jpeg. */
export function coverPicture(cover: ProductCover | undefined): CoverPicture {
  if (cover === undefined) return { kind: "none" };
  const vs = cover.status === "ready" ? (cover.variants ?? []) : [];
  if (vs.length === 0) return { kind: "lost" };
  const of = (f: FileVariant["format"]) => vs.filter((v) => v.format === f);
  const sources = (["avif", "webp"] as const)
    .filter((f) => of(f).length > 0)
    .map((f) => ({ type: `image/${f}`, srcSet: srcSetOf(of(f)) }));
  const base = of("jpeg").length > 0 ? of("jpeg") : vs;
  const smallest = [...base].sort((a, b) => a.width - b.width).at(0);
  if (smallest === undefined) return { kind: "lost" };
  return { kind: "ready", sources, src: smallest.url, srcSet: srcSetOf(base) };
}

/** Địa chỉ ảnh bìa cho lưới ảnh: bản jpeg nhỏ nhất rộng từ `target` px trở lên, không có thì bản to nhất; không có ảnh → undefined. */
export function coverUrl(cover: ProductCover | undefined, target: number): string | undefined {
  const vs = cover?.status === "ready" ? (cover.variants ?? []) : [];
  const base = vs.filter((v) => v.format === "jpeg");
  const pool = [...(base.length > 0 ? base : vs)].sort((a, b) => a.width - b.width);
  return (pool.find((v) => v.width >= target) ?? pool.at(-1))?.url;
}

export interface SizeChip {
  size: string;
  text: string;
  tone: "ok" | "low" | "out";
}

/** Ô size của cột "Size còn bán được": hết (0) chỉ ghi tên size, từ 2 trở xuống (kể cả âm) là sắp hết. */
export function sizeChips(sizes: readonly ProductSizeStock[] | undefined): SizeChip[] {
  return (sizes ?? []).map((s) => {
    if (s.available === 0) return { size: s.size, text: `${s.size} 0`, tone: "out" };
    const n = s.available < 0 ? `−${NUM.format(-s.available)}` : NUM.format(s.available);
    return { size: s.size, text: `${s.size} ${n}`, tone: s.available <= 2 ? "low" : "ok" };
  });
}
