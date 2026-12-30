// Danh sách báo cáo của trang /bao-cao (plan docs/plan/bao-cao.md, bảng "Từng mục của Nhanh"): đúng tên, đúng thứ tự.
// Mục có `path` là làm được (cần `access`); không có `path` là chưa làm, hiện mờ có ổ khóa.

import type { Screen } from "../../app/nav";
import { LEDGER_DEMO } from "./ledger/ledgerDemo";
import { LEDGERS } from "./ledger/ledgerRules";

/** Quyền mở một báo cáo, cùng nghĩa với Screen của menu. */
export type ReportAccessRule = Pick<Screen, "permission" | "orPermissions" | "alsoRequires">;

// Máy chủ đòi khóa riêng của từng báo cáo, và report.sales.read cho phạm vi Page của số liệu.
const sales = (permission: string, ...orPermissions: string[]): ReportAccessRule => ({
  permission,
  orPermissions,
  alsoRequires: ["report.sales.read"],
});

export const REPORT_ACCESS = {
  revenue: sales("report.revenue.read"),
  status: sales("report.order_status.read"),
  source: sales("report.channel.read", "report.source.read"),
  sellers: sales("report.best_sellers.read"),
  stock: { permission: "report.inventory.read" },
} as const satisfies Record<string, ReportAccessRule>;

export interface ReportItem {
  title: string;
  path?: string;
  access?: ReportAccessRule;
}

export interface ReportGroup {
  title: string;
  items: readonly ReportItem[];
}

export const LEDGER_PATH = "/bao-cao/so-ke-toan";
/** Báo cáo kết ca của bán tại quầy: màn nằm ở src/screens/quay (tự đăng ký đường này), quyền tạm như báo cáo Doanh thu. */
export const SHIFT_REPORT_PATH = "/bao-cao/ket-ca";

const later = (...titles: string[]): ReportItem[] => titles.map((title) => ({ title }));

export const CATALOG: readonly ReportGroup[] = [
  {
    title: "Doanh thu",
    items: [
      { title: "Theo thời gian", path: "/bao-cao/doanh-thu", access: REPORT_ACCESS.revenue },
      ...later(
        "Theo cửa hàng",
        "Theo nhân viên",
        "Theo phòng ban",
        "Theo chỉ tiêu",
        "Theo danh mục",
        "Theo sản phẩm",
        "Theo khách hàng",
        "Theo thương hiệu",
      ),
    ],
  },
  {
    title: "Đơn hàng",
    items: [
      { title: "Theo trạng thái", path: "/bao-cao/trang-thai", access: REPORT_ACCESS.status },
      { title: "Theo kênh bán và nguồn", path: "/bao-cao/kenh-ban", access: REPORT_ACCESS.source },
      ...later(
        "Đơn tạo theo thời gian",
        "Đơn thành công",
        "Giá trị đơn",
        "Theo danh mục",
        "Theo sản phẩm",
        "Theo địa điểm",
        "Lý do hủy",
        "Nhân viên xử lý",
        "UTM",
        "Tiền đối soát",
        "Hãng vận chuyển",
      ),
    ],
  },
  {
    title: "Kho",
    items: [
      { title: "Tồn theo trạng thái", path: "/bao-cao/ton-kho", access: REPORT_ACCESS.stock },
      ...later("Xuất nhập tồn theo sản phẩm", "Chi tiết sản phẩm xuất nhập kho"),
    ],
  },
  {
    title: "Sản phẩm",
    items: [
      { title: "Bán chạy", path: "/bao-cao/ban-chay", access: REPORT_ACCESS.sellers },
      ...later("Tốc độ bán", "Danh mục theo cửa hàng", "Khoảng giá", "Theo ngày", "Theo thuộc tính"),
    ],
  },
  {
    title: "Khách hàng",
    items: later(
      "Tổng quan",
      "Lượng khách và khách quay lại",
      "Sản phẩm theo khách",
      "Cấp độ",
      "Nhóm khách",
      "Khách tạo mới",
      "Chu kỳ mua",
      "Sinh nhật",
    ),
  },
  { title: "Khuyến mại", items: later("Tỷ lệ chiết khấu", "Bảng giá") },
  {
    title: "Bán lẻ",
    items: [
      { title: "Báo cáo kết ca", path: SHIFT_REPORT_PATH, access: REPORT_ACCESS.revenue },
      ...later(
        "Tổng quan",
        "Theo nhân viên",
        "Theo cửa hàng",
        "Chi tiết quẹt thẻ",
        "Theo giá trị hóa đơn",
        "Theo nguồn khách hàng",
        "Tỷ lệ hóa đơn trên khách vào cửa hàng",
      ),
    ],
  },
  {
    title: "Sổ kế toán",
    // Ba sổ doanh thu mới có màn bằng số giả (plan ke-toan.md việc 1): chỉ mở ở `npm run dev:gia`, trang thật còn khóa.
    items: [
      ...LEDGERS.filter((l) => l.missing === undefined).map((l): ReportItem =>
        LEDGER_DEMO
          ? { title: `${l.code}: Doanh thu`, path: `${LEDGER_PATH}?so=${l.id}`, access: REPORT_ACCESS.revenue }
          : { title: `${l.code}: Doanh thu` },
      ),
      ...later("S2c: Doanh thu, chi phí", "S2d: Hàng nhập, xuất, tồn", "S2e: Tiền mặt, tiền gửi"),
    ],
  },
];

/** Ba mục của Nhanh nằm ngoài các nhóm trên (cả nhóm đang khóa): vẫn hiện một dòng dưới danh sách. */
export const OTHER_LOCKED: readonly string[] = ["Bán sỉ", "Zalo", "SMS"];
