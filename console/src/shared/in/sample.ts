// Đơn mẫu cho bản xem trước ở màn Mẫu in: khách, mã vận đơn đều là giả.
import { renderSVG } from "uqr";
import { senderOf, type ShopProfile } from "../shopProfile";
import { barcodeSvg } from "./code128";
import { DEFAULT_SHOP_NAME } from "./printData";
import type { PrintKey, Values } from "./printTemplates";

const CODE = "SPXVN000000000001";
const ITEMS = [
  { ma: "AO-THU-01-KEM-M", ten: "Áo sơ mi lụa tay dài cổ nơ (Kem, M)", sl: "1", gia: "399.000đ", tien: "399.000đ" },
  { ma: "VAY-THU-02-DEN-S", ten: "Chân váy chữ A xếp ly (Đen, S)", sl: "2", gia: "359.000đ", tien: "718.000đ" },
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
    coMa: CODE,
    chuaGui: "",
    maVach: barcodeSvg(CODE),
    maQR: renderSVG(CODE, { border: 0 }),
    maChia: "HN-01",
    maKhuVuc: "A12",
    maChiaTra: "HN-SOC",
    ngayDat: "25/12/2026",
    khoiLuong: "900 g",
    tienThu: "1.147.000đ",
    xemHang: "Cho xem hàng, không thử",
    ghiChu: "Giao giờ hành chính",
    tongSL: "3",
  };
}
