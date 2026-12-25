// Màn Cài đặt chung (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 4 dựng màn thật.
import type { ScreenRoute } from "../../app/loadScreens";
import { DangLamLai } from "../../shell/DangLamLai";

export const screens: readonly ScreenRoute[] = [
  // Quyền tạm: đổi sang shop.settings.manage khi máy chủ có khóa này.
  {
    path: "/cai-dat/chung",
    label: "Cài đặt chung",
    group: "Hệ thống",
    permission: "fulfillment.settings.manage",
    order: 5,
    element: <DangLamLai />,
  },
];
