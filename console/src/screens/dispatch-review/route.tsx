// Màn "Cần duyệt trước khi gửi" (tự đăng ký, quy ước src/app/loadScreens.ts). Task 583 (tự gửi hãng D); nhóm "Vận chuyển".
// Xem cần fulfillment.read (theo kho); nút Gửi cần fulfillment.ship, Hủy đơn cần order.cancel (màn tự ẩn nút thiếu quyền).
import type { ScreenRoute } from "../../app/loadScreens";
import { DispatchReviewPage } from "./DispatchReviewPage";
import { ReviewNavCount } from "./ReviewNavCount";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/ops/dispatch-review",
    label: "Cần duyệt trước khi gửi",
    group: "Vận chuyển",
    permission: "fulfillment.read",
    order: 45,
    badge: <ReviewNavCount />,
    element: <DispatchReviewPage />,
  },
];
