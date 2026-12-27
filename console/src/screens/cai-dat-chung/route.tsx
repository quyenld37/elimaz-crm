// Màn Cài đặt chung (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 4.
import type { ScreenRoute } from "../../app/loadScreens";
import { GeneralSettings } from "./GeneralSettings";

export const screens: readonly ScreenRoute[] = [
  // Thông tin shop và địa chỉ lấy hàng của kho cùng theo shop.settings.manage (GeneralSettings).
  {
    path: "/cai-dat/chung",
    label: "Cài đặt chung",
    group: "Hệ thống",
    permission: "shop.settings.manage",
    order: 5,
    element: <GeneralSettings />,
    khung: true,
  },
];
