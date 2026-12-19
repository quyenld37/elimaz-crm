// Màn Sản phẩm (tự đăng ký, quy ước src/app/loadScreens.ts).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 50: Sản phẩm — danh sách (mockup docs/mockups/m1/san-pham-danh-sach.html).
  {
    path: "/san-pham",
    also: ["/san-pham/:id"],
    label: "Danh sách sản phẩm",
    group: "Sản phẩm",
    permission: "catalog.read",
    order: 10,
    element: <DangLamLai />,
  },
  // Task 324: thêm mẫu ("/san-pham/moi") và sửa mẫu (mockup docs/mockups/m1/san-pham-sua.html). Xem cần catalog.read;
  // không có catalog.manage thì biểu mẫu chỉ đọc.
  {
    path: "/san-pham/:id",
    label: "Sửa mẫu",
    group: "Sản phẩm",
    permission: "catalog.read",
    hidden: true,
    order: 10,
    element: <DangLamLai />,
  },
];
