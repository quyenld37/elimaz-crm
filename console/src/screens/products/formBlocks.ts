// Ô "đặt cho mọi dòng" của form sản phẩm (giá nhập, giá bán, khối lượng).
import { rowHas, type Draft, type VariantRow } from "./editRules";

/** Đổi bản nháp: giá trị mới, hay hàm chạy trên bản mới nhất (chọn giá trị trả về sau một lần gọi máy chủ). */
export type Change = (next: Draft | ((d: Draft) => Draft)) => void;

export interface Bulk {
  price: string;
  costPrice: string;
  weight: string;
}
export type BulkKey = keyof Bulk;

/** Giá trị chung của các dòng; các dòng khác nhau hay chưa có dòng → "". */
export function commonOf({ rows }: Pick<Draft, "rows">, key: BulkKey): string {
  const first = rows[0]?.[key] ?? "";
  return rows.every((r) => r[key] === first) ? first : "";
}

/** Đặt một ô cho mọi dòng; để trống thì không đổi. */
export function setAll(d: Draft, key: BulkKey | "opening", value: string): Draft {
  return value.trim() === "" ? d : { ...d, rows: d.rows.map((r) => ({ ...r, [key]: value.trim() })) };
}

/**
 * Dòng vừa sinh ra (chưa có ở bản trước) lấy giá, khối lượng theo các dòng cùng size; không có thì theo các dòng cùng
 * màu, rồi tới ô chung. Dòng cũ để nguyên, kể cả ô vừa xóa.
 */
export function fillNew(before: Draft, d: Draft, bulk: Bulk): Draft {
  const old = new Set(before.rows.map((r) => r.key));
  const fill = (r: VariantRow): VariantRow => {
    if (old.has(r.key)) return r;
    const sameSize = { rows: before.rows.filter((x) => rowHas(x, "size", r.size)) };
    const sameColor = { rows: before.rows.filter((x) => rowHas(x, "color", r.color)) };
    const value = (key: BulkKey) => r[key] || commonOf(sameSize, key) || commonOf(sameColor, key) || bulk[key];
    return { ...r, price: value("price"), costPrice: value("costPrice"), weight: value("weight") };
  };
  return { ...d, rows: d.rows.map(fill) };
}
