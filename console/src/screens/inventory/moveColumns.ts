// Các cột của bảng phiếu (máy tính), đúng thứ tự của Nhanh. Cột tiền Nhanh gọi "Tổng tiền thanh toán"; CRM gọi "Tiền hàng"
// (chủ shop 31/12/2026): số này là giá trị hàng của phiếu, chưa trừ phí trả hàng, nên khác tiền trả khách.
import type { ColumnSpec, LaterColumn } from "../../shared/khung";

export const MOVE_COLUMNS_KEY = "crm.kho.phieu.cot";

export type MoveColumnId =
  "id" | "warehouse" | "kind" | "skus" | "units" | "total" | "discount" | "by" | "customer" | "note" | "menu";

export const MOVE_COLUMNS: readonly ColumnSpec<MoveColumnId>[] = [
  { id: "id", label: "ID", width: 132, locked: true },
  { id: "warehouse", label: "Kho hàng", width: 108 },
  { id: "kind", label: "Loại và kiểu", width: 144 },
  { id: "skus", label: "SP", width: 52 },
  { id: "units", label: "SL", width: 68 },
  { id: "total", label: "Tiền hàng", width: 124 },
  { id: "discount", label: "Chiết khấu", width: 104 },
  { id: "by", label: "Người tạo", width: 104 },
  { id: "customer", label: "Khách hàng", width: 132 },
  { id: "note", label: "Ghi chú", width: 160, flex: true },
  { id: "menu", label: "Thao tác dòng", width: 44, locked: true, pin: "end" },
];

/** Màn dưới 1440px tự ẩn các cột này. */
export const NARROW_HIDDEN: readonly MoveColumnId[] = ["discount", "by"];

/** Dưới 1100px: kho dồn xuống dưới loại, người tạo và khách dồn xuống dưới ghi chú. */
export const TIGHT_HIDDEN: readonly MoveColumnId[] = ["warehouse", "skus", "discount", "by", "customer"];

/** Cột của Nhanh CRM chưa làm: hiện trong nút Cột, có khóa. */
export const LATER_COLUMNS: readonly LaterColumn<MoveColumnId>[] = [{ after: "menu", label: "Đính kèm" }];
