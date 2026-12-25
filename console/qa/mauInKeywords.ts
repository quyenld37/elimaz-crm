// Từ khóa của từng loại phiếu, chép từ internal/modules/fulfillment/print_keywords.json của máy chủ (PR CD-3).
// `list`: chỉ dùng được bên trong phần lặp đó.
interface Keyword {
  key: string;
  label: string;
  group: string;
  type: "text" | "image" | "list";
  list?: string;
}

const text = (group: string, rows: Readonly<Record<string, string>>): Keyword[] =>
  Object.entries(rows).map(([key, label]) => ({ key, label, group, type: "text" }));
const lines = (label: string, rows: Readonly<Record<string, string>>): Keyword[] => [
  { key: "sanPham", label, group: "Sản phẩm", type: "list" },
  ...text("Sản phẩm", rows).map((k) => ({ ...k, list: "sanPham" })),
];
const SHOP = text("Cửa hàng", { tenShop: "Tên shop", sdtShop: "SĐT shop", diaChiShop: "Địa chỉ shop" });

const ORDER: Keyword[] = [
  ...SHOP,
  ...text("Đơn hàng", {
    maDon: "Mã đơn hàng",
    ngayDat: "Ngày đặt",
    tongSL: "Tổng số lượng sản phẩm",
    tienThu: "Tiền thu người nhận",
    ghiChu: "Ghi chú giao hàng",
  }),
  ...text("Khách hàng", { tenKhach: "Tên khách", sdt: "SĐT khách", diaChi: "Địa chỉ giao hàng" }),
  ...text("Vận chuyển", { maVanDon: "Mã vận đơn" }),
  { key: "maVach", label: "Mã vạch của mã vận đơn", group: "Vận chuyển", type: "image" },
  { key: "maQR", label: "Mã QR của mã vận đơn", group: "Vận chuyển", type: "image" },
  ...text("Vận chuyển", {
    coMa: "Khối chỉ hiện khi đơn đã có mã vận đơn",
    chuaGui: "Khối chỉ hiện khi đơn chưa gửi hãng",
    maChia: "Mã chia hàng",
    maKhuVuc: "Mã khu vực",
    maChiaTra: "Mã chia hàng trả",
    khoiLuong: "Khối lượng",
    xemHang: "Cho xem hàng hay không",
  }),
  ...lines("Danh sách sản phẩm (lặp từng dòng)", {
    stt: "Số thứ tự dòng",
    ma: "Mã sản phẩm",
    ten: "Tên sản phẩm",
    sl: "Số lượng",
    gia: "Giá bán",
  }),
];

const RETURN: Keyword[] = [
  ...SHOP,
  ...text("Phiếu trả hàng", {
    maPhieu: "Mã phiếu trả",
    maDon: "Mã đơn gốc",
    ngay: "Ngày lập phiếu",
    phi: "Phí trả hàng",
    tong: "Cần trả khách",
    ghiChu: "Lý do trả",
  }),
  ...text("Khách hàng", { tenKhach: "Tên khách", sdt: "SĐT khách" }),
  ...lines("Danh sách sản phẩm trả (lặp từng dòng)", {
    stt: "Số thứ tự dòng",
    ten: "Tên sản phẩm",
    sl: "Số lượng trả",
    gia: "Giá bán",
    tien: "Tiền trả",
  }),
];

export const printKeywords = (kind: string): Keyword[] => (kind === "tra" ? RETURN : ORDER);
