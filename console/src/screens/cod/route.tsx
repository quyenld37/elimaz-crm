// Màn Đối soát COD (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 137
//; nhóm menu "Tiền". Đường dẫn theo Interfaces của kế hoạch.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  {
    path: "/cod/statements",
    label: "Đối soát COD",
    group: "Tiền",
    permission: "cash.cod.read",
    also: ["/cod/statements/:id"],
    order: 10,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  {
    path: "/cod/discrepancies",
    label: "Lệch đối soát",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 20,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  {
    path: "/cod/overdue",
    label: "Chưa chuyển tiền",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 30,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  // Trang ẩn: một bảng kê, order lớn để /cod/statements khớp trước.
  {
    path: "/cod/statements/:id",
    label: "Bảng kê COD",
    group: "Tiền",
    permission: "cash.cod.read",
    hidden: true,
    order: 900,
    element: <Navigate to="/don" replace />,
  },
];
