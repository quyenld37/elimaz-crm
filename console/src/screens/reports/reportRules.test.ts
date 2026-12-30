import { describe, expect, it } from "vitest";
import { averagePerDay, fillRevenue, ratio, shareOfTotal, visibleColumns, visibleReports } from "./reportRules";
import { revenueColumns } from "./revenue/revenueColumns";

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

const SALES = [
  "report.sales.read",
  "report.revenue.read",
  "report.order_status.read",
  "report.channel.read",
  "report.source.read",
  "report.best_sellers.read",
];

const LEDGER_PATHS = ["s1a", "s2a", "s2b"].map((id) => `/bao-cao/so-ke-toan?so=${id}`);

describe("visibleReports", () => {
  const items = (p: string[]) => visibleReports(only(...p)).flatMap((g) => g.items);
  const paths = (p: string[]) => items(p).flatMap((i) => (i.path === undefined ? [] : [i.path]));

  it("tám nhóm đúng tên và thứ tự", () => {
    expect(visibleReports(only(...SALES, "report.inventory.read")).map((g) => g.title)).toEqual([
      "Doanh thu",
      "Đơn hàng",
      "Kho",
      "Sản phẩm",
      "Khách hàng",
      "Khuyến mại",
      "Bán lẻ",
      "Sổ kế toán",
    ]);
  });

  it("thiếu report.inventory.read thì không có Tồn kho", () => {
    expect(paths(SALES)).toEqual([
      "/bao-cao/doanh-thu",
      "/bao-cao/trang-thai",
      "/bao-cao/kenh-ban",
      "/bao-cao/ban-chay",
      "/bao-cao/ket-ca",
      ...LEDGER_PATHS,
    ]);
    expect(paths(["report.inventory.read"])).toEqual(["/bao-cao/ton-kho"]);
  });

  it("mỗi báo cáo bán hàng cần khóa riêng của nó, kèm report.sales.read", () => {
    for (const [key, path] of [
      ["report.revenue.read", "/bao-cao/doanh-thu"],
      ["report.order_status.read", "/bao-cao/trang-thai"],
      ["report.channel.read", "/bao-cao/kenh-ban"],
      ["report.source.read", "/bao-cao/kenh-ban"],
      ["report.best_sellers.read", "/bao-cao/ban-chay"],
    ] as const) {
      // Báo cáo kết ca (bán tại quầy) và Sổ kế toán dùng chung khóa với Doanh thu.
      const also = key === "report.revenue.read" ? ["/bao-cao/ket-ca", ...LEDGER_PATHS] : [];
      expect(paths([key, "report.sales.read"])).toEqual([path, ...also]);
      expect(paths([key])).toEqual([]);
    }
    expect(paths(["report.sales.read"])).toEqual([]);
  });

  it("báo cáo khóa vẫn hiện, và đứng sau báo cáo làm được trong nhóm", () => {
    for (const p of [SALES, ["report.inventory.read"]]) {
      expect(items(p).some((i) => i.path === undefined)).toBe(true);
      for (const g of visibleReports(only(...p))) {
        const locked = g.items.map((i) => i.path === undefined);
        expect(locked).toEqual([...locked].sort((a, b) => Number(a) - Number(b)));
      }
    }
  });
});

const money = {
  placed: 500,
  delivered: 400,
  discount: 30,
  points: 10,
  revenue: 360,
  returnFee: 20,
  cost: 200,
  profit: 180,
};

describe("revenueColumns", () => {
  it("đủ 19 cột đúng thứ tự của Nhanh", () => {
    expect(revenueColumns.map((c) => c.label)).toEqual([
      "#",
      "Thời gian",
      "Đơn đặt",
      "VAT",
      "Đơn đặt + VAT",
      "Đơn thành công",
      "Bán lẻ",
      "Bán sỉ",
      "BHMR",
      "Phí trả hàng",
      "Doanh số",
      "Chiết khấu",
      "Tiêu điểm",
      "Doanh thu",
      "VAT",
      "Doanh thu + VAT",
      "Doanh thu dự kiến",
      "Giá vốn",
      "Lợi nhuận",
    ]);
    expect(new Set(revenueColumns.map((c) => c.id)).size).toBe(19);
  });
  it("cột chưa làm thì khóa", () => {
    expect(revenueColumns.filter((c) => c.later === true).map((c) => c.id)).toEqual([
      "placedVat",
      "placedWithVat",
      "retail",
      "wholesale",
      "bhmr",
      "vat",
      "revenueWithVat",
      "expected",
    ]);
  });
  it("mặc định # , Thời gian và 7 cột số", () => {
    expect(revenueColumns.filter((c) => c.later !== true && c.optional !== true).map((c) => c.label)).toEqual([
      "#",
      "Thời gian",
      "Đơn thành công",
      "Phí trả hàng",
      "Chiết khấu",
      "Tiêu điểm",
      "Doanh thu",
      "Giá vốn",
      "Lợi nhuận",
    ]);
  });
  it("Doanh thu, Giá vốn, Lợi nhuận không ẩn được", () => {
    const locked = revenueColumns.filter((c) => c.locked === true).map((c) => c.id);
    expect(locked).toEqual(["time", "revenue", "cost", "profit"]);
  });
});

describe("shareOfTotal", () => {
  it("Đơn thành công là 100%, cột khác chia cho Đơn thành công", () => {
    expect(shareOfTotal({ key: "", ...money })).toEqual({
      placed: 1.25,
      delivered: 1,
      discount: 0.075,
      points: 0.025,
      revenue: 0.9,
      returnFee: 0.05,
      cost: 0.5,
      profit: 0.45,
    });
  });
  it("Đơn thành công bằng 0 thì không có tỷ lệ; không có giá vốn thì để trống", () => {
    const none = shareOfTotal({ key: "", placed: 5, delivered: 0, discount: 0, points: 0, revenue: 0, returnFee: 0 });
    expect(Object.values(none)).toEqual([null, null, null, null, null, null, null, null]);
  });
});

describe("fillRevenue", () => {
  const row = (key: string) => ({ key, ...money });
  it("điền 0 cho ngày không có số, mới nhất trước", () => {
    const out = fillRevenue([row("2026-03-01")], "2026-02-27", "2026-03-01", "day");
    expect(out.map((r) => r.key)).toEqual(["2026-03-01", "2026-02-28", "2026-02-27"]);
    expect(out[0]).toEqual(row("2026-03-01"));
    expect(out[1]).toMatchObject({ delivered: 0, revenue: 0, profit: 0 });
  });
  it("theo tháng: mỗi tháng chạm vào kỳ là một dòng", () => {
    const out = fillRevenue([row("2025-12")], "2025-11-30", "2026-01-01", "month");
    expect(out.map((r) => r.key)).toEqual(["2026-01", "2025-12", "2025-11"]);
    expect(out[1]?.delivered).toBe(400);
  });
  it("kỳ 366 ngày ra đủ 366 dòng", () => {
    expect(fillRevenue([], "2025-12-26", "2026-12-26", "day")).toHaveLength(366);
  });
});
