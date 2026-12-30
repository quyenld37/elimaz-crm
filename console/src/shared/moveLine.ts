// Một lần nhập hay xuất của một sản phẩm con: tab XNK của chi tiết sản phẩm và tab Sản phẩm xuất nhập kho của Kho dùng chung.

export type MoveSource = "delivery" | "supplier" | "stocktake" | "other" | "retail" | "retail_return";

export const MOVE_SOURCE_TEXT: Readonly<Record<MoveSource, string>> = {
  delivery: "Giao hàng",
  supplier: "Nhà cung cấp",
  stocktake: "Bù trừ kiểm kho",
  other: "Khác",
  retail: "Bán lẻ",
  retail_return: "Trả hàng",
};

export interface MoveLine {
  id: string;
  at: string;
  warehouseId: string;
  warehouseName: string;
  direction: "in" | "out";
  source: MoveSource;
  variantId: string;
  sku: string;
  productName: string;
  color: string;
  size: string;
  /** Luôn dương, dấu lấy từ direction. */
  quantity: number;
  unitPrice?: number;
  total?: number;
  note: string;
  createdByName?: string;
  customerName?: string;
  moveKey: string;
  code: string;
  orderCode?: string;
  /** Mã nội bộ của đơn, để mở đúng đơn (`/don?don=`). */
  orderId?: string;
}

export const variantLabel = (v: { color: string; size: string }) =>
  [v.color, v.size].filter((x) => x !== "").join(" · ");

export const signedQuantity = (l: Pick<MoveLine, "direction" | "quantity">) =>
  l.direction === "out" ? -l.quantity : l.quantity;
