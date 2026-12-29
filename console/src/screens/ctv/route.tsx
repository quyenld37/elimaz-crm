// Bộ màn CTV (chương trình cộng tác viên): danh sách, sổ, kỳ chi, báo cáo, cài đặt. Tự đăng ký
// (quy ước src/app/loadScreens.ts). Mọi màn đọc cần affiliate.read; nút ghi hiện theo quyền riêng của từng việc.
// Quy tắc hoa hồng là một tab của Cài đặt CTV.
import { Navigate, useParams } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { AffiliateList } from "./AffiliateList";
import { AffiliateReport } from "./AffiliateReport";
import { LedgerScreen } from "./LedgerScreen";
import { PayoutRuns } from "./PayoutRuns";
import { CtvSettings } from "./settings/CtvSettings";

/** Đường /ctv/:id mở đúng hồ sơ đó trên danh sách. */
function AffiliateRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/ctv?ctv=${encodeURIComponent(id)}`} replace />;
}

/** Đường /ctv/ky-chi/:id mở đúng kỳ đó trên danh sách. */
function RunRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/ctv/ky-chi?ky=${encodeURIComponent(id)}`} replace />;
}

const hidden = { group: "CTV", permission: "affiliate.read", hidden: true } as const;

export const screens: readonly ScreenRoute[] = [
  {
    path: "/ctv",
    label: "Danh sách CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 10,
    also: ["/ctv/:id"],
    element: <AffiliateList />,
  },
  {
    path: "/ctv/so",
    label: "Sổ hoa hồng",
    group: "CTV",
    permission: "affiliate.read",
    order: 20,
    element: <LedgerScreen />,
  },
  {
    path: "/ctv/ky-chi",
    label: "Kỳ chi",
    group: "CTV",
    permission: "affiliate.read",
    order: 30,
    also: ["/ctv/ky-chi/:id"],
    element: <PayoutRuns />,
  },
  {
    path: "/ctv/bao-cao",
    label: "Báo cáo CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 40,
    element: <AffiliateReport />,
  },
  {
    path: "/ctv/cai-dat",
    label: "Cài đặt CTV",
    group: "CTV",
    permission: "affiliate.read",
    order: 60,
    element: <CtvSettings />,
  },
  // Trang con ẩn, order lớn: đứng sau các đường cố định để "so", "ky-chi"… không bị đọc thành :id.
  {
    ...hidden,
    path: "/ctv/quy-tac",
    label: "Quy tắc hoa hồng",
    order: 880,
    element: <Navigate to="/ctv/cai-dat?tab=quy-tac" replace />,
  },
  { ...hidden, path: "/ctv/ky-chi/:id", label: "Kỳ chi", order: 900, element: <RunRedirect /> },
  { ...hidden, path: "/ctv/:id", label: "Hồ sơ CTV", order: 910, element: <AffiliateRedirect /> },
];
