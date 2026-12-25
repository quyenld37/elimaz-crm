// Màn Nhân viên và phân quyền (tự đăng ký, quy ước src/app/loadScreens.ts). Mỗi tab có khóa quyền riêng: người chỉ có
// một khóa vẫn vào được và chỉ thấy tab của mình (StaffPage).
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
];
