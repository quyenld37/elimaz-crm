// Hóa đơn bán lẻ đã lưu → giá trị các từ khóa của mẫu in "Hóa đơn bán lẻ" (docs/plan/kenh-ban.md, việc A7). Hàm thuần:
// không gọi API, không đụng màn hình. Mẫu gốc: shared/in/printTemplates.ts
// (BILL_KIND_PRINT); từ khóa: internal/modules/fulfillment/print_keywords.json.
import type { PosBill } from "../../api";
import { printDoc, type PrintKind, type Values } from "../../shared/in/printTemplates";
import { shopValues } from "../../shared/in/printData";
import { formatCount, formatDateTime, formatMoney } from "../../shared/khung";
import type { ShopProfile } from "../../shared/shopProfile";

/** Số tiền chỉ in khi khác 0: mẫu ẩn cả dòng khi từ khóa trống. */
/** Giấy in giữ lâu: luôn đủ ngày, tháng, năm ("30/12/2026 14:05"), không ghi "hôm nay" như trên màn. */
const printedAt = (iso: string) => formatDateTime(iso, new Date(0));

const paid = (n: number) => (n > 0 ? formatMoney(n) : "");

export function billValues(b: PosBill, shop: ShopProfile): Values {
  const p = b.payment;
  const credit = b.creditFrom === undefined ? "Trừ tiền trả hàng" : `Trừ tiền trả hàng ${b.creditFrom.code}`;
  return {
    ...shopValues(shop),
    maHoaDon: b.code,
    ngayGio: printedAt(b.createdAt),
    nguoiBan: b.sellerName,
    tenKhach: b.customerName === "" ? "Khách lẻ" : b.customerName,
    ghiChu: b.note,
    sanPham: b.lines.map((l, i) => ({
      stt: String(i + 1),
      ma: l.sku,
      ten: l.name,
      phanLoai: [l.color, l.size].filter((x) => x !== "").join(", "),
      sl: formatCount(l.qty),
      gia: formatMoney(l.unitPrice),
      giam: paid(l.discount),
      tien: formatMoney(l.total),
    })),
    tongSL: formatCount(b.lines.reduce((n, l) => n + l.qty, 0)),
    tongTien: formatMoney(b.goods),
    chietKhau: paid(b.orderDiscount),
    maGiam: b.couponCode ?? "",
    giamMa: paid(b.couponDiscount),
    tong: formatMoney(b.grandTotal),
    thanhToan: [
      { cach: "Tiền mặt", soTien: paid(p.cash) },
      { cach: "Chuyển khoản", soTien: paid(p.bankTransfer) },
      { cach: credit, soTien: paid(p.returnCredit) },
    ].filter((x) => x.soTien !== ""),
    // Có nhận tiền mặt thì in đủ cả hai dòng, tiền thừa 0đ cũng in để khách đối chiếu.
    khachDua: paid(p.tendered),
    tienThua: p.tendered > 0 ? formatMoney(p.change) : "",
  };
}

/** Tài liệu đem in của một hóa đơn; `kind` là mẫu của shop, chưa lưu thì mẫu gốc. */
export const billDoc = (kind: PrintKind, b: PosBill, shop: ShopProfile): string =>
  printDoc(kind, [billValues(b, shop)]);
