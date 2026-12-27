// Các cột của tab Đã xóa (máy tính).
import type { ColumnSpec } from "../../shared/khung";

export const DELETED_COLUMNS_KEY = "crm.san-pham-da-xoa.cot";

export type DeletedColumnId = "image" | "code" | "name" | "deletedAt" | "restore";

export const DELETED_COLUMNS: readonly ColumnSpec<DeletedColumnId>[] = [
  { id: "image", label: "Ảnh", width: 58 },
  { id: "code", label: "Mã", width: 160 },
  { id: "name", label: "Tên", width: 140, flex: true, locked: true },
  { id: "deletedAt", label: "Ngày xóa", width: 112 },
  { id: "restore", label: "Khôi phục", width: 140, locked: true, pin: "end" },
];

/** Dưới 1100px: mã dồn xuống dưới tên. */
export const TIGHT_HIDDEN: readonly DeletedColumnId[] = ["code"];
