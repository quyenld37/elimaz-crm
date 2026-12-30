// Đơn, vận đơn, thông tin shop → giá trị của các từ khóa trên mẫu in.
import { addressText } from "../address";
import { renderSVG } from "uqr";
import type { Order, Return, ReturnItem, Shipment } from "../../api";
import { displayPhone, formatCount, formatDate, formatMoney } from "../khung";
import { senderOf, type ShopProfile } from "../shopProfile";
import { barcodeSvg } from "./code128";
import type { Values } from "./printTemplates";

/** Phiếu trả đủ để in; tên khách, tên món là phần API chưa có. */
export type PrintableReturn = Pick<Return, "code" | "createdAt" | "refundAmount" | "reason"> & {
  orderCode?: string;
  customerName?: string;
  customerPhone?: string;
  returnFee?: number;
  items: readonly (Pick<ReturnItem, "qty" | "refundAmount"> & { name?: string; unitPrice?: number })[];
};

/** Tên khi shop chưa nhập: phiếu không được ra ô người gửi trống. Hộp In nhắc nhập. */
export const DEFAULT_SHOP_NAME = "ELIMAZ";

/** Tên, SĐT, địa chỉ shop trên mọi phiếu. */
export const shopValues = (s: ShopProfile, warehouseId?: string): Values => {
  const from = senderOf(s, warehouseId);
  return {
    tenShop: s.name.trim() === "" ? DEFAULT_SHOP_NAME : s.name,
    sdtShop: from.phone,
    diaChiShop: from.address,
  };
};

export function orderValues(o: Order, s: Shipment | undefined, shop: ShopProfile): Values {
  const a = o.shipAddress;
  const code = s?.trackingCode ?? "";
  const options = s?.options;
  return {
    ...shopValues(shop, o.warehouseId),
    maDon: o.code,
    // "self": hãng tự giao (fulfillment.SelfCarrierKey).
    tuGiao: s?.carrierKey === "self" ? "1" : "",
    maVanDon: code,
    coMa: code,
    chuaGui: code === "" ? "1" : "",
    maVach: barcodeSvg(code),
    maQR: code === "" ? "" : renderSVG(code, { border: 0 }),
    // Hãng chưa cho mã nào thì ô đó để trống, không tự đặt.
    maChia: s?.sortCode ?? "",
    maKhuVuc: s?.zoneCode ?? "",
    maChiaTra: s?.returnSortCode ?? "",
    tenKhach: a?.name ?? o.customer?.fullName ?? "",
    sdt: displayPhone(a?.phone ?? ""),
    diaChi: addressText(a),
    ngayDat: formatDate(o.createdAt),
    khoiLuong: s?.weightGrams === undefined ? "" : `${formatCount(s.weightGrams)} g`,
    tienThu: formatMoney(o.codAmount),
    xemHang: options?.inspection === "none" ? "Không cho xem hàng" : "Cho xem hàng, không thử",
    ghiChu: o.carrierNote ?? "",
    tongSL: formatCount(o.items.reduce((n, i) => n + i.qty, 0)),
    sanPham: o.items.map((it, i) => ({
      stt: String(i + 1),
      ma: it.sku,
      ten: it.name,
      sl: formatCount(it.qty),
      gia: formatMoney(it.unitPrice),
    })),
  };
}

export function returnValues(r: PrintableReturn, shop: ShopProfile): Values {
  return {
    ...shopValues(shop),
    maPhieu: r.code,
    maDon: r.orderCode ?? "",
    ngay: formatDate(r.createdAt),
    tenKhach: r.customerName ?? "",
    sdt: displayPhone(r.customerPhone ?? ""),
    phi: formatMoney(r.returnFee ?? 0),
    tong: formatMoney(r.refundAmount),
    ghiChu: r.reason ?? "",
    sanPham: r.items.map((it, i) => ({
      stt: String(i + 1),
      ten: it.name ?? "",
      sl: formatCount(it.qty),
      gia: it.unitPrice === undefined ? "" : formatMoney(it.unitPrice),
      tien: formatMoney(it.refundAmount),
    })),
  };
}
