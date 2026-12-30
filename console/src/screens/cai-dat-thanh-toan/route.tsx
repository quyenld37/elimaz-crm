// Màn Cài đặt → Thanh toán → Tài khoản ngân hàng (tự đăng ký, quy ước src/app/loadScreens.ts).
// docs/plan/thanh-toan-truc-tuyen.md, việc 1.
import type { ScreenRoute } from "../../app/loadScreens";
import { PERM_PAYMENT_SETTINGS_TEMP } from "../../shared/paymentSettings";
import { PaymentSettings } from "./PaymentSettings";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/cai-dat/thanh-toan",
    label: "Tài khoản ngân hàng",
    group: "Hệ thống",
    permission: PERM_PAYMENT_SETTINGS_TEMP,
    order: 7,
    element: <PaymentSettings />,
    khung: true,
  },
];
