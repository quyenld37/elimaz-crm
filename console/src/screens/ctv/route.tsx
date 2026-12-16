// Bộ màn CTV (chương trình cộng tác viên): danh sách, hồ sơ, quy tắc, cài đặt, sổ, kỳ chi, báo cáo. Tự đăng ký
// (quy ước src/app/loadScreens.ts). Mọi màn đọc cần affiliate.read; nút ghi hiện theo quyền riêng của từng việc.
import type { ScreenRoute } from "../../app/loadScreens";
import { CtvList } from "./CtvList";
import { CtvProfile } from "./CtvProfile";
import { LedgerPage } from "./LedgerPage";
import { PayoutRunPage } from "./PayoutRunPage";
import { PayoutRunsPage } from "./PayoutRunsPage";
import { ReportPage } from "./ReportPage";
import { RulesPage } from "./RulesPage";
import { SettingsPage } from "./SettingsPage";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/ctv",
    label: "Danh sách CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 10,
    also: ["/ctv/:id"],
    element: <CtvList />,
  },
  {
    path: "/ctv/so",
    label: "Sổ hoa hồng",
    group: "CTV",
    permission: "affiliate.read",
    order: 20,
    element: <LedgerPage />,
  },
  {
    path: "/ctv/ky-chi",
    label: "Kỳ chi",
    group: "CTV",
    permission: "affiliate.read",
    order: 30,
    also: ["/ctv/ky-chi/:id"],
    element: <PayoutRunsPage />,
  },
  {
    path: "/ctv/quy-tac",
    label: "Quy tắc hoa hồng",
    group: "CTV",
    permission: "affiliate.read",
    order: 40,
    element: <RulesPage />,
  },
  {
    path: "/ctv/bao-cao",
    label: "Báo cáo CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 50,
    element: <ReportPage />,
  },
  {
    path: "/ctv/cai-dat",
    label: "Cài đặt CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 60,
    element: <SettingsPage />,
  },
  // Trang con ẩn, order lớn: đứng sau các đường cố định để "so", "ky-chi"… không bị đọc thành :id.
  {
    path: "/ctv/ky-chi/:id",
    label: "Kỳ chi",
    group: "CTV",
    permission: "affiliate.read",
    hidden: true,
    order: 900,
    element: <PayoutRunPage />,
  },
  {
    path: "/ctv/:id",
    label: "Hồ sơ CTV",
    group: "CTV",
    permission: "affiliate.read",
    hidden: true,
    order: 910,
    element: <CtvProfile />,
  },
];
