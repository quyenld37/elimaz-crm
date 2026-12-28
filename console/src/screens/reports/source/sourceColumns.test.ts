import { describe, expect, it } from "vitest";
import { groupRevenue } from "./sourceColumns";

describe("groupRevenue", () => {
  const cell = (amount: number) => ({ orders: 1, amount });
  const row = {
    channel: "facebook",
    label: "Facebook",
    created: cell(1000),
    lost: cell(300),
    net: cell(700),
    delivered: cell(500),
    createdReturns: 90,
    deliveredReturns: 60,
  };
  it("trừ hàng khách trả như Nhanh; Đơn hoàn hủy giữ nguyên", () => {
    expect(groupRevenue(row, "created")).toBe(910);
    expect(groupRevenue(row, "lost")).toBe(300);
    expect(groupRevenue(row, "net")).toBe(610);
    expect(groupRevenue(row, "delivered")).toBe(440);
  });
  it("kỳ chỉ có hàng trả thì âm", () => {
    const zero = { orders: 0, amount: 0 };
    expect(groupRevenue({ ...row, created: zero, net: zero, delivered: zero }, "delivered")).toBe(-60);
  });
});
