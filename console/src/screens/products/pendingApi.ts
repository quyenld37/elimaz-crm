// Chỗ màn Sản phẩm cần mà API chưa có (plan docs/plan/ky-thuat/san-pham-man-hinh.md, việc 6): danh sách kèm từng màu,
// size, giá vốn, năm số tồn, trạng thái "Hết hàng", sắp xếp, lọc tồn, tổng số sản phẩm. Làm việc 6: thay bằng client
// sinh rồi xóa phần tương ứng.
import type { CreateProductRequest, Product, ProductListItem, UpdateProductRequest, VariantStatus } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import type { MoveLine } from "../../shared/moveLine";

export type SaleStatus = "draft" | "active" | "discontinued" | "out_of_stock"; // Mới, Đang bán, Ngừng bán, Hết hàng
export interface VariantStock {
  onHand: number;
  inTransit: number;
  onShelf: number;
  held: number;
  damaged: number;
  available: number;
}
export interface VariantRowApi {
  id: string;
  sku: string;
  barcode: string;
  color: string;
  size: string;
  price: number;
  /** Giá nhập gõ tay. Thiếu quyền xem giá: không có trường. */
  costPrice?: number;
  /** Giá vốn máy chủ tính; chưa nhập kho lần nào hay thiếu quyền: không có trường. */
  avgCost?: number;
  status: VariantStatus;
  /** Thiếu quyền xem kho: không có trường. */
  stock?: VariantStock;
}
export type ProductRowApi = Omit<ProductListItem, "status"> & { status: SaleStatus; variants: VariantRowApi[] };
export type ProductSort = "updated" | "code" | "name" | "cost" | "price" | "onHand";
export interface ProductQuery {
  q?: string;
  code?: string;
  status?: SaleStatus[];
  categoryId?: string;
  warehouseId?: string;
  stock?: "in_stock" | "available";
  sort?: ProductSort;
  dir?: "asc" | "desc";
  cursor?: string;
  limit: number;
}

/** Không truyền `status` thì máy chủ bỏ sản phẩm Ngừng bán, như Nhanh. */
export const listProductRows = (q: ProductQuery) =>
  unwrap(
    client.get<{ 200: { items: ProductRowApi[]; total: number; nextCursor?: string } }>({
      url: "/api/v1/catalog/products",
      query: { include: "variants", ...q },
    }),
  );

// Form thêm, sửa: máy chủ chưa nhận trạng thái "Hết hàng".
export type EditProduct = Omit<Product, "status"> & { status: SaleStatus };
export type NewProductBody = Omit<CreateProductRequest, "status"> & { status?: SaleStatus };
export type ProductPatch = Omit<UpdateProductRequest, "status"> & { status?: SaleStatus };

export const getEditProduct = (id: string) =>
  unwrap(client.get<{ 200: EditProduct }>({ url: "/api/v1/catalog/products/{id}", path: { id } }));
export const createEditProduct = (key: string, body: NewProductBody) =>
  unwrap(
    client.post<{ 201: EditProduct }>({
      url: "/api/v1/catalog/products",
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
export const updateEditProduct = (key: string, id: string, body: ProductPatch) =>
  unwrap(
    client.patch<{ 200: EditProduct }>({
      url: "/api/v1/catalog/products/{id}",
      path: { id },
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

// Tab XNK: máy chủ chưa có (plan kho-hang-may-chu.md, KHO-4: listStockMoveLines). `from`, `to` bỏ trống thì máy chủ lấy
// 30 ngày gần nhất.
export const listProductMoves = (q: {
  productId: string;
  variantId?: string;
  from?: string;
  cursor?: string;
  limit: number;
}) =>
  unwrap(
    client.get<{ 200: { items: MoveLine[]; total: number; nextCursor?: string } }>({
      url: "/api/v1/inventory/move-lines",
      query: q,
    }),
  );
