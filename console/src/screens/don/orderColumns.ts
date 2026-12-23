// Các cột của bảng đơn (máy tính). Mặc định là bố cục chủ shop chốt 23/12; cột `optional` bật ở nút Cột.
// Bật cột riêng thì phần đó thôi hiện ở cột gộp (OrderTable.tsx), để không lặp hai chỗ.
import type { ColumnSpec } from "../../shared/khung";

export const ORDER_COLUMNS_KEY = "crm.don.cot";

export type OrderColumnId =
  | "pick"
  | "code"
  | "created"
  | "source"
  | "customer"
  | "address"
  | "received"
  | "goods"
  | "price"
  | "qty"
  | "ship"
  | "note"
  | "total"
  | "discount"
  | "paid"
  | "collect"
  | "care"
  | "status";

export const ORDER_COLUMNS: readonly ColumnSpec<OrderColumnId>[] = [
  { id: "pick", label: "Chọn", width: 40, fixed: true },
  { id: "code", label: "ID", width: 112, locked: true, pin: "start" },
  { id: "created", label: "Ngày tạo", width: 128, optional: true },
  { id: "source", label: "Nguồn đơn hàng", width: 140, optional: true },
  { id: "customer", label: "Khách hàng", width: 160 },
  { id: "address", label: "Địa chỉ giao", width: 220, optional: true },
  { id: "received", label: "Đã nhận", width: 96, optional: true },
  { id: "goods", label: "Sản phẩm", width: 200, flex: true, locked: true },
  { id: "price", label: "Giá", width: 88 },
  { id: "qty", label: "SL", width: 48 },
  { id: "ship", label: "Vận chuyển", width: 160 },
  { id: "note", label: "Ghi chú", width: 180, optional: true },
  { id: "total", label: "Tổng đơn", width: 112, optional: true },
  { id: "discount", label: "Giảm giá", width: 104, optional: true },
  { id: "paid", label: "Đã trả", width: 104, optional: true },
  { id: "collect", label: "Tiền thu", width: 120 },
  { id: "care", label: "Nhân viên bán hàng", width: 160, optional: true },
  { id: "status", label: "Trạng thái", width: 188, pin: "end" },
];

/** Màn dưới 1440px tự ẩn cột này; nội dung dồn xuống dưới trạng thái. */
export const NARROW_HIDDEN: readonly OrderColumnId[] = ["ship"];
