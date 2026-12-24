// Màn Banner trang chủ (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 459 (M5-47)
//, nhóm menu "Website" có sẵn, thứ tự HV01: Banner trang chủ đứng đầu.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Đọc (getBanners, previewBanners) cần content.read; sửa content.manage, tải ảnh files.upload, tìm mẫu catalog.read
  // (màn khóa phần thiếu quyền, API kiểm).
  {
    path: "/website/banner",
    label: "Banner trang chủ",
    group: "Website",
    permission: "content.read",
    order: 10,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
