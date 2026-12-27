// Màn Nhập Excel (tự đăng ký, quy ước src/app/loadScreens.ts).
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";

// Chủ shop 24/12: Nhập Excel để sau (Việc 11 của plan Sản phẩm), không có trên menu; gõ thẳng /nhap-excel thì về Danh
// sách sản phẩm. Mã nhập giữ nguyên (importRules.ts) để làm tiếp.
export const screens: readonly ScreenRoute[] = [
  // Task 52: Nhập sản phẩm từ Excel. Path ngoài "/san-pham/…" để mục
  // "Danh sách sản phẩm" (also "/san-pham/:id") không sáng cùng lúc. Tải lên cần thêm files.upload (API kiểm).
  {
    path: "/nhap-excel",
    label: "Nhập Excel",
    group: "Sản phẩm",
    permission: "catalog.import",
    order: 30,
    hidden: true,
    element: <Navigate to="/san-pham" replace />,
  },
];
