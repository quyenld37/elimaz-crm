// Màn Góp ý của khách (tự đăng ký, quy ước src/app/loadScreens.ts; Task 461, làm lại trên khung Task 724), menu nhóm
// "Khách hàng". Khối Góp ý trong hồ sơ khách ở khach/CustomerPanel.tsx.
import { FeedbackList } from "./FeedbackList";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Đọc cần customer.feedback.read; đổi trạng thái, ghi chú cần customer.feedback.manage (nút tự ẩn).
  {
    path: "/khach/gop-y",
    label: "Góp ý",
    group: "Khách hàng",
    permission: "customer.feedback.read",
    order: 20,
    element: <FeedbackList />,
  },
];
