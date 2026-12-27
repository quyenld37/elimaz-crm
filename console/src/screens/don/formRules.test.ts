// Tiền và ô bắt buộc của form đơn (plan việc 3).
import { describe, expect, it } from "vitest";
import { EMPTY_ADDRESS } from "../len-don/orderRules";
import {
  NO_DISCOUNT,
  addressErrors,
  chatAddressErrors,
  discountOf,
  formMoney,
  hitText,
  type EditLine,
} from "./formRules";

const line = (over: Partial<EditLine> = {}): EditLine => ({
  key: 1,
  variantId: "v",
  sku: "S",
  name: "Áo",
  thumb: undefined,
  price: 399_000,
  base: 399_000,
  priceText: "399.000",
  qty: "2",
  discount: NO_DISCOUNT,
  ...over,
});

describe("discountOf", () => {
  it("đồng, phần trăm làm tròn xuống, ô trống, ô sai", () => {
    expect(discountOf({ text: "50.000", unit: "đ" }, 399_000)).toBe(50_000);
    expect(discountOf({ text: "12,5", unit: "%" }, 399_000)).toBe(49_875);
    expect(discountOf({ text: "33", unit: "%" }, 100)).toBe(33);
    expect(discountOf({ text: "0,29", unit: "%" }, 10_000)).toBe(29);
    expect(discountOf(NO_DISCOUNT, 399_000)).toBe(0);
    expect(discountOf({ text: "101", unit: "%" }, 399_000)).toBeNull();
    expect(discountOf({ text: "abc", unit: "đ" }, 399_000)).toBeNull();
  });
});

describe("formMoney", () => {
  it("giảm dòng, giảm đơn %, mã, phí ship ra đúng tiền thu", () => {
    const m = formMoney([line({ discount: { text: "10", unit: "%" } })], { text: "10", unit: "%" }, 50_000, "30.000");
    // 798.000 − 79.800 = 718.200; giảm đơn 71.820; mã 50.000; ship 30.000.
    expect(m.couponBase).toBe(646_380);
    expect(m.totals?.grandTotal).toBe(626_380);
  });
  it("quá tồn hay hết hàng: vẫn tính tổng và không có câu lỗi (cho bán âm)", () => {
    for (const available of [1, 0, -2]) {
      const m = formMoney([line({ available })], NO_DISCOUNT, 0, "");
      expect(m.lineErrors.size).toBe(0);
      expect(m.totals).not.toBeNull();
    }
  });
  it("chiết khấu quá tiền hàng, số lượng 0: không có tổng", () => {
    expect(formMoney([line({ discount: { text: "900.000", unit: "đ" } })], NO_DISCOUNT, 0, "").totals).toBeNull();
    expect(formMoney([line({ qty: "" })], NO_DISCOUNT, 0, "").totals).toBeNull();
  });
  it("giảm đơn cộng mã quá tiền hàng thì chặn", () => {
    const m = formMoney([line({ qty: "1" })], { text: "380.000", unit: "đ" }, 50_000, "");
    expect(m.orderError).toBe("Chiết khấu lớn hơn tiền hàng");
  });
});

describe("addressErrors", () => {
  it("đơn Đã xác nhận cần đủ; đơn Mới chỉ cần SĐT và tên, nhưng điền dở thì phải có số nhà", () => {
    expect(Object.keys(addressErrors(EMPTY_ADDRESS, true))).toEqual(["phone", "name", "line", "province", "ward"]);
    const a = { ...EMPTY_ADDRESS, phone: "0912 345 678", name: "Khách thử" };
    expect(addressErrors(a, false)).toEqual({});
    expect(Object.keys(addressErrors({ ...a, provinceCode: "01" }, false))).toEqual(["line"]);
  });
});

it("giá bán sửa tay: tính theo giá mới, để trống hay sai chữ thì báo lỗi ở dòng", () => {
  const up = formMoney([line({ price: 450_000, priceText: "450.000" })], NO_DISCOUNT, 0, "0");
  expect(up.totals?.grandTotal).toBe(900_000);
  for (const priceText of ["", "abc"]) {
    expect(formMoney([line({ priceText })], NO_DISCOUNT, 0, "0").lineErrors.get(line().key)).toMatch(/giá bán/u);
  }
});

it("ô tìm sản phẩm: mẫu Hết hàng ghi Hết hàng, chỉ hàng ngừng bán mới ghi Ngừng bán", () => {
  expect(hitText({ sellable: false, saleStatus: "out_of_stock" })).toBe("Hết hàng");
  expect(hitText({ sellable: false, saleStatus: "discontinued" })).toBe("Ngừng bán");
  // Mẫu đang bán mà màu, size này ngừng bán.
  expect(hitText({ sellable: false, saleStatus: "active" })).toBe("Ngừng bán");
  expect(hitText({ sellable: true, saleStatus: "active", available: 0 })).toBe("Hết hàng");
  expect(hitText({ sellable: true, saleStatus: "active", available: 12 })).toBe("Tồn 12");
  expect(hitText({ sellable: true, saleStatus: "active" })).toBe("");
});

describe("chatAddressErrors: đơn lên từ Hộp chat", () => {
  const none = { name: "Lan", phone: "0900000001", line: "", provinceCode: "", wardCode: "" };
  const base = { phone: "0900000001", name: "Lan" };

  it("trạng thái Mới chưa có địa chỉ vẫn lưu được, kể cả khách chưa có SĐT", () => {
    expect(chatAddressErrors(none, false, base)).toEqual({});
    expect(chatAddressErrors({ ...none, phone: "" }, false, { phone: "", name: "Lan" })).toEqual({});
  });
  it("xác nhận thì báo đủ các ô thiếu", () => {
    expect(Object.keys(chatAddressErrors(none, true, base)).sort()).toEqual(["line", "province", "ward"]);
  });
  it("vừa gõ SĐT hay tên mà chưa có số nhà: báo, không lặng lẽ bỏ chữ vừa gõ", () => {
    expect(chatAddressErrors({ ...none, phone: "0911111111" }, false, base).line).toBeDefined();
    expect(chatAddressErrors({ ...none, name: "Lan Anh" }, false, base).line).toBeDefined();
  });
  it("đã gõ số nhà thì cần SĐT, tên; số đang che của khách thì giữ được", () => {
    expect(chatAddressErrors({ ...none, line: "8 Lê Lợi", phone: "" }, false, base).phone).toBeDefined();
    const masked = { ...none, line: "8 Lê Lợi", phone: "******0001" };
    expect(chatAddressErrors(masked, false, { phone: "******0001", name: "Lan" })).toEqual({});
  });
});
