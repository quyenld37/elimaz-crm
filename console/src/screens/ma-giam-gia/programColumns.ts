// Các cột của danh sách coupon, tên và thứ tự như Nhanh.
import type { ColumnSpec, LaterColumn } from "../../shared/khung";

export type ProgramColumnId =
  "program" | "terms" | "period" | "quantity" | "used" | "given" | "value" | "max" | "length" | "prefix" | "status";

export const PROGRAM_COLUMNS_KEY = "crm.coupon.cot";
export const PROGRAM_COLUMNS: readonly ColumnSpec<ProgramColumnId>[] = [
  { id: "program", label: "Chương trình", width: 190, flex: true, locked: true },
  { id: "terms", label: "Sản phẩm/Mô tả", width: 180 },
  { id: "period", label: "Thời hạn", width: 108 },
  { id: "quantity", label: "Số coupon", width: 76 },
  { id: "used", label: "Số lần đã sử dụng", width: 88 },
  { id: "given", label: "Đã tặng", width: 60 },
  { id: "value", label: "Giá trị", width: 88 },
  { id: "max", label: "Giá trị tối đa", width: 92 },
  { id: "length", label: "Độ dài", width: 56 },
  { id: "prefix", label: "Tiền tố", width: 72 },
  { id: "status", label: "Trạng thái", width: 184, locked: true, pin: "end" },
];
/** Cột tự ẩn khi màn hẹp: số đã có trong cột mô tả hoặc ít dùng. */
export const NARROW_HIDDEN: readonly ProgramColumnId[] = ["given", "value", "max", "length", "prefix"];
export const LATER_COLUMNS: readonly LaterColumn<ProgramColumnId>[] = [
  { after: "program", label: "Ảnh" },
  { after: "prefix", label: "Hậu tố" },
  { after: "prefix", label: "Người tạo" },
];
