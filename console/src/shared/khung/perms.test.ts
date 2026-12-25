// Thiếu quyền thì ẩn: mục thiếu quyền biến mất, mục khóa (chức năng chưa làm, không khai need) ở lại.
import { describe, expect, it } from "vitest";
import type { Me } from "../../api";
import { isOwner, visibleItems } from "./perms";

const items = [
  { text: "In", need: "fulfillment.print" },
  { text: "Báo hãng hủy", need: ["order.cancel", "fulfillment.cancel"] },
  { text: "Nhập từ file" },
];
const only =
  (...have: string[]) =>
  (p: string) =>
    have.includes(p);
const texts = (have: (p: string) => boolean, list = items) => visibleItems(list, have).map((i) => i.text);

describe("visibleItems", () => {
  it("bỏ mục thiếu quyền, giữ mục khóa", () => {
    expect(texts(only("fulfillment.print"))).toEqual(["In", "Nhập từ file"]);
  });
  it("mục cần nhiều quyền: thiếu một là ẩn", () => {
    expect(texts(only("order.cancel"))).toEqual(["Nhập từ file"]);
    expect(texts(only("order.cancel", "fulfillment.cancel"))).toEqual(["Báo hãng hủy", "Nhập từ file"]);
  });
  it("mọi mục đều thiếu quyền → rỗng, nút thả không có gì để vẽ", () => {
    expect(texts(only(), items.slice(0, 2))).toEqual([]);
  });
});

describe("isOwner", () => {
  const me: Me = { userId: "u", email: "a@b.vn", grants: [] };
  it("đọc trường isOwner của getMe", () => {
    expect(isOwner(Object.assign({ isOwner: true }, me))).toBe(true);
    expect(isOwner(Object.assign({ isOwner: false }, me))).toBe(false);
  });
  it("máy chủ chưa trả trường này thì chưa biết", () => {
    expect(isOwner(me)).toBeUndefined();
  });
});
