// Các cột của bảng Mẫu trả lời (máy tính).
import type { ColumnSpec } from "../../shared/khung";

export const TEMPLATE_COLUMNS_KEY = "crm.mau-tra-loi.cot";

export type TemplateColumnId = "shortcut" | "title" | "body" | "page" | "menu";

export const TEMPLATE_COLUMNS: readonly ColumnSpec<TemplateColumnId>[] = [
  { id: "shortcut", label: "Tên gọi tắt", width: 160, locked: true },
  { id: "title", label: "Tên mẫu", width: 208 },
  { id: "body", label: "Nội dung", width: 240, flex: true, locked: true },
  { id: "page", label: "Áp cho", width: 176 },
  { id: "menu", label: "Thao tác dòng", width: 96, locked: true, pin: "end" },
];

/** Dưới 1100px: cột trang dồn xuống dưới nội dung. */
export const TIGHT_HIDDEN: readonly TemplateColumnId[] = ["page"];
