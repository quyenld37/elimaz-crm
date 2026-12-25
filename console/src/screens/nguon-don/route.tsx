// Màn Nguồn đơn hàng (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 6 dựng màn thật.
import type { ScreenRoute } from "../../app/loadScreens";
import { DangLamLai } from "../../shell/DangLamLai";

export const screens: readonly ScreenRoute[] = [
  // Quyền tạm: đổi sang order.source.manage khi máy chủ có khóa này.
  {
    path: "/cai-dat/nguon-don",
    label: "Nguồn đơn hàng",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    alsoRequires: ["order.read"],
    order: 42,
    element: <DangLamLai />,
  },
];
