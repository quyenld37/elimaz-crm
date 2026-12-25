// Màn Mẫu in (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 5 dựng màn thật.
import type { ScreenRoute } from "../../app/loadScreens";
import { DangLamLai } from "../../shell/DangLamLai";

export const screens: readonly ScreenRoute[] = [
  // Quyền tạm: đổi sang print.templates.read khi máy chủ có khóa này.
  {
    path: "/cai-dat/mau-in",
    label: "Mẫu in",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    order: 41,
    element: <DangLamLai />,
  },
];
