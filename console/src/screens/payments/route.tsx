// Màn Xác nhận thanh toán và đường cũ của Nghĩa vụ hoàn (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 138
// trạng thái B; nhóm menu "Tiền" sau ba màn đối soát COD.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { DangLamLai } from "../../shell/DangLamLai";
import { PAY_DEMO } from "./pendingApi";
import { TxnList } from "./TxnList";
import { TxnNavCount } from "./TxnNavCount";
import { TXN_PATH } from "./txnRules";

// Danh sách khoản hoàn nằm ở menu Đơn hàng (chủ shop 28/12/2026); đường cũ dẫn về đó.
// Xác nhận thanh toán: API chưa có nên màn chỉ có ở `npm run dev:gia`; trang thật vẫn hiện mục khóa trên menu, gõ thẳng
// đường link thì thấy trang "đang làm". Nối API thì bỏ nhánh PAY_DEMO và dòng trong LOCKED (src/app/menu.ts).
export const screens: readonly ScreenRoute[] = [
  {
    path: TXN_PATH,
    label: "Xác nhận thanh toán",
    group: "Đơn hàng",
    permission: "cash.payments.record",
    order: 27,
    ...(PAY_DEMO ? { element: <TxnList />, badge: <TxnNavCount /> } : { element: <DangLamLai />, hidden: true }),
  },
  {
    path: "/refund-obligations",
    label: "Nghĩa vụ hoàn",
    group: "Tiền",
    permission: "cash.cod.read",
    order: 40,
    hidden: true,
    element: <Navigate to="/don/hoan-tien" replace />,
  },
];
