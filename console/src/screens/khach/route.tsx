// Màn Khách: danh sách, hồ sơ, gộp (tự đăng ký, quy ước src/app/loadScreens.ts; Q-T57-8). mẫu
//, khach-ho-so.html, khach-gop.html.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { CARE_OPEN } from "../../app/menu";
import { CareNavCount } from "./cham-soc/CareNavCount";
import { CareScreen } from "./cham-soc/CareScreen";
import { CustomerList } from "./CustomerList";
import { CustomerRedirect } from "./CustomerRedirect";

export const screens: readonly ScreenRoute[] = [
  // Task 86 (M2-29). Mọi API đọc của màn cần customer.read; nút ghi hiện theo quyền riêng của từng việc.
  {
    path: "/khach",
    label: "Danh sách khách hàng",
    group: "Khách hàng",
    permission: "customer.read",
    order: 10,
    also: ["/khach/:id", "/khach/:id/gop"],
    element: <CustomerList />,
  },
  // Chăm sóc khách, đợt 1: chưa có API nên chỉ có ở bản dữ liệu giả.
  ...(CARE_OPEN
    ? [
        {
          path: "/cham-soc",
          label: "Chăm sóc khách",
          group: "Khách hàng" as const,
          permission: "conversation.reply",
          order: 20,
          badge: <CareNavCount />,
          element: <CareScreen />,
        },
      ]
    : []),
  // Trang ẩn, order lớn: currentScreen lấy màn khớp đầu tiên theo order. Gộp đã chuyển vào hồ sơ khách: đường cũ về /khach.
  {
    path: "/khach/:id",
    label: "Hồ sơ khách",
    group: "Khách hàng",
    permission: "customer.detail",
    hidden: true,
    order: 900,
    element: <CustomerRedirect />,
  },
  {
    path: "/khach/:id/gop",
    label: "Gộp khách",
    group: "Khách hàng",
    permission: "customer.read",
    hidden: true,
    order: 910,
    element: <Navigate to="/khach" replace />,
  },
];
