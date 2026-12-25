// Số của Tổng quan: % so kỳ trước, tỷ trọng, giá trị trung bình, và khối nào hiện theo quyền (plan việc 1).
import { describe, expect, it } from "vitest";
import { averageOrder, changePct, fillDays, share, visibleBlocks } from "./overviewRules";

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
    expect(visibleBlocks(only("report.sales.read"))).toEqual(["channels", "chart", "top"]);
    expect(visibleBlocks(only("report.inventory.read"))).toEqual(["stock"]);
    expect(visibleBlocks(only())).toEqual([]);
  });
});

describe("fillDays", () => {
  const zero = { revenue: 0, orders: 0 };
  const empty = { manual: zero, facebook: zero, web: zero, unknown: zero };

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
