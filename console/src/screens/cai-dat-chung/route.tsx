// Màn Cài đặt chung (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 4.
import type { ScreenRoute } from "../../app/loadScreens";
import { GeneralSettings } from "./GeneralSettings";

export const screens: readonly ScreenRoute[] = [
  // Quyền tạm: đổi sang shop.settings.manage khi PR CD-1 đưa khóa này vào docs/quyen.md.
  {
    path: "/cai-dat/chung",
    label: "Cài đặt chung",
    group: "Hệ thống",
    permission: "fulfillment.settings.manage",
    order: 5,
    element: <GeneralSettings />,
    khung: true,
  },
];
