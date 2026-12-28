// Màn Đơn: danh sách, chi tiết, đơn trùng (tự đăng ký, quy ước src/app/loadScreens.ts; Q-T57-8). mẫu
//, don-chi-tiet.html, don-trung.html.
import { DeleteLog } from "./DeleteLog";
import { OrderColumn } from "./OrderColumn";
import { OrderList } from "./OrderList";
import { OrderListBadge, OrderPeek } from "./OrderPeek";
import { OrderRedirect } from "./OrderRedirect";
import { RefundList } from "./RefundList";
import { RequestJobs } from "./RequestJobs";
import { ReturnList } from "./ReturnList";
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { provideOrderSlots } from "../../shared/khung";

// Tổng quan hiện nhãn và chi tiết đơn tại chỗ; Hộp chat lên đơn ngay trong khung phải.
provideOrderSlots({ Badge: OrderListBadge, Peek: OrderPeek, Form: OrderColumn, Jobs: RequestJobs });

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Task 85 (M2-28). Mỗi trang một khóa xem (docs/plan/phan-quyen-nut-don-hang.md); nút ghi hiện theo quyền riêng của từng việc.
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
    permission: "order.return.read",
    order: 23,
    element: <ReturnList />,
  },
  {
    path: "/don/hoan-tien",
    label: "Cần hoàn khách",
    group: "Đơn hàng",
    permission: "cash.cod.read",
    order: 24,
    element: <RefundList />,
  },
  {
    path: "/don/lich-su-sua-xoa",
    label: "Lịch sử sửa xóa",
    group: "Đơn hàng",
    permission: "order.deleted.read",
    order: 26,
    element: <DeleteLog />,
  },
  {
    path: "/don/trung",
    label: "Đơn trùng",
    group: "Đơn hàng",
    permission: "order.read",
    order: 30,
    hidden: true,
    element: <Navigate to="/don" replace />,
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
