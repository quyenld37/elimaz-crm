// Menu theo trạng thái (plan việc 2) và lát cắt của tab: sai ở đây là mở nhầm thao tác tiền, tồn hoặc giấu đơn khỏi mọi tab.
import { describe, expect, it } from "vitest";
import type { OrderCounts, OrderLabel } from "../../api";
import { LABEL_ORDER } from "./labels";
import { orderMenu, type MenuOrder } from "./orderMenu";
import { STATUS_FILTERS, TABS, sliceCount, sliceQuery } from "./tabs";

const all = () => true;
const acts = (o: Partial<MenuOrder> & { label: OrderLabel }, can = all) =>
  orderMenu({ cancelKind: "customer", shipped: false, ...o }, can).flatMap((m) => m.act ?? []);

describe("orderMenu", () => {
  it.each<[OrderLabel, string[]]>([
    ["draft", ["confirm", "ship", "wait", "edit", "cancel"]],
    ["new", ["confirm", "ship", "wait", "edit", "cancel"]],
    ["awaiting_customer", ["confirm", "ship", "unwait", "edit", "cancel"]],
    ["out_of_stock", ["confirm", "ship", "wait", "edit", "cancel"]],
    ["awaiting_discount_approval", ["approve", "edit", "cancel"]],
    ["confirmed", ["ship", "edit", "cancel"]],
    ["packing", ["ship", "edit", "cancel"]],
    ["packed", ["ship", "edit", "cancel"]],
    ["awaiting_pickup", ["carrierCancel"]],
    ["shipping", ["carrierCancel"]],
    ["delivery_failed", ["view", "askReturn"]],
    ["returning", ["receive"]],
    ["delivered", ["makeReturn"]],
    ["sending", ["check", "view"]],
    ["cancel_requested", ["check", "view"]],
    ["returned", ["view"]],
  ])("%s", (label, want) => {
    expect(acts({ label })).toEqual(want);
  });

  it("đơn đã hủy: chỉ mở lại được khi chưa từng gửi hãng", () => {
    expect(acts({ label: "cancelled" })).toEqual(["reopen", "reopenShip", "edit"]);
    expect(acts({ label: "cancelled", cancelKind: "out_of_stock" })).toEqual(["reopen", "reopenShip", "edit"]);
    expect(acts({ label: "cancelled", cancelKind: "system" })).toEqual(["reopenShip", "edit"]);
    expect(acts({ label: "cancelled", shipped: true })).toEqual(["view"]);
    expect(acts({ label: "cancelled", cancelKind: "carrier" })).toEqual(["view"]);
  });

  it("tạo phiếu trả chỉ mở ở đơn Thành công", () => {
    const open = LABEL_ORDER.filter((label) => acts({ label }).includes("makeReturn"));
    expect(open).toEqual(["delivered"]);
  });

  it("thiếu quyền: mục còn đó, khóa và nói cần quyền gì", () => {
    const menu = orderMenu(
      { label: "confirmed", cancelKind: "customer", shipped: false },
      (p) => p !== "fulfillment.ship",
    );
    expect(menu[0]).toEqual({ text: "Gửi sang hãng vận chuyển", why: "Cần quyền gửi hãng" });
  });
});

describe("tab và ô lọc trạng thái", () => {
  const counts: OrderCounts = {
    total: 20,
    groups: [],
    labels: [
      { label: "out_of_stock", count: 2 },
      { label: "cancelled", count: 9 },
      { label: "returning", count: 1 },
    ],
    cancelKinds: [
      { kind: "customer", count: 4 },
      { kind: "out_of_stock", count: 3 },
      { kind: "carrier", count: 2 },
    ],
  };
  const slice = (key: string) => TABS.find((t) => t.key === key)?.slice ?? { labels: [] };

  it("đơn đã hủy chỉ đếm loại hủy của lát cắt", () => {
    expect(sliceCount(counts, slice("all"))).toBe(20);
    expect(sliceCount(counts, slice("todo"))).toBe(2 + 1 + 3 + 2);
    expect(sliceCount(counts, { labels: ["cancelled"] })).toBe(9);
  });
  it("tab Tất cả không lọc", () => {
    expect(sliceQuery(slice("all"))).toEqual({});
  });
  it("mọi nhãn và loại hủy đều lọc được, đúng một lần", () => {
    const labels = STATUS_FILTERS.flatMap((s) => (s.slice.kinds === undefined ? s.slice.labels : []));
    expect([...labels, "cancelled"].sort()).toEqual([...LABEL_ORDER].sort());
    expect(STATUS_FILTERS.flatMap((s) => s.slice.kinds ?? [])).toEqual([
      "customer",
      "out_of_stock",
      "system",
      "carrier",
    ]);
  });
});
