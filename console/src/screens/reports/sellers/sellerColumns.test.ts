import { describe, expect, it } from "vitest";
import { sellerColumnsFor, sellerSort } from "./sellerColumns";

const can =
  (...has: string[]) =>
  (p: string) =>
    has.includes(p);
const all = can("catalog.cost.read", "report.inventory.read");
const ids = (c: (p: string) => boolean) => sellerColumnsFor(c).map((s) => s.id);

describe("cột báo cáo Bán chạy theo quyền", () => {
  it("đủ quyền: đúng thứ tự plan", () => {
    expect(ids(all)).toEqual([
      "no",
      "product",
      "image",
      "onHand",
      "sold",
      "soldAmount",
      "returnedAmount",
      "discount",
      "revenue",
      "profit",
    ]);
  });

  it("thiếu catalog.cost.read: không có Lợi nhuận; thiếu report.inventory.read: không có Tồn", () => {
    expect(ids(can("report.inventory.read"))).not.toContain("profit");
    expect(ids(can("catalog.cost.read"))).not.toContain("onHand");
  });
});

describe("cột sắp xếp lấy từ đường link", () => {
  it("mặc định SL bán giảm dần", () => {
    expect(sellerSort(null, null, all)).toEqual({ by: "sold", dir: "desc" });
    expect(sellerSort("name", "xyz", all)).toEqual({ by: "sold", dir: "desc" });
  });

  it("nhận bốn cột, hai chiều", () => {
    for (const by of ["sold", "discount", "revenue", "profit"]) {
      expect(sellerSort(by, "tang", all)).toEqual({ by, dir: "asc" });
      expect(sellerSort(by, null, all)).toEqual({ by, dir: "desc" });
    }
  });

  it("thiếu quyền giá vốn mà đường link ghi Lợi nhuận: về mặc định cả cột lẫn chiều", () => {
    expect(sellerSort("profit", "tang", can("report.inventory.read"))).toEqual({ by: "sold", dir: "desc" });
    expect(sellerSort("revenue", "tang", can())).toEqual({ by: "revenue", dir: "asc" });
  });
});
