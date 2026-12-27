import { describe, expect, it } from "vitest";
import { signedQuantity } from "../../shared/moveLine";
import { profitPercent, profits, rangeText, stockByWarehouse } from "./detailRules";

const stock = (onHand: number, held = 0) => ({
  onHand,
  inTransit: 0,
  onShelf: onHand,
  held,
  damaged: 0,
  available: onHand - held,
});

describe("% lãi", () => {
  it("tính trên giá bán; giá bán 0 hay thiếu giá thì không tính", () => {
    expect(profitPercent(200_000, 90_000)).toBe(55);
    expect(profitPercent(100_000, 120_000)).toBe(-20);
    expect(profitPercent(0, 90_000)).toBeUndefined();
    expect(profitPercent(200_000, undefined)).toBeUndefined();
    expect(profitPercent(200_000, 0)).toBe(100);
  });

  it("hai số lẻ, bỏ số 0 thừa", () => {
    expect(rangeText([profitPercent(379_000, 110_000)], "%")).toBe("70,98%");
    expect(rangeText([profitPercent(200_000, 59_000)], "%")).toBe("70,5%");
  });

  it("ưu tiên Giá vốn, chưa có thì Giá nhập; dòng không tính được bỏ khỏi khoảng", () => {
    const rows = [
      { price: 200_000, avgCost: 100_000, costPrice: 50_000 },
      { price: 200_000, costPrice: 50_000 },
      { price: 0 },
    ];
    expect(profits(rows)).toEqual([50, 75, undefined]);
    expect(rangeText(profits(rows), "%")).toBe("50% – 75%");
    expect(rangeText([undefined], "%")).toBe("—");
  });
});

it("số lượng xuất nhập lấy dấu theo chiều", () => {
  expect(signedQuantity({ direction: "in", quantity: 3 })).toBe(3);
  expect(signedQuantity({ direction: "out", quantity: 3 })).toBe(-3);
});

it("tồn cộng theo từng kho và tổng; chọn một sản phẩm con thì chỉ cộng dòng đó", () => {
  const warehouses = [
    {
      id: "a",
      name: "A",
      variants: [
        { id: "1", stock: stock(5, 1) },
        { id: "2", stock: stock(3) },
      ],
    },
    { id: "b", name: "B", variants: [{ id: "1", stock: stock(2) }, { id: "2" }] },
  ];
  const all = stockByWarehouse(warehouses, "");
  expect(all.lines.map((l) => l.stock.onHand)).toEqual([8, 2]);
  expect(all.total).toMatchObject({ onHand: 10, held: 1, available: 9 });
  const one = stockByWarehouse(warehouses, "1");
  expect(one.lines.map((l) => l.stock.onHand)).toEqual([5, 2]);
  expect(one.total.available).toBe(6);
});
