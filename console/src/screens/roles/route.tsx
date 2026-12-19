// Màn Vai trò (tự đăng ký, quy ước src/app/loadScreens.ts).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task M1-56: Vai trò tự định nghĩa (mockup docs/mockups/m1/vai-tro.html).
  {
    path: "/vai-tro",
    also: ["/vai-tro/:id"],
    label: "Vai trò",
    group: "Quản trị",
    permission: "identity.roles.manage",
    order: 20,
    element: <DangLamLai />,
  },
  {
    path: "/vai-tro/:id",
    label: "Vai trò",
    group: "Quản trị",
    permission: "identity.roles.manage",
    hidden: true,
    order: 20,
    element: <DangLamLai />,
  },
];
