// Màn Quà sinh nhật (tự đăng ký, quy ước src/app/loadScreens.ts).
import type { ScreenRoute } from "../../app/loadScreens";
import { BirthdayPage } from "./BirthdayPage";
import { GiftNavCount } from "./GiftNavCount";

export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần promotion.read; nút ghi hiện theo promotion.birthday.manage.
  {
    path: "/khuyen-mai/qua-sinh-nhat",
    label: "Quà sinh nhật",
    group: "Khuyến mãi",
    permission: "promotion.read",
    badge: <GiftNavCount />,
    order: 30,
    element: <BirthdayPage />,
  },
];
