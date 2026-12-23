// Màn Nhật ký thao tác (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 462 (M5-50)
//, menu nhóm "Quản trị" sau Nhân viên, Vai trò.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/nhat-ky-thao-tac",
    label: "Nhật ký thao tác",
    group: "Quản trị",
    permission: "audit.read",
    order: 30,
    element: <DangLamLai />,
  },
];
