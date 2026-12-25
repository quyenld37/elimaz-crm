// Các cột của bảng sản phẩm (máy tính), đúng thứ tự của Nhanh. Cột `optional` bật ở nút Cột.
import type { ColumnSpec, LaterColumn } from "../../shared/khung";
import type { ProductSort } from "../../shared/productRows";

export const PRODUCT_COLUMNS_KEY = "crm.san-pham.cot";

export type ProductColumnId =
  | "pick"
  | "id"
  | "image"
  | "barcode"
  | "code"
  | "name"
  | "cost"
  | "price"
  | "onHand"
  | "inTransit"
  | "onShelf"
  | "damaged"
  | "held"
  | "available"
  | "sale"
  | "menu";

export const PRODUCT_COLUMNS: readonly ColumnSpec<ProductColumnId>[] = [
  { id: "pick", label: "Chọn", width: 36, fixed: true },
  { id: "id", label: "ID", width: 128, optional: true },
  { id: "image", label: "Ảnh", width: 52 },
  { id: "barcode", label: "Mã vạch", width: 124 },
  { id: "code", label: "Mã", width: 132 },
  { id: "name", label: "Tên", width: 150, flex: true, locked: true },
  { id: "cost", label: "Giá vốn", width: 92 },
  { id: "price", label: "Giá bán", width: 92 },
  { id: "onHand", label: "Tồn", width: 56 },
  { id: "inTransit", label: "Đang giao hàng", width: 68 },
  { id: "onShelf", label: "Tồn trong kho", width: 64 },
  { id: "damaged", label: "Lỗi", width: 60, optional: true },
  { id: "held", label: "Tạm giữ", width: 60 },
  { id: "available", label: "Có thể bán", width: 84 },
  { id: "sale", label: "Bán", width: 116 },
  { id: "menu", label: "Thao tác dòng", width: 44, locked: true, pin: "end" },
];

/** Cột cần quyền xem kho. */
export const STOCK_COLUMNS: readonly ProductColumnId[] = [
  "onHand",
  "inTransit",
  "onShelf",
  "damaged",
  "held",
  "available",
];
/** Cột cần quyền xem giá nhập. */
export const COST_COLUMNS: readonly ProductColumnId[] = ["cost"];

/** Màn dưới 1440px tự ẩn các cột này; mã vạch dồn xuống dưới mã. */
export const NARROW_HIDDEN: readonly ProductColumnId[] = ["barcode", "inTransit", "onShelf", "held"];

/** Dưới 1100px (bảng chỉ còn chừng 460px): còn ảnh, tên, giá bán, có thể bán; mã và trạng thái dồn xuống dưới tên. */
export const TIGHT_HIDDEN: readonly ProductColumnId[] = [...NARROW_HIDDEN, "code", "cost", "onHand", "sale"];

/** Cột bấm tiêu đề để sắp xếp. */
export const SORT_OF: Partial<Record<ProductColumnId, ProductSort>> = {
  code: "code",
  name: "name",
  cost: "cost",
  price: "price",
  onHand: "onHand",
};

/** Cột của Nhanh máy chủ chưa có: hiện trong nút Cột, có khóa. */
export const LATER_COLUMNS: readonly LaterColumn<ProductColumnId>[] = [
  "Đơn vị tính",
  "Giá nhập",
  "Giá nhập + VAT",
  "Giá bán + VAT",
  "Giá sỉ",
  "Giá sỉ + VAT",
  "Tổng tồn",
  "Đang chuyển kho",
  "Bảo hành",
  "Địa chỉ bảo hành",
  "Tạm giữ linh kiện",
  "Chờ nhập",
  "Đặt trước",
].map((label) => ({ after: "menu", label }));
