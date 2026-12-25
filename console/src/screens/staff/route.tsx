// Màn Nhân viên và phân quyền (tự đăng ký, quy ước src/app/loadScreens.ts). Mỗi tab có khóa quyền riêng: người chỉ có
// một khóa vẫn vào được và chỉ thấy tab của mình (StaffPage).
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { PERM } from "../../shared/khung";
import { StaffPage } from "./StaffPage";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/nhan-vien",
    label: "Nhân viên",
    group: "Quản trị",
    permission: PERM.staffManage,
    orPermissions: [PERM.roleManage, PERM.viewLimitManage],
    order: 10,
    element: <StaffPage />,
  },
  // Màn Vai trò cũ đã thành tab Phân quyền nhóm; đường cũ chuyển về đó.
  ...["/vai-tro", "/vai-tro/:id"].map((path) => ({
    path,
    label: "Nhân viên",
    group: "Quản trị" as const,
    permission: PERM.roleManage,
    hidden: true,
    order: 20,
    element: <Navigate to="/nhan-vien?tab=phan-quyen-nhom" replace />,
  })),
];
