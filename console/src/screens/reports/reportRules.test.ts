import { describe, expect, it } from "vitest";
import { averagePerDay, ratio, visibleColumns, visibleReports } from "./reportRules";

const only =
  (...p: string[]) =>
  (x: string) =>
    p.includes(x);

describe("ratio", () => {
  it("chia thường", () => {
    expect(ratio(1, 4)).toBe(0.25);
    expect(ratio(0, 4)).toBe(0);
    expect(ratio(-1, 4)).toBe(-0.25);
  });
  it("mẫu số 0 thì không có tỷ lệ", () => {
    expect(ratio(5, 0)).toBeNull();
    expect(ratio(0, 0)).toBeNull();
  });
});

describe("averagePerDay", () => {
  it("làm tròn đồng, 0,5 lên", () => {
    expect(averagePerDay(10, 4)).toBe(3);
    expect(averagePerDay(9, 4)).toBe(2);
    expect(averagePerDay(0, 7)).toBe(0);
  });
});

describe("visibleColumns", () => {
  const cols = [{ id: "time" }, { id: "revenue" }, { id: "cost" }, { id: "profit" }, { id: "costValue" }];
  const ids = (c: readonly { id: string }[]) => c.map((x) => x.id);
  it("thiếu catalog.cost.read thì không có giá vốn, lợi nhuận, giá trị vốn", () => {
    expect(ids(visibleColumns(cols, only("report.sales.read")))).toEqual(["time", "revenue"]);
  });
  it("đủ quyền thì giữ nguyên", () => {
    expect(ids(visibleColumns(cols, only("catalog.cost.read")))).toEqual(ids(cols));
  });
});

describe("visibleReports", () => {
  const items = (p: string[]) => visibleReports(only(...p)).flatMap((g) => g.items);
  const paths = (p: string[]) => items(p).flatMap((i) => (i.path === undefined ? [] : [i.path]));

  it("bảy nhóm đúng tên và thứ tự", () => {
    expect(visibleReports(only("report.sales.read", "report.inventory.read")).map((g) => g.title)).toEqual([
      "Doanh thu",
      "Đơn hàng",
      "Kho",
      "Sản phẩm",
      "Khách hàng",
      "Khuyến mại",
      "Sổ kế toán",
    ]);
  });

  it("thiếu report.inventory.read thì không có Tồn kho", () => {
    expect(paths(["report.sales.read"])).toEqual([
      "/bao-cao/doanh-thu",
      "/bao-cao/trang-thai",
      "/bao-cao/kenh-ban",
      "/bao-cao/ban-chay",
    ]);
    expect(paths(["report.inventory.read"])).toEqual(["/bao-cao/ton-kho"]);
  });

  it("báo cáo khóa vẫn hiện, và đứng sau báo cáo làm được trong nhóm", () => {
    for (const p of [["report.sales.read"], ["report.inventory.read"]]) {
      expect(items(p).some((i) => i.path === undefined)).toBe(true);
      for (const g of visibleReports(only(...p))) {
        const locked = g.items.map((i) => i.path === undefined);
        expect(locked).toEqual([...locked].sort((a, b) => Number(a) - Number(b)));
      }
    }
  });
});
