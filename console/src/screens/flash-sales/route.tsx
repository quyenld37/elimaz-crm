// Màn Flash sale (tự đăng ký, quy ước src/app/loadScreens.ts). Thêm, sửa, xem một đợt đều mở trên danh sách.
import { FlashList } from "./FlashList";
import { FlashRedirect } from "./FlashRedirect";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần promotion.flash.read; nút ghi hiện theo promotion.flash.manage.
  {
    path: "/khuyen-mai/flash-sale",
    label: "Flash sale",
    group: "Khuyến mãi",
    permission: "promotion.flash.read",
    also: ["/khuyen-mai/flash-sale/:id"],
    order: 40,
    element: <FlashList />,
  },
  {
    path: "/khuyen-mai/flash-sale/:id",
    label: "Đợt flash sale",
    group: "Khuyến mãi",
    permission: "promotion.flash.read",
    hidden: true,
    order: 900,
    element: <FlashRedirect />,
  },
];
