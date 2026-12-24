// Màn "Chờ duyệt gửi" (tự đăng ký, quy ước src/app/loadScreens.ts). Task 583 (tự gửi hãng D); nhóm "Vận chuyển".
// Xem cần fulfillment.read (theo kho); nút Gửi cần fulfillment.ship, Hủy đơn cần order.cancel (màn tự ẩn nút thiếu quyền).
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  {
    path: "/ops/dispatch-review",
    label: "Chờ duyệt gửi",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 39,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
