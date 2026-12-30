// Trang Cài đặt ẩn mục theo quyền (docs/plan/cai-dat.md, việc 1).
import { describe, expect, it } from "vitest";
import type { Grant } from "../api";
import { menuItemFor } from "../app/menu";
import { SCREENS } from "../app/screens";
import { PERM_PAYMENT_SETTINGS_TEMP } from "../shared/paymentSettings";
import { groupSettings, SETTINGS_GROUPS } from "./settingsGroups";

const perms = (...names: string[]): Grant[] =>
  names.map((permission) => ({ permission, scope: { type: "all", id: "" } }));
const open = (grants: Grant[]) =>
  groupSettings(SCREENS, grants).map((s) => [s.title, s.items.flatMap((i) => (i.path === undefined ? [] : [i.label]))]);

/** Màn cài đặt đã gộp vào "Đơn hàng và vận chuyển" hay đang khóa trên trang: giữ đường dẫn, không có dòng riêng. */
const NOT_LISTED = [
  "/settings/carriers",
  "/settings/fulfillment",
  "/settings/auto-dispatch",
  "/nhat-ky-thao-tac",
  "/he-thong/viec-nen",
];

describe("trang Cài đặt", () => {
  it("mọi màn cài đặt có mục menu đều có một dòng, và mọi dòng mở được trỏ tới màn có thật", () => {
    const listed = SETTINGS_GROUPS.flatMap((g) => g.items.flatMap((i) => (i.path === undefined ? [] : [i.path])));
    const screens = SCREENS.filter((s) => s.hidden !== true && menuItemFor(s) === "settings").map((s) => s.path);
    expect(screens.filter((p) => !listed.includes(p) && !NOT_LISTED.includes(p))).toEqual([]);
    expect(listed.filter((p) => !SCREENS.some((s) => s.path === p))).toEqual([]);
  });

  it("thiếu quyền thì ẩn mục; nhóm không còn mục mở được thì ẩn cả tiêu đề lẫn mục khóa", () => {
    expect(open([])).toEqual([]);
    expect(open(perms("order.read", "conversation.read"))).toEqual([]);
    expect(open(perms("order.read", "fulfillment.carrier_accounts.read"))).toEqual([
      ["Bán hàng", ["Đơn hàng và vận chuyển"]],
    ]);
  });

  it("người có quyền của Tài khoản ngân hàng mở được mục đó trong nhóm Kết nối", () => {
    expect(open(perms(PERM_PAYMENT_SETTINGS_TEMP))).toEqual([["Kết nối", ["Tài khoản ngân hàng"]]]);
  });

  it("người đổi cài đặt đơn, không có quyền tài khoản ngân hàng, vẫn thấy nhóm Kết nối với các mục khóa", () => {
    const kn = groupSettings(SCREENS, perms("order.settings.manage")).find((s) => s.title === "Kết nối");
    expect(kn?.items.map((i) => i.label)).toEqual(["Zalo", "Email", "SMS", "MoMo"]);
  });

  it("người đổi cài đặt đơn thấy thêm nhóm Kết nối (toàn mục khóa)", () => {
    expect(open(perms("order.read", "order.settings.manage"))).toEqual([
      ["Bán hàng", ["Đơn hàng và vận chuyển"]],
      ["Kết nối", []],
    ]);
  });

  it("Nguồn đơn hàng theo order.source.manage, không theo quyền cài đặt đơn", () => {
    expect(open(perms("order.source.manage"))).toEqual([["Bán hàng", ["Nguồn đơn hàng"]]]);
  });

  it("mục Mẫu in theo quyền xem mẫu in, không theo quyền cài đặt đơn", () => {
    expect(open(perms("print.templates.read"))).toEqual([["Mẫu in", ["Mẫu in"]]]);
  });
});
