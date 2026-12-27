import { describe, expect, it } from "vitest";
import { blocksOf } from "./blocks";
import type { WebsiteBlock } from "./pendingApi";

const ALL: WebsiteBlock[] = ["keys", "settings", "intake", "carriers", "looks", "banners"];
const can =
  (...perms: string[]) =>
  (p: string) =>
    perms.includes(p);

describe("blocksOf", () => {
  it("chỉ khối website có bật và người xem có quyền, theo thứ tự của cột mục", () => {
    const perms = can("content.read", "order.read", "order.web_intake.manage");
    expect(blocksOf({ blocks: ALL }, perms)).toEqual(["banners", "looks", "intake"]);
    expect(blocksOf({ blocks: ["intake", "banners"] }, perms)).toEqual(["banners", "intake"]);
  });

  it("từng quyền mở đúng mục của nó; xem được đơn thôi thì chưa thấy Nhận đơn", () => {
    expect(blocksOf({ blocks: ALL }, can("fulfillment.carrier_accounts.read"))).toEqual(["carriers"]);
    expect(blocksOf({ blocks: ALL }, can("website.manage"))).toEqual(["settings"]);
    expect(blocksOf({ blocks: ALL }, can("identity.service_keys.manage"))).toEqual(["keys"]);
    expect(blocksOf({ blocks: ALL }, can("order.read"))).toEqual([]);
  });

  it("không quyền nào thì không mục nào", () => {
    expect(blocksOf({ blocks: ALL }, can())).toEqual([]);
  });
});
