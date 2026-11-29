// Mục Báo cáo (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M6 Task 239 (M6-16); HV21 rà UI 29/11 (Task 574):
// menu chỉ còn "Tổng quan" và MỘT mục "Báo cáo" (/bao-cao, chuyển tới thẻ đầu tiên có quyền); các báo cáo là thẻ trong
// trang Báo cáo, vẫn có đường dẫn riêng (ẩn khỏi menu, sáng mục "Báo cáo"). Quyền từng thẻ giữ nguyên.
import type { ScreenRoute } from "../../app/loadScreens";
import { BestSellers } from "./BestSellers";
import { CarriersReport } from "./CarriersReport";
import { Dashboard } from "./Dashboard";
import { DiscountsReport } from "./DiscountsReport";
import { ExportsNavCount } from "./ExportsNavCount";
import { InventoryReports } from "./InventoryReports";
import { OrdersReport } from "./OrdersReport";
import { ReportsHome } from "./ReportsHome";
import { RunsPage } from "./RunsPage";

const TABS = [
  "/bao-cao/don",
  "/bao-cao/ban-chay",
  "/bao-cao/van-chuyen",
  "/bao-cao/chiet-khau",
  "/bao-cao/ton-kho",
  "/bao-cao/tep-xuat",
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
    element: <Dashboard />,
  },
  {
    path: "/bao-cao",
    label: "Báo cáo",
    group: "Báo cáo",
    permission: "report.sales.read",
    orPermissions: ["report.inventory.read"],
    also: TABS,
    badge: <ExportsNavCount />,
    order: 20,
    element: <ReportsHome />,
  },
  {
    path: "/bao-cao/don",
    label: "Báo cáo đơn",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 21,
    element: <OrdersReport />,
  },
  {
    path: "/bao-cao/van-chuyen",
    label: "Hãng vận chuyển",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 30,
    element: <CarriersReport />,
  },
  {
    path: "/bao-cao/chiet-khau",
    label: "Chiết khấu",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 35,
    element: <DiscountsReport />,
  },
  {
    path: "/bao-cao/ban-chay",
    label: "Bán chạy",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 40,
    element: <BestSellers />,
  },
  {
    path: "/bao-cao/ton-kho",
    label: "Tồn và xuất nhập tồn",
    group: "Báo cáo",
    permission: "report.inventory.read",
    hidden: true,
    order: 50,
    element: <InventoryReports />,
  },
  {
    // Quyền chính report.sales.read: mọi vai có report.export (chủ, quản lý, kế toán) đều có (quyết định Task 241).
    // Vai kho chỉ có report.inventory.read vẫn vào để tải tệp tồn của mình (Task 519); trang chỉ hiện họ có quyền.
    // Nút "Tệp đã xuất" ở góc phải trang Báo cáo (HV21), không còn mục menu riêng.
    path: "/bao-cao/tep-xuat",
    label: "Tệp xuất",
    group: "Báo cáo",
    permission: "report.sales.read",
    orPermissions: ["report.inventory.read"],
    hidden: true,
    order: 60,
    element: <RunsPage />,
  },
];
