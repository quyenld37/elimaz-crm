// Màn Khách tự đăng ký đúng đường, quyền, chỗ trên menu.
import { expect, it } from "vitest";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/khach", "Danh sách khách hàng", "Khách hàng", "customer.read", false, ["/khach/:id", "/khach/:id/gop"], 10],
    ["/cham-soc", "Chăm sóc khách", "Khách hàng", "customer.care.read", false, [], 20],
    // Trang ẩn: hồ sơ và gộp, order lớn để /khach khớp trước.
    ["/khach/:id", "Hồ sơ khách", "Khách hàng", "customer.detail", true, [], 900],
    ["/khach/:id/gop", "Gộp khách", "Khách hàng", "customer.read", true, [], 910],
  ]);
});
