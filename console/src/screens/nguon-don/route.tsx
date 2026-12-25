// Màn Nguồn đơn hàng (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/cai-dat.md, việc 6.
import type { ScreenRoute } from "../../app/loadScreens";
import { SourceList } from "./SourceList";

export const screens: readonly ScreenRoute[] = [
  // Thêm, sửa nguồn cần order.settings.manage (x-permission của API); đọc cần order.read.
  {
    path: "/cai-dat/nguon-don",
    label: "Nguồn đơn hàng",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    alsoRequires: ["order.read"],
    order: 42,
    element: <SourceList />,
    khung: true,
  },
];
