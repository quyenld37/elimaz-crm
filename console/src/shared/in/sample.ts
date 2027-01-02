// Đơn mẫu cho bản xem trước ở màn Mẫu in: khách, mã vận đơn đều là giả.
import { qrSvg } from "../qr";
import { senderOf, type ShopProfile } from "../shopProfile";
import { barcodeSvg } from "./code128";
import { DEFAULT_SHOP_NAME, hidePhone } from "./printData";
import type { PrintKey, Values } from "./printTemplates";

const CODE = "SPXVN000000000001";
const ITEMS = [
  { ma: "AO-THU-01-KEM-M", ten: "Áo sơ mi lụa tay dài cổ nơ (Kem, M)", sl: "1", gia: "399.000đ", tien: "399.000đ" },
  { ma: "VAY-THU-02-DEN-S", ten: "Chân váy chữ A xếp ly (Đen, S)", sl: "2", gia: "359.000đ", tien: "718.000đ" },
];

/** Hóa đơn mẫu: một món tên dài có chiết khấu dòng, một món thường. */
const BILL_ITEMS = [
  {
    ma: "AO-THU-01-KEM-M",
    ten: "Áo sơ mi lụa tay dài cổ nơ thêu hoa nhí phối cúc ngọc trai dáng suông công sở",
    phanLoai: "Kem, M",
    sl: "1",
    gia: "599.000đ",
    giam: "20.000đ",
    tien: "579.000đ",
  },
  {
    ma: "VAY-THU-02-DEN-S",
    ten: "Chân váy chữ A xếp ly",
    phanLoai: "Đen, S",
    sl: "2",
    gia: "359.000đ",
    giam: "",
    tien: "718.000đ",
  },
];

export function sampleValues(kind: PrintKey, shop: ShopProfile | undefined): Values {
  const name = shop?.name.trim() ?? "";
  const from = senderOf(shop);
  const common = {
    tenShop: name === "" ? DEFAULT_SHOP_NAME : name,
    sdtShop: from.phone || "0900 000 000",
    diaChiShop: from.address || "Số 1 đường Thử, phường Mẫu, Hà Nội",
    tenKhach: "Nguyễn Thị Khách Thử",
    sdt: "0900 000 001",
    maDon: "DH000123",
    sanPham: ITEMS.map((it, i) => ({ stt: String(i + 1), ...it })),
  };
  if (kind === "hoadon") {
    return {
      ...common,
      maHoaDon: "DH000123",
      ngayGio: "25/12/2026 14:05",
      nguoiBan: "Nguyễn Thị Thu Ngân",
      sanPham: BILL_ITEMS.map((it, i) => ({ stt: String(i + 1), ...it })),
      tongSL: "3",
      tongTien: "1.297.000đ",
      chietKhau: "50.000đ",
      maGiam: "THU10",
      giamMa: "47.000đ",
      tong: "1.200.000đ",
      thanhToan: [
        { cach: "Tiền mặt", soTien: "700.000đ" },
        { cach: "Chuyển khoản", soTien: "500.000đ" },
      ],
      khachDua: "1.000.000đ",
      tienThua: "300.000đ",
      ghiChu: "Khách lấy túi giấy",
    };
  }
  if (kind === "tra") {
    return {
      ...common,
      maPhieu: "TH000045",
      ngay: "25/12/2026",
      phi: "30.000đ",
      tong: "1.087.000đ",
      ghiChu: "Khách đổi ý, hàng còn nguyên tem",
    };
  }
  return {
    ...common,
    diaChi: "Số 2 ngõ 3 đường Thử, Phường Mẫu, Thành phố Hà Nội",
    maVanDon: CODE,
    maVachDon: barcodeSvg(common.maDon),
    sdtAn: hidePhone(common.sdt),
    sdtShopAn: hidePhone(common.sdtShop),
    coMa: CODE,
    chuaGui: "",
    maVach: barcodeSvg(CODE),
    maQR: qrSvg(CODE),
    maChia: "HN-01",
    maKhuVuc: "A12",
    maChiaTra: "HN-SOC",
    ngayDat: "25/12/2026",
    khoiLuong: "900 gram",
    tienThu: "1.147.000đ",
    xemHang: "Cho xem, không thử hàng",
    ghiChu: "Giao giờ hành chính",
    tongSL: "3",
  };
}
