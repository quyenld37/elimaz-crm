// Màn Nghĩa vụ hoàn (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 138
// trạng thái B; nhóm menu "Tiền" sau ba màn đối soát COD.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  {
    path: "/refund-obligations",
    label: "Nghĩa vụ hoàn",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 40,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
