// Màn Kho của M3: Đóng gói, phiếu nhặt, Nhận hàng hoàn (tự đăng ký, quy ước src/app/loadScreens.ts; kế hoạch M3 Task
// 136, menu: Tồn kho, Đóng gói, Nhận hàng hoàn, Phiếu
// kho…). Nút ghi hiện theo quyền riêng (fulfillment.print, fulfillment.pack); API kiểm theo kho.
import { DangLamLai } from "../../shell/DangLamLai";
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Danh sách đọc listOrders (order.read) và listWarehouses (inventory.read). Chủ shop 19/12: Đóng gói là trang riêng
  // trong menu Đơn hàng, giữ đường cũ cho liên kết đã có. Chủ shop 24/12: Đóng gói thành dòng khóa trên menu (việc 13
  // để sau); gõ thẳng đường cũ thì về Danh sách đơn.
  {
    path: "/warehouse/pack",
    also: ["/warehouse/picking-list"],
    label: "Đóng gói",
    group: "Đơn hàng",
    permission: "fulfillment.pack",
    alsoRequires: ["order.read", "inventory.read"],
    order: 25,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
  {
    path: "/warehouse/picking-list",
    label: "Phiếu nhặt hàng",
    group: "Đơn hàng",
    permission: "fulfillment.print",
    hidden: true,
    order: 26,
    element: <Navigate to="/don" replace />,
  },
  // Phiếu và đơn đọc bằng order.read; nhận bằng order.return.receive. Menu Kho hàng không có mục này (plan kho-hang
  // việc 5): ẩn khỏi menu, gõ đường dẫn vẫn vào được.
  {
    path: "/warehouse/returns/receive",
    also: ["/warehouse/returns/receive/:returnId"],
    label: "Nhận hàng hoàn",
    group: "Kho",
    permission: "order.return.receive",
    alsoRequires: ["order.read"],
    hidden: true,
    order: 14,
    element: <DangLamLai />,
  },
  {
    path: "/warehouse/returns/receive/:returnId",
    label: "Nhận hàng hoàn",
    group: "Kho",
    permission: "order.return.receive",
    alsoRequires: ["order.read"],
    hidden: true,
    order: 15,
    element: <DangLamLai />,
  },
];
