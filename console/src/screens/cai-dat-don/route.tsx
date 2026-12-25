// Màn Đơn hàng và vận chuyển (tự đăng ký, quy ước src/app/loadScreens.ts; docs/plan/cai-dat.md, việc 3).
import type { ScreenRoute } from "../../app/loadScreens";
import { ShippingSettings } from "./ShippingSettings";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/cai-dat/don",
    label: "Đơn hàng và vận chuyển",
    group: "Đơn hàng",
    permission: "order.settings.manage",
    // Tài khoản hãng nằm trong màn này: người chỉ được xem kết nối hãng (Thủ kho) cũng vào được.
    orPermissions: ["fulfillment.carrier_accounts.read"],
    alsoRequires: ["order.read"],
    order: 40,
    element: <ShippingSettings />,
    khung: true,
  },
];
