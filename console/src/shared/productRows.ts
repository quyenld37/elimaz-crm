// Danh sách sản phẩm kèm từng màu, size, giá và tồn (listProducts, include=variants). Màn Sản phẩm và form phiếu kho cùng
// đọc.
import {
  listProducts,
  type ListProductsData,
  type ProductListItem,
  type ProductListVariant,
  type ProductStatus,
  type VariantStock,
} from "../api";
import { unwrap } from "../app/errors";

export type SaleStatus = ProductStatus;
/** Thiếu quyền xem giá: không có costPrice, avgCost. Thiếu quyền xem kho: không có stock. */
export type VariantRowApi = ProductListVariant;
export type { VariantStock };
export type ProductRowApi = ProductListItem & { variants: VariantRowApi[] };
type ListQuery = NonNullable<ListProductsData["query"]>;
export type ProductSort = NonNullable<ListQuery["sort"]>;
export type ProductQuery = Omit<ListQuery, "include" | "limit"> & { limit: number };

/** Không truyền `status` thì máy chủ bỏ sản phẩm Ngừng bán, như Nhanh. */
export const listProductRows = async (q: ProductQuery) => {
  const page = await unwrap(listProducts({ query: { include: "variants", ...q } }));
  return { ...page, items: page.items.map((i): ProductRowApi => ({ ...i, variants: i.variants ?? [] })) };
};
