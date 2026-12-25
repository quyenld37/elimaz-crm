// Màn Cài đặt chung (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 4.
import type { ScreenRoute } from "../../app/loadScreens";
import { GeneralSettings } from "./GeneralSettings";

export const screens: readonly ScreenRoute[] = [
  // Mỗi khối một quyền (GeneralSettings): Thông tin shop theo shop.settings.manage, địa chỉ lấy hàng theo
  // fulfillment.settings.manage. Có một trong hai là vào được.
  {
    path: "/cai-dat/chung",
    label: "Cài đặt chung",
    group: "Hệ thống",
    permission: "shop.settings.manage",
    orPermissions: ["fulfillment.settings.manage"],
    order: 5,
    element: <GeneralSettings />,
    khung: true,
  },
];
