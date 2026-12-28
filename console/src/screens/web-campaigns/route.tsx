// Màn Chiến dịch giảm giá (tự đăng ký, quy ước src/app/loadScreens.ts). Thêm, sửa, xem đều là popup trên danh sách.
import { Navigate } from "react-router";
import { CampaignList } from "./CampaignList";
import { CampaignRedirect } from "./CampaignRedirect";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần promotion.read; nút ghi hiện theo promotion.manage.
  {
    path: "/khuyen-mai/chien-dich",
    label: "Chiến dịch giảm giá",
    group: "Khuyến mãi",
    permission: "promotion.read",
    also: ["/khuyen-mai/chien-dich/moi", "/khuyen-mai/chien-dich/:id"],
    order: 20,
    element: <CampaignList />,
  },
  // Trang ẩn, order lớn: currentScreen lấy màn khớp đầu tiên theo order ("moi" đứng trước ":id").
  {
    path: "/khuyen-mai/chien-dich/moi",
    label: "Tạo chiến dịch giảm giá",
    group: "Khuyến mãi",
    permission: "promotion.read",
    hidden: true,
    order: 900,
    element: <Navigate to="/khuyen-mai/chien-dich?sua=moi" replace />,
  },
  {
    path: "/khuyen-mai/chien-dich/:id",
    label: "Sửa chiến dịch giảm giá",
    group: "Khuyến mãi",
    permission: "promotion.read",
    hidden: true,
    order: 901,
    element: <CampaignRedirect />,
  },
];
