// Các màn bán tại quầy (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/kenh-ban.md, việc A1 đến A6.
import type { ScreenRoute } from "../../app/loadScreens";
import { BillList } from "./BillList";
import { BILLS_PATH, FIND_PATH, NEW_BILL_PATH, RETURNS_PATH, SHIFT_REPORT_PATH } from "./billParts";
import { FindBill } from "./FindBill";
import { PERM_POS_RETURN_READ, PERM_POS_SELL, PERM_POS_SHIFT_REPORT, PERM_POS_SHIFT_REPORT_ALSO } from "./pendingApi";
import { PosReturnList } from "./PosReturnList";
import { PosScreen } from "./PosScreen";
import { ShiftReport } from "./ShiftReport";

const STORE = { group: "Kênh bán", permission: PERM_POS_SELL, khung: true } as const;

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
    permission: PERM_POS_RETURN_READ,
    alsoRequires: [PERM_POS_SELL],
    order: 60,
    element: <PosReturnList />,
  },
  // Báo cáo → Bán lẻ → Báo cáo kết ca: mục nằm ở trang danh sách báo cáo (src/screens/reports/catalog.ts).
  {
    path: SHIFT_REPORT_PATH,
    label: "Báo cáo kết ca",
    group: "Báo cáo",
    permission: PERM_POS_SHIFT_REPORT,
    alsoRequires: [PERM_POS_SHIFT_REPORT_ALSO],
    hidden: true,
    order: 56,
    element: <ShiftReport />,
    khung: true,
  },
];
