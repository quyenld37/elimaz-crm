// Màn Sức khỏe hệ thống (tự đăng ký, quy ước src/app/loadScreens.ts).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 53 (M1-53): Sức khỏe hệ thống.
  {
    path: "/suc-khoe",
    label: "Sức khỏe hệ thống",
    group: "Hệ thống",
    permission: "platform.health.read",
    order: 10,
    element: <DangLamLai />,
  },
];
