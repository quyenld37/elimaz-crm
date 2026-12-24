// Mục Báo cáo (tự đăng ký, quy ước src/app/loadScreens.ts). Menu chỉ có "Tổng quan" và một mục "Báo cáo" (trang danh
// sách /bao-cao); mỗi báo cáo có đường riêng, ẩn khỏi menu, sáng mục "Báo cáo" (plan docs/plan/bao-cao.md).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";
import { MovedTo, ReportIndex, ReportPending } from "./ReportIndex";
import { RevenueReport } from "./revenue/RevenueReport";

const SALES = { group: "Báo cáo", permission: "report.sales.read", hidden: true } as const;
const STOCK = { group: "Báo cáo", permission: "report.inventory.read", hidden: true } as const;

function report(path: string, label: string, order: number): ScreenRoute {
  return { ...SALES, path, label, order, element: <ReportPending title={label} /> };
}

/** Đường cũ của màn trước, còn trong đường link đã lưu. */
function moved(path: string, to: string, order: number): ScreenRoute {
  return { ...SALES, path, label: "Báo cáo", order, element: <MovedTo to={to} /> };
}

const REPORTS: readonly ScreenRoute[] = [
  { ...SALES, path: "/bao-cao/doanh-thu", label: "Doanh thu theo thời gian", order: 21, element: <RevenueReport /> },
  report("/bao-cao/trang-thai", "Đơn hàng theo trạng thái", 22),
  report("/bao-cao/kenh-ban", "Đơn hàng theo kênh bán và nguồn", 23),
  report("/bao-cao/ban-chay", "Sản phẩm bán chạy", 40),
  {
    ...STOCK,
    path: "/bao-cao/ton-kho",
    label: "Tồn kho theo sản phẩm",
    order: 50,
    element: <ReportPending title="Tồn kho theo sản phẩm" noDate />,
  },
];

const MOVED: readonly ScreenRoute[] = [
  moved("/bao-cao/don", "/bao-cao/trang-thai", 60),
  moved("/bao-cao/van-chuyen", "/bao-cao", 61),
  moved("/bao-cao/chiet-khau", "/bao-cao", 62),
  { ...moved("/bao-cao/tep-xuat", "/bao-cao", 63), orPermissions: ["report.inventory.read"] },
];

export const screens: readonly ScreenRoute[] = [
  {
    path: "/bao-cao/tong-quan",
    label: "Tổng quan",
    group: "Báo cáo",
    // HV12/HV13: người không có quyền xem doanh số (chỉ có quyền đọc đơn) vẫn vào được, chỉ thấy khối "Việc cần làm ngay".
    permission: "report.sales.read",
    orPermissions: ["order.read"],
    order: 10,
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao",
    label: "Báo cáo",
    group: "Báo cáo",
    permission: "report.sales.read",
    orPermissions: ["report.inventory.read"],
    also: [...REPORTS, ...MOVED].map((s) => s.path),
    order: 20,
    element: <ReportIndex />,
  },
  ...REPORTS,
  ...MOVED,
];
