// Màn Quà sinh nhật (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 209 (M5-26, mở rộng bốn tab ở Task
// 450), crumb "Khuyến mãi / Quà sinh nhật".
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần promotion.read; nút ghi hiện theo promotion.birthday.manage.
  {
    path: "/khuyen-mai/qua-sinh-nhat",
    label: "Quà sinh nhật",
    group: "Khuyến mãi",
    permission: "promotion.read",
    // Chưa làm: menu hiện dòng khóa thay cho màn này (src/app/menu.ts).
    hidden: true,
    order: 30,
    element: <DangLamLai />,
  },
];
