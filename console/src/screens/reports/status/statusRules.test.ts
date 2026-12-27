import { describe, expect, it } from "vitest";
import { STATUS_COLS, type StatusCol } from "../../../shared/orderReport";
import type { OrderStatusCell as Cell } from "../../../api";
import { compact, cvr, rowTotal } from "./statusRules";

function cells(on: Partial<Record<StatusCol, Cell>>): Record<StatusCol, Cell> {
  const out = {} as Record<StatusCol, Cell>;
  for (const c of STATUS_COLS) out[c] = on[c] ?? { orders: 0, amount: 0 };
  return out;
}
const one = { orders: 1, amount: 100_000 };
const all = () => cells(Object.fromEntries(STATUS_COLS.map((c) => [c, one])));
const n = (k: number) => ({ orders: k, amount: k * 100_000 });

describe("compact", () => {
  it("gộp đúng bảng của plan", () => {
    expect(compact(all())).toEqual({
      confirm: n(2),
      pack: n(4),
      ship: n(2),
      failed: n(1),
      done: n(1),
      cancel: n(4),
      return: n(3),
    });
  });
  it("Hết hàng nằm ở Hủy", () => {
    const c = compact(cells({ out_of_stock: one }));
    expect(c.cancel).toEqual(one);
    expect(c.confirm.orders + c.pack.orders).toBe(0);
  });
});

describe("rowTotal", () => {
  it("số đơn cộng đủ; tiền trừ cả nhóm Hủy và cả nhóm Chuyển hoàn", () => {
    const row = cells({
      new: one,
      packing: one,
      shipping: one,
      failed: one,
      delivered: one,
      out_of_stock: one,
      return_confirm: one,
    });
    expect(rowTotal(row)).toEqual({ orders: 7, amount: 500_000 });
  });
});

describe("cvr", () => {
  it("thành công chia đơn tạo; 0 đơn tạo thì không có", () => {
    expect(cvr(3, 4)).toBe(0.75);
    expect(cvr(0, 0)).toBeNull();
  });
});
