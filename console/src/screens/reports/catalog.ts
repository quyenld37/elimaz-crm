// Danh sách báo cáo của trang /bao-cao (plan docs/plan/bao-cao.md, bảng "Từng mục của Nhanh"): đúng tên, đúng thứ tự.
// Mục có `path` là làm được (cần `permission`); không có `path` là chưa làm, hiện mờ có ổ khóa.

export interface ReportItem {
  title: string;
  path?: string;
  /** Có một trong các quyền này là xem được. */
  permission?: readonly string[];
}

export interface ReportGroup {
  title: string;
  items: readonly ReportItem[];
}

const ready = (title: string, path: string, ...permission: string[]): ReportItem => ({ title, path, permission });
const later = (...titles: string[]): ReportItem[] => titles.map((title) => ({ title }));

export const CATALOG: readonly ReportGroup[] = [
  {
    title: "Doanh thu",
    items: [
      ready("Theo thời gian", "/bao-cao/doanh-thu", "report.revenue.read"),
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
      ready("Theo trạng thái", "/bao-cao/trang-thai", "report.order_status.read"),
      ready("Theo kênh bán và nguồn", "/bao-cao/kenh-ban", "report.source.read", "report.channel.read"),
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
      ready("Tồn theo trạng thái", "/bao-cao/ton-kho", "report.inventory.read"),
      ...later("Xuất nhập tồn theo sản phẩm", "Chi tiết sản phẩm xuất nhập kho"),
    ],
  },
  {
    title: "Sản phẩm",
    items: [
      ready("Bán chạy", "/bao-cao/ban-chay", "report.best_sellers.read"),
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
