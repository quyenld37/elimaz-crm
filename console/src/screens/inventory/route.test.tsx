// Màn Kho tự đăng ký đúng đường, quyền, chỗ trên menu (Task 389: mỗi màn giữ test đăng ký của mình; quy ước chung ở
// src/app/screens.test.tsx).
import { expect, it } from "vitest";
import { routeRows } from "../../app/routeTestkit";
import { screens } from "./route";

it("route.tsx khai đúng path, nhãn, nhóm, quyền, trang ẩn, also, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/kho/ton", "Tồn kho", "Kho", "inventory.documents.read", true, [], 10],
    // Task 328: Xuất nhập kho (danh sách trên menu, trang soạn ẩn).
    ["/kho/phieu", "Xuất nhập kho", "Kho", "inventory.documents.read", false, ["/kho/phieu/:id"], 20],
    ["/kho/phieu/:id", "Phiếu kho", "Kho", "inventory.documents.read", true, [], 20],
    // Task 329: Kiểm kho; mỗi phiên một đường dẫn riêng (trang ẩn, làm sáng mục Kiểm kho).
    ["/kho/kiem-kho", "Kiểm kho", "Kho", "inventory.stocktake.read", false, ["/kho/kiem-kho/:id"], 30],
    ["/kho/kiem-kho/:id", "Kiểm kho", "Kho", "inventory.stocktake.read", true, [], 31],
    // Task 327: Nhà cung cấp.
    ["/kho/nha-cung-cap", "Nhà cung cấp", "Kho", "inventory.documents.read", true, [], 40],
    // Task 273 (M7-28): Kiểm kho mở sổ không có mục menu; đường cũ, chuyển về Xuất nhập kho.
    ["/kho/mo-so", "Kiểm kho mở sổ", "Kho", "inventory.stocktake.opening", true, [], 32],
    ["/kho/mo-so/:id", "Kiểm kho mở sổ", "Kho", "inventory.stocktake.opening", true, [], 33],
    ["/kho/hang-hoan-cu", "Hàng hoàn đơn cũ", "Kho", "inventory.legacy_return.create", true, [], 16],
  ]);
});

// E-02 (review độc lập M1): màn Kiểm kho gọi listWarehouses, getStocktake (inventory.read) và
// listProducts (catalog.read); thiếu một trong hai thì màn không chạy, nên route đòi cả hai.
it("Kiểm kho đòi thêm inventory.read và catalog.read; màn khác không đòi thêm", () => {
  expect(screens.map((s) => [s.path, s.alsoRequires ?? []])).toEqual([
    ["/kho/ton", []],
    ["/kho/phieu", []],
    ["/kho/phieu/:id", []],
    ["/kho/kiem-kho", ["inventory.read", "catalog.read"]],
    ["/kho/kiem-kho/:id", ["inventory.read", "catalog.read"]],
    ["/kho/nha-cung-cap", []],
    ["/kho/mo-so", ["inventory.read", "catalog.read"]],
    ["/kho/mo-so/:id", ["inventory.read", "catalog.read", "inventory.stocktake"]],
    ["/kho/hang-hoan-cu", ["inventory.read", "catalog.read"]],
  ]);
});
