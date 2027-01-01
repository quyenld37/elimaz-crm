// Màn Yêu cầu về đơn hàng tự đăng ký đúng đường, quyền, chỗ trên menu.
import { expect, it } from "vitest";
import { buildMenu, LOCKED } from "../../app/menu";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/don/yeu-cau", "Yêu cầu về đơn hàng", "Đơn hàng", "order.requests.read", false, ["/don/yeu-cau/:id"], 22],
    ["/don/yeu-cau/:id", "Chi tiết yêu cầu về đơn", "Đơn hàng", "order.requests.read", true, [], 800],
  ]);
});

it("menu Đơn hàng: mục mở khóa, có số đếm, cần order.requests.read", () => {
  const items = (perm: string) =>
    buildMenu(screens, [{ permission: perm, scope: { type: "all", id: "" } }]).flatMap((s) => s.items);
  const orders = items("order.requests.read").find((i) => i.key === "orders");
  expect(orders?.children.map((c) => [c.label, c.badge !== undefined])).toEqual([["Yêu cầu về đơn hàng", true]]);
  expect(items("order.read").some((i) => i.key === "orders")).toBe(false);
  expect(LOCKED.orders?.flatMap((g) => g.items)).not.toContain("Yêu cầu về đơn hàng");
});
