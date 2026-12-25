// Danh sách báo cáo của trang /bao-cao (plan docs/plan/bao-cao.md, bảng "Từng mục của Nhanh"): đúng tên, đúng thứ tự.
// Mục có `path` là làm được (cần `permission`); không có `path` là chưa làm, hiện mờ có ổ khóa.

export interface ReportItem {
  title: string;
  path?: string;
  permission?: string;
}

export interface ReportGroup {
  title: string;
  items: readonly ReportItem[];
}

const sales = (title: string, path: string): ReportItem => ({ title, path, permission: "report.sales.read" });
const later = (...titles: string[]): ReportItem[] => titles.map((title) => ({ title }));

export const CATALOG: readonly ReportGroup[] = [
  {
    title: "Doanh thu",
    items: [
      sales("Theo thời gian", "/bao-cao/doanh-thu"),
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
      sales("Theo trạng thái", "/bao-cao/trang-thai"),
      sales("Theo kênh bán và nguồn", "/bao-cao/kenh-ban"),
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
      { title: "Tồn theo trạng thái", path: "/bao-cao/ton-kho", permission: "report.inventory.read" },
      ...later("Xuất nhập tồn theo sản phẩm", "Chi tiết sản phẩm xuất nhập kho"),
    ],
  },
  {
    title: "Sản phẩm",
    items: [
      sales("Bán chạy", "/bao-cao/ban-chay"),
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
    title: "Sổ kế toán",
    items: later(
      "S1a: Doanh thu",
      "S2a: Doanh thu",
      "S2b: Doanh thu",
      "S2c: Doanh thu, chi phí",
      "S2d: Hàng nhập, xuất, tồn",
      "S2e: Tiền mặt, tiền gửi",
    ),
  },
];

/** Bốn mục của Nhanh nằm ngoài bảy nhóm (cả nhóm đang khóa): vẫn hiện một dòng dưới danh sách. */
export const OTHER_LOCKED: readonly string[] = ["Bán lẻ", "Bán sỉ", "Zalo", "SMS"];
