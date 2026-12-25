import { describe, expect, it } from "vitest";
import { stockColumnsFor, stockFilterOf, stockWarehouses } from "./stockColumns";

const can =
  (...has: string[]) =>
  (p: string) =>
    has.includes(p);
const ids = (c: (p: string) => boolean) => stockColumnsFor(c).map((s) => s.id);

describe("cột báo cáo Tồn kho theo quyền", () => {
  it("đủ quyền: đúng thứ tự plan", () => {
    expect(ids(can("catalog.cost.read"))).toEqual([
      "no",
      "product",
      "onHand",
      "held",
      "inTransit",
      "available",
      "costValue",
      "saleValue",
    ]);
  });

  it("thiếu catalog.cost.read: không có Giá vốn, vẫn có Giá bán", () => {
    expect(ids(can("report.inventory.read"))).not.toContain("costValue");
    expect(ids(can("report.inventory.read"))).toContain("saleValue");
  });
});

describe("kho được lọc", () => {
  const list = [{ id: "a" }, { id: "b" }];

  it("quyền toàn shop: mọi kho", () => {
    expect(stockWarehouses(list, { inventoryAll: true, inventoryWarehouseIds: [] })).toEqual(list);
  });

  it("quyền theo kho: chỉ kho được xem", () => {
    expect(stockWarehouses(list, { inventoryAll: false, inventoryWarehouseIds: ["b"] })).toEqual([{ id: "b" }]);
    expect(stockWarehouses(list, { inventoryAll: false, inventoryWarehouseIds: [] })).toEqual([]);
  });
});

describe("ô Tồn kho lấy từ đường link", () => {
  it("nhận hai mức của Nhanh, giá trị lạ là Tất cả", () => {
    expect(["con-ton", "con-ban"].map(stockFilterOf)).toEqual(["con-ton", "con-ban"]);
    expect(stockFilterOf("x")).toBe("");
    expect(stockFilterOf(null)).toBe("");
  });
});
