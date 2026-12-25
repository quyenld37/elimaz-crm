// Màn Góp ý của khách (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 461 (M5-49)
//, menu nhóm "Khách hàng". Khối Góp ý trong hồ sơ khách ở
// CustomerFeedback.tsx (màn Khách dùng).
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Góp ý không còn là mục bấm được (chủ shop: dòng khóa "Góp ý từ website" trên menu). Đường cũ về /khach.
  // Đọc góp ý vẫn cần customer.feedback.read; khối Góp ý trong hồ sơ khách ở CustomerFeedback.tsx.
  {
    path: "/khach/gop-y",
    label: "Góp ý",
    group: "Khách hàng",
    permission: "customer.feedback.read",
    hidden: true,
    order: 20,
    element: <Navigate to="/khach" replace />,
  },
];
