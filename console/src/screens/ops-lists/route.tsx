// Danh sách vận hành (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 135 (M3-44)
// (màn 4); nhóm menu "Vận chuyển", số đếm cạnh mục.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/ops/callbacks",
    label: "Cần gọi lại",
    group: "Vận chuyển",
    permission: "fulfillment.callbacks.work",
    order: 40,
    element: <DangLamLai />,
  },
  {
    path: "/ops/stuck",
    label: "Đơn kẹt",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 41,
    element: <DangLamLai />,
  },
  {
    path: "/ops/review",
    label: "Cần xem",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 42,
    element: <DangLamLai />,
  },
  {
    path: "/ops/carrier-cancelled",
    label: "Hãng hủy đơn",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 43,
    element: <DangLamLai />,
  },
  {
    path: "/ops/aged-holds",
    label: "Giữ hàng quá hạn",
    group: "Vận chuyển",
    permission: "inventory.aged.read",
    order: 44,
    element: <DangLamLai />,
  },
];
