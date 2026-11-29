// Màn Tự gửi hãng (tự đăng ký, quy ước src/app/loadScreens.ts). Task 580 (tự gửi hãng A); nhóm "Vận chuyển", sau
// "Cài đặt vận chuyển". Mọi API của màn cần fulfillment.auto_dispatch.manage (Chủ, Quản lý).
import type { ScreenRoute } from "../../app/loadScreens";
import { AutoDispatchPage } from "./AutoDispatchPage";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/settings/auto-dispatch",
    label: "Tự gửi hãng",
    group: "Vận chuyển",
    permission: "fulfillment.auto_dispatch.manage",
    order: 65,
    element: <AutoDispatchPage />,
  },
];
