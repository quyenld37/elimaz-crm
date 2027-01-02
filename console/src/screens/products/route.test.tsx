// Màn Sản phẩm tự đăng ký đúng đường, quyền, chỗ trên menu (Task 389: mỗi màn giữ test đăng ký của mình; quy ước chung ở
// src/app/screens.test.tsx).
import { expect, it } from "vitest";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/san-pham", "Danh sách sản phẩm", "Sản phẩm", "catalog.read", false, ["/san-pham/:id"], 10],
    ["/san-pham/danh-muc", "Danh mục", "Sản phẩm", "catalog.read", false, [], 20],
    ["/san-pham/thuoc-tinh", "Thuộc tính", "Sản phẩm", "catalog.read", false, [], 25],
    ["/san-pham/thuong-hieu", "Thương hiệu", "Sản phẩm", "catalog.read", false, [], 26],
    ["/san-pham/:id", "Sửa mẫu", "Sản phẩm", "catalog.read", true, [], 10],
  ]);
});

it("mở thẳng địa chỉ chi tiết cần cả quyền xem chi tiết", () => {
  expect(screens.find((s) => s.path === "/san-pham/:id")?.alsoRequires).toEqual(["catalog.detail"]);
});
