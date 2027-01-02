// Đơn, vận đơn, thông tin shop → giá trị của các từ khóa trên mẫu in.
import { addressText } from "../address";
import type { Order, Return, ReturnItem, Shipment } from "../../api";
import { displayPhone, formatCount, formatDate, formatMoney } from "../khung";
import { qrSvg } from "../qr";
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

/** Nhãn của Nhanh che SĐT, chừa 4 số cuối. */
export const hidePhone = (phone: string) => {
  const digits = phone.replace(/[^\d*]/gu, "");
  return digits === "" ? "" : `******${digits.slice(-4)}`;
};

/** Cân của vận đơn; chưa gửi hãng thì cộng từ các món, thiếu cân một món là bỏ trống chứ không in số hụt. */
const weightOf = (o: Order, s: Shipment | undefined): number | undefined => {
  if (s?.weightGrams !== undefined) return s.weightGrams;
  let sum = 0;
  for (const it of o.items) {
    if (it.weightGrams === undefined) return undefined;
    sum += it.weightGrams * it.qty;
  }
  return sum > 0 ? sum : undefined;
};

export function orderValues(o: Order, s: Shipment | undefined, shop: ShopProfile): Values {
  const a = o.shipAddress;
  const code = s?.trackingCode ?? "";
  const options = s?.options;
  const from = shopValues(shop, o.warehouseId);
  const phone = displayPhone(a?.phone ?? "");
  const weight = weightOf(o, s);
  return {
    ...from,
    sdtShopAn: hidePhone(typeof from.sdtShop === "string" ? from.sdtShop : ""),
    maDon: o.code,
    maVachDon: barcodeSvg(o.code),
    // "self": hãng tự giao (fulfillment.SelfCarrierKey).
    tuGiao: s?.carrierKey === "self" ? "1" : "",
    maVanDon: code,
    coMa: code,
    chuaGui: code === "" ? "1" : "",
    maVach: barcodeSvg(code),
    maQR: code === "" ? "" : qrSvg(code),
    // Hãng chưa cho mã nào thì ô đó để trống, không tự đặt.
    maChia: s?.sortCode ?? "",
    maKhuVuc: s?.zoneCode ?? "",
    maChiaTra: s?.returnSortCode ?? "",
    tenKhach: a?.name ?? o.customer?.fullName ?? "",
    sdt: phone,
    sdtAn: hidePhone(phone),
    diaChi: addressText(a),
    ngayDat: formatDate(o.createdAt),
    khoiLuong: weight === undefined ? "" : `${formatCount(weight)} gram`,
    tienThu: formatMoney(o.codAmount),
    xemHang: options?.inspection === "none" ? "Không cho xem hàng" : "Cho xem, không thử hàng",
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
