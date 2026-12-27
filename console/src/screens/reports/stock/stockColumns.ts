// Cột của báo cáo Kho → Tồn theo trạng thái, đúng tên và thứ tự của Nhanh (plan docs/plan/bao-cao.md việc 5), và luật:
// Giá vốn cần catalog.cost.read; người chỉ xem tồn một số kho thì ô lọc chỉ có các kho đó.
import type { ColumnSpec } from "../../../shared/khung";
import type { ReportAccess } from "../reportAccess";
import { visibleColumns } from "../reportRules";

export interface StockColumn extends ColumnSpec {
  align?: "right";
}

const number = (id: string, label: string, width: number): StockColumn => ({ id, label, width, align: "right" });

const COLUMNS: readonly StockColumn[] = [
  { id: "no", label: "#", width: 52, fixed: true },
  // 160 + cột "#" ghim được trên điện thoại 375 và còn đủ chỗ cho cột tiền.
  { id: "product", label: "Sản phẩm", width: 160, flex: true, locked: true, pin: "start" },
  number("onHand", "Tồn", 84),
  number("held", "Tạm giữ", 92),
  number("inTransit", "Đang giao hàng", 104),
  number("available", "Có thể bán", 104),
  number("costValue", "Giá vốn", 152),
  number("saleValue", "Giá bán", 152),
];

export function stockColumnsFor(can: (permission: string) => boolean): StockColumn[] {
  return visibleColumns(COLUMNS, can);
}

export function stockWarehouses<T extends { id: string }>(
  list: readonly T[],
  access: Pick<ReportAccess, "inventoryAll" | "inventoryWarehouseIds">,
): T[] {
  return list.filter((w) => access.inventoryAll || access.inventoryWarehouseIds.includes(w.id));
}

/** Ô Tồn kho, ba mức như Nhanh: "" mọi dòng, Tồn khác 0, Có thể bán khác 0 (số âm cũng là khác 0). */
export const STOCK_FILTERS = [
  ["", "Mọi mức tồn"],
  ["con-ton", "Còn tồn"],
  ["con-ban", "Còn có thể bán"],
] as const;

/** Mức tồn gửi máy chủ của từng lựa chọn trên. */
export const STOCK_LEVEL = { "": "all", "con-ton": "on_hand", "con-ban": "available" } as const;

export function stockFilterOf(value: string | null): (typeof STOCK_FILTERS)[number][0] {
  return STOCK_FILTERS.find(([id]) => id === value)?.[0] ?? "";
}
