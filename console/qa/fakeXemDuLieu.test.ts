// Luật giới hạn xem đơn của dữ liệu giả, đúng từng luật PQ-5 (bảng ca như TestOrderViewOf của máy chủ).
import { describe, expect, it } from "vitest";
import type { ViewLimits } from "../src/screens/staff/pendingApi.ts";
import { access, orderViewOf, type OrderFacts, type Viewee } from "./fakeXemDuLieu.ts";

const user = (roleKey: string, more: Partial<Viewee> = {}): Viewee => ({
  id: roleKey,
  isOwner: false,
  roleKey,
  warehouseIds: null,
  ...more,
});
const OWNER = user("owner", { isOwner: true });
const DIRECTOR = user("director");
const KEEPER = user("stock_keeper");
const SELLER = user("sales");

const OFF: ViewLimits = {
  ownOrders: false,
  ownOrdersDays: null,
  byRole: {},
  salesAssignedOnly: false,
  openOtherOrders: false,
  version: 1,
};

/** 01:00 ngày 25/12 giờ Việt Nam. */
const NOW = new Date("2026-12-24T18:00:00Z");
const TODAY = Date.parse("2026-12-24T17:00:00Z");
const DAY = 86_400_000;

const order = (createdBy: string, more: Partial<OrderFacts> = {}): OrderFacts => ({
  createdBy,
  careBy: "",
  createdAt: TODAY,
  warehouseId: "k1",
  ...more,
});
const see = (u: Viewee, l: Partial<ViewLimits>, o: OrderFacts) => access(o, orderViewOf(u, { ...OFF, ...l }, NOW));

describe("orderViewOf", () => {
  const role = (key: string, days: number | null = null) => ({ [key]: { on: true, days } });
  const own = { ownOrders: true };
  const sales = { salesAssignedOnly: true };

  it.each([OWNER, DIRECTOR, KEEPER, SELLER])("không bật gì thì $id thấy hết", (u) => {
    expect(see(u, {}, order("nguoi-khac"))).toBe("full");
    expect(see(u, {}, order(""))).toBe("full");
  });

  it.each([
    [OWNER, "full"],
    [DIRECTOR, "none"],
    [KEEPER, "none"],
    [SELLER, "none"],
  ])("công tắc chính: $0.id với đơn người khác và đơn không người tạo là %s", (u, want) => {
    expect(see(u, own, order("nguoi-khac"))).toBe(want);
    expect(see(u, own, order(""))).toBe(want);
    expect(see(u, own, order(u.id))).toBe("full");
  });

  it("bật riêng một nhóm: chỉ nhóm đó, không cần công tắc chính", () => {
    const l = { byRole: role("stock_keeper") };
    expect(see(KEEPER, l, order("nguoi-khac"))).toBe("none");
    expect(see(SELLER, l, order("nguoi-khac"))).toBe("full");
    expect(see(KEEPER, { byRole: { stock_keeper: { on: false, days: 3 } } }, order("nguoi-khac"))).toBe("full");
  });

  it("số ngày tính cả hôm nay theo giờ Việt Nam", () => {
    const one = { byRole: role("stock_keeper", 1) };
    expect(see(KEEPER, one, order("stock_keeper"))).toBe("full");
    expect(see(KEEPER, one, order("stock_keeper", { createdAt: TODAY - 60_000 }))).toBe("none");
    const two = { byRole: role("stock_keeper", 2) };
    expect(see(KEEPER, two, order("stock_keeper", { createdAt: TODAY - DAY }))).toBe("full");
    expect(see(KEEPER, two, order("stock_keeper", { createdAt: TODAY - DAY - 1 }))).toBe("none");
  });

  it("ô ngày của nhóm trống thì theo ô Mặc định; cả hai trống là không giới hạn ngày", () => {
    const old = order("stock_keeper", { createdAt: TODAY - 400 * DAY });
    expect(see(KEEPER, own, old)).toBe("full");
    expect(see(KEEPER, { ...own, ownOrdersDays: 7 }, old)).toBe("none");
    expect(see(KEEPER, { ownOrdersDays: 7, byRole: role("stock_keeper") }, old)).toBe("none");
    expect(see(KEEPER, { ownOrdersDays: 7, byRole: role("stock_keeper", 500) }, old)).toBe("full");
    // Chỉ có ô Mặc định, không bật công tắc nào: không giới hạn.
    expect(see(KEEPER, { ownOrdersDays: 1 }, old)).toBe("full");
  });

  it("Giám đốc theo người tạo khi bật công tắc chính nhưng không bị giới hạn ngày", () => {
    const old = order("director", { createdAt: TODAY - 400 * DAY });
    expect(see(DIRECTOR, { ...own, ownOrdersDays: 1 }, old)).toBe("full");
  });

  it("công tắc nhân viên bán hàng: chỉ nhóm bán hàng, theo người được gắn", () => {
    expect(see(SELLER, sales, order("sales"))).toBe("none");
    expect(see(SELLER, sales, order("nguoi-khac", { careBy: "sales" }))).toBe("full");
    expect(see(KEEPER, sales, order("nguoi-khac"))).toBe("full");
    expect(see(DIRECTOR, sales, order("nguoi-khac"))).toBe("full");
    expect(see(OWNER, sales, order("nguoi-khac"))).toBe("full");
  });

  it("bật cả hai công tắc thì phải thỏa cả hai", () => {
    const both = { ...own, ...sales };
    expect(see(SELLER, both, order("sales", { careBy: "sales" }))).toBe("full");
    expect(see(SELLER, both, order("sales"))).toBe("none");
    expect(see(SELLER, both, order("nguoi-khac", { careBy: "sales" }))).toBe("none");
  });

  it("Chi tiết đơn hàng: ngoài phạm vi thì chỉ đọc, đơn trong phạm vi vẫn đủ", () => {
    const open = { ...own, openOtherOrders: true };
    expect(see(KEEPER, open, order("nguoi-khac"))).toBe("read");
    expect(see(KEEPER, open, order("stock_keeper"))).toBe("full");
    expect(see(KEEPER, { openOtherOrders: true }, order("nguoi-khac"))).toBe("full");
  });

  it("người có kho chỉ thấy đơn của kho đó, Chi tiết đơn hàng không nới", () => {
    const u = user("stock_keeper", { warehouseIds: ["k1"] });
    expect(see(u, {}, order("x"))).toBe("full");
    expect(see(u, { openOtherOrders: true }, order("x", { warehouseId: "k2" }))).toBe("none");
  });
});
