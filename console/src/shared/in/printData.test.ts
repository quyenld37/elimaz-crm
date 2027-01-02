// Địa chỉ khách trên phiếu in lấy tên xã, tỉnh của getOrder, không in mã.
import { expect, it } from "vitest";
import type { Order, Shipment } from "../../api";
import { orderValues } from "./printData";

const order: Order = {
  id: "o1",
  code: "DH1",
  status: "confirmed",
  customerId: "c1",
  items: [],
  subtotal: 0,
  shippingFee: 0,
  grandTotal: 0,
  codAmount: 0,
  createdAt: "2026-12-27T00:00:00Z",
  shipAddress: {
    name: "Khách Thử",
    phone: "+84900000000",
    line: "1 Đường Thử",
    provinceCode: "T01",
    provinceName: "Tỉnh Thử",
    wardCode: "T01001",
    wardName: "Phường Thử",
  },
};
const shop = { name: "", phone: "", address: "", version: 1 };

it("địa chỉ khách trên phiếu đủ số nhà, xã, tỉnh", () => {
  expect(orderValues(order, undefined, shop).diaChi).toBe("1 Đường Thử, Phường Thử, Tỉnh Thử");
});

it("SĐT, địa chỉ người gửi: ô shop để trống thì lấy kho của đơn, shop điền riêng thì lấy của shop", () => {
  const senders = [
    { warehouseId: "w1", phone: "+84900000001", address: "Kho 1" },
    { warehouseId: "w2", phone: "+84900000002", address: "Kho 2" },
  ];
  const from = (own: Partial<typeof shop>, warehouseId?: string) => {
    const v = orderValues({ ...order, warehouseId }, undefined, { ...shop, senders, ...own });
    return [v.sdtShop, v.diaChiShop];
  };
  expect(from({}, "w2")).toEqual(["0900 000 002", "Kho 2"]);
  expect(from({ phone: "+84900000009" }, "w2")).toEqual(["0900 000 009", "Kho 2"]);
  expect(from({ phone: "+84900000009", address: "Shop" }, "w2")).toEqual(["0900 000 009", "Shop"]);
  // Kho của đơn chưa nhập địa chỉ: để trống, không lấy nhầm kho khác.
  expect(from({}, "w3")).toEqual(["", ""]);
  expect(from({})).toEqual(["0900 000 001", "Kho 1"]);
});

it("chỉ vận đơn của hãng tự giao mới đánh dấu shop tự giao", () => {
  const ship: Shipment = {
    id: "s1",
    orderId: "o1",
    code: "E1",
    carrierKey: "self",
    carrierAccountId: "a1",
    status: "shipping",
    codAmount: 0,
    createdAt: "2026-12-27T00:00:00Z",
  };
  expect(orderValues(order, ship, shop).tuGiao).toBe("1");
  expect(orderValues(order, { ...ship, carrierKey: "spx" }, shop).tuGiao).toBe("");
  expect(orderValues(order, undefined, shop).tuGiao).toBe("");
});

it("chưa gửi hãng: khối lượng cộng từ các món; thiếu cân một món thì để trống", () => {
  const item = (qty: number, weightGrams?: number) => ({
    id: `i${String(qty)}`,
    position: 1,
    variantId: "v1",
    sku: "A",
    name: "Áo",
    qty,
    unitPrice: 0,
    netAmount: 0,
    weightGrams,
  });
  const weight = (items: Order["items"]) => orderValues({ ...order, items }, undefined, shop).khoiLuong;
  expect(weight([item(2, 150), item(1, 200)])).toBe("500 gram");
  expect(weight([item(2, 150), item(1)])).toBe("");
  expect(weight([])).toBe("");
});

it("SĐT che chỉ còn 4 số cuối, kể cả số máy chủ đã che; không có SĐT thì để trống", () => {
  const phone = (p: string) =>
    orderValues(
      { ...order, shipAddress: { name: "", line: "", provinceCode: "", wardCode: "", phone: p } },
      undefined,
      shop,
    ).sdtAn;
  expect([phone("+84900000111"), phone("******0111"), phone("")]).toEqual(["******0111", "******0111", ""]);
});
