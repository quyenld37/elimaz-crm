// Màn Bán lẻ, bán tại quầy (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/kenh-ban.md, việc A1, A2.
import type { ScreenRoute } from "../../app/loadScreens";
import { PERM_POS_SELL } from "./pendingApi";
import { PosScreen } from "./PosScreen";

export const screens: readonly ScreenRoute[] = [
  // Mục "Bán lẻ" tạm dẫn thẳng tới màn lập hóa đơn; danh sách hóa đơn (/kenh-ban/ban-le) làm ở việc A3.
  {
    path: "/kenh-ban/ban-le/moi",
    label: "Bán lẻ",
    group: "Kênh bán",
    permission: PERM_POS_SELL,
    order: 30,
    element: <PosScreen />,
    khung: true,
  },
];
