// Mục Báo cáo (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M6 Task 239 (M6-16); HV21 rà UI 29/11:
// menu chỉ còn "Tổng quan" và MỘT mục "Báo cáo" (/bao-cao, chuyển tới thẻ đầu tiên có quyền); các báo cáo là thẻ trong
// trang Báo cáo, vẫn có đường dẫn riêng (ẩn khỏi menu, sáng mục "Báo cáo"). Quyền từng thẻ giữ nguyên.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";
import { ExportsNavCount } from "./ExportsNavCount";
import { Overview } from "./overview/Overview";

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
    orPermissions: ["order.read", "report.inventory.read"],
    order: 10,
    element: <Overview />,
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
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao/don",
    label: "Báo cáo đơn",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 21,
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao/van-chuyen",
    label: "Hãng vận chuyển",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 30,
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao/chiet-khau",
    label: "Chiết khấu",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 35,
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao/ban-chay",
    label: "Bán chạy",
    group: "Báo cáo",
    permission: "report.sales.read",
    hidden: true,
    order: 40,
    element: <DangLamLai />,
  },
  {
    path: "/bao-cao/ton-kho",
    label: "Tồn và xuất nhập tồn",
    group: "Báo cáo",
    permission: "report.inventory.read",
    hidden: true,
    order: 50,
    element: <DangLamLai />,
  },
  {
    // Quyền chính report.sales.read: mọi vai có report.export (chủ, quản lý, kế toán) đều có.
    // Vai kho chỉ có report.inventory.read vẫn vào để tải tệp tồn của mình; trang chỉ hiện họ có quyền.
    // Nút "Tệp đã xuất" ở góc phải trang Báo cáo, không còn mục menu riêng.
    path: "/bao-cao/tep-xuat",
    label: "Tệp xuất",
    group: "Báo cáo",
    permission: "report.sales.read",
    orPermissions: ["report.inventory.read"],
    hidden: true,
    order: 60,
    element: <DangLamLai />,
  },
];
