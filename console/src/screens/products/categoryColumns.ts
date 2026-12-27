// Các cột của bảng danh mục (máy tính), đúng thứ tự của Nhanh.
import type { ColumnSpec } from "../../shared/khung";

export const CATEGORY_COLUMNS_KEY = "crm.danh-muc.cot";

export type CategoryColumnId = "index" | "name" | "code" | "image" | "icon" | "status" | "position" | "count" | "menu";

export const CATEGORY_COLUMNS: readonly ColumnSpec<CategoryColumnId>[] = [
  { id: "index", label: "#", width: 40, fixed: true },
  { id: "name", label: "Tên", width: 150, flex: true, locked: true },
  { id: "code", label: "Mã", width: 180 },
  { id: "image", label: "Ảnh", width: 64 },
  { id: "icon", label: "Icon", width: 64 },
  { id: "status", label: "Trạng thái", width: 112 },
  { id: "position", label: "Thứ tự", width: 136 },
  { id: "count", label: "Số SP", width: 64 },
  { id: "menu", label: "Thao tác dòng", width: 44, locked: true, pin: "end" },
];

/** Dưới 1100px: còn tên (mã dồn xuống dưới), thứ tự, số sản phẩm. */
export const TIGHT_HIDDEN: readonly CategoryColumnId[] = ["code", "image", "icon", "status"];
