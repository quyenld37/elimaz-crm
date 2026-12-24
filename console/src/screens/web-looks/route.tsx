// Màn Bộ phối (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 460 (M5-48)
//, nhóm menu "Website", thứ tự HV01: Banner trang chủ (10), Bộ phối (20), Hãng trên web (30).
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Đọc (getLooks, previewLooks) cần content.read; sửa content.manage, tìm mẫu và đọc màu, ảnh của mẫu catalog.read
  // (màn khóa phần thiếu quyền, API kiểm).
  {
    path: "/website/bo-phoi",
    label: "Bộ phối",
    group: "Website",
    permission: "content.read",
    order: 20,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
