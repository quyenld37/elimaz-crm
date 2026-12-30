// Các màn bán tại quầy (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/kenh-ban.md, việc A1 đến A6.
import type { ScreenRoute } from "../../app/loadScreens";
import { PERM } from "../../shared/khung";
import { BillList } from "./BillList";
import { BILLS_PATH, FIND_PATH, NEW_BILL_PATH, RETURNS_PATH, SHIFT_REPORT_PATH } from "./billParts";
import { FindBill } from "./FindBill";
import { PosReturnList } from "./PosReturnList";
import { PosScreen } from "./PosScreen";
import { ShiftReport } from "./ShiftReport";

const STORE = { group: "Kênh bán", permission: PERM.posSell, khung: true } as const;

export const screens: readonly ScreenRoute[] = [
  // Tên mục trùng dòng khóa của nhóm Cửa hàng (src/app/menu.ts) nên đứng đúng chỗ của Nhanh trên menu.
  { ...STORE, path: FIND_PATH, label: "Tìm hóa đơn", order: 10, element: <FindBill /> },
  // Mục "Bán lẻ" mở danh sách hóa đơn; nút Thêm mới ở đó mở màn lập hóa đơn.
  { ...STORE, path: BILLS_PATH, label: "Bán lẻ", also: [NEW_BILL_PATH], order: 30, element: <BillList /> },
  { ...STORE, path: NEW_BILL_PATH, label: "Lập hóa đơn bán lẻ", hidden: true, order: 31, element: <PosScreen /> },
  {
    ...STORE,
    path: RETURNS_PATH,
    label: "Trả hàng",
    permission: PERM.posReturn,
    // Mở, tìm hóa đơn từ màn này là GET /pos/sales, cần pos.sell.
    alsoRequires: [PERM.posSell],
    order: 60,
    element: <PosReturnList />,
  },
  // Báo cáo → Bán lẻ → Báo cáo kết ca: mục nằm ở trang danh sách báo cáo (src/screens/reports/catalog.ts).
  {
    path: SHIFT_REPORT_PATH,
    label: "Báo cáo kết ca",
    group: "Báo cáo",
    permission: PERM.posShift,
    hidden: true,
    order: 56,
    element: <ShiftReport />,
    khung: true,
  },
];
