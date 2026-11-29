// Luật thuần của màn Tồn kho (Task 572; mockup ux-2911 mục 6, HV18, đối chiếu Nhanh 8): gom các mã size-màu theo mẫu
// và tính "Tồn trong kho". Số gốc do máy chủ tính (listBalances); ở đây chỉ cộng và đổi chữ.
import type { Balance, BalanceProduct, ProductCover } from "../../api";

/** Tồn trong kho = Tồn − Đang giao (trên kệ còn bao nhiêu; ghi chú Nhanh stock-state-model.md: 2 − 8 = −6). */
export function inShelf(b: Pick<Balance, "onHand" | "inTransit">): number {
  return b.onHand - b.inTransit;
}

export interface ProductGroup {
  code: string;
  name: string;
  /** Các mã đã tải (dòng con khi mở). */
  variants: Balance[];
  /** Số mã của mẫu có số dư ở kho (máy chủ, Task 597); không có tổng của máy chủ thì là số mã đã tải. */
  variantCount: number;
  cover?: ProductCover;
  onHand: number;
  damaged: number;
  held: number;
  inTransit: number;
  available: number;
  inShelf: number;
  /** Số mã có thể bán âm (thiếu so với phần giữ). */
  shortCount: number;
  /** Mọi mã đều ngừng bán (mẫu hay biến thể). */
  discontinuedAll: boolean;
}

/**
 * Gom theo mã mẫu, giữ thứ tự mẫu xuất hiện đầu tiên và thứ tự mã trong mẫu. `products` (BalancePage.products, Task
 * 597): số cộng của MỌI mã của mẫu ở kho do máy chủ tính, thay số cộng các mã đã tải; mẫu không có ở đó thì cộng mã đã
 * tải.
 */
export function groupByProduct(rows: readonly Balance[], products: readonly BalanceProduct[] = []): ProductGroup[] {
  const by = new Map<string, ProductGroup>();
  for (const b of rows) {
    let g = by.get(b.productCode);
    if (g === undefined) {
      g = {
        code: b.productCode,
        name: b.productName,
        variants: [],
        variantCount: 0,
        onHand: 0,
        damaged: 0,
        held: 0,
        inTransit: 0,
        available: 0,
        inShelf: 0,
        shortCount: 0,
        discontinuedAll: true,
      };
      by.set(b.productCode, g);
    }
    g.variants.push(b);
    g.variantCount += 1;
    g.onHand += b.onHand;
    g.damaged += b.damaged;
    g.held += b.held;
    g.inTransit += b.inTransit;
    g.available += b.available;
    g.inShelf += inShelf(b);
    if (b.available < 0) g.shortCount += 1;
    if (!(b.productStatus === "discontinued" || b.variantStatus === "discontinued")) g.discontinuedAll = false;
  }
  const totals = new Map(products.map((p) => [p.productCode, p]));
  return [...by.values()].map((g) => {
    const t = totals.get(g.code);
    if (t === undefined) return g;
    return {
      ...g,
      variantCount: t.variantCount,
      cover: t.cover,
      onHand: t.onHand,
      damaged: t.damaged,
      held: t.held,
      inTransit: t.inTransit,
      available: t.available,
      inShelf: inShelf(t),
      shortCount: t.shortCount,
      discontinuedAll: t.discontinued,
    };
  });
}
