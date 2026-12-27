// Màn Đơn hàng và vận chuyển (tự đăng ký, quy ước src/app/loadScreens.ts; docs/plan/cai-dat.md, việc 3).
import type { ScreenRoute } from "../../app/loadScreens";
import { ShippingSettings } from "./ShippingSettings";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/cai-dat/don",
    label: "Đơn hàng và vận chuyển",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    // Mỗi khối một quyền (ShippingSettings): bảng phí ship theo fulfillment.settings.manage, tài khoản hãng theo
    // fulfillment.carrier_accounts.read (Thủ kho). Có một trong ba là vào được; không khối nào đọc đơn.
    orPermissions: ["fulfillment.settings.manage", "fulfillment.carrier_accounts.read"],
    order: 40,
    element: <ShippingSettings />,
    khung: true,
  },
];
