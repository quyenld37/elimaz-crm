// Menu theo trạng thái (plan việc 2) và lát cắt của tab: sai ở đây là mở nhầm thao tác tiền, tồn hoặc giấu đơn khỏi mọi tab.
import { describe, expect, it } from "vitest";
import type { OrderCounts, OrderLabel } from "../../api";
import { LABEL_ORDER } from "./labels";
import { orderMenu, type MenuOrder } from "./orderMenu";
import { STATUS_FILTERS, TABS, sliceCount, sliceQuery } from "./tabs";

const all: (p: string) => boolean = () => true;
const acts = (o: Partial<MenuOrder> & { label: OrderLabel }, can = all) =>
  orderMenu({ cancelKind: "customer", tracking: false, ...o }, can).flatMap((m) => m.act ?? []);

describe("orderMenu", () => {
  it.each<[OrderLabel, string[]]>([
    ["draft", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["new", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["awaiting_discount_approval", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["awaiting_customer", ["confirm", "ship", "unwait", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["out_of_stock", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["confirmed", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["packing", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["packed", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
    ["awaiting_pickup", ["carrierCancel", "makeReturn", "copy"]],
    ["shipping", ["carrierCancel", "makeReturn", "copy"]],
    ["delivery_failed", ["view", "askReturn", "makeReturn", "copy"]],
    ["returning", ["receive", "makeReturn", "copy"]],
    ["delivered", ["makeReturn", "copy"]],
    ["sending", ["check", "view", "copy"]],
    ["cancel_requested", ["check", "view", "copy"]],
    ["returned", ["view", "makeReturn", "copy"]],
  ])("%s", (label, want) => {
    expect(acts({ label })).toEqual(want);
  });

  it("link thanh toán: có thì ở cuối, chưa bật hay đang chờ tiền thì khóa kèm lý do, thiếu quyền sửa thì mất", () => {
    const link = (o: Partial<MenuOrder>, can = all) =>
      orderMenu({ label: "new", cancelKind: "customer", tracking: false, ...o }, can).find(
        (m) => m.text === "Tạo link thanh toán",
      );
    expect(link({})).toBeUndefined();
    expect(link({ payLink: { ok: true } })?.act).toBe("payLink");
    const why = "Chưa bật ở Cài đặt → Thanh toán";
    expect(link({ payLink: { ok: false, why } })).toMatchObject({ why });
    expect(link({ payLink: { ok: false, why } })?.act).toBeUndefined();
    expect(link({ payLink: { ok: true }, hold: "Chờ khách chuyển khoản" })).toMatchObject({
      why: "Chờ khách chuyển khoản",
    });
    expect(link({ payLink: { ok: true } }, (p) => p !== "order.update")).toBeUndefined();
  });

  it("đơn đã hủy theo loại hủy và mã vận đơn", () => {
    expect(acts({ label: "cancelled" })).toEqual(["reopen", "reopenShip", "edit", "delete", "makeReturn", "copy"]);
    expect(acts({ label: "cancelled", cancelKind: "out_of_stock" })).toEqual([
      "reopen",
      "reopenShip",
      "edit",
      "delete",
      "makeReturn",
      "copy",
    ]);
    expect(acts({ label: "cancelled", cancelKind: "system" })).toEqual([
      "reopenShip",
      "edit",
      "delete",
      "makeReturn",
      "copy",
    ]);
    expect(acts({ label: "cancelled", cancelKind: "carrier" })).toEqual([
      "reopenShip",
      "edit",
      "delete",
      "makeReturn",
      "copy",
    ]);
    // Còn mã vận đơn: không Xóa, không Sửa, không Xác nhận, dù hủy kiểu nào.
    for (const cancelKind of ["customer", "carrier", "system", "out_of_stock"] as const) {
      expect(acts({ label: "cancelled", cancelKind, tracking: true })).toEqual([
        "carrierCancel",
        "view",
        "makeReturn",
        "copy",
      ]);
    }
  });

  it("thiếu quyền thì mục biến mất, không hiện mờ", () => {
    const menu = orderMenu({ label: "new", cancelKind: "customer", tracking: false }, (p) => p !== "order.delete");
    expect(menu.map((m) => m.text)).not.toContain("Xóa");
    expect(menu.some((m) => m.why?.startsWith("Cần quyền") === true)).toBe(false);
    expect(orderMenu({ label: "new", cancelKind: "customer", tracking: false }, () => false)).toEqual([]);
  });

  it("hãng chắc chưa nhận đơn: Sửa, Hủy mở lại, Xóa còn khóa; thiếu quyền hủy vận đơn thì không sửa được", () => {
    const o = { label: "sending", notSent: true } as const;
    expect(acts(o)).toEqual(["check", "view", "copy", "editUnsent", "cancel"]);
    expect(acts(o, (p) => p !== "fulfillment.cancel")).toEqual(["check", "view", "copy"]);
    expect(
      orderMenu({ cancelKind: "customer", tracking: false, ...o }, all).find((m) => m.text === "Xóa")?.act,
    ).toBeUndefined();
  });

  it("mục đang chờ hãng trả lời cũng ẩn khi thiếu quyền của việc đó", () => {
    const waiting = (can: (p: string) => boolean) =>
      orderMenu({ label: "sending", cancelKind: "customer", tracking: false }, can).flatMap((m) =>
        m.why === undefined ? [] : m.text,
      );
    expect(waiting(all)).toEqual(["Sửa", "Hủy đơn", "Xóa"]);
    expect(waiting((p) => p === "order.update")).toEqual(["Sửa"]);
    expect(waiting((p) => p === "order.read")).toEqual([]);
  });

  const without =
    (...missing: string[]) =>
    (p: string) =>
      !missing.includes(p);
  const has =
    (label: OrderLabel, missing: string, extra: Partial<MenuOrder> = {}) =>
    (act: string) =>
      acts({ label, ...extra }, without(missing)).some((x) => x === act);

  it("mỗi việc theo đúng khóa quyền mới", () => {
    expect(has("new", "order.confirm")("wait")).toBe(true);
    expect(has("new", "order.cancel")("wait")).toBe(false);
    expect(has("awaiting_customer", "order.cancel")("unwait")).toBe(false);
    expect(has("new", "order.copy")("copy")).toBe(false);
    expect(has("new", "order.create")("copy")).toBe(false);
  });

  it("gửi hãng đơn chưa xác nhận, đơn hủy cần thêm quyền xác nhận; đơn đã xác nhận thì không", () => {
    expect(has("new", "order.confirm")("ship")).toBe(false);
    expect(has("cancelled", "order.confirm")("reopenShip")).toBe(false);
    expect(has("confirmed", "order.confirm")("ship")).toBe(true);
  });

  it("báo hãng hủy đơn cần cả hủy đơn lẫn hủy đơn đã gửi hãng", () => {
    expect(has("shipping", "order.cancel")("carrierCancel")).toBe(false);
    expect(has("shipping", "fulfillment.cancel")("carrierCancel")).toBe(false);
    expect(has("new", "fulfillment.cancel")("cancel")).toBe(true);
  });

  it("đơn chờ khách chuyển khoản: trạng thái, gửi hãng mờ kèm lý do; Hủy đơn vẫn bấm được", () => {
    const why = "Chờ khách chuyển khoản";
    const menu = (can = all) => orderMenu({ label: "new", cancelKind: "customer", tracking: false, hold: why }, can);
    expect(menu().flatMap((m) => (m.why === why ? m.text : []))).toEqual([
      "Xác nhận đơn hàng",
      "Gửi sang hãng vận chuyển",
      "Chờ xác nhận",
    ]);
    expect(menu().flatMap((m) => m.act ?? [])).toEqual(["edit", "cancel", "delete", "makeReturn", "copy"]);
    // Mục mờ vẫn theo quyền của việc đó.
    expect(menu(without("order.confirm")).flatMap((m) => (m.why === why ? m.text : []))).toEqual(["Chờ xác nhận"]);
  });

  it("Xóa chỉ có ở đơn chưa gửi hãng hoặc đã hủy không còn mã vận đơn", () => {
    const open = LABEL_ORDER.filter((label) => acts({ label }).includes("delete"));
    expect(open).toEqual([
      "draft",
      "new",
      "awaiting_payment",
      "awaiting_discount_approval",
      "awaiting_customer",
      "out_of_stock",
      "confirmed",
      "packing",
      "packed",
      "cancelled",
    ]);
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
  it("đơn chờ chuyển khoản đếm theo nhãn riêng của máy chủ, không rơi về tổng số đơn", () => {
    const tab = slice("cho-tien");
    expect(sliceQuery(tab)).toEqual({ label: ["awaiting_payment"] });
    expect(sliceCount(counts, tab)).toBe(0);
    expect(sliceCount({ ...counts, labels: [...counts.labels, { label: "awaiting_payment", count: 3 }] }, tab)).toBe(3);
  });
  it("không còn tab khóa: tab nào cũng có đơn hoặc danh sách riêng", () => {
    expect(TABS.map((t) => t.text)).toEqual([
      "Tất cả",
      "Xác nhận thanh toán",
      "Xác nhận",
      "In & đóng gói",
      "Đang chuyển",
      "Cần xử lý",
    ]);
    const subs = TABS.flatMap((t) => t.subs ?? []);
    expect(subs.filter((s) => s.slice === undefined && s.view === undefined)).toEqual([]);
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
