// @vitest-environment jsdom
// Báo cáo CTV: bảng theo CTV với tỷ lệ ra đơn = đơn / lượt bấm; chưa có lượt bấm thì "—".
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { conversion } from "./ReportPage";
import { ID1, ID2, renderAt, setupCtv, type Fake } from "./ctvTestkit";

let fake: Fake;
setupCtv((f) => {
  fake = f;
});

const row = (id: string, code: string, clicks: number, orders: number) => ({
  affiliateId: id,
  code,
  fullName: `CTV ${code}`,
  tier: "ctv" as const,
  clicks,
  orders,
  returningOrders: 0,
  cancelledOrders: 0,
  deliveredAmount: 1_500_000,
  deliveredOrders: orders,
  keptOrders: orders,
  commission: 105_000,
  estimated: 0,
  pending: 0,
  approved: 105_000,
  paid: 0,
});

describe("Báo cáo CTV", () => {
  it("tỷ lệ ra đơn", () => {
    expect(conversion(5, 100)).toBe("5%");
    expect(conversion(1, 3)).toBe("33,3%");
    expect(conversion(2, 0)).toBe("—");
  });

  it("hiện từng CTV với tỷ lệ ra đơn", async () => {
    fake.report = {
      byAffiliate: [row(ID1, "LAN01", 100, 5), row(ID2, "BAO02", 0, 0)],
      byDay: [{ day: "2026-12-01", clicks: 10, orders: 2, commission: 0 }],
    };
    renderAt("/ctv/bao-cao");
    const lan = await screen.findByRole("row", { name: /LAN01/ });
    expect(within(lan).getByText("5%")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /BAO02/ })).getByText("—")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Biểu đồ số đơn theo ngày" })).toBeTruthy();
  });

  it("chưa có số liệu: báo rỗng", async () => {
    renderAt("/ctv/bao-cao");
    expect((await screen.findAllByText(/Chưa có số liệu/)).length).toBeGreaterThan(0);
  });
});
