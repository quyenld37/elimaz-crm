// Luật của Cài đặt chung: ô nào đỏ, gửi gì lên máy chủ. SĐT là số thử.
import { expect, it } from "vitest";
import { localPhone } from "../../shared/shopProfile";
import { pickupBody, shopBody, validatePickup, validateShop } from "./shopRules";

const shop = { name: "Shop Thử", phone: "", address: "" };
const pickup = {
  name: "Kho Thử",
  phone: "0900 000 000",
  line: "1 Đường Thử",
  provinceCode: "T1",
  wardCode: "T1X0",
  wardName: "",
};

it("shop: bắt buộc tên; SĐT, địa chỉ được để trống", () => {
  expect(validateShop(shop)).toEqual({});
  expect(validateShop({ ...shop, name: "   " }).name).toBeDefined();
  expect(validateShop({ ...shop, name: "a".repeat(101) }).name).toBeDefined();
  expect(validateShop({ ...shop, address: "a".repeat(301) }).address).toBeDefined();
});

it("SĐT theo dạng máy chủ nhận: 0, 84, +84 rồi 9 hoặc 10 số", () => {
  for (const phone of ["0900 000 000", "84900000000", "+84900.000.000", "024-0000-0000"])
    expect(validateShop({ ...shop, phone }).phone).toBeUndefined();
  for (const phone of ["090000000", "1900000000", "0000000000", "09000abc00"])
    expect(validateShop({ ...shop, phone }).phone).toBeDefined();
});

it("địa chỉ lấy hàng: mọi ô bắt buộc, thiếu xã phường thì đỏ", () => {
  expect(validatePickup(pickup)).toEqual({});
  expect(Object.keys(validatePickup({ ...pickup, wardCode: "" }))).toEqual(["wardCode"]);
  const empty = { name: "", phone: "", line: "", provinceCode: "", wardCode: "", wardName: "" };
  expect(Object.keys(validatePickup(empty))).toEqual(["name", "phone", "line", "provinceCode", "wardCode"]);
});

it("thân gửi: cắt khoảng trắng, SĐT bỏ dấu, không gửi tên xã hay hộ kinh doanh", () => {
  expect(shopBody({ name: " Shop ", phone: "0900 000 000", address: " a " }, 3)).toEqual({
    version: 3,
    name: "Shop",
    phone: "0900000000",
    address: "a",
  });
  expect(pickupBody(pickup, 1)).not.toHaveProperty("wardName");
});

it("SĐT +84 của máy chủ hiện dạng 0", () => {
  expect(localPhone("+84900000000")).toBe("0900 000 000");
  expect(localPhone("+842400000000")).toBe("02400000000");
  expect(localPhone("")).toBe("");
});
