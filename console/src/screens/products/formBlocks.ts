// Ô "đặt cho mọi dòng" của form sản phẩm (giá nhập, giá bán, khối lượng).
import type { Draft, VariantRow } from "./editRules";

/** Đổi bản nháp: giá trị mới, hay hàm chạy trên bản mới nhất (chọn giá trị trả về sau một lần gọi máy chủ). */
export type Change = (next: Draft | ((d: Draft) => Draft)) => void;

export interface Bulk {
  price: string;
  costPrice: string;
  weight: string;
}
export type BulkKey = keyof Bulk;

/** Giá trị chung của mọi dòng; các dòng khác nhau hay chưa có dòng → "". */
export function commonOf(d: Draft, key: BulkKey): string {
  const first = d.rows[0]?.[key] ?? "";
  return d.rows.every((r) => r[key] === first) ? first : "";
}

/** Đặt một ô cho mọi dòng; để trống thì không đổi. */
export function setAll(d: Draft, key: BulkKey | "opening", value: string): Draft {
  return value.trim() === "" ? d : { ...d, rows: d.rows.map((r) => ({ ...r, [key]: value.trim() })) };
}

/** Dòng vừa sinh ra (chưa có ở bản trước) lấy giá, khối lượng đang gõ ở ô chung; dòng cũ để nguyên, kể cả ô vừa xóa. */
export function fillNew(before: Draft, d: Draft, bulk: Bulk): Draft {
  const old = new Set(before.rows.map((r) => r.key));
  const fill = (r: VariantRow): VariantRow =>
    old.has(r.key)
      ? r
      : {
          ...r,
          price: r.price === "" ? bulk.price : r.price,
          costPrice: r.costPrice === "" ? bulk.costPrice : r.costPrice,
          weight: r.weight === "" ? bulk.weight : r.weight,
        };
  return { ...d, rows: d.rows.map(fill) };
}
