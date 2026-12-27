// Các cột của bảng thuộc tính (máy tính), đúng thứ tự của Nhanh.
import type { ColumnSpec } from "../../shared/khung";

export const ATTRIBUTE_COLUMNS_KEY = "crm.thuoc-tinh.cot";

export type AttributeColumnId =
  "id" | "name" | "values" | "code" | "required" | "search" | "position" | "author" | "menu";

export const ATTRIBUTE_COLUMNS: readonly ColumnSpec<AttributeColumnId>[] = [
  { id: "id", label: "ID", width: 88 },
  { id: "name", label: "Tên", width: 180, flex: true, locked: true },
  { id: "values", label: "Giá trị", width: 80 },
  { id: "code", label: "Mã", width: 140 },
  { id: "required", label: "Bắt buộc nhập", width: 128 },
  { id: "search", label: "Tìm kiếm", width: 104 },
  { id: "position", label: "Thứ tự", width: 80 },
  { id: "author", label: "Người tạo", width: 112 },
  { id: "menu", label: "Thao tác dòng", width: 44, locked: true, pin: "end" },
];

/** Cột chưa có ở máy chủ. */
export const LOCKED_COLUMNS: readonly AttributeColumnId[] = ["required", "search", "author"];

/** Dưới 1100px: còn tên (mã dồn xuống dưới), số giá trị, thứ tự. */
export const TIGHT_HIDDEN: readonly AttributeColumnId[] = ["id", "code", ...LOCKED_COLUMNS];
