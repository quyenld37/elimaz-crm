// Trang "Hãng trên web" (nhóm Website; tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M5 Task 208 (M5-25);
// W15: trang riêng 2 cột, cùng API và cùng quyền với màn Kết nối vận chuyển.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: màn này không còn trên menu (hiện thành dòng khóa); gõ thẳng đường cũ thì về Danh sách đơn.
export const screens: readonly ScreenRoute[] = [
  // Đọc: listCarrierAccounts, getWebCarrierSettings (fulfillment.carrier_accounts.read), tên kho (inventory.read). Ghi
  // (bật, thứ tự, chọn sẵn, phí dự phòng) cần fulfillment.carrier_accounts.manage (API kiểm).
  {
    path: "/website/hang-tren-web",
    label: "Hãng trên web",
    group: "Website",
    permission: "fulfillment.carrier_accounts.read",
    alsoRequires: ["inventory.read"],
    order: 30,
    hidden: true,
    element: <Navigate to="/don" replace />,
  },
];
