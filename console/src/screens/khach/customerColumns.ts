// Các cột của bảng khách (máy tính). Mặc định và tên cột theo plan việc 1; cột `optional` bật ở nút Cột.
import type { ColumnSpec, LaterColumn } from "../../shared/khung";

export const CUSTOMER_COLUMNS_KEY = "crm.khach.cot";

export type CustomerColumnId =
  | "code"
  | "name"
  | "address"
  | "phone"
  | "birthday"
  | "level"
  | "total"
  | "points"
  | "buys"
  | "last"
  | "cycle"
  | "idle"
  | "menu";

export const CUSTOMER_COLUMNS: readonly ColumnSpec<CustomerColumnId>[] = [
  { id: "code", label: "ID", width: 96, locked: true, pin: "start" },
  { id: "name", label: "Khách hàng", width: 180, flex: true, locked: true },
  { id: "address", label: "Địa chỉ", width: 204 },
  { id: "phone", label: "SĐT", width: 140 },
  { id: "birthday", label: "Ngày sinh", width: 112, optional: true },
  { id: "level", label: "Cấp độ", width: 112, optional: true },
  { id: "total", label: "Tổng tiền", width: 120 },
  { id: "points", label: "Điểm", width: 88, optional: true },
  { id: "buys", label: "Lần mua", width: 84 },
  { id: "last", label: "Ngày mua gần nhất", width: 144 },
  { id: "cycle", label: "Chu kỳ mua", width: 104, optional: true },
  { id: "idle", label: "Số ngày chưa mua", width: 140 },
  { id: "menu", label: "Menu dòng", width: 48, locked: true, pin: "end" },
];

/** Cột của Nhanh chưa làm: có ổ khóa trong nút Cột, đứng đúng chỗ như Nhanh. */
export const LATER_COLUMNS: readonly LaterColumn<CustomerColumnId>[] = [
  { after: "address", label: "Loại" },
  { after: "phone", label: "Email" },
  { after: "birthday", label: "Mã" },
  { after: "birthday", label: "Nhóm" },
  { after: "buys", label: "Số ngày mua hàng" },
  { after: "buys", label: "SL" },
  { after: "idle", label: "Mô tả" },
];

/** Màn dưới 1440px tự ẩn cột này; địa chỉ dồn xuống dưới tên. */
export const NARROW_HIDDEN: readonly CustomerColumnId[] = ["address"];
