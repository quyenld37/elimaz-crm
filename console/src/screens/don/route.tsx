// Màn Đơn: danh sách, chi tiết, đơn trùng (tự đăng ký, quy ước src/app/loadScreens.ts; Q-T57-8). mẫu
//, don-chi-tiet.html, don-trung.html.
import { DangLamLai } from "../../shell/DangLamLai";
import { OrderList } from "./OrderList";
import { OrderRedirect } from "./OrderRedirect";
import { ReturnList } from "./ReturnList";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 85 (M2-28). Mọi API đọc của màn cần order.read; nút ghi hiện theo quyền riêng của từng việc.
  {
    path: "/don",
    label: "Danh sách đơn",
    group: "Đơn hàng",
    permission: "order.read",
    order: 20,
    element: <OrderList />,
  },
  {
    path: "/don/tra-hang",
    label: "Trả hàng",
    group: "Đơn hàng",
    permission: "order.read",
    order: 23,
    element: <ReturnList />,
  },
  {
    path: "/don/trung",
    label: "Đơn trùng",
    group: "Đơn hàng",
    permission: "order.read",
    order: 30,
    element: <DangLamLai />,
  },
  // Trang ẩn, order lớn: currentScreen lấy màn khớp đầu tiên theo order, nên /don/moi, /don/trung không bị nhận nhầm
  // là chi tiết đơn.
  {
    path: "/don/:id",
    label: "Chi tiết đơn",
    group: "Đơn hàng",
    permission: "order.read",
    hidden: true,
    order: 900,
    element: <OrderRedirect />,
  },
];
