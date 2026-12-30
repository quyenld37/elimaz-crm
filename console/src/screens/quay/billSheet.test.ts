// Nội dung hóa đơn in (việc A7): 1 món, 15 món, tên dài, có giảm giá, khách đưa và tiền thừa.
import { expect, it } from "vitest";
import type { PosBill, PosBillLine } from "../../api";
import { BILL_KIND_PRINT } from "../../shared/in/printTemplates";
import { withShopTemplate } from "../../shared/in/shopTemplates";
import type { ShopProfile } from "../../shared/shopProfile";
import { billDoc, billValues } from "./billSheet";

const SHOP: ShopProfile = {
  name: "ELIMAZ Thử",
  phone: "+84900000000",
  address: "Số 1 đường Thử, Hà Nội",
  senders: [],
  version: 1,
};
const LONG = "Áo sơ mi lụa tay dài cổ nơ thêu hoa nhí phối cúc ngọc trai dáng suông công sở bản giới hạn mùa lễ hội";

const line = (n: number, more: Partial<PosBillLine> = {}): PosBillLine => {
  const l = { unitPrice: 300_000, qty: 1, discount: 0, ...more };
  const total = l.qty * l.unitPrice - l.discount;
  return {
    id: `l${String(n)}`,
    variantId: `v${String(n)}`,
    sku: `EA27.0${String(n)}-M`,
    name: `Sơ mi mẫu ${String(n)}`,
    color: "Kem",
    size: "M",
    total,
    netTotal: total,
    returnedQty: 0,
    refunded: 0,
    ...l,
  };
};

function bill(lines: PosBillLine[], more: Partial<PosBill> = {}): PosBill {
  const goods = lines.reduce((n, l) => n + l.total, 0);
  const orderDiscount = more.orderDiscount ?? 0;
  const couponDiscount = more.couponDiscount ?? 0;
  const grandTotal = goods - orderDiscount - couponDiscount;
  return {
    id: "b1",
    code: "DH260001",
    createdAt: "2026-12-30T07:05:00Z",
    createdByName: "Thu Ngân",
    sellerName: "Nguyễn Thị Bán",
    customerName: "",
    lines,
    goods,
    orderDiscount,
    couponDiscount,
    grandTotal,
    payment: { cash: grandTotal, bankTransfer: 0, tendered: grandTotal, change: 0, returnCredit: 0 },
    note: "",
    shiftId: "s1",
    shiftOpenedAt: "2026-12-30T01:00:00Z",
    returnState: "none",
    returns: [],
    history: [],
    ...more,
  };
}

const rows = (b: PosBill) => {
  const v = billValues(b, SHOP).sanPham;
  return typeof v === "object" ? v : [];
};

it("một món, khách lẻ, đưa dư tiền mặt: đủ shop, mã, ngày giờ, người bán, khách đưa, tiền thừa", () => {
  const b = bill([line(1)], {
    payment: { cash: 300_000, bankTransfer: 0, tendered: 500_000, change: 200_000, returnCredit: 0 },
  });
  expect(billValues(b, SHOP)).toMatchObject({
    tenShop: "ELIMAZ Thử",
    diaChiShop: "Số 1 đường Thử, Hà Nội",
    maHoaDon: "DH260001",
    ngayGio: "30/12/2026 14:05",
    nguoiBan: "Nguyễn Thị Bán",
    tenKhach: "Khách lẻ",
    tongSL: "1",
    tongTien: "300.000đ",
    chietKhau: "",
    giamMa: "",
    tong: "300.000đ",
    thanhToan: [{ cach: "Tiền mặt", soTien: "300.000đ" }],
    khachDua: "500.000đ",
    tienThua: "200.000đ",
  });
  expect(rows(b)).toEqual([
    {
      stt: "1",
      ma: "EA27.01-M",
      ten: "Sơ mi mẫu 1",
      phanLoai: "Kem, M",
      sl: "1",
      gia: "300.000đ",
      giam: "",
      tien: "300.000đ",
    },
  ]);
  const html = billDoc(BILL_KIND_PRINT, b, SHOP);
  expect(html).toContain("width:80mm");
  expect(html).toContain("Khách đưa</td><td>500.000đ");
  expect(html).toContain("Tiền thừa</td><td>200.000đ");
  // Không giảm giá thì không in dòng giảm; không ghi chú thì không in dòng ghi chú.
  expect(html).not.toContain("Chiết khấu");
  expect(html).not.toContain("Mã giảm giá");
  expect(html).not.toContain("Ghi chú");
});

it("15 món: đủ 15 dòng theo thứ tự, tổng số lượng và tổng tiền cộng đúng", () => {
  const b = bill(Array.from({ length: 15 }, (_, i) => line(i + 1, { qty: (i % 3) + 1 })));
  expect(rows(b).map((r) => r.stt)).toEqual(Array.from({ length: 15 }, (_, i) => String(i + 1)));
  expect(billValues(b, SHOP)).toMatchObject({ tongSL: "30", tongTien: "9.000.000đ", tong: "9.000.000đ" });
  const html = billDoc(BILL_KIND_PRINT, b, SHOP);
  expect(html.match(/<tr class="ten">/gu)).toHaveLength(15);
  expect(html).toContain("15. Sơ mi mẫu 15");
});

it("tên dài và ký tự HTML: in nguyên tên, không cắt, không thành thẻ", () => {
  const b = bill([line(1, { name: `${LONG} <b>&`, color: "", size: "XXL" })], {
    customerName: "Công Tằng Tôn Nữ Bảo Ngọc",
  });
  expect(rows(b)[0]).toMatchObject({ ten: `${LONG} <b>&`, phanLoai: "XXL" });
  const html = billDoc(BILL_KIND_PRINT, b, SHOP);
  expect(html).toContain(`1. ${LONG} &lt;b&gt;&amp;`);
  expect(html).toContain("Khách hàng: Công Tằng Tôn Nữ Bảo Ngọc");
});

it("có giảm giá: chiết khấu dòng, chiết khấu hóa đơn, mã giảm giá, chuyển khoản một phần", () => {
  const b = bill([line(1, { qty: 2, discount: 50_000 }), line(2)], {
    orderDiscount: 100_000,
    couponCode: "THU10",
    couponDiscount: 75_000,
    note: "Gói quà",
    payment: { cash: 175_000, bankTransfer: 500_000, tendered: 200_000, change: 25_000, returnCredit: 0 },
  });
  expect(rows(b).map((r) => [r.giam, r.tien])).toEqual([
    ["50.000đ", "550.000đ"],
    ["", "300.000đ"],
  ]);
  expect(billValues(b, SHOP)).toMatchObject({
    tongSL: "3",
    tongTien: "850.000đ",
    chietKhau: "100.000đ",
    maGiam: "THU10",
    giamMa: "75.000đ",
    tong: "675.000đ",
    thanhToan: [
      { cach: "Tiền mặt", soTien: "175.000đ" },
      { cach: "Chuyển khoản", soTien: "500.000đ" },
    ],
    khachDua: "200.000đ",
    tienThua: "25.000đ",
    ghiChu: "Gói quà",
  });
  const html = billDoc(BILL_KIND_PRINT, b, SHOP);
  expect(html.match(/Chiết khấu: -50\.000đ/gu)).toHaveLength(1);
  expect(html).toContain("Chiết khấu hóa đơn</td><td>-100.000đ");
  expect(html).toContain("Mã giảm giá THU10</td><td>-75.000đ");
  expect(html).toContain("Tổng thanh toán</td><td>675.000đ");
  expect(html).toContain("Ghi chú: Gói quà");
});

it("chỉ chuyển khoản hoặc đổi hàng: không in khách đưa, tiền thừa; có dòng trừ tiền trả hàng", () => {
  const b = bill([line(1)], {
    payment: { cash: 0, bankTransfer: 100_000, tendered: 0, change: 0, returnCredit: 200_000 },
    creditFrom: { id: "r1", code: "THQ1001" },
  });
  expect(billValues(b, SHOP)).toMatchObject({
    thanhToan: [
      { cach: "Chuyển khoản", soTien: "100.000đ" },
      { cach: "Trừ tiền trả hàng THQ1001", soTien: "200.000đ" },
    ],
    khachDua: "",
    tienThua: "",
  });
  const html = billDoc(BILL_KIND_PRINT, b, SHOP);
  expect(html).not.toContain("Khách đưa");
  expect(html).not.toContain("Tiền thừa");
});

it("shop đã sửa mẫu: in theo mẫu và số bản của shop; chưa sửa thì mẫu gốc", () => {
  const saved = { kind: "hoadon" as const, body: "<p>Mẫu shop {{maHoaDon}}</p>", copies: 2, version: 1, keywords: [] };
  const html = billDoc(withShopTemplate(BILL_KIND_PRINT, [saved]), bill([line(1)]), SHOP);
  expect(html.match(/Mẫu shop DH260001/gu)).toHaveLength(2);
  expect(withShopTemplate(BILL_KIND_PRINT, [{ ...saved, body: null, copies: 1 }]).body).toBe(BILL_KIND_PRINT.body);
});
