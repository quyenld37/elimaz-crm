// Luật của popup chi tiết sản phẩm: % lãi, khoảng giá trị, tồn theo kho.
import { formatCount } from "../../shared/khung";
import type { VariantRowApi, VariantStock } from "../../shared/productRows";
import { sumStock } from "./productRules";

/** Phần trăm lãi trên giá bán, hai số lẻ như Nhanh. Giá bán 0 hay chưa có giá để so: không tính. */
export function profitPercent(price: number, cost: number | undefined): number | undefined {
  if (cost === undefined || price <= 0) return undefined;
  return Math.round(((price - cost) / price) * 10_000) / 100;
}

/** "12" hay "12 – 30" kèm đơn vị; không có số nào: "—". */
export function rangeText(values: readonly (number | undefined)[], unit: string): string {
  const have = values.filter((v) => v !== undefined);
  if (have.length === 0) return "—";
  const min = Math.min(...have);
  const max = Math.max(...have);
  return min === max ? `${formatCount(min)}${unit}` : `${formatCount(min)}${unit} – ${formatCount(max)}${unit}`;
}

/** % lãi của các sản phẩm con: so với Giá vốn, chưa nhập kho lần nào thì so với Giá nhập. */
export const profits = (rows: readonly Pick<VariantRowApi, "price" | "avgCost" | "costPrice">[]) =>
  rows.map((v) => profitPercent(v.price, v.avgCost ?? v.costPrice));

export interface WarehouseRows {
  id: string;
  name: string;
  variants: readonly Pick<VariantRowApi, "id" | "stock">[];
}

/** Mỗi kho một dòng và dòng tổng, của cả sản phẩm hay của một sản phẩm con. */
export function stockByWarehouse(
  warehouses: readonly WarehouseRows[],
  variantId: string,
): { lines: { id: string; name: string; stock: VariantStock }[]; total: VariantStock } {
  const lines = warehouses.map((w) => ({
    id: w.id,
    name: w.name,
    stock: sumStock(w.variants.filter((v) => variantId === "" || v.id === variantId)),
  }));
  return { lines, total: sumStock(lines) };
}

/** Thuộc tính đã chọn của sản phẩm, theo thứ tự của shop; thuộc tính không chọn giá trị nào thì không có dòng. */
export function chosenAttributes(
  attributes: readonly {
    id: string;
    name: string;
    position: number;
    values: readonly { id: string; value: string; position: number }[];
  }[],
  valueIds: readonly string[],
): { id: string; name: string; text: string }[] {
  const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;
  return [...attributes].sort(byPosition).flatMap((a) => {
    const text = a.values
      .filter((v) => valueIds.includes(v.id))
      .sort(byPosition)
      .map((v) => v.value)
      .join(", ");
    return text === "" ? [] : [{ id: a.id, name: a.name, text }];
  });
}
