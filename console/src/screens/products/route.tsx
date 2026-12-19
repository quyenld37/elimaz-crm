// Màn Sản phẩm (tự đăng ký, quy ước src/app/loadScreens.ts).
import { ProductList } from "./ProductList";
import { ProductRedirect } from "./ProductRedirect";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 50: Sản phẩm — danh sách; Task 723: thêm, sửa, xem mẫu ngay trong màn này (khung phải, ?mo=).
  {
    path: "/san-pham",
    also: ["/san-pham/:id"],
    label: "Danh sách sản phẩm",
    group: "Sản phẩm",
    permission: "catalog.read",
    order: 10,
    element: <ProductList />,
  },
  // Task 324: thêm mẫu ("/san-pham/moi") và sửa mẫu; Task 723: đường cũ chuyển về danh sách mở khung phải. Xem cần
  // catalog.read; không có catalog.manage thì biểu mẫu chỉ đọc.
  {
    path: "/san-pham/:id",
    label: "Sửa mẫu",
    group: "Sản phẩm",
    permission: "catalog.read",
    hidden: true,
    order: 10,
    element: <ProductRedirect />,
  },
];
