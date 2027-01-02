// Chữ của tab Khuyến mại, Lịch sử sửa (plan việc 15).
import type { AuditLog, ProductPromotion, Variant } from "../../api";
import { formatMoney } from "../../shared/khung";
import { variantLabel } from "../../shared/moveLine";

export const PROMOTION_STATUS: Readonly<Record<ProductPromotion["status"], string>> = {
  draft: "Nháp",
  paused: "Tạm dừng",
  scheduled: "Sắp chạy",
  active: "Đang chạy",
  ended: "Đã kết thúc",
};
export const PROMOTION_KIND: Readonly<Record<ProductPromotion["kind"], string>> = {
  campaign: "Giảm giá",
  flash: "Flash sale",
};

/** Mức ưu đãi: "Giảm 20%" hay "Giá từ 199.000đ". */
export function promotionValue(p: Pick<ProductPromotion, "percent" | "salePrice">): string {
  if (p.percent !== undefined) return `Giảm ${String(p.percent)}%`;
  return p.salePrice === undefined ? "—" : `Giá từ ${formatMoney(p.salePrice)}`;
}

/** Sản phẩm con của một dòng lịch sử; dòng của sản phẩm cha thì vắng. */
export function historyVariant(r: AuditLog, variants: readonly Variant[]): string | undefined {
  if (r.entityType !== "catalog.variant") return undefined;
  const v = variants.find((x) => x.id === r.entityId);
  return v === undefined ? undefined : variantLabel(v);
}
