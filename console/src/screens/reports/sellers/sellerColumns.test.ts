import { describe, expect, it } from "vitest";
import { sellerColumnsFor, sellerLater, sellerSort } from "./sellerColumns";

const can =
  (...has: string[]) =>
  (p: string) =>
    has.includes(p);
const all = can("catalog.cost.read", "report.inventory.read", "report.revenue.read");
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

describe("thiếu report.revenue.read", () => {
  const noRevenue = can("catalog.cost.read", "report.inventory.read");

  it("không có cột Doanh thu, kể cả cột khóa Doanh thu + VAT", () => {
    expect(ids(noRevenue)).not.toContain("revenue");
    expect(sellerLater(noRevenue).map((l) => l.label)).toEqual(["VAT"]);
    expect(sellerLater(noRevenue).every((l) => ids(noRevenue).includes(l.after))).toBe(true);
  });

  it("đường link sắp theo Doanh thu thì về mặc định", () => {
    expect(sellerSort("revenue", "tang", noRevenue)).toEqual({ by: "sold", dir: "desc" });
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
    expect(sellerSort("discount", "tang", can())).toEqual({ by: "discount", dir: "asc" });
  });
});
