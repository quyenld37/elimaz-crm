// Màn Mẫu in (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 5.
import type { ScreenRoute } from "../../app/loadScreens";
import { PrintTemplates } from "./PrintTemplates";

export const screens: readonly ScreenRoute[] = [
  // Quyền tạm: đổi sang print.templates.read khi PR CD-3 đưa khóa này vào docs/quyen.md. Bên trong màn đã theo
  // print.templates.read, print.templates.manage.
  {
    path: "/cai-dat/mau-in",
    label: "Mẫu in",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    order: 41,
    element: <PrintTemplates />,
    khung: true,
  },
];
