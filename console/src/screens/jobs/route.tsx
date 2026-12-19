// Màn Việc nền (tự đăng ký, quy ước src/app/loadScreens.ts).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";

export const screens: readonly ScreenRoute[] = [
  // Task 615: Việc nền (không mockup riêng, QĐ-615-1). Trong nhóm Hệ thống: sau Sự kiện lỗi (20), trước Tệp bị mất (30).
  // Quyền platform.jobs.manage: mặc định chỉ vai Chủ (docs/quyen.md).
  {
    path: "/he-thong/viec-nen",
    label: "Việc nền",
    group: "Hệ thống",
    permission: "platform.jobs.manage",
    order: 25,
    element: <DangLamLai />,
  },
];
