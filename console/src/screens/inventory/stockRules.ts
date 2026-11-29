// Luật thuần của màn Tồn kho (Task 572; mockup ux-2911 mục 6, HV18, đối chiếu Nhanh 8): gom các mã size-màu theo mẫu
// và tính "Tồn trong kho". Số gốc do máy chủ tính (listBalances); ở đây chỉ cộng và đổi chữ.
import type { Balance } from "../../api";

/** Tồn trong kho = Tồn − Đang giao (trên kệ còn bao nhiêu; ghi chú Nhanh stock-state-model.md: 2 − 8 = −6). */
export function inShelf(b: Pick<Balance, "onHand" | "inTransit">): number {
  return b.onHand - b.inTransit;
}

export interface ProductGroup {
  code: string;
  name: string;
  variants: Balance[];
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

/** Gom theo mã mẫu, giữ thứ tự mẫu xuất hiện đầu tiên và thứ tự mã trong mẫu. */
export function groupByProduct(rows: readonly Balance[]): ProductGroup[] {
  const by = new Map<string, ProductGroup>();
  for (const b of rows) {
    let g = by.get(b.productCode);
    if (g === undefined) {
      g = {
        code: b.productCode,
        name: b.productName,
        variants: [],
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
    g.onHand += b.onHand;
    g.damaged += b.damaged;
    g.held += b.held;
    g.inTransit += b.inTransit;
    g.available += b.available;
    g.inShelf += inShelf(b);
    if (b.available < 0) g.shortCount += 1;
    if (!(b.productStatus === "discontinued" || b.variantStatus === "discontinued")) g.discontinuedAll = false;
  }
  return [...by.values()];
}
