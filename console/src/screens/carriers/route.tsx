// Đường cũ của Kết nối vận chuyển và Cài đặt vận chuyển: hai việc đã gộp vào màn Đơn hàng và vận chuyển
// (/cai-dat/don, docs/plan/cai-dat.md, việc 3). Giữ đường dẫn để liên kết cũ vẫn mở được.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

const moved = <Navigate to="/cai-dat/don" replace />;

export const screens: readonly ScreenRoute[] = [
  // Tên kho đọc bằng listWarehouses (inventory.read). Nút ghi theo fulfillment.carrier_accounts.manage (API kiểm).
  {
    path: "/settings/carriers",
    also: ["/settings/carriers/:id"],
    label: "Kết nối vận chuyển",
    group: "Vận chuyển",
    permission: "fulfillment.carrier_accounts.read",
    alsoRequires: ["inventory.read"],
    order: 50,
    element: moved,
  },
  {
    path: "/settings/carriers/:id",
    label: "Tài khoản hãng",
    group: "Vận chuyển",
    permission: "fulfillment.carrier_accounts.read",
    alsoRequires: ["inventory.read"],
    hidden: true,
    order: 51,
    element: moved,
  },
  // Đọc getFulfillmentSettings cần fulfillment.read; ghi cần fulfillment.settings.manage.
  {
    path: "/settings/fulfillment",
    label: "Cài đặt vận chuyển",
    group: "Vận chuyển",
    permission: "fulfillment.settings.manage",
    alsoRequires: ["fulfillment.read"],
    order: 60,
    element: moved,
  },
];
