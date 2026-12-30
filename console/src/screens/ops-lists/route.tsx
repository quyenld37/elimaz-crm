// Danh sách vận hành (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 135 (M3-44)
// (màn 4); nhóm menu "Vận chuyển", số đếm cạnh mục.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Các danh sách này không còn trên menu. Cần gọi lại, Chuyển chậm, Sự cố giao hàng (tên cũ Cần xem) là tab con của Danh sách đơn; còn lại về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  {
    path: "/ops/callbacks",
    label: "Cần gọi lại",
    group: "Vận chuyển",
    permission: "fulfillment.callbacks.work",
    order: 40,
    hidden: true,
    element: <Navigate to="/don?nhom=todo&con=goi-lai" replace />,
  },
  {
    path: "/ops/stuck",
    label: "Đơn kẹt",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 41,
    hidden: true,
    element: <Navigate to="/don?nhom=todo&con=cham" replace />,
  },
  {
    path: "/ops/review",
    label: "Cần xem",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 42,
    hidden: true,
    element: <Navigate to="/don?nhom=todo&con=su-co" replace />,
  },
  {
    path: "/ops/carrier-cancelled",
    label: "Hãng hủy đơn",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 43,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  {
    path: "/ops/aged-holds",
    label: "Giữ hàng quá hạn",
    group: "Vận chuyển",
    permission: "inventory.aged.read",
    order: 44,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
