// Màn Xác nhận thanh toán và đường cũ của Nghĩa vụ hoàn (tự đăng ký, quy ước src/app/loadScreens.ts). Kế hoạch M3 Task 138
// trạng thái B; nhóm menu "Tiền" sau ba màn đối soát COD.
import { Navigate } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { TxnList } from "./TxnList";
import { TxnNavCount } from "./TxnNavCount";
import { TXN_PATH } from "./txnRules";

// Danh sách khoản hoàn nằm ở menu Đơn hàng (chủ shop 28/12/2026); đường cũ dẫn về đó.
export const screens: readonly ScreenRoute[] = [
  {
    path: TXN_PATH,
    label: "Xác nhận thanh toán",
    group: "Đơn hàng",
    permission: "cash.payments.record",
    order: 27,
    element: <TxnList />,
    badge: <TxnNavCount />,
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
