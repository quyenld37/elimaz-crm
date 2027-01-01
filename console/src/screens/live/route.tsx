// Màn Live và Đã chốt, thiếu địa chỉ. Nhóm menu
// "Hộp chat". Cần live.operate (người không có quyền Live không thấy mục
// thái B) và conversation.read (mọi API đọc của màn); tạo/sửa đơn khi chốt máy chủ kiểm riêng, nút tự khóa.
// Chủ shop 01/01/2027: khóa Live. Trên menu là dòng có ổ khóa (LOCKED); gõ thẳng đường cũ thì về trang đầu.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/live",
    label: "Live",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    also: ["/live/:sessionId"],
    hidden: true,
    order: 20,
    element: <Navigate to="/" replace />,
  },
  {
    path: "/live/:sessionId",
    label: "Phiên live",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 820,
    element: <Navigate to="/" replace />,
  },
  {
    path: "/live/thieu-dia-chi",
    label: "Đã chốt, thiếu địa chỉ",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    also: ["/live/:sessionId/thieu-dia-chi"],
    hidden: true,
    order: 30,
    element: <Navigate to="/" replace />,
  },
  {
    path: "/live/:sessionId/thieu-dia-chi",
    label: "Đã chốt, thiếu địa chỉ của phiên",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 830,
    element: <Navigate to="/" replace />,
  },
];
