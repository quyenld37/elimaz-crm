// Địa chỉ khách trên phiếu in lấy tên xã, tỉnh của getOrder, không in mã.
import { expect, it } from "vitest";
import type { Order } from "../../api";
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
