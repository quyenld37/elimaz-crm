// Đơn, vận đơn, địa chỉ shop → giá trị của các từ khóa trên mẫu in.
import { renderSVG } from "uqr";
import type { Order, WarehousePickup } from "../../api";
import { displayPhone, formatCount, formatDate, formatMoney } from "../../shared/khung";
import { barcodeSvg } from "./code128";
import type { LabelShipment, ReturnRow } from "./pendingApi";
import type { Values } from "./printTemplates";

export type Sender = Pick<WarehousePickup, "name" | "phone" | "line"> & { provinceName?: string };

const shopOf = (s: Sender | undefined): Values => ({
  tenShop: s?.name ?? "ELIMAZ",
  sdtShop: displayPhone(s?.phone ?? ""),
  diaChiShop: s?.line ?? "",
});

export function orderValues(o: Order, s: LabelShipment | undefined, sender: Sender | undefined): Values {
  const a = o.shipAddress;
  const code = s?.trackingCode ?? "";
  const options = s?.options;
  return {
    ...shopOf(sender),
    maDon: o.code,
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
    diaChi: [a?.line, a?.wardName, a?.provinceName].filter((x) => x !== undefined && x !== "").join(", "),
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

export function returnValues(r: ReturnRow, sender: Sender | undefined): Values {
  return {
    ...shopOf(sender),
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
