// Sản phẩm trên phiếu kho: tìm đúng mã, câu chặn theo trạng thái, giá điền sẵn.
import type { StockMoveLine } from "../../api";
import { moneyInput } from "../../shared/khung";
import type { ProductRowApi, SaleStatus, VariantRowApi } from "../../shared/productRows";
import type { EditLine } from "./documentRules";

export const ALL_STATUSES: SaleStatus[] = ["draft", "active", "discontinued", "out_of_stock"];

export function variantByCode(
  products: readonly ProductRowApi[],
  code: string,
): { product: ProductRowApi; variant: VariantRowApi } | undefined {
  const want = code.toLowerCase();
  for (const product of products) {
    const variant = product.variants.find((v) => v.sku.toLowerCase() === want || v.barcode.toLowerCase() === want);
    if (variant !== undefined) return { product, variant };
  }
  return undefined;
}

/** Sản phẩm Ngừng bán, Hết hàng không lên phiếu được; null: được. */
export function blockedText(p: ProductRowApi, v: VariantRowApi | undefined, verb: string): string | null {
  const status =
    p.status === "discontinued" || v?.status === "discontinued"
      ? "Ngừng bán"
      : p.status === "out_of_stock"
        ? "Hết hàng"
        : null;
  return status === null ? null : `Sản phẩm đang ${status}, đổi trạng thái ở Sản phẩm để ${verb} kho`;
}

/** Giá điền sẵn: Giá nhập của sản phẩm; thiếu quyền xem giá thì máy chủ không trả, để trống. */
export const costText = (v: VariantRowApi) => moneyInput(v.costPrice);

/** Dòng của phiếu đã ghi sổ thành dòng đang soạn; không thấy giá thì ô giá để trống. */
export const moveEditLines = (lines: readonly StockMoveLine[], seeCost: boolean): EditLine[] =>
  lines.map((l) => ({ variantId: l.variantId, qty: String(l.quantity), cost: seeCost ? moneyInput(l.unitPrice) : "" }));
