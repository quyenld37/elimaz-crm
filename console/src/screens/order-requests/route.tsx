// Màn Yêu cầu về đơn hàng: danh sách, chi tiết (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 207
// (M5-24), menu nhóm "Đơn hàng" có sẵn; số yêu
// cầu đang mở cạnh mục menu.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần order.requests.read; trả lời, đổi trạng thái theo order.requests.manage (nút tự ẩn).
  {
    path: "/don/yeu-cau",
    label: "Yêu cầu về đơn hàng",
    group: "Đơn hàng",
    permission: "order.requests.read",
    also: ["/don/yeu-cau/:id"],
    order: 35,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  {
    path: "/don/yeu-cau/:id",
    label: "Chi tiết yêu cầu về đơn",
    group: "Đơn hàng",
    permission: "order.requests.read",
    hidden: true,
    order: 800,
    element: <Navigate to="/don" replace />,
  },
];
