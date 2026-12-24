// Màn Nhận đơn web (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 462 (M5-50)
//, menu nhóm "Website" giữa Hãng trên web và Khóa dịch vụ.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Xem cần order.read; tạm dừng, mở lại cần order.web_intake.manage (nút khóa kèm câu; API kiểm).
  {
    path: "/website/nhan-don-web",
    label: "Nhận đơn web",
    group: "Website",
    permission: "order.read",
    order: 40,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
