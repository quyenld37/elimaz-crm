// Màn Tích điểm và Cấp độ khách hàng (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/tich-diem.md, việc 1, 2, 7.
import type { ScreenRoute } from "../../app/loadScreens";
import { PERM_LOYALTY } from "../../shared/loyalty";
import { LevelsPage } from "./LevelsPage";
import { LoyaltySettingsPage } from "./LoyaltySettingsPage";
import { LEVELS_PATH, LOYALTY_PATH } from "./paths";

export const screens: readonly ScreenRoute[] = [
  // Đọc cài đặt thì ai đăng nhập cũng được; màn này chỉ để sửa nên cần quyền sửa mới thấy.
  {
    path: LOYALTY_PATH,
    label: "Tích điểm",
    group: "Khuyến mãi",
    permission: PERM_LOYALTY,
    order: 50,
    element: <LoyaltySettingsPage />,
    khung: true,
  },
  // Xem cần customer.read; nút sửa hiện theo promotion.loyalty.manage.
  {
    path: LEVELS_PATH,
    label: "Cấp độ khách hàng",
    group: "Khách hàng",
    permission: "customer.read",
    order: 30,
    element: <LevelsPage />,
    khung: true,
  },
];
