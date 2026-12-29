import { describe, expect, it } from "vitest";
import type { AffiliateReportRow } from "../../api";
import { fillDays, nextSort, orderRateText, sortRows, totalsOf } from "./reportRules";

const row = (fullName: string, over: Partial<AffiliateReportRow> = {}): AffiliateReportRow => ({
  affiliateId: fullName,
  code: fullName.toUpperCase(),
  fullName,
  tier: "ctv",
  clicks: 0,
  orders: 0,
  returningOrders: 0,
  cancelledOrders: 0,
  deliveredAmount: 0,
  estimated: 0,
  pending: 0,
  approved: 0,
  paid: 0,
  deliveredOrders: 0,
  keptOrders: 0,
  commission: 0,
  ...over,
});
const names = (rows: readonly AffiliateReportRow[]) => rows.map((r) => r.fullName);

describe("báo cáo CTV", () => {
  it("tỷ lệ ra đơn: chưa có lượt bấm ghi —, có bấm mà không ra đơn ghi 0%", () => {
    expect(orderRateText({ clicks: 0, orders: 3 })).toBe("—");
    expect(orderRateText({ clicks: 10, orders: 0 })).toBe("0%");
    expect(orderRateText({ clicks: 500, orders: 40 })).toBe("8%");
  });

  it("dòng tổng cộng đúng từng cột", () => {
    const t = totalsOf([
      row("a", { clicks: 5, orders: 2, deliveredAmount: 329_000, paid: 32_900 }),
      row("b", { clicks: 7, orders: 1, deliveredAmount: 1, pending: 10 }),
    ]);
    expect(t).toMatchObject({ clicks: 12, orders: 3, deliveredAmount: 329_001, paid: 32_900, pending: 10 });
    expect(totalsOf([]).orders).toBe(0);
  });

  it("xếp theo tỷ lệ: người chưa có lượt bấm luôn ở cuối", () => {
    const rows = [row("khong"), row("thap", { clicks: 100, orders: 1 }), row("cao", { clicks: 10, orders: 5 })];
    expect(names(sortRows(rows, { by: "rate", dir: "desc" }))).toEqual(["cao", "thap", "khong"]);
    expect(names(sortRows(rows, { by: "rate", dir: "asc" }))).toEqual(["thap", "cao", "khong"]);
  });

  it("bấm lại cột đang xếp thì đảo chiều, cột số mới bắt đầu từ lớn", () => {
    expect(nextSort({ by: "orders", dir: "desc" }, "orders")).toEqual({ by: "orders", dir: "asc" });
    expect(nextSort({ by: "orders", dir: "asc" }, "paid")).toEqual({ by: "paid", dir: "desc" });
    expect(nextSort({ by: "orders", dir: "asc" }, "name")).toEqual({ by: "name", dir: "asc" });
  });

  it("biểu đồ đủ mọi ngày, ngày trống là 0, qua tháng", () => {
    const d = { day: "2026-12-01", clicks: 4, orders: 2, commission: 0 };
    expect(fillDays([d], "2026-11-30", "2026-12-02")).toEqual([
      { day: "2026-11-30", orders: 0, clicks: 0 },
      { day: "2026-12-01", orders: 2, clicks: 4 },
      { day: "2026-12-02", orders: 0, clicks: 0 },
    ]);
  });
});
