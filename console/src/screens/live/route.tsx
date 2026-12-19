// Màn Live và Đã chốt, thiếu địa chỉ (kế hoạch M4 Task 177; tự đăng ký, quy ước src/app/loadScreens.ts). Nhóm menu
// "Hộp chat" (khung docs/mockups/m4/khung.js). Cần live.operate (người không có quyền Live không thấy mục, mockup trạng
// thái B) và conversation.read (mọi API đọc của màn); tạo/sửa đơn khi chốt máy chủ kiểm riêng, nút tự khóa.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/live",
    label: "Live",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    also: ["/live/:sessionId"],
    order: 20,
    element: <DangLamLai />,
  },
  {
    path: "/live/:sessionId",
    label: "Phiên live",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 820,
    element: <DangLamLai />,
  },
  {
    path: "/live/thieu-dia-chi",
    label: "Đã chốt, thiếu địa chỉ",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    also: ["/live/:sessionId/thieu-dia-chi"],
    order: 30,
    element: <DangLamLai />,
  },
  {
    path: "/live/:sessionId/thieu-dia-chi",
    label: "Đã chốt, thiếu địa chỉ của phiên",
    group: "Hộp chat",
    permission: "live.operate",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 830,
    element: <DangLamLai />,
  },
];
