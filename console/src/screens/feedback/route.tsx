// Màn Góp ý của khách (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 461 (M5-49)
//, menu nhóm "Khách hàng". Khối Góp ý trong hồ sơ khách ở
// CustomerFeedback.tsx (màn Khách dùng).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Đọc cần customer.feedback.read; đổi trạng thái, ghi chú cần customer.feedback.manage (nút tự ẩn).
  {
    path: "/khach/gop-y",
    label: "Góp ý",
    group: "Khách hàng",
    permission: "customer.feedback.read",
    order: 20,
    element: <DangLamLai />,
  },
];
