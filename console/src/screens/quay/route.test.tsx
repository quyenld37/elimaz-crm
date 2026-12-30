// Màn Bán lẻ tự đăng ký đúng đường, quyền, chỗ trên menu.
import { expect, it } from "vitest";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([["/kenh-ban/ban-le/moi", "Bán lẻ", "Kênh bán", "order.create", false, [], 30]]);
});

it("thiếu quyền Bán tại quầy thì không thấy màn", () => {
  const s = screens[0];
  if (s === undefined) throw new Error("thiếu màn");
  expect(canSee([grant("catalog.read")], s)).toBe(false);
  expect(canSee([grant("order.create")], s)).toBe(true);
});
