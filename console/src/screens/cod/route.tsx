// Màn Đối soát COD (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 137; mockup
// docs/mockups/m3/doi-soat-cod.html; nhóm menu "Tiền" (HV01). Đường dẫn theo Interfaces của kế hoạch.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/cod/statements",
    label: "Đối soát COD",
    group: "Tiền",
    permission: "cash.cod.read",
    also: ["/cod/statements/:id"],
    order: 10,
    element: <DangLamLai />,
  },
  {
    path: "/cod/discrepancies",
    label: "Lệch đối soát",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 20,
    element: <DangLamLai />,
  },
  {
    path: "/cod/overdue",
    label: "Chưa chuyển tiền",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 30,
    element: <DangLamLai />,
  },
  // Trang ẩn: một bảng kê, order lớn để /cod/statements khớp trước.
  {
    path: "/cod/statements/:id",
    label: "Bảng kê COD",
    group: "Tiền",
    permission: "cash.cod.read",
    hidden: true,
    order: 900,
    element: <DangLamLai />,
  },
];
