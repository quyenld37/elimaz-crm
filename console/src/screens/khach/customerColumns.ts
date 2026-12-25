// Các cột của bảng khách (máy tính). Mặc định và tên cột theo plan việc 1; cột `optional` bật ở nút Cột.
import type { ColumnSpec } from "../../shared/khung";

export const CUSTOMER_COLUMNS_KEY = "crm.khach.cot";

export type CustomerColumnId =
  "code" | "name" | "address" | "phone" | "birthday" | "total" | "buys" | "last" | "cycle" | "idle" | "menu";

export const CUSTOMER_COLUMNS: readonly ColumnSpec<CustomerColumnId>[] = [
  { id: "code", label: "ID", width: 96, locked: true, pin: "start" },
  { id: "name", label: "Khách hàng", width: 180, flex: true, locked: true },
  { id: "address", label: "Địa chỉ", width: 204 },
  { id: "phone", label: "SĐT", width: 140 },
  { id: "birthday", label: "Ngày sinh", width: 112, optional: true },
  { id: "total", label: "Tổng tiền", width: 120 },
  { id: "buys", label: "Lần mua", width: 84 },
  { id: "last", label: "Ngày mua gần nhất", width: 144 },
  { id: "cycle", label: "Chu kỳ mua", width: 104, optional: true },
  { id: "idle", label: "Số ngày chưa mua", width: 140 },
  { id: "menu", label: "Menu dòng", width: 48, locked: true, pin: "end" },
];

/** Màn dưới 1440px tự ẩn cột này; địa chỉ dồn xuống dưới tên. */
export const NARROW_HIDDEN: readonly CustomerColumnId[] = ["address"];
