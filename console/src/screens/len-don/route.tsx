// Màn Lên đơn nhanh (tự đăng ký, quy ước src/app/loadScreens.ts; Q-T57-8). Form là hộp Thêm mới của danh sách đơn;
// /don/moi giữ cho liên kết cũ và nút "Lên đơn" ở hồ sơ khách.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Cùng quyền với nút Thêm mới của danh sách đơn, để ai thấy nút thì mở đường link cũng được.
  {
    path: "/don/moi",
    label: "Lên đơn",
    group: "Đơn hàng",
    permission: "order.create",
    alsoRequires: ["order.read"],
    order: 10,
    element: <Navigate to="/don?moi=1" replace />,
  },
];
