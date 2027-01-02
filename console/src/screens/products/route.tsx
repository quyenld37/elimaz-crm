// Màn Sản phẩm (tự đăng ký, quy ước src/app/loadScreens.ts).
import type { ScreenRoute } from "../../app/loadScreens";
import { AttributeList } from "./AttributeList";
import { BrandList } from "./BrandList";
import { CategoryList } from "./CategoryList";
import { ProductList } from "./ProductList";
import { ProductRedirect } from "./ProductRedirect";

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
  {
    path: "/san-pham/danh-muc",
    label: "Danh mục",
    group: "Sản phẩm",
    permission: "catalog.read",
    order: 20,
    element: <CategoryList />,
  },
  {
    path: "/san-pham/thuoc-tinh",
    label: "Thuộc tính",
    group: "Sản phẩm",
    permission: "catalog.read",
    order: 25,
    element: <AttributeList />,
  },
  {
    path: "/san-pham/thuong-hieu",
    label: "Thương hiệu",
    group: "Sản phẩm",
    permission: "catalog.read",
    order: 26,
    element: <BrandList />,
  },
  // Task 324: thêm mẫu ("/san-pham/moi") và sửa mẫu; Task 723: đường cũ chuyển về danh sách mở khung phải. Xem cần
  // catalog.read và catalog.detail; thêm, sửa, xóa theo khóa riêng (productRights.ts).
  {
    path: "/san-pham/:id",
    label: "Sửa mẫu",
    group: "Sản phẩm",
    permission: "catalog.read",
    alsoRequires: ["catalog.detail"],
    hidden: true,
    order: 10,
    element: <ProductRedirect />,
  },
];
