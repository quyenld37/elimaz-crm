// Luật thuần của màn Tồn kho (Task 572): Tồn trong kho = Tồn − Đang giao; gom các mã size-màu theo mẫu.
import { describe, expect, it } from "vitest";
import type { Balance } from "../../api";
import { groupByProduct, inShelf } from "./stockRules";

const ZERO = { onHand: 0, held: 0, inTransit: 0, damaged: 0, available: 0 };

function bal(sku: string, code: string, s: Partial<Balance> = {}): Balance {
  const n = { ...ZERO, ...s };
  return {
    variantId: `v-${sku}`,
    sku,
    barcode: "2000000000015",
    productCode: code,
    productName: `Mẫu ${code}`,
    color: "Đen",
    size: "M",
    productStatus: "active",
    variantStatus: "active",
    ...n,
    available: n.onHand - n.damaged - n.held - n.inTransit,
  };
}

describe("inShelf", () => {
  it("Tồn trong kho = Tồn − Đang giao, có thể âm (đúng mẫu Nhanh 2 − 8)", () => {
    expect(inShelf(bal("A", "A", { onHand: 10, inTransit: 3 }))).toBe(7);
    expect(inShelf(bal("A", "A", { onHand: 2, inTransit: 8 }))).toBe(-6);
    expect(inShelf(bal("A", "A"))).toBe(0);
  });
});

describe("groupByProduct", () => {
  it("rỗng → rỗng", () => {
    expect(groupByProduct([])).toEqual([]);
  });

  it("cộng các cột theo mẫu, giữ thứ tự mẫu xuất hiện đầu tiên và thứ tự mã", () => {
    const g = groupByProduct([
      bal("A-S", "A", { onHand: 10, damaged: 1, held: 2, inTransit: 3 }),
      bal("B-M", "B", { onHand: 5 }),
      bal("A-M", "A", { onHand: 12, held: 1 }),
    ]);
    expect(g.map((x) => x.code)).toEqual(["A", "B"]);
    const a = g[0];
    expect(a?.variants.map((v) => v.sku)).toEqual(["A-S", "A-M"]);
    expect(a).toMatchObject({
      name: "Mẫu A",
      onHand: 22,
      damaged: 1,
      held: 3,
      inTransit: 3,
      available: 15,
      inShelf: 19,
    });
  });

  it("đếm mã thiếu so với phần giữ và mã ngừng bán; mẫu thiếu khi có mã thiếu", () => {
    const g = groupByProduct([
      bal("Q-S", "Q", { onHand: 0, held: 2 }),
      bal("Q-M", "Q", { onHand: 5 }),
      bal("Q-L", "Q", { onHand: 1, variantStatus: "discontinued" }),
    ]);
    expect(g[0]).toMatchObject({ shortCount: 1, discontinuedAll: false, available: 4 });
  });

  it("tất cả mã ngừng bán → mẫu ngừng bán; mẫu hết hàng khi có thể bán = 0", () => {
    const g = groupByProduct([bal("Z-S", "Z", { productStatus: "discontinued" })]);
    expect(g[0]).toMatchObject({ discontinuedAll: true, available: 0 });
  });
});
