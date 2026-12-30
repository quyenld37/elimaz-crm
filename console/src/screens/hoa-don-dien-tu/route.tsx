// Hóa đơn điện tử (plan docs/plan/hoa-don-dien-tu.md). Mới có dữ liệu giả nên màn chỉ có ở `npm run dev:gia`; trang thật
// vẫn hiện mục khóa trên menu, gõ thẳng đường link thì thấy trang "đang làm". Quyền tạm theo xem đơn hàng; sáu quyền
// riêng là việc 11.
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";
import { INVOICE_DEMO } from "../../shared/invoiceDemo";
import { InvoicePage, INVOICE_PATH } from "./InvoicePage";

export const screens: readonly ScreenRoute[] = INVOICE_DEMO
  ? [
      {
        path: INVOICE_PATH,
        label: "Hóa đơn điện tử",
        group: "Kênh bán",
        permission: "order.read",
        order: 10,
        also: [`${INVOICE_PATH}/san-pham`, `${INVOICE_PATH}/cai-dat`],
        element: <InvoicePage tab="hoa-don" />,
        khung: true,
      },
      {
        path: `${INVOICE_PATH}/san-pham`,
        label: "Sản phẩm xuất hóa đơn",
        group: "Kênh bán",
        permission: "order.read",
        hidden: true,
        order: 900,
        element: <InvoicePage tab="san-pham" />,
        khung: true,
      },
      {
        path: `${INVOICE_PATH}/cai-dat`,
        label: "Cài đặt hóa đơn điện tử",
        group: "Kênh bán",
        permission: "order.read",
        hidden: true,
        order: 901,
        element: <InvoicePage tab="cai-dat" />,
        khung: true,
      },
    ]
  : [
      {
        path: INVOICE_PATH,
        label: "Hóa đơn điện tử",
        group: "Kênh bán",
        permission: "order.read",
        hidden: true,
        order: 10,
        element: <DangLamLai />,
      },
    ];
