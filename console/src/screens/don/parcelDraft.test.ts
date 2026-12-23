import { expect, it } from "vitest";
import { EMPTY_PARCEL, parcelForm, serviceProblem } from "./parcelDraft";

const OFF = { ...EMPTY_PARCEL, feeOnRefuse: "" };

it("SPX Hỏa tốc: chặn đơn thu hộ, giao một phần, phí khi từ chối; Tiêu chuẩn thì không", () => {
  expect(serviceProblem("2", 0, OFF)).toBeNull();
  expect(serviceProblem("2", 1, OFF)).toMatch(/không thu hộ/u);
  expect(serviceProblem("2", 0, { ...OFF, partial: true })).toMatch(/giao một phần/u);
  expect(serviceProblem("2", 0, EMPTY_PARCEL)).toMatch(/từ chối/u);
  expect(serviceProblem("1", 500_000, { ...EMPTY_PARCEL, partial: true })).toBeNull();
});

it("khai giá: nhập số thì gửi đúng số đó, để trống thì theo tiền hàng sau giảm", () => {
  const o = { subtotal: 500_000, discountTotal: 50_000 };
  expect(parcelForm(o, EMPTY_PARCEL).declared).toBe("450.000");
  expect(parcelForm(o, { ...EMPTY_PARCEL, declared: "1.000.000" }).declared).toBe("1.000.000");
});
