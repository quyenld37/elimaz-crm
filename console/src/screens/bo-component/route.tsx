// Trang "Bộ component" (Task 562, C1): chỉ Chủ thấy (quyền identity.users.manage, vai trò mẫu owner duy nhất có).
import type { ScreenRoute } from "../../app/loadScreens";
import { ComponentGallery } from "./ComponentGallery";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/bo-component",
    label: "Bộ component",
    group: "Quản trị",
    permission: "identity.users.manage",
    order: 25,
    element: <ComponentGallery />,
  },
];
