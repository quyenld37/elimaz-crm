// Ô ban đầu của khối Vận chuyển (Task 623): khai giá điền sẵn = tiền hàng sau giảm (subtotal − discountTotal), không gồm
// phí ship — thay cho tổng đơn (QĐ-622-B1 cũ).
import { describe, expect, it } from "vitest";
import type { Order } from "../../api";
import { initialForm, toParams } from "./SendForm";

/** Đơn 2 × 315.000, phí ship 30.000, giảm discount. */
function order(discount: number | undefined): Order {
  const d = discount ?? 0;
  return {
    subtotal: 630_000,
    discountTotal: discount,
    shippingFee: 30_000,
    grandTotal: 660_000 - d,
  } as Order;
}

describe("toParams: giao một phần (Task 625)", () => {
  it.each([
    ["trống: không gửi tùy chọn", "", undefined],
    ["cho giao một phần", "allow", { partialDelivery: "allow" }],
    ["không giao một phần (khác trống: bỏ mặc định tài khoản)", "deny", { partialDelivery: "deny" }],
  ] as const)("%s", (_name, partial, options) => {
    const f = { ...initialForm(order(0)), partial };
    expect(toParams(f)).toEqual({ declaredValue: 630_000, ...(options === undefined ? {} : { options }) });
  });
});

describe("initialForm: khai giá = tiền hàng", () => {
  it.each([
    ["không giảm", 0, "630.000", 630_000],
    ["giảm 50.000", 50_000, "580.000", 580_000],
    ["máy chủ không gửi discountTotal (coi như 0)", undefined, "630.000", 630_000],
  ])("%s", (_name, discount, shown, sent) => {
    const f = initialForm(order(discount));
    expect(f.declared).toBe(shown);
    expect(toParams(f)).toEqual({ declaredValue: sent });
  });

  it("đơn giảm hết: điền 0 (không âm); hãng bắt buộc khai sẽ từ chối như QĐ-618-2", () => {
    const f = initialForm({ ...order(630_000), grandTotal: 30_000 });
    expect(f.declared).toBe("0");
    expect(toParams(f)).toEqual({ declaredValue: 0 });
  });
});

describe("toParams: giao hàng cho hãng (Task 629)", () => {
  it.each([
    ["trống: theo tài khoản, không gửi tùy chọn", "", undefined],
    ["hãng tới kho lấy", "pickup", { pickup: true }],
    ["shop mang ra bưu cục", "dropoff", { dropOff: true }],
  ] as const)("%s", (_name, handover, options) => {
    const f = { ...initialForm(order(0)), handover };
    expect(toParams(f)).toEqual({ declaredValue: 630_000, ...(options === undefined ? {} : { options }) });
  });

  it("đi cùng ô khác: gửi cả hai trong một khối tùy chọn", () => {
    const f = { ...initialForm(order(0)), handover: "dropoff" as const, partial: "allow" as const };
    expect(toParams(f)?.options).toEqual({ partialDelivery: "allow", dropOff: true });
  });
});
