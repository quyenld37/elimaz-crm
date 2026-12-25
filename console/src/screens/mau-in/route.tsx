// Màn Mẫu in (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 5.
import type { ScreenRoute } from "../../app/loadScreens";
import { PrintTemplates } from "./PrintTemplates";

export const screens: readonly ScreenRoute[] = [
  // Vào xem theo print.templates.read; sửa theo print.templates.manage (PrintTemplates.tsx).
  {
    path: "/cai-dat/mau-in",
    label: "Mẫu in",
    group: "Đơn hàng",
    permission: "print.templates.read",
    order: 41,
    element: <PrintTemplates />,
    khung: true,
  },
];
