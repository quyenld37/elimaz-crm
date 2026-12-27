// SĐT bị che: sửa đơn không gửi số có dấu *, form không nhận số che gõ dở.
import { describe, expect, it } from "vitest";
import type { CreateOrderRequest } from "../../api";
import { addressErrors, safeCreate, safeUpdate } from "./formRules";

const addr = { name: "Khách A", phone: "******1234", line: "Số 1", provinceCode: "", wardCode: "" };

describe("SĐT bị che trong form đơn", () => {
  it("giữ nguyên số che của đơn đang sửa thì không báo lỗi", () => {
    expect(addressErrors(addr, false, "******1234").phone).toBeUndefined();
  });
  it("đơn mới, hay gõ dở trên số che: bắt gõ lại đủ số", () => {
    expect(addressErrors(addr, false).phone).toBe("Gõ lại đủ số điện thoại");
    expect(addressErrors({ ...addr, phone: "******12345" }, false, "******1234").phone).toBe("Gõ lại đủ số điện thoại");
  });
  it("sửa địa chỉ mà không gõ lại số: thân gửi đi không có phone", () => {
    const shipAddress = { name: "Khách B", phone: "******1234", line: "Số 2" };
    expect(safeUpdate({ version: 3, shipAddress }, "******1234")).toEqual({
      version: 3,
      shipAddress: { name: "Khách B", line: "Số 2" },
    });
  });
  it("gõ số mới thì gửi số mới; không đổi địa chỉ thì không có shipAddress", () => {
    const shipAddress = { name: "Khách B", phone: "0900005678", line: "Số 2" };
    expect(safeUpdate({ version: 3, shipAddress }, "******1234").shipAddress).toEqual(shipAddress);
    expect(safeUpdate({ version: 3 }, "******1234")).toEqual({ version: 3 });
  });
});

describe("tạo đơn khi SĐT bị che", () => {
  const body: CreateOrderRequest = {
    customerId: "c1",
    items: [],
    shippingFee: 0,
    shipAddress: { name: "Khách A", phone: "******1234", line: "Số 1" },
  };
  it("chưa gõ lại: không gửi phone, gửi mã khách và đơn gốc", () => {
    expect(safeCreate(body, { copiedFrom: "o1" })).toEqual({
      customerId: "c1",
      items: [],
      shippingFee: 0,
      shipAddress: { name: "Khách A", line: "Số 1" },
      copiedFromOrderId: "o1",
    });
  });
  it("gõ số mới thì gửi số mới; không copy thì không có copiedFromOrderId", () => {
    const typed = { ...body, shipAddress: { name: "Khách A", phone: "0900005678", line: "Số 1" } };
    expect(safeCreate(typed)).toEqual(typed);
  });
  it("mở từ dòng đơn: gửi phoneFromOrderId khi không gõ lại; gõ số mới thì không", () => {
    expect(safeCreate(body, { phoneFrom: "o9" })).toHaveProperty("phoneFromOrderId", "o9");
    const typed = { ...body, shipAddress: { name: "Khách A", phone: "0900005678", line: "Số 1" } };
    expect(safeCreate(typed, { phoneFrom: "o9" })).toEqual(typed);
  });
});

it("chọn dở địa chỉ cũ thì chặn lưu, kể cả đơn chưa cần đủ địa chỉ", () => {
  const none = { wardCode: "", wardName: "", districtCode: "", districtName: "" };
  const oldArea = { ...none, provinceCode: "01", provinceName: "Thành phố Hà Nội" };
  expect(addressErrors({ ...addr, phone: "0900005678", oldArea }, false)).toEqual({ ward: "Chọn xã, phường" });
});
