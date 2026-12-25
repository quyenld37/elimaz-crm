// Dòng danh sách của đúng một sản phẩm: chỗ có Giá vốn và các số tồn của từng sản phẩm con.
import type { Product } from "../../api";
import { listProductRows, type ProductRowApi } from "../../shared/productRows";
import { STATUSES } from "./productRules";

export async function fetchProductRow(
  product: Pick<Product, "id" | "code">,
  warehouseId?: string,
): Promise<ProductRowApi | null> {
  const page = await listProductRows({
    code: product.code,
    status: [...STATUSES],
    limit: 50,
    ...(warehouseId === undefined ? {} : { warehouseId }),
  });
  return page.items.find((r) => r.id === product.id) ?? null;
}
