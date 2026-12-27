// Các cột của tab Sản phẩm xuất nhập kho (máy tính).
import type { ColumnSpec, LaterColumn } from "../../shared/khung";

export const LINE_COLUMNS_KEY = "crm.kho.xnk.cot";

export type LineColumnId =
  "id" | "warehouse" | "sku" | "name" | "units" | "price" | "total" | "note" | "by" | "customer";

export const LINE_COLUMNS: readonly ColumnSpec<LineColumnId>[] = [
  { id: "id", label: "ID", width: 120, locked: true },
  { id: "warehouse", label: "Kho hàng", width: 124 },
  { id: "sku", label: "Mã", width: 140 },
  { id: "name", label: "Sản phẩm", width: 180, flex: true, locked: true },
  { id: "units", label: "SL", width: 60, locked: true },
  { id: "price", label: "Giá", width: 100 },
  { id: "total", label: "Tổng tiền", width: 112 },
  { id: "note", label: "Ghi chú", width: 144 },
  { id: "by", label: "Người tạo", width: 100 },
  { id: "customer", label: "Khách hàng", width: 128 },
];

/** Màn dưới 1440px tự ẩn các cột này. */
export const NARROW_HIDDEN: readonly LineColumnId[] = ["by", "customer"];

/** Dưới 1100px: mã, giá, người dồn xuống cột bên cạnh. */
export const TIGHT_HIDDEN: readonly LineColumnId[] = ["sku", "price", "note", "by", "customer"];

/** Cột của Nhanh CRM chưa làm: hiện trong nút Cột, có khóa. */
export const LATER_COLUMNS: readonly LaterColumn<LineColumnId>[] = [
  { after: "customer", label: "Lô" },
  { after: "customer", label: "Đơn vị tính" },
  { after: "customer", label: "Giá vốn" },
  { after: "customer", label: "Chiết khấu" },
  { after: "customer", label: "Số hóa đơn VAT" },
];
