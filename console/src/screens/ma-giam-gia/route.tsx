// Màn Coupon (tự đăng ký, quy ước src/app/loadScreens.ts). Thêm, sửa, xem đều là popup trên danh sách; đường cũ chuyển về đó.
import { Navigate } from "react-router";
import { ProgramList } from "./ProgramList";
import { ProgramRedirect } from "./ProgramRedirect";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 87 (M2-30). Mọi API đọc của màn cần promotion.read; nút ghi hiện theo promotion.manage.
  {
    path: "/ma-giam-gia",
    label: "Coupon",
    group: "Khuyến mãi",
    permission: "promotion.read",
    order: 10,
    also: ["/ma-giam-gia/:id"],
    element: <ProgramList />,
  },
  // Đứng trước ":id" để "tao" không bị đọc thành id.
  {
    path: "/ma-giam-gia/tao",
    label: "Thêm Coupon",
    group: "Khuyến mãi",
    permission: "promotion.manage",
    hidden: true,
    order: 800,
    element: <Navigate to="/ma-giam-gia?sua=moi" replace />,
  },
  {
    path: "/ma-giam-gia/tao-dot",
    label: "Thêm Coupon hàng loạt",
    group: "Khuyến mãi",
    permission: "promotion.manage",
    hidden: true,
    order: 801,
    element: <Navigate to="/ma-giam-gia?sua=moi" replace />,
  },
  // Trang ẩn, order lớn: currentScreen lấy màn khớp đầu tiên theo order.
  {
    path: "/ma-giam-gia/:id",
    label: "Chi tiết coupon",
    group: "Khuyến mãi",
    permission: "promotion.read",
    hidden: true,
    order: 900,
    element: <ProgramRedirect />,
  },
];
