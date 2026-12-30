// Hóa đơn điện tử (plan docs/plan/hoa-don-dien-tu.md): một mục menu, ba tab; mỗi tab một quyền (việc 11). Có một trong
// ba quyền xem tab là thấy mục menu; InvoicePage tự đưa tới tab đầu tiên người xem có quyền.
import type { ScreenRoute } from "../../app/loadScreens";
import { INVOICE_PATH, INVOICE_PERM } from "../../shared/invoice";
import { InvoicePage } from "./InvoicePage";

export const screens: readonly ScreenRoute[] = [
  {
    path: INVOICE_PATH,
    label: "Hóa đơn điện tử",
    group: "Kênh bán",
    permission: INVOICE_PERM.read,
    orPermissions: [INVOICE_PERM.product, INVOICE_PERM.settings],
    // Sau Bán lẻ (30), trước Trả hàng: thứ tự mục Cửa hàng của Nhanh.
    order: 45,
    also: [`${INVOICE_PATH}/san-pham`, `${INVOICE_PATH}/cai-dat`],
    element: <InvoicePage tab="hoa-don" />,
    khung: true,
  },
  {
    path: `${INVOICE_PATH}/san-pham`,
    label: "Sản phẩm xuất hóa đơn",
    group: "Kênh bán",
    permission: INVOICE_PERM.product,
    hidden: true,
    order: 900,
    element: <InvoicePage tab="san-pham" />,
    khung: true,
  },
  {
    path: `${INVOICE_PATH}/cai-dat`,
    label: "Cài đặt hóa đơn điện tử",
    group: "Kênh bán",
    permission: INVOICE_PERM.settings,
    hidden: true,
    order: 901,
    element: <InvoicePage tab="cai-dat" />,
    khung: true,
  },
];
