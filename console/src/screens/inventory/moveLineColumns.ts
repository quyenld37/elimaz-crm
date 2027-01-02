// Các cột của tab Sản phẩm xuất nhập kho (máy tính).
import type { ColumnSpec, LaterColumn } from "../../shared/khung";

export const LINE_COLUMNS_KEY = "crm.kho.xnk.cot";

export type LineColumnId =
  "id" | "warehouse" | "sku" | "name" | "units" | "price" | "discount" | "total" | "note" | "by" | "customer";

export const LINE_COLUMNS: readonly ColumnSpec<LineColumnId>[] = [
  { id: "id", label: "ID", width: 116, locked: true },
  { id: "warehouse", label: "Kho hàng", width: 124 },
  { id: "sku", label: "Mã", width: 120 },
  { id: "name", label: "Sản phẩm", width: 160, flex: true, locked: true },
  { id: "units", label: "SL", width: 56, locked: true },
  { id: "price", label: "Giá", width: 92 },
  { id: "discount", label: "Chiết khấu", width: 92 },
  { id: "total", label: "Tổng tiền", width: 104 },
  { id: "note", label: "Ghi chú", width: 136 },
  { id: "by", label: "Người tạo", width: 92 },
  { id: "customer", label: "Khách hàng", width: 112 },
];

/** Màn dưới 1440px tự ẩn các cột này. */
export const NARROW_HIDDEN: readonly LineColumnId[] = ["discount", "by", "customer"];

/** Dưới 1100px: mã, giá, người dồn xuống cột bên cạnh. */
export const TIGHT_HIDDEN: readonly LineColumnId[] = ["sku", "price", "discount", "note", "by", "customer"];

/** Cột của Nhanh CRM chưa làm: hiện trong nút Cột, có khóa. */
export const LATER_COLUMNS: readonly LaterColumn<LineColumnId>[] = [
  { after: "customer", label: "Lô" },
  { after: "customer", label: "Đơn vị tính" },
  { after: "customer", label: "Giá vốn" },
  { after: "customer", label: "Số hóa đơn VAT" },
];
