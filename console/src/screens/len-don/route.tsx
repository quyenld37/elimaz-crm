// Màn Lên đơn nhanh (tự đăng ký, quy ước src/app/loadScreens.ts; Q-T57-8). Form là hộp Thêm mới của danh sách đơn;
// /don/moi giữ cho liên kết cũ và nút "Lên đơn" ở hồ sơ khách.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 84 (M2-27). Cần order.create; API của màn còn đòi customer.read (tìm khách, địa chỉ), catalog.read (tìm sản
  // phẩm), order.read (nguồn đơn, cài đặt đơn). "Có thể bán" cần thêm inventory.read, không có thì màn bỏ số đó.
  {
    path: "/don/moi",
    label: "Lên đơn",
    group: "Đơn hàng",
    permission: "order.create",
    alsoRequires: ["customer.read", "catalog.read", "order.read"],
    order: 10,
    element: <Navigate to="/don?moi=1" replace />,
  },
];
