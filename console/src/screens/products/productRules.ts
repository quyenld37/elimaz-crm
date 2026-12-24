// Luật hiển thị của màn Danh sách sản phẩm.
// Tìm không dấu, lọc danh mục gồm con, tính "có thể bán" đều ở API (catalog.ListProducts); ở đây chỉ dựng chữ.
// Task 723 (giao diện bước 4): sắc trạng thái theo khung (Hue), bỏ lưới ảnh (điều phối chốt V1 #5).
import type { Hue } from "../../shared/khung";
import type { Category, FileVariant, ProductCover, ProductListItem, Warehouse } from "../../api";
import { formatCount, formatMoney } from "../../shared/khung";
import type { SaleStatus, VariantStock } from "./pendingApi";

/** Một giá, hay khoảng "thấp – cao" khi các biến thể khác giá; mẫu chưa có biến thể → "—". */
export function priceText(p: Pick<ProductListItem, "minPrice" | "maxPrice">): string {
  if (p.minPrice === undefined || p.maxPrice === undefined) return "—";
  if (p.minPrice === p.maxPrice) return formatMoney(p.minPrice);
  return `${formatMoney(p.minPrice)} – ${formatMoney(p.maxPrice)}`;
}

export interface AvailableView {
  text: string;
  tone: "short" | "zero" | "normal";
  note?: string;
}

/** Cột "Có thể bán": 0 → "Hết hàng"; âm (kiểm kho đếm thiếu, Q8) → kèm số thiếu. */
export function availableView(a: number): AvailableView {
  if (a < 0) return { text: `−${formatCount(-a)}`, tone: "short", note: `Thiếu ${formatCount(-a)}` };
  if (a === 0) return { text: "Hết hàng", tone: "zero" };
  return { text: formatCount(a), tone: "normal" };
}

/** Số của dòng cha: cộng các con. */
export function sumStock(rows: readonly { stock?: VariantStock }[]): VariantStock {
  const out: VariantStock = { onHand: 0, inTransit: 0, onShelf: 0, held: 0, damaged: 0, available: 0 };
  for (const { stock } of rows) {
    if (stock === undefined) continue;
    out.onHand += stock.onHand;
    out.inTransit += stock.inTransit;
    out.onShelf += stock.onShelf;
    out.held += stock.held;
    out.damaged += stock.damaged;
    out.available += stock.available;
  }
  return out;
}

/** Khoảng thấp – cao của các con có số; không con nào có → rỗng. */
export function priceRange(values: readonly (number | undefined)[]): Pick<ProductListItem, "minPrice" | "maxPrice"> {
  const have = values.filter((v) => v !== undefined);
  return have.length === 0 ? {} : { minPrice: Math.min(...have), maxPrice: Math.max(...have) };
}

/** Bốn trạng thái bán, đúng tên của Nhanh. */
export const STATUS_CHIP: Readonly<Record<SaleStatus, { label: string; hue: Hue }>> = {
  draft: { label: "Mới", hue: "violet" },
  active: { label: "Đang bán", hue: "green" },
  discontinued: { label: "Ngừng bán", hue: "gray" },
  out_of_stock: { label: "Hết hàng", hue: "orange" },
};

export const STATUSES: readonly SaleStatus[] = ["draft", "active", "discontinued", "out_of_stock"];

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
 * cả quyền toàn shop), theo thứ tự API, nhãn là tên kho.
 */
export function warehouseOptions(warehouses: readonly Warehouse[]): Option[] {
  return warehouses.filter((w) => w.status === "active").map((w) => ({ id: w.id, label: w.name }));
}

/** Giới hạn của tham số q trong hợp đồng listProducts. */
export const MAX_Q = 100;

export type ListTab = "list" | "deleted";

/** Thẻ trên URL: "?tab=da-xoa" là Đã xóa. */
export function readTab(sp: URLSearchParams): ListTab {
  return sp.get("tab") === "da-xoa" ? "deleted" : "list";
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

/**
 * Chồng con trỏ sau khi sang trang `to` (trang hiện tại là phần tử cuối của `cursors`): lùi thì cắt bớt; tới thì thêm
 * `next` của trang đang xem, chưa có `next` (máy chủ báo hết) thì giữ nguyên.
 */
export function turnPage(cursors: readonly string[], to: number, next: string | undefined): string[] {
  const page = cursors.length - 1;
  if (to < page) return cursors.slice(0, to + 1);
  if (to > page && next !== undefined) return [...cursors, next];
  return [...cursors];
}
