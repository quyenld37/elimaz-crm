import { expect, it } from "vitest";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền chỉ Chủ có, không ẩn, order trước Nhật ký thao tác", () => {
  expect(routeRows(screens)).toEqual([
    ["/bo-component", "Bộ component", "Quản trị", "identity.users.manage", false, [], 25],
  ]);
});
