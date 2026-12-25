// Màn Cài đặt đơn tự đăng ký đúng đường, quyền, chỗ trên menu.
import { expect, it } from "vitest";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/cai-dat/don", "Đơn hàng và vận chuyển", "Đơn hàng", "order.settings.manage", false, [], 40],
  ]);
});

it("có quyền của một khối bất kỳ là vào được, chỉ order.read thì không", () => {
  const s = screens[0];
  if (s === undefined) throw new Error("thiếu màn");
  expect(canSee([grant("order.read")], s)).toBe(false);
  for (const p of ["order.settings.manage", "fulfillment.settings.manage", "fulfillment.carrier_accounts.read"]) {
    expect(canSee([grant(p)], s), p).toBe(true);
  }
});
