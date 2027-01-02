// So hai đơn nghi trùng (plan don-hang.md, việc 12b): giống hệt hay chỉ chung vài sản phẩm.
import type { OrderListItem } from "../../api";

type Goods = Pick<OrderListItem, "lines" | "lineCount">;

/** SKU → tổng số lượng. */
const qtyOf = (o: Goods) => {
  const out = new Map<string, number>();
  for (const l of o.lines ?? []) out.set(l.sku, (out.get(l.sku) ?? 0) + l.qty);
  return out;
};
/** Máy chủ chỉ gửi 20 dòng đầu: thiếu dòng thì không dám nói giống hệt. */
const whole = (o: Goods) => o.lines?.length === (o.lineCount ?? o.lines?.length);

export const sharedSkus = (a: Goods, b: Goods): ReadonlySet<string> => {
  const mine = qtyOf(a);
  return new Set([...qtyOf(b).keys()].filter((sku) => mine.has(sku)));
};

export function sameGoods(a: Goods, b: Goods): boolean {
  const [x, y] = [qtyOf(a), qtyOf(b)];
  return whole(a) && whole(b) && x.size > 0 && x.size === y.size && [...x].every(([sku, n]) => y.get(sku) === n);
}

export function likeText(a: Goods, b: Goods): string {
  if (sameGoods(a, b)) return "Giống hệt";
  const n = sharedSkus(a, b).size;
  return n === 0 ? "Có sản phẩm chung" : `Chung ${String(n)} sản phẩm`;
}
