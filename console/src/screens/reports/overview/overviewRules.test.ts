// Số của Tổng quan: % so kỳ trước, tỷ trọng, giá trị trung bình, và khối nào hiện theo quyền (plan việc 1).
import { describe, expect, it } from "vitest";
import {
  averageOrder,
  changePct,
  changeText,
  costState,
  fillDays,
  profitPct,
  share,
  shareText,
  visibleBlocks,
} from "./overviewRules";

const only =
  (...perms: string[]) =>
  (p: string) =>
    perms.includes(p);

describe("changePct", () => {
  it("tăng, giảm về 0; kỳ trước bằng 0 thì không có %", () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(0, 100)).toBe(-100);
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(0, 0)).toBeNull();
    expect(changePct(50, -100)).toBeNull();
  });
});

describe("changeText, shareText", () => {
  it("% từ 100 bỏ số lẻ, quá 999 thì ghi >999%", () => {
    expect(changeText(12.34)).toBe("12,3%");
    expect(changeText(-64.5)).toBe("64,5%");
    expect(changeText(99.96)).toBe("100%");
    expect(changeText(338.7)).toBe("339%");
    expect(changeText(999.4)).toBe("999%");
    expect(changeText(33_778.6)).toBe(">999%");
  });
  it("có bán mà chưa tới 1% thì không ghi 0%", () => {
    expect(shareText(0.3)).toBe("<1%");
    expect(shareText(0)).toBe("0%");
    expect(shareText(99.2)).toBe("99%");
    expect(shareText(null)).toBe("—");
  });
});

describe("share, averageOrder", () => {
  it("tổng 0 hay 0 đơn thì null", () => {
    expect(share(25, 100)).toBe(25);
    expect(share(0, 0)).toBeNull();
    expect(averageOrder(1_000_000, 3)).toBe(333_333);
    expect(averageOrder(0, 0)).toBeNull();
  });
});

describe("visibleBlocks", () => {
  it("mỗi khối theo quyền của API nó gọi", () => {
    expect(visibleBlocks(only("order.read"))).toEqual(["orders", "latest"]);
    expect(visibleBlocks(only("report.sales.read", "report.revenue.read"))).toEqual(["channels", "chart"]);
    // Thủ kho có báo cáo Bán chạy, không có Báo cáo doanh thu: không được thấy doanh thu.
    expect(visibleBlocks(only("report.sales.read", "report.best_sellers.read"))).toEqual(["top"]);
    expect(visibleBlocks(only("report.inventory.read"))).toEqual(["stock"]);
    expect(visibleBlocks(only())).toEqual([]);
  });
});

describe("fillDays", () => {
  const zero = { revenue: 0, orders: 0 };
  const empty = { manual: zero, facebook: zero, zalo: zero, web: zero, store: zero, unknown: zero };

  it("ngày không có đơn ra 0 đủ mọi kênh", () => {
    const rows = [{ date: "2026-12-24", channel: "web" as const, revenue: 500_000, orders: 2 }];
    expect(fillDays(rows, "2026-12-23", "2026-12-24")).toEqual([
      { date: "2026-12-23", channels: empty },
      { date: "2026-12-24", channels: { ...empty, web: { revenue: 500_000, orders: 2 } } },
    ]);
  });

  it("14 ngày luôn ra 14 cột, kể cả khi không có dòng nào; dòng ngoài kỳ bỏ qua", () => {
    const outside = [{ date: "2026-12-11", channel: "manual" as const, revenue: 1, orders: 1 }];
    const days = fillDays(outside, "2026-12-12", "2026-12-25");
    expect(days).toHaveLength(14);
    expect(days[0]).toEqual({ date: "2026-12-12", channels: empty });
    expect(days.at(-1)?.date).toBe("2026-12-25");
  });
});

describe("costState", () => {
  const base = { quantity: 10, saleValue: 4_000_000 };

  it("chưa mã nào có giá vốn: không có số, không phải 0đ", () => {
    expect(costState({ ...base, costValue: 0, missingCost: 3 })).toEqual({ value: null, missing: 3 });
    expect(costState({ ...base, missingCost: 0 })).toEqual({ value: null, missing: 0 });
  });

  it("có một phần thì kèm số mã còn thiếu; kho trống thì giá vốn là 0", () => {
    expect(costState({ ...base, costValue: 1_500_000, missingCost: 2 })).toEqual({ value: 1_500_000, missing: 2 });
    expect(costState({ costValue: 0, missingCost: 0 })).toEqual({ value: 0, missing: 0 });
  });
});

describe("profitPct", () => {
  it("lợi nhuận chia doanh thu, lỗ thì âm", () => {
    expect(profitPct({ revenue: 200, profit: 130 })).toBe(65);
    expect(profitPct({ revenue: 200, profit: -20 })).toBe(-10);
  });
  it("chưa có giá vốn, thiếu quyền hoặc doanh thu bằng 0 thì không có", () => {
    expect(profitPct({ revenue: 200, profit: null })).toBeNull();
    expect(profitPct({ revenue: 200 })).toBeNull();
    expect(profitPct({ revenue: 0, profit: 0 })).toBeNull();
  });
});
